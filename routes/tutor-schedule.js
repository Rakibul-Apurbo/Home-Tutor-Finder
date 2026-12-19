// =====================================================================
//  Demo Classes & Schedule routes (Tutor Workspace)
//  Tables: demo_sessions, schedule_slots
//  Demo classes booked by guardians (Guardian Portal) show up here too.
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const {
    badRequest, notFound, conflict, clean, toInt, toMinutes, parseLocalDateTime, formatLocal, jobCode, parseJobId, notify,
} = require('../lib/helpers');
const { findTutorClash, overlaps, DAY_NAMES } = require('../lib/schedule');

const MODES = ['Home Tutoring', 'Online 1-on-1'];

module.exports = function scheduleRoutes(db, guardTutorParam) {
    const router = express.Router();
    guardTutorParam(router);

    // ---------------- Demo classes ----------------
    function listDemos(tutorId) {
        const now = Date.now();
        return db.prepare(`
            SELECT d.*, j.subject AS job_subject, j.class_level, g.full_name AS guardian_name, g.phone AS guardian_phone
              FROM demo_sessions d
              LEFT JOIN tuition_jobs j ON j.job_id = d.job_id
              JOIN users g ON g.user_id = d.guardian_id
             WHERE d.tutor_id = ?
             ORDER BY d.scheduled_at`).all(tutorId)
            .map((d) => ({
                ...d,
                job_id: jobCode(d.job_id),
                subject: d.job_subject || d.title,
                is_past: parseLocalDateTime(d.scheduled_at).getTime() < now,
            }));
    }

    router.get('/tutors/:tutorId/demo-classes', (req, res) => res.json(listDemos(req.tutorId)));

    // Schedule a demo class for a job I applied to
    router.post('/tutors/:tutorId/demo-classes', (req, res) => {
        const tutorId = req.tutorId;
        const jobId = parseJobId(req.body.jobId);
        const start = parseLocalDateTime(req.body.scheduledAt);
        const duration = toInt(req.body.durationMinutes || 60);
        const mode = clean(req.body.mode);
        const place = clean(req.body.locationOrLink);

        const application = db.prepare('SELECT * FROM job_applications WHERE job_id = ? AND tutor_id = ?').get(jobId, tutorId);
        if (!application) throw badRequest('You can only schedule a demo class for a job you have applied to');
        if (application.status === 'REJECTED') throw badRequest('Your application for this job was not selected');
        if (!start) throw badRequest('Choose a valid date and time');
        if (start.getTime() <= Date.now()) throw badRequest('The demo class must be scheduled in the future');
        if (!(duration >= 15 && duration <= 240)) throw badRequest('Duration must be between 15 and 240 minutes');
        if (!MODES.includes(mode)) throw badRequest('Choose Home Tutoring or Online 1-on-1');
        if (!place) throw badRequest(mode === 'Online 1-on-1' ? 'Meeting link is required' : 'Address is required');
        if (mode === 'Online 1-on-1' && !/^https?:\/\/\S+$/i.test(place)) throw badRequest('Meeting link must start with http:// or https://');
        if (db.prepare("SELECT 1 FROM demo_sessions WHERE job_id = ? AND tutor_id = ? AND status = 'SCHEDULED'").get(jobId, tutorId)) {
            throw conflict(`A demo class for ${jobCode(jobId)} is already scheduled`);
        }
        const clash = findTutorClash(db, tutorId, start, duration);
        if (clash) throw conflict(clash);

        const job = db.prepare('SELECT * FROM tuition_jobs WHERE job_id = ?').get(jobId);
        const scheduledAt = formatLocal(start);
        const r = transaction(db, () => {
            const result = db.prepare(`
                INSERT INTO demo_sessions (tutor_id, guardian_id, job_id, title, scheduled_at, duration_minutes, mode, location_or_link, notes, booked_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'TUTOR')`).run(
                tutorId, job.guardian_id, jobId, `${job.subject} Demo (${jobCode(jobId)})`, scheduledAt, duration, mode, place, clean(req.body.notes) || null);
            notify(db, job.guardian_id, 'Demo class scheduled', `${req.user.full_name} scheduled a demo for ${jobCode(jobId)} on ${scheduledAt}.`, 'demos');
            return result;
        });
        res.status(201).json(listDemos(tutorId).find((d) => d.demo_id === Number(r.lastInsertRowid)));
    });

    // Mark a demo class as COMPLETED or CANCELLED
    router.patch('/tutors/:tutorId/demo-classes/:demoId', (req, res) => {
        const demo = db.prepare('SELECT * FROM demo_sessions WHERE demo_id = ? AND tutor_id = ?').get(Number(req.params.demoId), req.tutorId);
        if (!demo) throw notFound('Demo class not found');
        if (demo.status !== 'SCHEDULED') throw conflict(`This demo class is already ${demo.status.toLowerCase()}`);
        const status = clean(req.body.status).toUpperCase();
        if (!['COMPLETED', 'CANCELLED'].includes(status)) throw badRequest('Status must be COMPLETED or CANCELLED');

        db.prepare('UPDATE demo_sessions SET status = ? WHERE demo_id = ?').run(status, demo.demo_id);
        if (status === 'CANCELLED') {
            notify(db, demo.guardian_id, 'Demo cancelled', `${req.user.full_name} cancelled "${demo.title}" (${demo.scheduled_at}).`, 'demos');
        }
        res.json(listDemos(req.tutorId).find((d) => d.demo_id === demo.demo_id));
    });

    // ---------------- Weekly schedule ----------------
    const listSlots = (tutorId) => db.prepare('SELECT * FROM schedule_slots WHERE tutor_id = ? ORDER BY day_of_week, start_time').all(tutorId);

    router.get('/tutors/:tutorId/schedule', (req, res) => res.json(listSlots(req.tutorId)));

    router.post('/tutors/:tutorId/schedule', (req, res) => {
        const day = Number(req.body.dayOfWeek);
        const startTime = clean(req.body.startTime);
        const endTime = clean(req.body.endTime);
        const title = clean(req.body.title);
        const startMin = toMinutes(startTime);
        const endMin = toMinutes(endTime);

        if (!Number.isInteger(day) || day < 0 || day > 6) throw badRequest('Choose a day of the week');
        if (Number.isNaN(startMin) || Number.isNaN(endMin)) throw badRequest('Times must be in HH:MM format');
        if (endMin <= startMin) throw badRequest('End time must be after start time');
        if (!title) throw badRequest('Title is required (e.g. "Class 9 Math - Student name")');

        const clash = listSlots(req.tutorId).find((s) => s.day_of_week === day && overlaps(startMin, endMin, toMinutes(s.start_time), toMinutes(s.end_time)));
        if (clash) throw conflict(`Overlaps with "${clash.title}" (${clash.start_time}-${clash.end_time}) on ${DAY_NAMES[day]}`);

        db.prepare('INSERT INTO schedule_slots (tutor_id, day_of_week, start_time, end_time, title, location) VALUES (?, ?, ?, ?, ?, ?)')
            .run(req.tutorId, day, startTime, endTime, title, clean(req.body.location) || null);
        res.status(201).json(listSlots(req.tutorId));
    });

    router.delete('/tutors/:tutorId/schedule/:slotId', (req, res) => {
        const r = db.prepare('DELETE FROM schedule_slots WHERE slot_id = ? AND tutor_id = ?').run(Number(req.params.slotId), req.tutorId);
        if (r.changes === 0) throw notFound('Schedule slot not found');
        res.json(listSlots(req.tutorId));
    });

    return router;
};
