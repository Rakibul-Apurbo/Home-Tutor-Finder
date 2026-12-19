// =====================================================================
//  lib/schedule.js - clash checks for a tutor's time
//  Used when a tutor schedules a demo AND when a guardian books one,
//  so a tutor can never be double-booked.
// =====================================================================
const { toMinutes, parseLocalDateTime } = require('./helpers');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

// Returns a message describing the clash, or null when the time is free.
function findTutorClash(db, tutorId, start, durationMinutes) {
    const newStart = start.getTime();
    const newEnd = newStart + durationMinutes * 60000;

    // 1. other scheduled demo classes
    const demos = db.prepare(
        "SELECT demo_id, title, scheduled_at, duration_minutes FROM demo_sessions WHERE tutor_id = ? AND status = 'SCHEDULED'"
    ).all(tutorId);
    for (const d of demos) {
        const s = parseLocalDateTime(d.scheduled_at);
        if (s && overlaps(newStart, newEnd, s.getTime(), s.getTime() + d.duration_minutes * 60000)) {
            return `Time clashes with the demo class "${d.title}" at ${d.scheduled_at}`;
        }
    }

    // 2. the weekly tuition timetable
    const startMin = start.getHours() * 60 + start.getMinutes();
    const slots = db.prepare('SELECT * FROM schedule_slots WHERE tutor_id = ? AND day_of_week = ?').all(tutorId, start.getDay());
    for (const s of slots) {
        if (overlaps(startMin, startMin + durationMinutes, toMinutes(s.start_time), toMinutes(s.end_time))) {
            return `Time clashes with the weekly class "${s.title}" (${DAY_NAMES[s.day_of_week]} ${s.start_time}-${s.end_time})`;
        }
    }
    return null;
}

module.exports = { findTutorClash, overlaps, DAY_NAMES };
