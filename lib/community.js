// =====================================================================
//  lib/community.js - "Report a user" and announcements (added after the merge)
//  Used by routes/guardian.js, routes/tutor.js, routes/admin.js and routes/public.js
// =====================================================================
const { badRequest, conflict, clean, notify } = require('./helpers');

const REPORT_REASONS = ['Fake profile', 'Rude or unsafe behaviour', 'Spam or scam', 'Payment problem', 'Did not show up', 'Other'];

// Saves a report from the logged-in user about another user and tells every admin.
// The caller checks that the reported user exists and may be reported by this user.
function createReport(db, reporter, reportedId, body = {}) {
    const reason = clean(body.reason);
    if (!REPORT_REASONS.includes(reason)) throw badRequest('Please choose a reason for the report');
    const details = clean(body.details).slice(0, 1000);
    if (reason === 'Other' && !details) throw badRequest('Please describe the problem');
    if (db.prepare("SELECT 1 FROM user_reports WHERE reporter_id = ? AND reported_id = ? AND status = 'OPEN'").get(reporter.user_id, reportedId)) {
        throw conflict('You already reported this person. An admin will look at it soon.');
    }
    const r = db.prepare('INSERT INTO user_reports (reporter_id, reported_id, reason, details) VALUES (?, ?, ?, ?)')
        .run(reporter.user_id, reportedId, reason, details || null);
    for (const admin of db.prepare("SELECT user_id FROM users WHERE role = 'admin'").all()) {
        notify(db, admin.user_id, 'New user report', `${reporter.full_name} reported a user: ${reason}.`, 'reports');
    }
    return { id: Number(r.lastInsertRowid), reason, status: 'OPEN' };
}

// Announcements that are switched on and not past their end time, for one audience
function liveAnnouncements(db, audience) {
    const audiences = ['ALL'];
    if (audience === 'GUARDIAN' || audience === 'TUTOR') audiences.push(audience);
    if (audience === 'EVERYONE') audiences.push('GUARDIAN', 'TUTOR');   // admin page: preview every banner
    return db.prepare(`
        SELECT * FROM announcements
         WHERE is_active = 1 AND (ends_at IS NULL OR ends_at > datetime('now'))
           AND audience IN (${audiences.map(() => '?').join(', ')})
         ORDER BY announcement_id DESC`).all(...audiences).map(toAnnouncement);
}

const toAnnouncement = (a) => ({
    id: a.announcement_id, message: a.message, level: a.level, audience: a.audience,
    active: a.is_active === 1, endsAt: a.ends_at, createdAt: a.created_at,
});

module.exports = { REPORT_REASONS, createReport, liveAnnouncements, toAnnouncement };
