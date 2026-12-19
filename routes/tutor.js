// =====================================================================
//  routes/tutor.js - Tutor Workspace  (module by Apurbo)
//  Mounted at /api/tutor (tutor accounts only).
//
//  URLs keep the original shape /tutors/:tutorId/... ; :tutorId must be
//  the logged-in tutor, so one tutor can never read another one's data.
//  Feature routes are split like the original backend:
//    tutor-profile.js       Profile & Resume
//    tutor-verification.js  ID Verification
//    tutor-schedule.js      Demo Classes & weekly Schedule
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const { ApiError, badRequest, notFound, conflict, clean, toInt, requireText, jobCode, parseJobId, notify } = require('../lib/helpers');
const { createReport } = require('../lib/community');

// Every sub-router calls this so /tutors/:tutorId is always the logged-in tutor
function guardTutorParam(router) {
    router.param('tutorId', (req, _res, next, id) => {
        if (Number(id) !== req.user.user_id) return next(new ApiError(403, 'You can only access your own workspace'));
        req.tutorId = req.user.user_id;
        next();
    });
}

function tutorRoutes(db) {
    const router = express.Router();
    guardTutorParam(router);

    router.use(require('./tutor-profile')(db, guardTutorParam));
    router.use(require('./tutor-verification')(db, guardTutorParam));
    router.use(require('./tutor-schedule')(db, guardTutorParam));


    function getBalance(tutorId) {
        const { earned } = db.prepare('SELECT COALESCE(SUM(amount), 0) AS earned FROM payments WHERE tutor_id = ?').get(tutorId);
        const { withdrawn } = db.prepare(
            "SELECT COALESCE(SUM(amount), 0) AS withdrawn FROM withdrawals WHERE tutor_id = ? AND status <> 'FAILED'").get(tutorId);
        return { totalEarned: earned, totalWithdrawn: withdrawn, available: earned - withdrawn };
    }

    // Who am I? (sidebar + header)
    router.get('/tutors/:tutorId', (req, res) => {
        const t = db.prepare(`
            SELECT t.*, u.full_name, u.email, u.phone, u.location AS city, u.created_at
              FROM tutors t JOIN users u ON u.user_id = t.tutor_id WHERE t.tutor_id = ?`).get(req.tutorId);
        res.json({
            ...t,
            unread_messages: db.prepare("SELECT COUNT(*) AS n FROM messages WHERE tutor_id = ? AND sender = 'GUARDIAN' AND is_read = 0").get(req.tutorId).n,
            unread_notifications: db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(req.tutorId).n,
        });
    });

    // ---------------------------------------------------------------- job board
    // Open jobs, filtered in SQL. `applied` / `application_status` say whether I already applied.
    router.get('/jobs', (req, res) => {
        const { subject = '', classLevel = '', location = '', mode = 'ALL' } = req.query;
        let sql = `
            SELECT 'JOB-' || j.job_id AS job_id, j.subject, j.class_level, j.monthly_budget, j.location, j.preferred_gender,
                   j.teaching_mode, j.status, j.created_at AS posted_at, g.full_name AS guardian_name,
                   (SELECT a.status FROM job_applications a WHERE a.job_id = j.job_id AND a.tutor_id = ?) AS application_status,
                   (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.job_id) AS applicants,
                   (j.preferred_gender <> 'Any' AND j.preferred_gender <> COALESCE(
                        (SELECT t.gender FROM tutors t WHERE t.tutor_id = ?), j.preferred_gender)) AS gender_mismatch
              FROM tuition_jobs j JOIN users g ON g.user_id = j.guardian_id
             WHERE j.status = 'OPEN' AND j.subject LIKE ? AND j.class_level LIKE ? AND j.location LIKE ?`;
        const params = [req.user.user_id, req.user.user_id, `%${subject}%`, `%${classLevel}%`, `%${location}%`];
        if (mode && mode !== 'ALL') { sql += ' AND j.teaching_mode LIKE ?'; params.push(`%${mode}%`); }
        sql += ' ORDER BY j.created_at DESC';
        res.json(db.prepare(sql).all(...params).map((j) => ({ ...j, applied: !!j.application_status, gender_mismatch: !!j.gender_mismatch })));
    });

    // Submit an application (proposal) to a job
    router.post('/jobs/:jobId/applications', (req, res) => {
        const tutorId = req.user.user_id;
        const job = db.prepare('SELECT * FROM tuition_jobs WHERE job_id = ?').get(parseJobId(req.params.jobId));
        if (!job) throw notFound('Job not found');
        if (job.status !== 'OPEN') throw badRequest('This job is no longer open');
        const expectedFee = toInt(req.body.expectedFee);
        const availability = requireText(req.body.availability, 'Availability', 120);
        const note = requireText(req.body.note, 'Proposal note', 1000);
        if (!(expectedFee > 0)) throw badRequest('Expected fee must be a positive number');

        const tutor = db.prepare('SELECT gender FROM tutors WHERE tutor_id = ?').get(tutorId);
        if (job.preferred_gender !== 'Any' && tutor.gender && tutor.gender !== job.preferred_gender) {
            throw badRequest(`The guardian asked for a ${job.preferred_gender.toLowerCase()} tutor for this job`);
        }
        if (db.prepare('SELECT 1 FROM job_applications WHERE job_id = ? AND tutor_id = ?').get(job.job_id, tutorId)) {
            throw conflict('You have already applied to this job');
        }

        const r = transaction(db, () => {
            const result = db.prepare(`INSERT INTO job_applications (job_id, tutor_id, expected_fee, availability, proposal_note) VALUES (?, ?, ?, ?, ?)`)
                .run(job.job_id, tutorId, expectedFee, availability, note);
            notify(db, job.guardian_id, 'New Tutor Applied!', `${req.user.full_name} applied for ${jobCode(job.job_id)} (${job.subject}).`, 'jobs');
            return result;
        });
        res.status(201).json(db.prepare(`
            SELECT a.*, 'JOB-' || a.job_id AS job_id, g.full_name AS guardian_name
              FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id JOIN users g ON g.user_id = j.guardian_id
             WHERE a.application_id = ?`).get(r.lastInsertRowid));
    });

    // All my applications (any job status)
    router.get('/tutors/:tutorId/applications', (req, res) => {
        res.json(db.prepare(`
            SELECT a.application_id, 'JOB-' || a.job_id AS job_id, a.tutor_id, a.expected_fee, a.availability, a.proposal_note,
                   a.status, a.applied_at, j.subject, j.class_level, j.teaching_mode, j.location, j.status AS job_status,
                   g.full_name AS guardian_name
              FROM job_applications a
              JOIN tuition_jobs j ON j.job_id = a.job_id
              JOIN users g ON g.user_id = j.guardian_id
             WHERE a.tutor_id = ?
             ORDER BY a.applied_at DESC`).all(req.tutorId));
    });

    // Withdraw a pending application
    router.delete('/tutors/:tutorId/applications/:applicationId', (req, res) => {
        const r = db.prepare("DELETE FROM job_applications WHERE application_id = ? AND tutor_id = ? AND status IN ('PENDING', 'SHORTLISTED')")
            .run(Number(req.params.applicationId), req.tutorId);
        if (r.changes === 0) throw notFound('No pending application to withdraw');
        res.json({ ok: true });
    });

    // ---------------------------------------------------------------- earnings
    router.get('/tutors/:tutorId/earnings', (req, res) => {
        const payments = db.prepare(`
            SELECT p.payment_id, p.description, p.amount, p.paid_at,
                   COALESCE(g.full_name, 'Former guardian') AS guardian_name, COALESCE(g.location, '-') AS guardian_area
              FROM payments p LEFT JOIN users g ON g.user_id = p.guardian_id
             WHERE p.tutor_id = ? ORDER BY p.paid_at DESC`).all(req.tutorId);
        const withdrawals = db.prepare('SELECT * FROM withdrawals WHERE tutor_id = ? ORDER BY requested_at DESC, withdrawal_id DESC').all(req.tutorId);
        res.json({ ...getBalance(req.tutorId), payments, withdrawals });
    });

    // Withdraw money. No amount = the full available balance.
    router.post('/tutors/:tutorId/withdrawals', (req, res) => {
        const { available } = getBalance(req.tutorId);
        const amount = req.body.amount == null ? available : toInt(req.body.amount);
        const method = clean(req.body.method) || 'bKash/Nagad';
        if (!(amount > 0)) throw badRequest('Nothing available to withdraw');
        if (amount > available) throw badRequest(`Amount exceeds available balance (৳ ${available})`);
        const r = db.prepare('INSERT INTO withdrawals (tutor_id, amount, method) VALUES (?, ?, ?)').run(req.tutorId, amount, method);
        res.status(201).json({ withdrawal: db.prepare('SELECT * FROM withdrawals WHERE withdrawal_id = ?').get(r.lastInsertRowid), ...getBalance(req.tutorId) });
    });

    // ---------------------------------------------------------------- direct messages (tutor side)
    // A tutor can talk to guardians who messaged them or whose jobs they applied to.
    function canMessage(tutorId, guardianId) {
        return !!db.prepare(`
            SELECT 1 FROM messages WHERE tutor_id = ? AND guardian_id = ?
            UNION SELECT 1 FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id WHERE a.tutor_id = ? AND j.guardian_id = ?
            UNION SELECT 1 FROM demo_sessions WHERE tutor_id = ? AND guardian_id = ?`).get(tutorId, guardianId, tutorId, guardianId, tutorId, guardianId);
    }

    router.get('/conversations', (req, res) => {
        const tid = req.user.user_id;
        const rows = db.prepare(`
            WITH contacts AS (
                SELECT guardian_id FROM messages WHERE tutor_id = ?
                UNION SELECT j.guardian_id FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id WHERE a.tutor_id = ?
                UNION SELECT guardian_id FROM demo_sessions WHERE tutor_id = ?
            )
            SELECT c.guardian_id, u.full_name, u.location, g.student_class,
                   (SELECT body    FROM messages m WHERE m.tutor_id = ? AND m.guardian_id = c.guardian_id ORDER BY message_id DESC LIMIT 1) AS last_body,
                   (SELECT sent_at FROM messages m WHERE m.tutor_id = ? AND m.guardian_id = c.guardian_id ORDER BY message_id DESC LIMIT 1) AS last_at,
                   (SELECT MAX(message_id) FROM messages m WHERE m.tutor_id = ? AND m.guardian_id = c.guardian_id) AS last_id,
                   COALESCE((SELECT job_id FROM messages m WHERE m.tutor_id = ? AND m.guardian_id = c.guardian_id ORDER BY message_id DESC LIMIT 1),
                            (SELECT MAX(j.job_id) FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id
                              WHERE a.tutor_id = ? AND j.guardian_id = c.guardian_id)) AS job_id,
                   (SELECT COUNT(*) FROM messages m WHERE m.tutor_id = ? AND m.guardian_id = c.guardian_id AND m.sender = 'GUARDIAN' AND m.is_read = 0) AS unread
              FROM contacts c JOIN users u ON u.user_id = c.guardian_id LEFT JOIN guardians g ON g.guardian_id = c.guardian_id
             ORDER BY last_id IS NULL, last_id DESC, u.full_name`).all(tid, tid, tid, tid, tid, tid, tid, tid, tid);
        res.json(rows.map((r) => ({
            guardianId: r.guardian_id, name: r.full_name, location: r.location, studentClass: r.student_class,
            lastMessage: r.last_body, lastAt: r.last_at, jobCode: jobCode(r.job_id), unread: r.unread,
        })));
    });

    const toMessage = (m) => ({ id: m.message_id, sender: m.sender, body: m.body, jobCode: jobCode(m.job_id), sentAt: m.sent_at });

    router.get('/messages/:guardianId', (req, res) => {
        const gid = Number(req.params.guardianId);
        if (!canMessage(req.user.user_id, gid)) throw notFound('Conversation not found');
        const rows = db.prepare('SELECT * FROM messages WHERE tutor_id = ? AND guardian_id = ? ORDER BY message_id').all(req.user.user_id, gid);
        db.prepare("UPDATE messages SET is_read = 1 WHERE tutor_id = ? AND guardian_id = ? AND sender = 'GUARDIAN'").run(req.user.user_id, gid);
        res.json(rows.map(toMessage));
    });

    router.post('/messages', (req, res) => {
        const gid = Number(req.body.guardianId);
        const body = requireText(req.body.body, 'Message', 2000);
        if (!canMessage(req.user.user_id, gid)) throw badRequest('You can only message guardians whose jobs you applied to');
        const jobRow = db.prepare(`
            SELECT COALESCE((SELECT job_id FROM messages WHERE tutor_id = ? AND guardian_id = ? ORDER BY message_id DESC LIMIT 1),
                            (SELECT MAX(j.job_id) FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id WHERE a.tutor_id = ? AND j.guardian_id = ?)) AS job_id`)
            .get(req.user.user_id, gid, req.user.user_id, gid);
        const r = db.prepare(`INSERT INTO messages (guardian_id, tutor_id, sender, body, job_id) VALUES (?, ?, 'TUTOR', ?, ?)`)
            .run(gid, req.user.user_id, body, jobRow.job_id);
        res.status(201).json(toMessage(db.prepare('SELECT * FROM messages WHERE message_id = ?').get(r.lastInsertRowid)));
    });

    // ---------------------------------------------------------------- report a guardian
    // Only guardians the tutor is in contact with (same rule as messaging)
    router.post('/reports', (req, res) => {
        const gid = Number((req.body || {}).guardianId);
        if (!canMessage(req.user.user_id, gid)) throw notFound('Guardian not found');
        res.status(201).json(createReport(db, req.user, gid, req.body));
    });

    // ---------------------------------------------------------------- notifications
    router.get('/notifications', (req, res) => {
        const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY notification_id DESC LIMIT 20').all(req.user.user_id);
        res.json(rows.map((n) => ({ id: n.notification_id, title: n.title, body: n.body, linkTab: n.link_tab, read: n.is_read === 1, createdAt: n.created_at })));
    });

    router.post('/notifications/read-all', (req, res) => {
        db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.user_id);
        res.json({ ok: true });
    });

    return router;
}

module.exports = tutorRoutes;
