// =====================================================================
//  lib/helpers.js - small helpers shared by every route file
// =====================================================================
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { UPLOADS_DIR, hashPassword } = require('../db/database');

// An error with an HTTP status; the error handler turns it into { error: message }.
class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
const badRequest = (msg) => new ApiError(400, msg);
const notFound = (msg) => new ApiError(404, msg);
const conflict = (msg) => new ApiError(409, msg);

const clean = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const toInt = (v) => {
    const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : NaN;
};
function requireText(value, label, max = 200) {
    const text = clean(value);
    if (!text) throw badRequest(`${label} is required`);
    if (text.length > max) throw badRequest(`${label} is too long`);
    return text;
}

// ---------- passwords & phone numbers ----------
function checkPassword(password, stored) {
    const [salt, hash] = String(stored).split(':');
    if (!salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}
// Accepts 017XXXXXXXX, +88017XXXXXXXX, 88017..., with spaces/dashes.
function normalizePhone(raw) {
    let phone = String(raw || '').replace(/[\s-]/g, '');
    if (phone.startsWith('+88')) phone = phone.slice(3);
    else if (phone.startsWith('88') && phone.length === 13) phone = phone.slice(2);
    return phone;
}
const isValidPhone = (phone) => /^01[3-9]\d{8}$/.test(phone);
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

// ---------- jobs ----------
const jobCode = (id) => (id == null ? null : `JOB-${id}`);
// Accepts 901, "901" or "JOB-901"
const parseJobId = (value) => toInt(String(value ?? '').replace(/^JOB-/i, ''));
const taka = (n) => `৳ ${Number(n || 0).toLocaleString('en-US')}`;
// Teaching mode text from any form -> value stored in the database
function normalizeMode(value) {
    const v = clean(value).toLowerCase();
    if (!v) return null;
    return v.includes('online') ? 'Online 1-on-1' : 'Home Tutoring';
}

// ---------- time ----------
// 'HH:MM' -> minutes since midnight (NaN if invalid)
function toMinutes(hhmm) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}
// 'YYYY-MM-DDTHH:MM' or 'YYYY-MM-DD HH:MM' -> local Date (null if invalid)
function parseLocalDateTime(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(value ?? ''));
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}
const pad = (n) => String(n).padStart(2, '0');
const formatLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localToday = () => formatLocal(new Date()).slice(0, 10);
// '5:30 PM' -> '17:30'
function to24h(slot) {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(clean(slot));
    if (!m) return /^\d{2}:\d{2}$/.test(clean(slot)) ? clean(slot) : null;
    let h = Number(m[1]) % 12;
    if (m[3].toUpperCase() === 'PM') h += 12;
    return `${pad(h)}:${m[2]}`;
}
// '17:30' -> '5:30 PM'
function to12h(hhmm) {
    const [h, m] = String(hhmm).split(':').map(Number);
    return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---------- uploads ----------
function makeUploader(folder, allowedMimeTypes, label, maxFiles = 2) {
    return multer({
        storage: multer.diskStorage({
            destination: path.join(UPLOADS_DIR, folder),
            filename: (_req, file, cb) => {
                const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
                cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
            },
        }),
        limits: { fileSize: 5 * 1024 * 1024, files: maxFiles },
        fileFilter: (_req, file, cb) => {
            if (allowedMimeTypes.includes(file.mimetype)) return cb(null, true);
            cb(badRequest(`Only ${label} files are allowed`));
        },
    });
}
const DOCUMENT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const RESUME_MIME = ['application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

function removeUpload(folder, fileName) {
    if (!fileName) return;
    fs.rm(path.join(UPLOADS_DIR, folder, path.basename(fileName)), { force: true }, () => {});
}
// Deletes every file multer saved for this request (used when the request is rejected)
function removeRequestFiles(req) {
    const files = req.file ? [req.file] : Object.values(req.files || {}).flat();
    for (const f of files) fs.rm(f.path, { force: true }, () => {});
}

// Adds a bell-icon notification for a user
function notify(db, userId, title, body, linkTab = null) {
    db.prepare('INSERT INTO notifications (user_id, title, body, link_tab) VALUES (?, ?, ?, ?)').run(userId, title, body, linkTab);
}

// A tutor has the verified badge while at least one verification request is APPROVED
function refreshVerifiedFlag(db, tutorId) {
    db.prepare(`UPDATE tutors SET is_verified = EXISTS (
                    SELECT 1 FROM verification_requests WHERE tutor_id = ? AND status = 'APPROVED')
                WHERE tutor_id = ?`).run(tutorId, tutorId);
}

module.exports = {
    ApiError, badRequest, notFound, conflict, clean, toInt, requireText,
    hashPassword, checkPassword, normalizePhone, isValidPhone, isValidEmail,
    jobCode, parseJobId, taka, normalizeMode,
    toMinutes, parseLocalDateTime, formatLocal, localToday, to24h, to12h,
    makeUploader, DOCUMENT_MIME, RESUME_MIME, removeUpload, removeRequestFiles,
    notify, refreshVerifiedFlag,
};
