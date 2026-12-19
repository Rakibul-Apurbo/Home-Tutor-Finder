// =====================================================================
//  routes/auth.js - Login / Sign-up / OTP  (module by Zonayet)
//  Tables: users, guardians, tutors, tutor_subjects, verification_*, otp_codes, sessions
//  Mounted at /api/auth
// =====================================================================
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { transaction } = require('../db/database');
const {
    ApiError, badRequest, clean, hashPassword, checkPassword, normalizePhone, isValidPhone, isValidEmail,
    makeUploader, DOCUMENT_MIME, removeRequestFiles,
} = require('../lib/helpers');

// Demo mode: there is no real SMS gateway, so the OTP is printed in the server
// console and sent back to the page. Start with HTF_DEMO_MODE=false to hide it.
const DEMO_MODE = process.env.HTF_DEMO_MODE !== 'false';
const OTP_TTL_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_DAYS = 7;

// Where each role goes after logging in
const HOME_PAGE = { guardian: '/guardian', tutor: '/tutor', admin: '/admin' };

const signupUpload = makeUploader('verification', DOCUMENT_MIME, 'JPG, PNG, WEBP or PDF');

module.exports = function authRoutes(db, auth) {
    const router = express.Router();

    const maskPhone = (phone) => `+880 ${phone.slice(1, 3)}XXXXXX${phone.slice(-2)}`;

    // Documents uploaded by a tutor (newest request first), in the shape the login page shows
    function tutorDocuments(tutorId) {
        return db.prepare(`
            SELECT d.document_id AS id, d.doc_label AS type, d.original_name AS fileName, LOWER(r.status) AS status,
                   r.submitted_at AS uploadedAt
              FROM verification_documents d JOIN verification_requests r ON r.request_id = d.request_id
             WHERE r.tutor_id = ? ORDER BY r.request_id DESC, d.document_id`).all(tutorId);
    }

    function publicUser(user) {
        const tutor = user.role === 'tutor'
            ? db.prepare(`SELECT t.university, t.department, t.is_verified,
                                 (SELECT GROUP_CONCAT(s.name, ', ') FROM tutor_subjects ts JOIN subjects s ON s.subject_id = ts.subject_id
                                   WHERE ts.tutor_id = t.tutor_id) AS subjects
                            FROM tutors t WHERE t.tutor_id = ?`).get(user.user_id)
            : null;
        return {
            id: user.user_id,
            role: user.role,
            home: HOME_PAGE[user.role],
            fullName: user.full_name,
            email: user.email,
            phone: user.phone,
            location: user.location,
            isPhoneVerified: !!user.is_phone_verified,
            createdAt: user.created_at,
            lastLoginAt: user.last_login_at,
            tutorProfile: tutor && {
                university: tutor.university,
                department: tutor.department,
                subjects: tutor.subjects,
                isVerified: !!tutor.is_verified,
            },
            documents: user.role === 'tutor' ? tutorDocuments(user.user_id) : [],
        };
    }

    // Creates a fresh OTP (older unused codes for this user are cancelled)
    function issueOtp(userId, purpose) {
        const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
        db.prepare('UPDATE otp_codes SET is_used = 1 WHERE user_id = ? AND is_used = 0').run(userId);
        db.prepare(`INSERT INTO otp_codes (user_id, code, purpose, expires_at) VALUES (?, ?, ?, datetime('now', ?))`)
            .run(userId, code, purpose, `+${OTP_TTL_MINUTES} minutes`);
        console.log(`[OTP] user #${userId} (${purpose}) -> ${code}   (valid ${OTP_TTL_MINUTES} min)`);
        return code;
    }

    function otpResponse(user, purpose, code) {
        return {
            userId: user.user_id,
            role: user.role,
            fullName: user.full_name,
            phoneMasked: maskPhone(user.phone),
            purpose,
            documents: user.role === 'tutor' ? tutorDocuments(user.user_id) : [],
            ...(DEMO_MODE ? { devOtp: code } : {}),
        };
    }

    // Saves subjects typed as "Physics, Higher Math" into subjects + tutor_subjects
    function saveTutorSubjects(tutorId, list) {
        const findOrCreate = (name) => {
            db.prepare('INSERT OR IGNORE INTO subjects (name) VALUES (?)').run(name);
            return db.prepare('SELECT subject_id FROM subjects WHERE name = ?').get(name).subject_id;
        };
        db.prepare('DELETE FROM tutor_subjects WHERE tutor_id = ?').run(tutorId);
        const link = db.prepare('INSERT OR IGNORE INTO tutor_subjects (tutor_id, subject_id) VALUES (?, ?)');
        for (const name of list) link.run(tutorId, findOrCreate(name));
    }

    // ---------------------------------------------------------------- sign up
    router.post('/register',
        signupUpload.fields([{ name: 'nid', maxCount: 1 }, { name: 'idcard', maxCount: 1 }]),
        (req, res) => {
            try {
                // The sign-up page calls the guardian role "student" (Student / Parent)
                const role = { student: 'guardian', guardian: 'guardian', tutor: 'tutor' }[clean(req.body.role)];
                const fullName = clean(req.body.fullName);
                const email = clean(req.body.email).toLowerCase();
                const phone = normalizePhone(req.body.phone);
                const password = typeof req.body.password === 'string' ? req.body.password : '';
                const location = clean(req.body.location);

                if (!role) throw badRequest('Please choose Student or Tutor.');
                if (fullName.length < 2) throw badRequest('Please enter your full name.');
                if (!isValidEmail(email)) throw badRequest('Please enter a valid email address.');
                if (!isValidPhone(phone)) throw badRequest('Phone must be a valid Bangladeshi number, e.g. 017XXXXXXXX.');
                if (password.length < 8) throw badRequest('Password must be at least 8 characters.');
                if (!location) throw badRequest('Please enter your City / Area.');

                const taken = db.prepare('SELECT email, phone FROM users WHERE email = ? OR phone = ?').get(email, phone);
                if (taken) {
                    throw new ApiError(409, taken.email.toLowerCase() === email
                        ? 'An account with this email already exists.'
                        : 'An account with this phone number already exists.');
                }

                const subjects = [...new Set(clean(req.body.subjects).split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 15);
                const [nid] = req.files?.nid || [];
                const [idcard] = req.files?.idcard || [];

                const user = transaction(db, () => {
                    const { lastInsertRowid } = db.prepare(
                        `INSERT INTO users (role, full_name, email, phone, password_hash, location) VALUES (?, ?, ?, ?, ?, ?)`
                    ).run(role, fullName, email, phone, hashPassword(password), location);
                    const userId = Number(lastInsertRowid);

                    if (role === 'guardian') {
                        db.prepare('INSERT INTO guardians (guardian_id) VALUES (?)').run(userId);
                    } else {
                        db.prepare('INSERT INTO tutors (tutor_id, university, department) VALUES (?, ?, ?)')
                            .run(userId, clean(req.body.university) || null, clean(req.body.department) || null);
                        saveTutorSubjects(userId, subjects);

                        // Documents uploaded at sign-up become a verification request for the admin
                        if (nid || idcard) {
                            const r = db.prepare(`INSERT INTO verification_requests (tutor_id, document_type) VALUES (?, 'National ID')`).run(userId);
                            const addDoc = db.prepare(
                                'INSERT INTO verification_documents (request_id, doc_label, original_name, stored_file) VALUES (?, ?, ?, ?)');
                            if (nid) addDoc.run(r.lastInsertRowid, 'National ID (NID)', nid.originalname, path.basename(nid.path));
                            if (idcard) addDoc.run(r.lastInsertRowid, 'University ID / Certificate', idcard.originalname, path.basename(idcard.path));
                        }
                    }
                    return db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
                });

                if (role === 'guardian') removeRequestFiles(req);      // guardians don't upload documents
                const code = issueOtp(user.user_id, 'register');
                res.status(201).json({ message: 'Registration successful.', ...otpResponse(user, 'register', code) });
            } catch (err) {
                removeRequestFiles(req);
                throw err;
            }
        });

    // ---------------------------------------------------------------- log in (email OR phone + password, then OTP)
    router.post('/login', (req, res) => {
        const identifier = clean(req.body.identifier);
        const password = typeof req.body.password === 'string' ? req.body.password : '';
        if (!identifier || !password) throw badRequest('Enter your email/phone and password.');

        const user = db.prepare('SELECT * FROM users WHERE email = ? OR phone = ?')
            .get(identifier.toLowerCase(), normalizePhone(identifier));
        if (!user || !checkPassword(password, user.password_hash)) {
            throw new ApiError(401, 'Incorrect email/phone or password.');
        }
        const code = issueOtp(user.user_id, 'login');
        res.json({ message: 'Password correct. OTP sent.', ...otpResponse(user, 'login', code) });
    });

    router.post('/resend-otp', (req, res) => {
        const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(Number(req.body.userId));
        if (!user) throw new ApiError(404, 'Account not found.');
        const last = db.prepare('SELECT purpose FROM otp_codes WHERE user_id = ? ORDER BY otp_id DESC LIMIT 1').get(user.user_id);
        const purpose = last?.purpose || 'login';
        const code = issueOtp(user.user_id, purpose);
        res.json({ message: 'New OTP sent.', ...otpResponse(user, purpose, code) });
    });

    // Confirm the 4-digit OTP -> phone verified + session token issued
    router.post('/verify-otp', (req, res) => {
        const userId = Number(req.body.userId);
        const code = clean(req.body.code);
        if (!/^\d{4}$/.test(code)) throw badRequest('Please enter the complete 4-digit code.');

        const otp = db.prepare(
            `SELECT * FROM otp_codes WHERE user_id = ? AND is_used = 0 AND expires_at > datetime('now')
              ORDER BY otp_id DESC LIMIT 1`).get(userId);
        if (!otp) throw badRequest('Code expired. Please tap "Resend OTP".');

        if (otp.code !== code) {
            const attempts = otp.attempts + 1;
            db.prepare('UPDATE otp_codes SET attempts = ?, is_used = ? WHERE otp_id = ?')
                .run(attempts, attempts >= OTP_MAX_ATTEMPTS ? 1 : 0, otp.otp_id);
            throw badRequest(attempts >= OTP_MAX_ATTEMPTS
                ? 'Too many wrong attempts. Please request a new code.'
                : `Wrong code. ${OTP_MAX_ATTEMPTS - attempts} attempt(s) left.`);
        }

        const token = crypto.randomBytes(32).toString('hex');
        const user = transaction(db, () => {
            db.prepare('UPDATE otp_codes SET is_used = 1 WHERE otp_id = ?').run(otp.otp_id);
            db.prepare(`UPDATE users SET is_phone_verified = 1, last_login_at = datetime('now') WHERE user_id = ?`).run(userId);
            db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
                .run(token, userId, `+${SESSION_TTL_DAYS} days`);
            db.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`).run();   // tidy up old sessions
            return db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
        });
        auth.setSessionCookie(res, token, !!req.body.remember);
        res.json({ message: 'OTP verified.', token, user: publicUser(user) });
    });

    router.get('/me', auth.requireAuth, (req, res) => {
        res.json({ user: publicUser(req.user) });
    });

    router.post('/logout', auth.requireAuth, (req, res) => {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
        auth.clearSessionCookie(res);
        res.json({ message: 'Logged out.' });
    });

    return router;
};

module.exports.HOME_PAGE = HOME_PAGE;
