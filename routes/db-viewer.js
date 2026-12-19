// =====================================================================
//  routes/db-viewer.js - READ-ONLY live database viewer (from Akib's module)
//  Page: /db-viewer    API: /api/db-viewer/*
//  Admin accounts only (server.js checks the role), and only from this
//  computer (localhost). Guardians and tutors can never open it.
//  Uses its own read-only connection, so it can never change the data.
// =====================================================================
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { DB_FILE } = require('../db/database');
const { ApiError } = require('../lib/helpers');

const MAX_ROWS = 500;
const SECRET_COLUMNS = new Set(['password_hash', 'token']);

function localOnly(req, _res, next) {
    const ip = req.socket.remoteAddress || '';
    if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) return next();
    next(new ApiError(403, 'The database viewer is only available on the server computer.'));
}

// Never show password hashes or session tokens in full
const maskRow = (row) => {
    const out = { ...row };
    for (const key of Object.keys(out)) {
        if (SECRET_COLUMNS.has(key) && out[key]) out[key] = `${String(out[key]).slice(0, 10)}…`;
    }
    return out;
};
const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;

module.exports = function dbViewerRoutes() {
    const router = express.Router();
    router.use(localOnly);
    const db = new DatabaseSync(DB_FILE, { readOnly: true });

    function listObjects() {
        return db.prepare(`SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, rowid`).all();
    }

    function describe({ name, type }) {
        const q = quoteIdent(name);
        const columns = db.prepare(`PRAGMA table_info(${q})`).all().map((c) => ({
            name: c.name, type: c.type, notNull: c.notnull === 1, pk: c.pk, default: c.dflt_value,
        }));
        const foreignKeys = type === 'table'
            ? db.prepare(`PRAGMA foreign_key_list(${q})`).all().map((f) => ({ from: f.from, table: f.table, to: f.to, onDelete: f.on_delete }))
            : [];
        const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${q}`).get();
        const rows = db.prepare(`SELECT * FROM ${q} LIMIT ${MAX_ROWS}`).all().map(maskRow);
        return { name, type, rowCount: n, columns, foreignKeys, rows };
    }

    router.get('/info', (_req, res) => {
        const stat = fs.statSync(DB_FILE);
        res.json({
            file: path.relative(path.join(__dirname, '..'), DB_FILE),
            sizeKb: Math.round(stat.size / 1024),
            lastModified: stat.mtime,
            sqliteVersion: db.prepare('SELECT sqlite_version() AS v').get().v,
            adminUrl: '/admin',
        });
    });

    router.get('/tables', (_req, res) => res.json(listObjects().map(describe)));

    // Run one SELECT query typed in the viewer
    router.post('/query', (req, res) => {
        const sql = String(req.body?.sql || '').trim().replace(/;\s*$/, '');
        if (!/^(select|with)\b/i.test(sql)) return res.status(400).json({ error: 'Only SELECT queries are allowed in the viewer.' });
        if (sql.includes(';')) return res.status(400).json({ error: 'Please run one query at a time.' });
        try {
            const started = process.hrtime.bigint();
            const rows = db.prepare(sql).all().slice(0, MAX_ROWS).map(maskRow);
            const ms = Number(process.hrtime.bigint() - started) / 1e6;
            res.json({ columns: rows.length ? Object.keys(rows[0]) : [], rows, ms: Math.round(ms * 100) / 100 });
        } catch (err) {
            res.status(400).json({ error: err.message });
        }
    });

    return { router, localOnly };
};
