// =====================================================================
//  routes/admin.js - Admin Control Panel  (module by Akib)
//  Mounted at /api/admin (admin accounts only).
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const {
    badRequest, notFound, conflict, clean, requireText, normalizeMode, notify, refreshVerifiedFlag, removeUpload, jobCode,
} = require('../lib/helpers');
const { requestWithDocuments } = require('./tutor-verification');
const { institution } = require('./guardian');
const { toAnnouncement } = require('../lib/community');

const VERIFICATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
const JOB_STATUSES = ['OPEN', 'ASSIGNED', 'CLOSED'];
const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'];

module.exports = function adminRoutes(db) {
    const router = express.Router();
    const parseId = (value) => {
        const id = Number(value);
        if (!Number.isInteger(id) || id <= 0) throw badRequest('Invalid id');
        return id;
    };

    router.get('/health', (_req, res) => {
        const { ok } = db.prepare('SELECT 1 AS ok').get();
        res.json({ status: ok === 1 ? 'connected' : 'error', database: 'SQLite (db/htf.db)' });
    });

    // Dashboard stat cards (SQL COUNT)
    router.get('/stats', (_req, res) => {
        res.json(db.prepare(`
            SELECT (SELECT COUNT(*) FROM tutors)                                        AS registeredTutors,
                   (SELECT COUNT(*) FROM guardians)                                     AS registeredGuardians,
                   (SELECT COUNT(*) FROM tuition_jobs WHERE status = 'OPEN')            AS activeJobs,
                   (SELECT COUNT(*) FROM verification_requests WHERE status = 'PENDING') AS pendingVerifications,
                   (SELECT COUNT(*) FROM demo_sessions WHERE status = 'SCHEDULED')      AS scheduledDemos,
                   (SELECT COUNT(*) FROM user_reports WHERE status = 'OPEN')            AS openReports`).get());
    });

    // ---------------------------------------------------------------- verifications
    router.get('/verifications', (req, res) => {
        const status = String(req.query.status || 'ALL').toUpperCase();
        const where = VERIFICATION_STATUSES.includes(status) ? 'WHERE vr.status = ?' : '';
        const rows = db.prepare(`
            SELECT vr.*, u.full_name, t.university, t.department
              FROM verification_requests vr JOIN tutors t ON t.tutor_id = vr.tutor_id JOIN users u ON u.user_id = vr.tutor_id
              ${where}
             ORDER BY (vr.status = 'PENDING') DESC, vr.submitted_at DESC`).all(...(where ? [status] : []));
        res.json(rows.map((r) => {
            const full = requestWithDocuments(db, r);
            const documents = full.documents.map((d) => ({ type: d.label, fileName: d.fileName, url: d.url }));
            return {
                id: r.request_id, tutorId: r.tutor_id, name: r.full_name, inst: institution(r),
                documentType: r.document_type, documentNumber: r.document_number, adminNote: r.admin_note,
                status: r.status, submittedAt: r.submitted_at, reviewedAt: r.reviewed_at,
                documents, docs: `${r.document_type}: ${documents.map((d) => d.type).join(' & ') || 'no files'}`,
            };
        }));
    });

    // Approve or reject: updates the request AND the tutor's badge in one transaction
    router.patch('/verifications/:id', (req, res) => {
        const id = parseId(req.params.id);
        const status = clean(req.body.status).toUpperCase();
        if (!['APPROVED', 'REJECTED'].includes(status)) throw badRequest('status must be APPROVED or REJECTED');
        const note = clean(req.body.adminNote).slice(0, 300)
            || (status === 'APPROVED' ? 'Document verified.' : 'Document could not be verified. Please upload a clearer copy.');

        const result = transaction(db, () => {
            const request = db.prepare('SELECT tutor_id, status, document_type FROM verification_requests WHERE request_id = ?').get(id);
            if (!request) throw notFound('Verification request not found');
            if (request.status !== 'PENDING') throw conflict(`Request is already ${request.status}`);
            db.prepare(`UPDATE verification_requests SET status = ?, admin_note = ?, reviewed_at = datetime('now') WHERE request_id = ?`)
                .run(status, note, id);
            refreshVerifiedFlag(db, request.tutor_id);
            notify(db, request.tutor_id,
                status === 'APPROVED' ? 'Verification approved' : 'Verification rejected',
                status === 'APPROVED'
                    ? `Your ${request.document_type} was verified. The verified badge is now shown to guardians.`
                    : `Your ${request.document_type} was rejected: ${note}`,
                'verification');
            return { id, status };
        });
        res.json(result);
    });

    // ---------------------------------------------------------------- tuition jobs
    const JOB_SELECT = `
        SELECT job_id AS id, job_code AS code, guardian_name AS student, subject, class_level AS classLevel,
               monthly_budget AS budget, location, teaching_mode AS mode, status, assigned_tutor AS tutor,
               applicants, created_at AS createdAt
          FROM v_job_listings`;

    router.get('/jobs', (req, res) => {
        const conditions = [];
        const params = [];
        const like = (column, value) => {
            if (value && String(value).trim()) { conditions.push(`${column} LIKE ?`); params.push(`%${String(value).trim()}%`); }
        };
        like('subject', req.query.subject);
        like('class_level', req.query.classLevel);
        like('location', req.query.location);
        const status = String(req.query.status || 'ALL').toUpperCase();
        if (JOB_STATUSES.includes(status)) { conditions.push('status = ?'); params.push(status); }
        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
        res.json(db.prepare(`${JOB_SELECT} ${where} ORDER BY created_at DESC, job_id DESC LIMIT ${limit}`).all(...params));
    });

    // Post a job for a registered guardian (e.g. a parent who phoned the HTF office)
    router.post('/jobs', (req, res) => {
        const b = req.body || {};
        const guardianId = parseId(b.guardianId);
        const guardian = db.prepare('SELECT u.full_name FROM guardians g JOIN users u ON u.user_id = g.guardian_id WHERE g.guardian_id = ?').get(guardianId);
        if (!guardian) throw notFound('Guardian not found');
        const subject = requireText(b.subject, 'Subject', 120);
        const classLevel = requireText(b.classLevel, 'Class / Grade', 60);
        const location = requireText(b.location, 'Location', 120);
        const budget = Number(String(b.budget ?? '').replace(/[^\d.]/g, ''));
        if (!Number.isFinite(budget) || budget <= 0) throw badRequest('Monthly budget must be a positive number');
        const mode = normalizeMode(b.mode) || 'Home Tutoring';

        const job = transaction(db, () => {
            const r = db.prepare(`INSERT INTO tuition_jobs (guardian_id, subject, class_level, monthly_budget, location, teaching_mode) VALUES (?, ?, ?, ?, ?, ?)`)
                .run(guardianId, subject, classLevel, Math.round(budget), location, mode);
            notify(db, guardianId, 'Tuition Request Published', `HTF posted ${jobCode(r.lastInsertRowid)}: ${subject} (${classLevel}) for you.`, 'jobs');
            return db.prepare(`${JOB_SELECT} WHERE job_id = ?`).get(Number(r.lastInsertRowid));
        });
        res.status(201).json(job);
    });

    // Close / re-open a job ("Manage" button)
    router.patch('/jobs/:id', (req, res) => {
        const id = parseId(req.params.id);
        const status = clean(req.body.status).toUpperCase();
        if (!['OPEN', 'CLOSED'].includes(status)) throw badRequest('status must be OPEN or CLOSED');
        const job = db.prepare('SELECT * FROM tuition_jobs WHERE job_id = ?').get(id);
        if (!job) throw notFound('Job not found');
        if (status === 'OPEN' && job.assigned_tutor_id) throw conflict('A tutor is assigned to this job; it cannot be re-opened');
        db.prepare('UPDATE tuition_jobs SET status = ? WHERE job_id = ?').run(status, id);
        notify(db, job.guardian_id, status === 'CLOSED' ? 'Tuition request closed' : 'Tuition request re-opened',
            `An HTF admin marked ${jobCode(id)} (${job.subject}) as ${status.toLowerCase()}.`, 'jobs');
        res.json(db.prepare(`${JOB_SELECT} WHERE job_id = ?`).get(id));
    });

    // Guardians (for the "post job" form)
    router.get('/guardians', (_req, res) => {
        res.json(db.prepare(`
            SELECT u.user_id AS id, u.full_name AS name, u.phone, u.location,
                   (SELECT COUNT(*) FROM tuition_jobs j WHERE j.guardian_id = u.user_id) AS jobs
              FROM guardians g JOIN users u ON u.user_id = g.guardian_id ORDER BY u.full_name`).all());
    });

    // ---------------------------------------------------------------- tutors
    router.get('/tutors', (req, res) => {
        const q = String(req.query.q || '').trim();
        const where = q ? 'WHERE c.full_name LIKE ? OR c.university LIKE ? OR c.department LIKE ? OR c.subjects LIKE ? OR c.email LIKE ?' : '';
        const rows = db.prepare(`SELECT * FROM v_tutor_cards c ${where} ORDER BY c.is_verified DESC, c.rating DESC, c.full_name`)
            .all(...(q ? Array(5).fill(`%${q}%`) : []));
        res.json(rows.map((t) => ({
            id: t.tutor_id, name: t.full_name, inst: institution(t), email: t.email, phone: t.phone, location: t.location,
            rating: t.rating, reviewCount: t.review_count, hourly: t.hourly_rate, salary: t.expected_salary,
            verified: t.is_verified === 1, subjects: t.subjects ? t.subjects.split('|') : [],
        })));
    });

    // Remove a tutor: their jobs re-open, everything else is removed by ON DELETE CASCADE
    router.delete('/tutors/:id', (req, res) => {
        const id = parseId(req.params.id);
        const files = transaction(db, () => {
            const tutor = db.prepare('SELECT resume_file FROM tutors WHERE tutor_id = ?').get(id);
            if (!tutor) throw notFound('Tutor not found');
            const docs = db.prepare(`SELECT d.stored_file FROM verification_documents d JOIN verification_requests r ON r.request_id = d.request_id
                                      WHERE r.tutor_id = ? AND d.stored_file IS NOT NULL`).all(id);
            const jobs = db.prepare(`SELECT job_id, guardian_id, subject FROM tuition_jobs WHERE assigned_tutor_id = ?`).all(id);
            db.prepare(`UPDATE tuition_jobs SET status = 'OPEN', assigned_tutor_id = NULL WHERE assigned_tutor_id = ?`).run(id);
            for (const j of jobs) notify(db, j.guardian_id, 'Tutor removed', `The tutor of ${jobCode(j.job_id)} (${j.subject}) was removed by HTF. The request is open again.`, 'jobs');
            db.prepare('DELETE FROM users WHERE user_id = ?').run(id);
            return { resume: tutor.resume_file, docs: docs.map((d) => d.stored_file) };
        });
        removeUpload('resumes', files.resume);
        files.docs.forEach((f) => removeUpload('verification', f));
        res.status(204).end();
    });

    // ---------------------------------------------------------------- user reports
    router.get('/reports', (req, res) => {
        const status = String(req.query.status || 'ALL').toUpperCase();
        const params = [];
        let where = '';
        if (REPORT_STATUSES.includes(status)) { where = 'WHERE r.status = ?'; params.push(status); }
        const rows = db.prepare(`
            SELECT r.*, a.full_name AS reporter_name, a.role AS reporter_role,
                   b.full_name AS reported_name, b.role AS reported_role, b.email AS reported_email, b.phone AS reported_phone,
                   (SELECT COUNT(*) FROM user_reports x WHERE x.reported_id = r.reported_id) AS times_reported
              FROM user_reports r JOIN users a ON a.user_id = r.reporter_id JOIN users b ON b.user_id = r.reported_id
              ${where}
             ORDER BY r.status = 'OPEN' DESC, r.report_id DESC`).all(...params);
        res.json(rows.map((r) => ({
            id: r.report_id, reason: r.reason, details: r.details, status: r.status, adminNote: r.admin_note,
            createdAt: r.created_at, reviewedAt: r.reviewed_at, timesReported: r.times_reported,
            reporter: { id: r.reporter_id, name: r.reporter_name, role: r.reporter_role },
            reported: { id: r.reported_id, name: r.reported_name, role: r.reported_role, email: r.reported_email, phone: r.reported_phone },
        })));
    });

    // Close a report as RESOLVED (action taken) or DISMISSED (no problem found); the reporter is told
    router.patch('/reports/:id', (req, res) => {
        const id = parseId(req.params.id);
        const status = clean((req.body || {}).status).toUpperCase();
        if (!['RESOLVED', 'DISMISSED'].includes(status)) throw badRequest('Status must be RESOLVED or DISMISSED');
        const adminNote = clean((req.body || {}).adminNote).slice(0, 500);
        const report = db.prepare('SELECT * FROM user_reports WHERE report_id = ?').get(id);
        if (!report) throw notFound('Report not found');
        db.prepare("UPDATE user_reports SET status = ?, admin_note = ?, reviewed_at = datetime('now') WHERE report_id = ?")
            .run(status, adminNote || null, id);
        const outcome = status === 'RESOLVED' ? 'Action was taken.' : 'No problem was found.';
        notify(db, report.reporter_id, 'Your report was reviewed', `${outcome}${adminNote ? ' Note: ' + adminNote : ''}`);
        res.json({ id, status, adminNote });
    });

    // ---------------------------------------------------------------- announcements (site banner)
    router.get('/announcements', (_req, res) => {
        res.json(db.prepare('SELECT * FROM announcements ORDER BY is_active DESC, announcement_id DESC').all().map(toAnnouncement));
    });

    router.post('/announcements', (req, res) => {
        const b = req.body || {};
        const message = requireText(b.message, 'Message', 300);
        const level = ['INFO', 'WARNING'].includes(b.level) ? b.level : 'INFO';
        const audience = ['ALL', 'GUARDIAN', 'TUTOR'].includes(b.audience) ? b.audience : 'ALL';
        let endsAt = null;
        if (clean(b.endsAt)) {   // "YYYY-MM-DD": shown until the end of that day
            if (!/^\d{4}-\d{2}-\d{2}$/.test(clean(b.endsAt))) throw badRequest('End date must be a date');
            endsAt = `${clean(b.endsAt)} 23:59:59`;
            if (db.prepare("SELECT ? <= datetime('now') AS past").get(endsAt).past) throw badRequest('End date is in the past');
        }
        const r = db.prepare('INSERT INTO announcements (message, level, audience, ends_at, created_by) VALUES (?, ?, ?, ?, ?)')
            .run(message, level, audience, endsAt, req.user.user_id);
        res.status(201).json(toAnnouncement(db.prepare('SELECT * FROM announcements WHERE announcement_id = ?').get(r.lastInsertRowid)));
    });

    router.patch('/announcements/:id', (req, res) => {
        const id = parseId(req.params.id);
        const active = (req.body || {}).active ? 1 : 0;
        const r = db.prepare('UPDATE announcements SET is_active = ? WHERE announcement_id = ?').run(active, id);
        if (r.changes === 0) throw notFound('Announcement not found');
        res.json(toAnnouncement(db.prepare('SELECT * FROM announcements WHERE announcement_id = ?').get(id)));
    });

    router.delete('/announcements/:id', (req, res) => {
        db.prepare('DELETE FROM announcements WHERE announcement_id = ?').run(parseId(req.params.id));
        res.status(204).end();
    });

    return router;
};
