// =====================================================================
//  Home Tutor Finder (HTF) - one server for the whole system
//
//    npm install
//    npm start            ->  http://localhost:3006
//
//  Pages                         API                    Module (author)
//  /            Search Tutors    /api/public            public search page
//  /login       Log in / Sign up /api/auth              Zonayet
//  /guardian    Guardian Portal  /api/guardian          Shihab
//  /tutor       Tutor Workspace  /api/tutor             Apurbo
//  /admin       Admin Panel      /api/admin             Akib
//  /db-viewer   Database viewer  /api/db-viewer         Akib (admin only, localhost only)
// =====================================================================
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const multer = require('multer');
const { openDatabase, DB_FILE, UPLOADS_DIR, DEMO_PASSWORD } = require('./db/database');
const { ApiError } = require('./lib/helpers');
const createAuth = require('./lib/auth');
const { HOME_PAGE } = require('./routes/auth');

const PORT = Number(process.env.PORT) || 3006;
const PUBLIC_DIR = path.join(__dirname, 'public');

const db = openDatabase();
const auth = createAuth(db);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Log API calls so the terminal shows the pages talking to the server
app.use((req, _res, next) => {
    if (req.path.startsWith('/api/') && !req.path.startsWith('/api/db-viewer')) {
        console.log(`${new Date().toLocaleTimeString()}  ${req.method.padEnd(6)} ${req.originalUrl}`);
    }
    next();
});

// ---------------------------------------------------------------- API
app.use('/api/auth', require('./routes/auth')(db, auth));
app.use('/api/public', require('./routes/public')(db));
app.use('/api/guardian', auth.requireRole('guardian'), require('./routes/guardian')(db));
app.use('/api/tutor', auth.requireRole('tutor'), require('./routes/tutor')(db));
app.use('/api/admin', auth.requireRole('admin'), require('./routes/admin')(db));
const dbViewer = require('./routes/db-viewer')();
app.use('/api/db-viewer', auth.requireRole('admin'), dbViewer.router);   // admins only, on this computer only
app.get('/api/health', (_req, res) => res.json({ status: 'ok', database: 'connected' }));

// ---------------------------------------------------------------- uploaded files
// CVs: any logged-in user. ID documents: the tutor who uploaded them, or an admin.
app.get('/files/:folder/:name', auth.requireAuth, (req, res) => {
    const { folder } = req.params;
    const name = path.basename(req.params.name);
    if (folder === 'verification') {
        const doc = db.prepare(`SELECT r.tutor_id FROM verification_documents d JOIN verification_requests r ON r.request_id = d.request_id
                                 WHERE d.stored_file = ?`).get(name);
        if (!doc) throw new ApiError(404, 'File not found');
        if (req.user.role !== 'admin' && req.user.user_id !== doc.tutor_id) throw new ApiError(403, 'You cannot open this document');
    } else if (folder === 'resumes') {
        if (!db.prepare('SELECT 1 FROM tutors WHERE resume_file = ?').get(name)) throw new ApiError(404, 'File not found');
    } else {
        throw new ApiError(404, 'File not found');
    }
    const file = path.join(UPLOADS_DIR, folder, name);
    if (!fs.existsSync(file)) throw new ApiError(404, 'File not found');
    res.sendFile(file, { headers: { 'X-Content-Type-Options': 'nosniff' } });
});

// ---------------------------------------------------------------- pages
const page = (file) => (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file));
app.get('/', page('index.html'));
app.get('/login', page('login.html'));
app.get('/guardian', page('guardian.html'));
app.get('/tutor', page('tutor.html'));
app.get('/admin', page('admin.html'));
app.get('/db-viewer', auth.requireRole('admin'), dbViewer.localOnly, page('db-viewer.html'));
app.use('/js', express.static(path.join(PUBLIC_DIR, 'js')));

// ---------------------------------------------------------------- errors -> JSON { error }
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found' }));
app.use((err, req, res, _next) => {
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 5 MB)' : err.message });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (err.code === 'ERR_SQLITE_ERROR' && /constraint/i.test(err.message)) {
        return res.status(400).json({ error: 'That change breaks a database rule (' + err.message.replace(/^.*constraint failed:\s*/i, '') + ')' });
    }
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong on the server.' : err.message;
    // A browser opening a page/file without being logged in goes to the login page
    if (!req.path.startsWith('/api/') && req.accepts('html')) {
        if (status === 401) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
        // Logged in with the wrong role (e.g. a tutor opening /db-viewer): back to their own portal
        if (status === 403 && req.user && !req.path.startsWith('/files/')) return res.redirect(HOME_PAGE[req.user.role] || '/');
    }
    res.status(status).json({ error: message });
});

app.listen(PORT, (err) => {
    if (err) {
        if (err.code === 'EADDRINUSE') {
            console.error(`\n[ERROR] Port ${PORT} is already in use (maybe one of the old module servers is still running).`);
            console.error('        Stop it (Ctrl+C in its terminal), or start this one on another port:');
            console.error('        $env:PORT=3007; npm start\n');
            process.exit(1);
        }
        throw err;
    }
    console.log('==============================================================');
    console.log(' Home Tutor Finder is running');
    console.log(` Home / Search Tutors : http://localhost:${PORT}`);
    console.log(` Log in / Sign up     : http://localhost:${PORT}/login`);
    console.log(` Database viewer      : http://localhost:${PORT}/db-viewer   (admin login only)`);
    console.log(` Database file        : ${path.relative(process.cwd(), DB_FILE) || DB_FILE}`);
    console.log(` Sample logins (password "${DEMO_PASSWORD}"):`);
    console.log('   guardian rehana@example.com | tutor apurbo@example.com | admin admin@htf.com');
    console.log('==============================================================');
});
