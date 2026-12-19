// =====================================================================
//  db/database.js - opens the shared HTF database (SQLite, file db/htf.db)
//
//  Uses Node's built-in SQLite driver (node:sqlite), so there is no
//  database server to install. On first start (or after `npm run db:reset`)
//  the tables are created from schema.sql and filled from seed.sql.
// =====================================================================
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const DB_FILE = process.env.HTF_DB_PATH || path.join(__dirname, 'htf.db');
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');
const SEED_FILE = path.join(__dirname, 'seed.sql');
const UPLOADS_DIR = process.env.HTF_UPLOADS_DIR || path.join(ROOT, 'uploads');
const DEMO_PASSWORD = 'password123';

// Bump when schema.sql changes. A v1 database is upgraded in place (the "@v2"
// block of schema.sql is added); any other older version is rebuilt from scratch.
const SCHEMA_VERSION = 2;

// The part of a file added in v2: from the line with the "@v2" marker to the end
function v2Block(file) {
    const text = fs.readFileSync(file, 'utf8');
    const at = text.indexOf('@v2');
    if (at < 0) throw new Error(`No @v2 marker in ${file}`);
    return text.slice(text.lastIndexOf('\n', at) + 1);
}

// v1 -> v2: add the new tables (keeps all data) and their sample rows
function upgradeToV2() {
    const db = new DatabaseSync(DB_FILE);
    db.exec('PRAGMA foreign_keys = ON;');
    transaction(db, () => {
        db.exec(v2Block(SCHEMA_FILE));
        db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    });
    try {
        transaction(db, () => db.exec(v2Block(SEED_FILE)));
    } catch {
        console.log('[db] Sample saved tutors / reports were skipped (some sample users were removed).');
    }
    db.close();
    console.log('[db] Upgraded database to v2 (saved tutors, reports, announcements). Existing data kept.');
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

function ensureUploadDirs() {
    for (const sub of ['resumes', 'verification']) fs.mkdirSync(path.join(UPLOADS_DIR, sub), { recursive: true });
}

function createDatabase() {
    for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true });
    fs.rmSync(UPLOADS_DIR, { recursive: true, force: true });
    ensureUploadDirs();

    const db = new DatabaseSync(DB_FILE);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
    const seed = fs.readFileSync(SEED_FILE, 'utf8').replaceAll('{{PASSWORD_HASH}}', hashPassword(DEMO_PASSWORD));
    db.exec(seed);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    db.close();
    console.log(`[db] Created database with sample data: ${DB_FILE}`);
}

function openDatabase() {
    let rebuild = !fs.existsSync(DB_FILE);
    if (!rebuild) {
        const probe = new DatabaseSync(DB_FILE);
        const { user_version: version } = probe.prepare('PRAGMA user_version').get();
        probe.close();
        if (version === 1) {
            upgradeToV2();
        } else if (version !== SCHEMA_VERSION) {
            console.log(`[db] Database schema is v${version}, expected v${SCHEMA_VERSION}. Rebuilding with sample data...`);
            rebuild = true;
        }
    }
    if (rebuild) createDatabase();
    ensureUploadDirs();

    const db = new DatabaseSync(DB_FILE);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA journal_mode = WAL;');
    return db;
}

// Runs fn inside a transaction: all statements succeed or none do.
function transaction(db, fn) {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }
}

module.exports = { openDatabase, createDatabase, transaction, hashPassword, DB_FILE, UPLOADS_DIR, DEMO_PASSWORD };

// `npm run db:reset` -> delete the database + uploads and rebuild from schema.sql + seed.sql
if (require.main === module && process.argv.includes('--reset')) {
    createDatabase();
    console.log(`[db] Reset complete. Every sample account uses the password "${DEMO_PASSWORD}".`);
}
