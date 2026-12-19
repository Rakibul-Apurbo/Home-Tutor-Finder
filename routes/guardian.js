// =====================================================================
//  routes/guardian.js - Student & Guardian Portal  (module by Shihab)
//  Mounted at /api/guardian (guardian accounts only). The logged-in
//  guardian is req.user (from the session token).
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const {
    badRequest, notFound, conflict, clean, requireText, jobCode, parseJobId, taka, normalizeMode,
    parseLocalDateTime, localToday, to24h, to12h, notify,
} = require('../lib/helpers');
const { findTutorClash } = require('../lib/schedule');
const { createReport } = require('../lib/community');

// ---------------------------------------------------------------- row -> JSON
const institution = (row) => [row.university, row.department && `(${row.department})`].filter(Boolean).join(' ') || 'Independent Tutor';

function toTutor(row) {
    const rate = row.hourly_rate ? `৳ ${row.hourly_rate}/hr` : row.expected_salary ? `${taka(row.expected_salary)}/mo` : 'Negotiable';
    return {
        id: row.tutor_id,
        name: row.full_name,
        inst: institution(row),
        university: row.university,
        hourlyRate: row.hourly_rate,
        expectedSalary: row.expected_salary,
        rate,
        gender: row.gender,
        location: row.location,
        areas: row.preferred_areas,
        mode: row.teaching_mode,
        experience: row.experience_years,
        verified: row.is_verified === 1,
        levels: row.preferred_classes,
        mediums: row.mediums,
        bio: row.bio,
        subjects: row.subjects ? row.subjects.split('|') : [],
        rating: row.rating === null ? null : Number(row.rating).toFixed(1),
        reviewCount: row.review_count,
        tuitionsDone: row.tuitions_done,
    };
}

const JOB_SELECT = `
    SELECT j.*, t.full_name AS assigned_tutor_name,
           (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.job_id) AS applicants,
           (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.job_id AND a.status = 'PENDING') AS new_applicants
      FROM tuition_jobs j LEFT JOIN users t ON t.user_id = j.assigned_tutor_id`;

const toJob = (row) => ({
    id: jobCode(row.job_id),
    jobId: row.job_id,
    subject: row.subject,
    classLevel: row.class_level,
    budgetAmount: row.monthly_budget,
    budget: `${taka(row.monthly_budget)} / mo`,
    preferredGender: row.preferred_gender,
    location: row.location,
    mode: row.teaching_mode,
    status: row.status,
    assignedTutor: row.assigned_tutor_name,
    applicants: row.applicants,
    newApplicants: row.new_applicants,
    createdAt: row.created_at,
});

module.exports = function guardianRoutes(db) {
    const router = express.Router();
    const tutorCard = db.prepare('SELECT * FROM v_tutor_cards WHERE tutor_id = ?');

    // The job must belong to the logged-in guardian
    function ownJob(req, jobIdParam) {
        const job = db.prepare('SELECT * FROM tuition_jobs WHERE job_id = ? AND guardian_id = ?')
            .get(parseJobId(jobIdParam), req.user.user_id);
        if (!job) throw notFound('Tuition request not found');
        return job;
    }


    // Logged-in guardian profile
    router.get('/me', (req, res) => {
        const g = db.prepare('SELECT * FROM guardians WHERE guardian_id = ?').get(req.user.user_id) || {};
        res.json({
            id: req.user.user_id, name: req.user.full_name, email: req.user.email, phone: req.user.phone,
            location: req.user.location, studentClass: g.student_class, avatarUrl: g.avatar_url,
            verified: req.user.is_phone_verified === 1,
        });
    });

    // Update the student's class (shown on the dashboard)
    router.patch('/me', (req, res) => {
        const studentClass = clean(req.body.studentClass).slice(0, 60) || null;
        db.prepare('UPDATE guardians SET student_class = ? WHERE guardian_id = ?').run(studentClass, req.user.user_id);
        res.json({ studentClass });
    });

    // Numbers for the dashboard cards and sidebar badges
    router.get('/dashboard', (req, res) => {
        const gid = req.user.user_id;
        const activeRequests = db.prepare("SELECT COUNT(*) AS n FROM tuition_jobs WHERE guardian_id = ? AND status = 'OPEN'").get(gid).n;
        const applications = db.prepare(`
            SELECT COUNT(*) AS n FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id
             WHERE j.guardian_id = ? AND j.status = 'OPEN' AND a.status <> 'REJECTED'`).get(gid).n;
        const upcoming = db.prepare(`
            SELECT title, scheduled_at FROM demo_sessions
             WHERE guardian_id = ? AND status = 'SCHEDULED' AND substr(scheduled_at, 1, 10) >= ?
             ORDER BY scheduled_at`).all(gid, localToday());
        const today = localToday();
        const hired = db.prepare(`
            SELECT j.subject, u.full_name FROM job_applications a
              JOIN tuition_jobs j ON j.job_id = a.job_id JOIN users u ON u.user_id = a.tutor_id
             WHERE j.guardian_id = ? AND a.status = 'HIRED' ORDER BY a.applied_at DESC`).all(gid);
        const next = upcoming[0];
        res.json({
            activeRequests,
            applications,
            upcomingDemos: upcoming.length,
            demosToday: upcoming.filter((d) => d.scheduled_at.startsWith(today)).length,
            nextDemo: next ? { title: next.title, session_date: next.scheduled_at.slice(0, 10), time_slot: to12h(next.scheduled_at.slice(11, 16)) } : null,
            confirmedTutors: hired.length,
            latestHire: hired[0] || null,
            unreadMessages: db.prepare("SELECT COUNT(*) AS n FROM messages WHERE guardian_id = ? AND sender = 'TUTOR' AND is_read = 0").get(gid).n,
            unreadNotifications: db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0').get(gid).n,
        });
    });

    // ---------------------------------------------------------------- tuition requests
    router.get('/jobs', (req, res) => {
        res.json(db.prepare(`${JOB_SELECT} WHERE j.guardian_id = ? ORDER BY j.created_at DESC`).all(req.user.user_id).map(toJob));
    });

    router.post('/jobs', (req, res) => {
        const b = req.body || {};
        const subject = requireText(b.subject, 'Subject', 120);
        const classLevel = requireText(b.classLevel, 'Class level', 60);
        const location = requireText(b.location, 'Location', 120);
        const mode = normalizeMode(b.mode) || 'Home Tutoring';
        const gender = ['Any', 'Male', 'Female'].includes(b.preferredGender) ? b.preferredGender : 'Any';
        // "8000", "৳ 8,000 - ৳ 10,000 / mo" -> 8000 (the first amount)
        const firstAmount = /(\d[\d,]*)/.exec(String(b.budget ?? ''));
        const budget = firstAmount ? Number(firstAmount[1].replace(/,/g, '')) : NaN;
        if (!(budget > 0)) throw badRequest('Monthly budget must be a positive amount, e.g. 8000');

        const r = db.prepare(`
            INSERT INTO tuition_jobs (guardian_id, subject, class_level, monthly_budget, preferred_gender, location, teaching_mode)
            VALUES (?, ?, ?, ?, ?, ?, ?)`).run(req.user.user_id, subject, classLevel, budget, gender, location, mode);
        const code = jobCode(r.lastInsertRowid);
        notify(db, req.user.user_id, 'Tuition Request Published', `${code}: ${subject} (${classLevel}) is now visible to tutors.`, 'jobs');
        res.status(201).json(toJob(db.prepare(`${JOB_SELECT} WHERE j.job_id = ?`).get(r.lastInsertRowid)));
    });

    // Close or re-open one of my requests
    router.patch('/jobs/:jobId', (req, res) => {
        const job = ownJob(req, req.params.jobId);
        const status = clean(req.body.status).toUpperCase();
        if (!['OPEN', 'CLOSED'].includes(status)) throw badRequest('Status must be OPEN or CLOSED');
        if (job.status === 'ASSIGNED' && status === 'OPEN') throw conflict('A tutor is already hired for this request');
        db.prepare('UPDATE tuition_jobs SET status = ? WHERE job_id = ?').run(status, job.job_id);
        res.json(toJob(db.prepare(`${JOB_SELECT} WHERE j.job_id = ?`).get(job.job_id)));
    });

    // Tutors who applied to one of my requests
    router.get('/jobs/:jobId/applicants', (req, res) => {
        const job = ownJob(req, req.params.jobId);
        const rows = db.prepare(`
            SELECT a.application_id, a.status AS application_status, a.expected_fee, a.availability, a.proposal_note, a.applied_at, c.*
              FROM job_applications a JOIN v_tutor_cards c ON c.tutor_id = a.tutor_id
             WHERE a.job_id = ?
             ORDER BY CASE a.status WHEN 'HIRED' THEN 0 WHEN 'SHORTLISTED' THEN 1 WHEN 'PENDING' THEN 2 ELSE 3 END, a.applied_at`).all(job.job_id);
        res.json({
            job: toJob(db.prepare(`${JOB_SELECT} WHERE j.job_id = ?`).get(job.job_id)),
            applicants: rows.map((r) => ({
                applicationId: r.application_id, status: r.application_status, expectedFee: r.expected_fee,
                availability: r.availability, note: r.proposal_note, appliedAt: r.applied_at, tutor: toTutor(r),
            })),
        });
    });

    // Shortlist / hire / reject an applicant
    router.patch('/applications/:applicationId', (req, res) => {
        const app = db.prepare(`
            SELECT a.*, j.guardian_id, j.status AS job_status, j.subject FROM job_applications a JOIN tuition_jobs j ON j.job_id = a.job_id
             WHERE a.application_id = ?`).get(Number(req.params.applicationId));
        if (!app || app.guardian_id !== req.user.user_id) throw notFound('Application not found');
        const status = clean(req.body.status).toUpperCase();
        if (!['SHORTLISTED', 'HIRED', 'REJECTED'].includes(status)) throw badRequest('Status must be SHORTLISTED, HIRED or REJECTED');
        if (app.status === 'HIRED') throw conflict('This tutor is already hired');
        if (app.job_status !== 'OPEN') throw conflict(`${jobCode(app.job_id)} is ${app.job_status.toLowerCase()}, applications can no longer change`);

        const code = jobCode(app.job_id);
        const guardianName = req.user.full_name;
        transaction(db, () => {
            db.prepare('UPDATE job_applications SET status = ? WHERE application_id = ?').run(status, app.application_id);
            if (status === 'HIRED') {
                // Hiring fills the job: other applicants are turned down
                db.prepare(`UPDATE tuition_jobs SET status = 'ASSIGNED', assigned_tutor_id = ? WHERE job_id = ?`).run(app.tutor_id, app.job_id);
                const others = db.prepare(`SELECT tutor_id FROM job_applications WHERE job_id = ? AND application_id <> ? AND status IN ('PENDING', 'SHORTLISTED')`)
                    .all(app.job_id, app.application_id);
                db.prepare(`UPDATE job_applications SET status = 'REJECTED' WHERE job_id = ? AND application_id <> ? AND status IN ('PENDING', 'SHORTLISTED')`)
                    .run(app.job_id, app.application_id);
                for (const o of others) notify(db, o.tutor_id, 'Position filled', `${code} (${app.subject}) was given to another tutor.`, 'jobs');
                notify(db, app.tutor_id, 'You were hired!', `${guardianName} hired you for ${code} (${app.subject}).`, 'jobs');
                notify(db, req.user.user_id, 'Tutor Hired', `You hired a tutor for ${code} (${app.subject}).`, 'jobs');
            } else if (status === 'SHORTLISTED') {
                notify(db, app.tutor_id, 'You were shortlisted', `${guardianName} shortlisted your application for ${code}.`, 'jobs');
            } else {
                notify(db, app.tutor_id, 'Application not selected', `${guardianName} declined your application for ${code}.`, 'jobs');
            }
        });
        res.json({ ok: true, status });
    });

    // ---------------------------------------------------------------- tutors (search + profile)
    router.get('/tutors', (req, res) => {
        const { subject = '', classLevel = '', location = '', gender = 'ALL', verified = 'ALL' } = req.query;
        const where = [];
        const params = [];
        if (String(subject).trim()) {
            where.push(`EXISTS (SELECT 1 FROM tutor_subjects ts JOIN subjects s ON s.subject_id = ts.subject_id
                                 WHERE ts.tutor_id = c.tutor_id AND s.name LIKE ?)`);
            params.push(`%${String(subject).trim()}%`);
        }
        // every word typed must appear in the tutor's levels ("Class 10" matches "Class 9-10 (SSC)")
        for (const word of String(classLevel).trim().split(/\s+/).filter(Boolean)) {
            where.push('c.preferred_classes LIKE ?');
            params.push(`%${word}%`);
        }
        if (String(location).trim()) {
            where.push('(c.location LIKE ? OR c.preferred_areas LIKE ?)');
            params.push(`%${String(location).trim()}%`, `%${String(location).trim()}%`);
        }
        if (gender === 'Male' || gender === 'Female') { where.push('c.gender = ?'); params.push(gender); }
        if (verified === 'VERIFIED') where.push('c.is_verified = 1');

        const sql = `SELECT * FROM v_tutor_cards c ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                     ORDER BY c.is_verified DESC, c.rating DESC, c.full_name`;
        res.json(db.prepare(sql).all(...params).map(toTutor));
    });

    router.get('/tutors/:id', (req, res) => {
        const row = tutorCard.get(Number(req.params.id));
        if (!row) throw notFound('Tutor not found');
        res.json(toTutor(row));
    });

    // ---------------------------------------------------------------- demo sessions
    function mapDemo(d) {
        return {
            id: d.demo_id, title: d.title, tutorId: d.tutor_id, tutorName: d.tutor_name, institution: institution(d),
            date: d.scheduled_at.slice(0, 10), timeSlot: to12h(d.scheduled_at.slice(11, 16)), duration: d.duration_minutes,
            mode: d.mode, place: d.location_or_link, jobCode: jobCode(d.job_id), bookedBy: d.booked_by, status: d.status,
        };
    }

    router.get('/demos', (req, res) => {
        const live = db.prepare(`
            SELECT d.*, u.full_name AS tutor_name, t.university, t.department
              FROM demo_sessions d JOIN users u ON u.user_id = d.tutor_id JOIN tutors t ON t.tutor_id = d.tutor_id
             WHERE d.guardian_id = ? AND d.status = 'SCHEDULED' AND substr(d.scheduled_at, 1, 10) >= ?
             ORDER BY d.scheduled_at`).all(req.user.user_id, localToday());
        const recorded = db.prepare(`
            SELECT c.*, u.full_name AS tutor_name, t.university, t.department
              FROM sample_classes c JOIN users u ON u.user_id = c.tutor_id JOIN tutors t ON t.tutor_id = c.tutor_id
             ORDER BY c.class_id`).all();
        res.json({
            today: localToday(),
            live: live.map(mapDemo),
            prerecorded: recorded.map((c) => ({ id: c.class_id, title: c.title, tutorId: c.tutor_id, tutorName: c.tutor_name, institution: institution(c), duration: c.duration })),
        });
    });

    // Book a demo with a tutor: { tutorId, date: 'YYYY-MM-DD', timeSlot: '5:30 PM', mode? }
    router.post('/demos', (req, res) => {
        const b = req.body || {};
        const tutor = tutorCard.get(Number(b.tutorId));
        if (!tutor) throw notFound('Tutor not found');
        const date = requireText(b.date, 'Date');
        const time = to24h(b.timeSlot);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) throw badRequest('Choose a valid date and time slot');
        const start = parseLocalDateTime(`${date} ${time}`);
        if (!start) throw badRequest('Choose a valid date');
        if (start.getTime() <= Date.now()) throw badRequest('Cannot book a demo in the past');

        let mode = normalizeMode(b.mode);
        if (!mode) mode = tutor.teaching_mode === 'Home Tutoring' ? 'Home Tutoring' : 'Online 1-on-1';
        const place = mode === 'Home Tutoring' ? req.user.location : 'Meeting link will be shared by the tutor';

        const clash = findTutorClash(db, tutor.tutor_id, start, 60);
        if (clash) throw conflict(`${tutor.full_name} is not free then. ${clash}. Please pick another slot.`);

        const subjects = tutor.subjects ? tutor.subjects.split('|') : [];
        const title = `${subjects[0] || 'Trial'} Demo Class with ${tutor.full_name}`;
        const scheduledAt = `${date} ${time}`;
        const timeSlot = to12h(time);
        const r = transaction(db, () => {
            const result = db.prepare(`
                INSERT INTO demo_sessions (tutor_id, guardian_id, title, scheduled_at, duration_minutes, mode, location_or_link, notes, booked_by)
                VALUES (?, ?, ?, ?, 60, ?, ?, ?, 'GUARDIAN')`)
                .run(tutor.tutor_id, req.user.user_id, title, scheduledAt, mode, place, clean(b.notes) || null);
            notify(db, req.user.user_id, 'Demo Booked', `${title} on ${date} at ${timeSlot}.`, 'demos');
            notify(db, tutor.tutor_id, 'New demo class booked', `${req.user.full_name} booked a ${mode} demo on ${date} at ${timeSlot}.`, 'schedule');
            return result;
        });
        res.status(201).json({ id: Number(r.lastInsertRowid), title, date, timeSlot, tutorName: tutor.full_name, mode });
    });

    // Cancel a demo I booked
    router.patch('/demos/:demoId', (req, res) => {
        const demo = db.prepare('SELECT * FROM demo_sessions WHERE demo_id = ? AND guardian_id = ?').get(Number(req.params.demoId), req.user.user_id);
        if (!demo) throw notFound('Demo not found');
        if (clean(req.body.status).toUpperCase() !== 'CANCELLED') throw badRequest('You can only cancel a demo');
        if (demo.status !== 'SCHEDULED') throw conflict(`This demo is already ${demo.status.toLowerCase()}`);
        db.prepare("UPDATE demo_sessions SET status = 'CANCELLED' WHERE demo_id = ?").run(demo.demo_id);
        notify(db, demo.tutor_id, 'Demo cancelled', `${req.user.full_name} cancelled "${demo.title}" (${demo.scheduled_at}).`, 'schedule');
        res.json({ ok: true });
    });

    // ---------------------------------------------------------------- messages
    router.get('/conversations', (req, res) => {
        const rows = db.prepare(`
            SELECT m.tutor_id, u.full_name, t.university, t.department, t.is_verified,
                   m.body AS last_body, m.sent_at AS last_at, m.job_id,
                   (SELECT COUNT(*) FROM messages x WHERE x.guardian_id = m.guardian_id AND x.tutor_id = m.tutor_id
                       AND x.sender = 'TUTOR' AND x.is_read = 0) AS unread
              FROM messages m JOIN users u ON u.user_id = m.tutor_id JOIN tutors t ON t.tutor_id = m.tutor_id
             WHERE m.guardian_id = ?
               AND m.message_id = (SELECT MAX(x.message_id) FROM messages x WHERE x.guardian_id = m.guardian_id AND x.tutor_id = m.tutor_id)
             ORDER BY m.message_id DESC`).all(req.user.user_id);
        res.json(rows.map((r) => ({
            tutorId: r.tutor_id, name: r.full_name, inst: institution(r), verified: r.is_verified === 1,
            lastMessage: r.last_body, lastAt: r.last_at, jobCode: jobCode(r.job_id), unread: r.unread,
        })));
    });

    const toMessage = (m) => ({ id: m.message_id, sender: m.sender, body: m.body, jobCode: jobCode(m.job_id), sentAt: m.sent_at });

    router.get('/messages/:tutorId', (req, res) => {
        const tutorId = Number(req.params.tutorId);
        const rows = db.prepare('SELECT * FROM messages WHERE guardian_id = ? AND tutor_id = ? ORDER BY message_id').all(req.user.user_id, tutorId);
        // opening a conversation marks the tutor's messages as read
        db.prepare("UPDATE messages SET is_read = 1 WHERE guardian_id = ? AND tutor_id = ? AND sender = 'TUTOR'").run(req.user.user_id, tutorId);
        res.json(rows.map(toMessage));
    });

    router.post('/messages', (req, res) => {
        const b = req.body || {};
        const tutorId = Number(b.tutorId);
        if (!db.prepare('SELECT 1 FROM tutors WHERE tutor_id = ?').get(tutorId)) throw notFound('Tutor not found');
        const body = requireText(b.body, 'Message', 2000);
        const last = db.prepare('SELECT job_id FROM messages WHERE guardian_id = ? AND tutor_id = ? ORDER BY message_id DESC LIMIT 1')
            .get(req.user.user_id, tutorId);
        const r = db.prepare(`INSERT INTO messages (guardian_id, tutor_id, sender, body, job_id, is_read) VALUES (?, ?, 'GUARDIAN', ?, ?, 0)`)
            .run(req.user.user_id, tutorId, body, last ? last.job_id : null);
        res.status(201).json(toMessage(db.prepare('SELECT * FROM messages WHERE message_id = ?').get(r.lastInsertRowid)));
    });

    // ---------------------------------------------------------------- reviews
    router.get('/reviews', (req, res) => {
        const rows = db.prepare(`
            SELECT r.*, u.full_name, t.university, t.department,
                   (SELECT s.name FROM tutor_subjects ts JOIN subjects s ON s.subject_id = ts.subject_id
                     WHERE ts.tutor_id = r.tutor_id ORDER BY s.subject_id LIMIT 1) AS main_subject
              FROM reviews r JOIN users u ON u.user_id = r.tutor_id JOIN tutors t ON t.tutor_id = r.tutor_id
             WHERE r.guardian_id = ? ORDER BY r.created_at DESC`).all(req.user.user_id);
        res.json(rows.map((r) => ({
            id: r.review_id, tutorId: r.tutor_id, tutorName: r.full_name, institution: institution(r),
            subject: r.main_subject, rating: r.rating, comment: r.comment, createdAt: r.created_at,
        })));
    });

    router.post('/reviews', (req, res) => {
        const b = req.body || {};
        const tutorId = Number(b.tutorId);
        if (!db.prepare('SELECT 1 FROM tutors WHERE tutor_id = ?').get(tutorId)) throw notFound('Tutor not found');
        const rating = Number(b.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw badRequest('Rating must be 1-5');
        const comment = clean(b.comment).slice(0, 1000);
        const r = db.prepare('INSERT INTO reviews (guardian_id, tutor_id, rating, comment) VALUES (?, ?, ?, ?)')
            .run(req.user.user_id, tutorId, rating, comment || null);
        notify(db, tutorId, 'New review', `${req.user.full_name} rated you ${rating}/5.`, 'profile');
        res.status(201).json({ id: Number(r.lastInsertRowid) });
    });

    // ---------------------------------------------------------------- saved tutors (+ private notes)
    // The Saved tab also uses this list to compare 2-3 tutors side by side.
    const tutorExists = (id) => !!db.prepare('SELECT 1 FROM tutors WHERE tutor_id = ?').get(id);

    router.get('/saved', (req, res) => {
        const rows = db.prepare(`
            SELECT c.*, s.note, s.saved_at FROM saved_tutors s JOIN v_tutor_cards c ON c.tutor_id = s.tutor_id
             WHERE s.guardian_id = ? ORDER BY s.saved_at DESC`).all(req.user.user_id);
        res.json(rows.map((r) => ({ ...toTutor(r), note: r.note || '', savedAt: r.saved_at })));
    });

    router.post('/saved', (req, res) => {
        const tutorId = Number((req.body || {}).tutorId);
        if (!tutorExists(tutorId)) throw notFound('Tutor not found');
        const note = clean((req.body || {}).note).slice(0, 500);
        db.prepare('INSERT OR IGNORE INTO saved_tutors (guardian_id, tutor_id, note) VALUES (?, ?, ?)')
            .run(req.user.user_id, tutorId, note || null);
        res.status(201).json({ tutorId, saved: true });
    });

    router.patch('/saved/:tutorId', (req, res) => {
        const note = clean((req.body || {}).note);
        if (note.length > 500) throw badRequest('Note is too long (500 characters at most)');
        const r = db.prepare('UPDATE saved_tutors SET note = ? WHERE guardian_id = ? AND tutor_id = ?')
            .run(note || null, req.user.user_id, Number(req.params.tutorId));
        if (r.changes === 0) throw notFound('This tutor is not in your saved list');
        res.json({ tutorId: Number(req.params.tutorId), note });
    });

    router.delete('/saved/:tutorId', (req, res) => {
        db.prepare('DELETE FROM saved_tutors WHERE guardian_id = ? AND tutor_id = ?').run(req.user.user_id, Number(req.params.tutorId));
        res.status(204).end();
    });

    // ---------------------------------------------------------------- report a tutor
    router.post('/reports', (req, res) => {
        const tutorId = Number((req.body || {}).tutorId);
        if (!tutorExists(tutorId)) throw notFound('Tutor not found');
        res.status(201).json(createReport(db, req.user, tutorId, req.body));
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
};

module.exports.institution = institution;
