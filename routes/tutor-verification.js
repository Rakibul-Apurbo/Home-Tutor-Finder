// =====================================================================
//  ID Verification routes (Tutor Workspace)
//  Tables: verification_requests, verification_documents (+ tutors.is_verified)
//  The admin reviews requests in the Admin Control Panel (routes/admin.js).
// =====================================================================
const express = require('express');
const { transaction } = require('../db/database');
const { badRequest, conflict, clean, makeUploader, DOCUMENT_MIME, removeRequestFiles } = require('../lib/helpers');

const DOCUMENT_TYPES = ['National ID', 'Passport', 'Student ID', 'Birth Certificate'];
const documentUpload = makeUploader('verification', DOCUMENT_MIME, 'JPG, PNG, WEBP or PDF');

// Documents of a request as links that open through /files (owner or admin only)
function requestWithDocuments(db, r) {
    const docs = db.prepare('SELECT * FROM verification_documents WHERE request_id = ? ORDER BY document_id').all(r.request_id)
        .map((d) => ({ id: d.document_id, label: d.doc_label, fileName: d.original_name, url: d.stored_file ? `/files/verification/${d.stored_file}` : null }));
    return {
        ...r,
        verification_id: r.request_id,
        document_number: r.document_number || '',
        documents: docs,
        front_url: docs[0]?.url || null,
        back_url: docs[1]?.url || null,
    };
}

module.exports = function verificationRoutes(db, guardTutorParam) {
    const router = express.Router();
    guardTutorParam(router);

    function getVerification(tutorId) {
        const tutor = db.prepare('SELECT is_verified FROM tutors WHERE tutor_id = ?').get(tutorId);
        const requests = db.prepare('SELECT * FROM verification_requests WHERE tutor_id = ? ORDER BY submitted_at DESC, request_id DESC')
            .all(tutorId).map((r) => requestWithDocuments(db, r));
        return { isVerified: !!tutor.is_verified, hasPending: requests.some((r) => r.status === 'PENDING'), documentTypes: DOCUMENT_TYPES, requests };
    }

    router.get('/tutors/:tutorId/verifications', (req, res) => res.json(getVerification(req.tutorId)));

    // Submit documents for review (front required, back optional)
    router.post('/tutors/:tutorId/verifications',
        documentUpload.fields([{ name: 'front', maxCount: 1 }, { name: 'back', maxCount: 1 }]),
        (req, res) => {
            try {
                const front = req.files?.front?.[0];
                const back = req.files?.back?.[0];
                const documentType = clean(req.body.documentType);
                const documentNumber = clean(req.body.documentNumber).toUpperCase();

                if (!DOCUMENT_TYPES.includes(documentType)) throw badRequest('Choose a valid document type');
                if (!/^[A-Z0-9-]{5,30}$/.test(documentNumber)) throw badRequest('Document number must be 5-30 letters/digits');
                if (!front) throw badRequest('Upload a photo/scan of the front side of the document');
                if (db.prepare("SELECT 1 FROM verification_requests WHERE tutor_id = ? AND status = 'PENDING'").get(req.tutorId)) {
                    throw conflict('You already have a request under review. Please wait for the admin decision.');
                }
                if (db.prepare(`SELECT 1 FROM verification_requests WHERE tutor_id = ? AND document_type = ? AND document_number = ? AND status = 'APPROVED'`)
                    .get(req.tutorId, documentType, documentNumber)) {
                    throw conflict('This document is already verified');
                }

                transaction(db, () => {
                    const r = db.prepare('INSERT INTO verification_requests (tutor_id, document_type, document_number) VALUES (?, ?, ?)')
                        .run(req.tutorId, documentType, documentNumber);
                    const addDoc = db.prepare('INSERT INTO verification_documents (request_id, doc_label, original_name, stored_file) VALUES (?, ?, ?, ?)');
                    addDoc.run(r.lastInsertRowid, 'Front side', front.originalname, front.filename);
                    if (back) addDoc.run(r.lastInsertRowid, 'Back side', back.originalname, back.filename);
                });
                res.status(201).json(getVerification(req.tutorId));
            } catch (err) {
                removeRequestFiles(req);
                throw err;
            }
        });

    return router;
};

module.exports.requestWithDocuments = requestWithDocuments;
