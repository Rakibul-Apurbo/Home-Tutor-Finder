// =====================================================================
//  routes/public.js - data for the public "Search Tutors" home page
//  Mounted at /api/public (no login needed). Contact details are NOT shared.
// =====================================================================
const express = require('express');
const { institution } = require('./guardian');
const { liveAnnouncements } = require('../lib/community');

const MODE_LABEL = { 'Home Tutoring': 'In-Person', 'Online 1-on-1': 'Online', Both: 'Both' };

module.exports = function publicRoutes(db) {
    const router = express.Router();

    router.get('/tutors', (_req, res) => {
        const rows = db.prepare('SELECT * FROM v_tutor_cards ORDER BY is_verified DESC, rating DESC, full_name').all();
        res.json(rows.map((t) => ({
            id: t.tutor_id,
            name: t.full_name,
            university: institution(t),
            location: t.location,
            areas: t.preferred_areas || '',
            rating: t.rating === null ? 0 : Number(t.rating),
            reviewsCount: t.review_count,
            tuitionsDone: t.tuitions_done,
            experience: t.experience_years,
            subjects: t.subjects ? t.subjects.split('|') : [],
            classLevels: t.preferred_classes || '',
            mediums: t.mediums ? t.mediums.split(',').map((m) => m.trim()) : [],
            teachingMode: MODE_LABEL[t.teaching_mode] || 'Both',
            gender: t.gender,
            monthlySalary: t.expected_salary || (t.hourly_rate ? t.hourly_rate * 16 : 0),
            verified: t.is_verified === 1,
            bio: t.bio || '',
        })));
    });

    router.get('/stats', (_req, res) => {
        res.json(db.prepare(`
            SELECT (SELECT COUNT(*) FROM tutors) AS tutors,
                   (SELECT COUNT(*) FROM tutors WHERE is_verified = 1) AS verifiedTutors,
                   (SELECT COUNT(*) FROM guardians) AS guardians,
                   (SELECT COUNT(*) FROM tuition_jobs WHERE status = 'OPEN') AS openJobs`).get());
    });

    // Banner messages from the admin. ?audience=GUARDIAN / TUTOR adds the ones meant only for them.
    router.get('/announcements', (req, res) => {
        res.json(liveAnnouncements(db, String(req.query.audience || '').toUpperCase()));
    });

    return router;
};
