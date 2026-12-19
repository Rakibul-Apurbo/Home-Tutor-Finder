// =====================================================================
//  Profile & Resume routes (Tutor Workspace)
//  Tables: users, tutors, subjects, tutor_subjects, tutor_education
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const {
    badRequest, notFound, conflict, clean, toInt, normalizePhone, isValidPhone, isValidEmail,
    makeUploader, RESUME_MIME, removeUpload,
} = require('../lib/helpers');

const GENDERS = ['Male', 'Female', 'Other'];
const TEACHING_MODES = ['Home Tutoring', 'Online 1-on-1', 'Both'];
const resumeUpload = makeUploader('resumes', RESUME_MIME, 'PDF or Word (.doc/.docx)', 1);

module.exports = function profileRoutes(db, guardTutorParam) {
    const router = express.Router();
    guardTutorParam(router);

    const getTutor = (id) => db.prepare(`
        SELECT t.*, u.full_name, u.email, u.phone, u.location AS city, u.created_at
          FROM tutors t JOIN users u ON u.user_id = t.tutor_id WHERE t.tutor_id = ?`).get(id);

    // Full profile: tutor + subjects + education + how complete the profile is
    function getProfile(tutorId) {
        const tutor = getTutor(tutorId);
        const subjects = db.prepare(`
            SELECT s.name FROM tutor_subjects ts JOIN subjects s ON s.subject_id = ts.subject_id
             WHERE ts.tutor_id = ? ORDER BY s.name`).all(tutorId).map((r) => r.name);
        const education = db.prepare(
            'SELECT * FROM tutor_education WHERE tutor_id = ? ORDER BY passing_year IS NULL DESC, passing_year DESC, education_id DESC'
        ).all(tutorId);
        const stats = db.prepare(`SELECT ROUND(AVG(rating), 1) AS rating, COUNT(*) AS reviews FROM reviews WHERE tutor_id = ?`).get(tutorId);

        const checklist = {
            'Phone number': !!tutor.phone,
            'Gender': !!tutor.gender,
            'About me': !!tutor.bio,
            'Subjects': subjects.length > 0,
            'Preferred classes': !!tutor.preferred_classes,
            'Preferred areas': !!tutor.preferred_areas,
            'Expected salary': !!tutor.expected_salary,
            'Education': education.length > 0,
            'Resume / CV': !!tutor.resume_file,
            'ID verified': !!tutor.is_verified,
        };
        const done = Object.values(checklist).filter(Boolean).length;
        return {
            ...tutor,
            resume_url: tutor.resume_file ? `/files/resumes/${tutor.resume_file}` : null,
            subjects,
            education,
            rating: stats.rating,
            review_count: stats.reviews,
            completeness: Math.round((done / Object.keys(checklist).length) * 100),
            missing: Object.keys(checklist).filter((k) => !checklist[k]),
        };
    }

    router.get('/tutors/:tutorId/profile', (req, res) => res.json(getProfile(req.tutorId)));

    // Update personal details + tuition preferences, and replace the subject list
    router.put('/tutors/:tutorId/profile', (req, res) => {
        const id = req.tutorId;
        const b = req.body;
        const fullName = clean(b.fullName);
        const email = clean(b.email).toLowerCase();
        const phone = normalizePhone(b.phone);
        const city = clean(b.city);
        const gender = clean(b.gender) || null;
        const teachingMode = clean(b.teachingMode) || 'Both';
        const expectedSalary = clean(b.expectedSalary) === '' ? null : toInt(b.expectedSalary);
        const experienceYears = clean(b.experienceYears) === '' ? 0 : toInt(b.experienceYears);
        const subjects = [...new Set((Array.isArray(b.subjects) ? b.subjects : []).map(clean).filter(Boolean))];

        if (fullName.length < 2) throw badRequest('Full name is required');
        if (!isValidEmail(email)) throw badRequest('Enter a valid email address');
        if (!isValidPhone(phone)) throw badRequest('Enter a valid Bangladeshi mobile number (e.g. 017XXXXXXXX)');
        if (!city) throw badRequest('City / area is required');
        if (gender && !GENDERS.includes(gender)) throw badRequest('Invalid gender');
        if (!TEACHING_MODES.includes(teachingMode)) throw badRequest('Invalid teaching mode');
        if (expectedSalary !== null && !(expectedSalary > 0)) throw badRequest('Expected salary must be a positive number');
        if (!(experienceYears >= 0 && experienceYears <= 60)) throw badRequest('Experience must be between 0 and 60 years');
        if (subjects.length > 15) throw badRequest('You can list at most 15 subjects');
        if (subjects.some((s) => s.length > 40)) throw badRequest('Subject names must be 40 characters or less');

        if (db.prepare('SELECT 1 FROM users WHERE email = ? AND user_id <> ?').get(email, id)) throw conflict('This email is already used by another account');
        if (db.prepare('SELECT 1 FROM users WHERE phone = ? AND user_id <> ?').get(phone, id)) throw conflict('This phone number is already used by another account');

        transaction(db, () => {
            db.prepare('UPDATE users SET full_name = ?, email = ?, phone = ?, location = ? WHERE user_id = ?').run(fullName, email, phone, city, id);
            db.prepare(`
                UPDATE tutors SET gender = ?, university = ?, department = ?, bio = ?, preferred_classes = ?, preferred_areas = ?,
                       teaching_mode = ?, expected_salary = ?, experience_years = ?, updated_at = datetime('now')
                 WHERE tutor_id = ?`).run(
                gender, clean(b.university) || null, clean(b.department) || null, clean(b.bio) || null,
                clean(b.preferredClasses) || null, clean(b.preferredAreas) || null, teachingMode, expectedSalary, experienceYears, id);
            db.prepare('DELETE FROM tutor_subjects WHERE tutor_id = ?').run(id);
            for (const name of subjects) {
                db.prepare('INSERT OR IGNORE INTO subjects (name) VALUES (?)').run(name);
                const { subject_id } = db.prepare('SELECT subject_id FROM subjects WHERE name = ?').get(name);
                db.prepare('INSERT OR IGNORE INTO tutor_subjects (tutor_id, subject_id) VALUES (?, ?)').run(id, subject_id);
            }
        });
        res.json(getProfile(id));
    });

    // ----- Education -----
    router.post('/tutors/:tutorId/education', (req, res) => {
        const degree = clean(req.body.degree);
        const institution = clean(req.body.institution);
        const year = clean(req.body.passingYear) === '' ? null : toInt(req.body.passingYear);
        if (!degree) throw badRequest('Degree / exam name is required');
        if (!institution) throw badRequest('Institution is required');
        if (year !== null && !(year >= 1950 && year <= 2100)) throw badRequest('Passing year must be between 1950 and 2100');

        db.prepare(`INSERT INTO tutor_education (tutor_id, degree, institution, major, result, passing_year) VALUES (?, ?, ?, ?, ?, ?)`)
            .run(req.tutorId, degree, institution, clean(req.body.major) || null, clean(req.body.result) || null, year);
        res.status(201).json(getProfile(req.tutorId));
    });

    router.delete('/tutors/:tutorId/education/:educationId', (req, res) => {
        const r = db.prepare('DELETE FROM tutor_education WHERE education_id = ? AND tutor_id = ?').run(Number(req.params.educationId), req.tutorId);
        if (r.changes === 0) throw notFound('Education entry not found');
        res.json(getProfile(req.tutorId));
    });

    // ----- Resume / CV upload -----
    router.post('/tutors/:tutorId/resume', resumeUpload.single('resume'), (req, res) => {
        if (!req.file) throw badRequest('Choose a file to upload');
        const old = getTutor(req.tutorId).resume_file;
        db.prepare(`UPDATE tutors SET resume_file = ?, resume_original = ?, resume_uploaded_at = datetime('now'), updated_at = datetime('now')
                    WHERE tutor_id = ?`).run(req.file.filename, req.file.originalname, req.tutorId);
        removeUpload('resumes', old);
        res.status(201).json(getProfile(req.tutorId));
    });

    router.delete('/tutors/:tutorId/resume', (req, res) => {
        const old = getTutor(req.tutorId).resume_file;
        db.prepare(`UPDATE tutors SET resume_file = NULL, resume_original = NULL, resume_uploaded_at = NULL, updated_at = datetime('now')
                    WHERE tutor_id = ?`).run(req.tutorId);
        removeUpload('resumes', old);
        res.json(getProfile(req.tutorId));
    });

    return router;
};
