// =====================================================================
//  End-to-end test of the merged Home Tutor Finder system.
//
//    npm test
//
//  Starts server.js on a spare port with its OWN temporary database and
//  uploads folder (your real db/htf.db is never touched), then walks
//  through the main flows of every module over HTTP:
//    login + OTP, role guards, guardian job -> tutor applies -> guardian
//    hires, demo booking with clash check, two-way messages, verification
//    upload -> admin approval, admin job management, files, saved tutors
//    + notes, reporting a user, announcements, DB viewer (admin only).
// =====================================================================
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3917;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'htf-test-'));
let server;

before(async () => {
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
        env: {
            ...process.env,
            PORT: String(PORT),
            HTF_DB_PATH: path.join(TMP, 'htf-test.db'),
            HTF_UPLOADS_DIR: path.join(TMP, 'uploads'),
            HTF_DEMO_MODE: 'true',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Server did not start:\n${log}`)), 15000);
        const onData = (chunk) => {
            log += chunk;
            if (log.includes('is running')) { clearTimeout(timer); resolve(); }
        };
        server.stdout.on('data', onData);
        server.stderr.on('data', onData);
        server.on('exit', (code) => reject(new Error(`Server exited (${code}):\n${log}`)));
    });
});

after(async () => {
    if (server && server.exitCode === null) {
        const exited = new Promise((resolve) => server.once('exit', resolve));
        server.kill();
        await exited;   // Windows keeps the database file locked until the process is gone
    }
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

// ---------------------------------------------------------------- helpers
async function call(method, url, { token, body, form, cookie } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = `htf_session=${cookie}`;
    const res = await fetch(BASE + url, { method, headers, body: form || (body ? JSON.stringify(body) : undefined), redirect: 'manual' });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* html or empty */ }
    return { status: res.status, data, res };
}

async function login(identifier) {
    const step1 = await call('POST', '/api/auth/login', { body: { identifier, password: 'password123' } });
    assert.equal(step1.status, 200, JSON.stringify(step1.data));
    assert.match(step1.data.devOtp, /^\d{4}$/);
    const step2 = await call('POST', '/api/auth/verify-otp', { body: { userId: step1.data.userId, code: step1.data.devOtp } });
    assert.equal(step2.status, 200, JSON.stringify(step2.data));
    return { token: step2.data.token, user: step2.data.user };
}

function tomorrow() {
    const d = new Date(Date.now() + 2 * 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A tiny valid PNG (1x1 pixel)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let guardian, tutor, admin;
let jobId;

// ---------------------------------------------------------------- tests
test('pages are served', async () => {
    for (const page of ['/', '/login', '/guardian', '/tutor', '/admin', '/js/htf-session.js']) {
        const { status } = await call('GET', page);
        assert.equal(status, 200, page);
    }
});

test('public search lists tutors without contact details', async () => {
    const { status, data } = await call('GET', '/api/public/tutors');
    assert.equal(status, 200);
    assert.ok(data.length >= 10);
    assert.ok(data.some((t) => t.verified) && data.some((t) => !t.verified));
    for (const t of data) {
        assert.equal(t.email, undefined);
        assert.equal(t.phone, undefined);
    }
});

test('login needs the right password, then an OTP', async () => {
    const wrong = await call('POST', '/api/auth/login', { body: { identifier: 'rehana@example.com', password: 'nope' } });
    assert.equal(wrong.status, 401);

    guardian = await login('rehana@example.com');
    tutor = await login('apurbo@example.com');
    admin = await login('admin@htf.com');
    assert.equal(guardian.user.role, 'guardian');
    assert.equal(guardian.user.home, '/guardian');
    assert.equal(tutor.user.home, '/tutor');
    assert.equal(admin.user.home, '/admin');

    const me = await call('GET', '/api/auth/me', { token: tutor.token });
    assert.equal(me.data.user.email, 'apurbo@example.com');
});

test('sign up: new guardian and new tutor (with ID document) can register and log in', async () => {
    const g = new FormData();
    for (const [k, v] of Object.entries({ role: 'student', fullName: 'Test Parent', email: 'parent.test@example.com', phone: '01399000001', password: 'secret123', location: 'Banani, Dhaka' })) g.append(k, v);
    const reg = await call('POST', '/api/auth/register', { form: g });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    const ok = await call('POST', '/api/auth/verify-otp', { body: { userId: reg.data.userId, code: reg.data.devOtp } });
    assert.equal(ok.data.user.role, 'guardian');
    assert.equal((await call('GET', '/api/guardian/dashboard', { token: ok.data.token })).status, 200);

    const dup = await call('POST', '/api/auth/register', { form: g });
    assert.equal(dup.status, 409, 'same email cannot register twice');

    const t = new FormData();
    for (const [k, v] of Object.entries({ role: 'tutor', fullName: 'Test Tutor', email: 'tutor.test@example.com', phone: '01399000002', password: 'secret123', location: 'Uttara, Dhaka', university: 'NSU', department: 'EEE', subjects: 'Physics, Higher Math' })) t.append(k, v);
    t.append('nid', new Blob([PNG], { type: 'image/png' }), 'nid.png');
    const treg = await call('POST', '/api/auth/register', { form: t });
    assert.equal(treg.status, 201, JSON.stringify(treg.data));
    const tok = await call('POST', '/api/auth/verify-otp', { body: { userId: treg.data.userId, code: treg.data.devOtp } });
    assert.equal(tok.data.user.home, '/tutor');

    const pub = await call('GET', '/api/public/tutors');
    const listed = pub.data.find((x) => x.name === 'Test Tutor');
    assert.ok(listed && !listed.verified, 'new tutor is listed as not yet verified');
    assert.deepEqual(listed.subjects.sort(), ['Higher Math', 'Physics']);
});

test('role guards protect every portal API', async () => {
    assert.equal((await call('GET', '/api/guardian/jobs')).status, 401);
    assert.equal((await call('GET', '/api/admin/stats', { token: guardian.token })).status, 403);
    assert.equal((await call('GET', '/api/guardian/jobs', { token: tutor.token })).status, 403);
    // a tutor can only read their own workspace
    const other = await call('GET', '/api/tutor/tutors/11', { token: tutor.token });
    assert.equal(other.status, 403);
    const own = await call('GET', `/api/tutor/tutors/${tutor.user.id}`, { token: tutor.token });
    assert.equal(own.status, 200);
});

test('guardian posts a job, tutor applies, guardian hires', async () => {
    const posted = await call('POST', '/api/guardian/jobs', {
        token: guardian.token,
        body: { subject: 'Higher Math', classLevel: 'Class 10', budget: '9,000', location: 'Dhanmondi', mode: 'Home Tutoring', preferredGender: 'Any' },
    });
    assert.equal(posted.status, 201, JSON.stringify(posted.data));
    jobId = posted.data.jobId;
    assert.equal(posted.data.budgetAmount, 9000);
    assert.equal(posted.data.status, 'OPEN');

    const board = await call('GET', '/api/tutor/jobs', { token: tutor.token });
    assert.ok(board.data.some((j) => j.job_id === `JOB-${jobId}`), 'new job is on the tutor job board');

    const apply = await call('POST', `/api/tutor/jobs/JOB-${jobId}/applications`, {
        token: tutor.token, body: { expectedFee: 9000, availability: 'Sun-Tue 5 PM', note: 'I teach Higher Math for SSC.' },
    });
    assert.equal(apply.status, 201, JSON.stringify(apply.data));
    const again = await call('POST', `/api/tutor/jobs/JOB-${jobId}/applications`, {
        token: tutor.token, body: { expectedFee: 9000, availability: 'x', note: 'again' },
    });
    assert.ok(again.status >= 400, 'cannot apply twice');

    const { data } = await call('GET', `/api/guardian/jobs/${jobId}/applicants`, { token: guardian.token });
    const mine = data.applicants.find((a) => a.tutor.id === tutor.user.id);
    assert.ok(mine);
    const hire = await call('PATCH', `/api/guardian/applications/${mine.applicationId}`, { token: guardian.token, body: { status: 'HIRED' } });
    assert.equal(hire.status, 200, JSON.stringify(hire.data));

    const jobs = await call('GET', '/api/guardian/jobs', { token: guardian.token });
    const job = jobs.data.find((j) => j.jobId === jobId);
    assert.equal(job.status, 'ASSIGNED');
    assert.equal(job.assignedTutor, tutor.user.fullName);

    const apps = await call('GET', `/api/tutor/tutors/${tutor.user.id}/applications`, { token: tutor.token });
    assert.equal(apps.data.find((a) => String(a.job_id).endsWith(String(jobId))).status, 'HIRED');
    const notes = await call('GET', '/api/tutor/notifications', { token: tutor.token });
    assert.ok(JSON.stringify(notes.data).toLowerCase().includes('hired'), 'tutor is told they were hired');
});

test('guardian books a demo; the same slot cannot be double-booked', async () => {
    const body = { tutorId: tutor.user.id, date: tomorrow(), timeSlot: '8:30 PM', mode: 'Online 1-on-1' };
    const first = await call('POST', '/api/guardian/demos', { token: guardian.token, body });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    const clash = await call('POST', '/api/guardian/demos', { token: guardian.token, body });
    assert.equal(clash.status, 409);

    const demos = await call('GET', `/api/tutor/tutors/${tutor.user.id}/demo-classes`, { token: tutor.token });
    assert.ok(demos.data.some((d) => d.scheduled_at === `${tomorrow()} 20:30`), 'demo shows in the tutor schedule');
});

test('guardian and tutor can message each other', async () => {
    const sent = await call('POST', '/api/guardian/messages', { token: guardian.token, body: { tutorId: tutor.user.id, body: 'Hello from the test' } });
    assert.equal(sent.status, 201);

    const convos = await call('GET', '/api/tutor/conversations', { token: tutor.token });
    assert.ok(convos.data.some((c) => JSON.stringify(c).includes(guardian.user.fullName)));
    const reply = await call('POST', '/api/tutor/messages', { token: tutor.token, body: { guardianId: guardian.user.id, body: 'Reply from tutor' } });
    assert.equal(reply.status, 201, JSON.stringify(reply.data));

    const thread = await call('GET', `/api/guardian/messages/${tutor.user.id}`, { token: guardian.token });
    const bodies = thread.data.map((m) => m.text || m.body);
    assert.ok(bodies.includes('Hello from the test') && bodies.includes('Reply from tutor'));
});

test('verification upload -> admin sees file -> approval gives the badge', async () => {
    // Sadman (#17) has a pending sample request in the seed data: approve it
    const pending = await call('GET', '/api/admin/verifications?status=PENDING', { token: admin.token });
    const sadman = pending.data.find((v) => v.name.startsWith('Sadman'));
    assert.ok(sadman);
    const approve = await call('PATCH', `/api/admin/verifications/${sadman.id}`, { token: admin.token, body: { status: 'APPROVED' } });
    assert.equal(approve.status, 200, JSON.stringify(approve.data));
    const pub = await call('GET', '/api/public/tutors');
    assert.equal(pub.data.find((t) => t.name.startsWith('Sadman')).verified, true);

    // Apurbo uploads a new document (real file)
    const form = new FormData();
    form.append('documentType', 'Passport');
    form.append('documentNumber', 'BX1234567');
    form.append('front', new Blob([PNG], { type: 'image/png' }), 'passport.png');
    const up = await call('POST', `/api/tutor/tutors/${tutor.user.id}/verifications`, { token: tutor.token, form });
    assert.equal(up.status, 201, JSON.stringify(up.data));

    const list = await call('GET', '/api/admin/verifications?status=PENDING', { token: admin.token });
    const req = list.data.find((v) => v.name === tutor.user.fullName);
    const url = req.documents[0].url;
    assert.match(url, /^\/files\/verification\//);

    assert.equal((await call('GET', url, { token: admin.token })).status, 200, 'admin can open the document');
    assert.equal((await call('GET', url, { token: tutor.token })).status, 200, 'owner can open the document');
    assert.equal((await call('GET', url, { token: guardian.token })).status, 403, 'others cannot');

    const reject = await call('PATCH', `/api/admin/verifications/${req.id}`, { token: admin.token, body: { status: 'REJECTED' } });
    assert.equal(reject.status, 200);
    const again = await call('PATCH', `/api/admin/verifications/${req.id}`, { token: admin.token, body: { status: 'APPROVED' } });
    assert.equal(again.status, 409, 'a reviewed request cannot be reviewed twice');
});

test('admin posts, closes and re-opens jobs and removes a tutor', async () => {
    const guardians = await call('GET', '/api/admin/guardians', { token: admin.token });
    const g = guardians.data[0];
    const posted = await call('POST', '/api/admin/jobs', {
        token: admin.token, body: { guardianId: g.id, subject: 'Chemistry', classLevel: 'HSC', budget: 7000, location: 'Uttara', mode: 'Online 1-on-1' },
    });
    assert.equal(posted.status, 201, JSON.stringify(posted.data));
    const id = posted.data.id;
    assert.equal((await call('PATCH', `/api/admin/jobs/${id}`, { token: admin.token, body: { status: 'CLOSED' } })).status, 200);
    assert.equal((await call('PATCH', `/api/admin/jobs/${id}`, { token: admin.token, body: { status: 'OPEN' } })).status, 200);
    // the assigned job from the earlier test cannot be re-opened
    assert.equal((await call('PATCH', `/api/admin/jobs/${jobId}`, { token: admin.token, body: { status: 'OPEN' } })).status, 409);

    const del = await call('DELETE', '/api/admin/tutors/20', { token: admin.token });
    assert.equal(del.status, 204);
    const pub = await call('GET', '/api/public/tutors');
    assert.ok(!pub.data.some((t) => t.id === 20));
});

test('guardian saves tutors, writes a private note and removes one', async () => {
    const before = await call('GET', '/api/guardian/saved', { token: guardian.token });
    assert.equal(before.status, 200);
    const startCount = before.data.length;

    assert.equal((await call('POST', '/api/guardian/saved', { token: guardian.token, body: { tutorId: 13 } })).status, 201);
    // saving twice is harmless
    assert.equal((await call('POST', '/api/guardian/saved', { token: guardian.token, body: { tutorId: 13 } })).status, 201);
    assert.equal((await call('POST', '/api/guardian/saved', { token: guardian.token, body: { tutorId: 9999 } })).status, 404);

    const note = await call('PATCH', '/api/guardian/saved/13', { token: guardian.token, body: { note: 'Great for Biology' } });
    assert.equal(note.status, 200);
    const list = (await call('GET', '/api/guardian/saved', { token: guardian.token })).data;
    assert.equal(list.length, startCount + 1);
    const saved = list.find((t) => t.id === 13);
    assert.equal(saved.note, 'Great for Biology');
    // the data used by the Compare table is in the list
    for (const key of ['rate', 'rating', 'experience', 'subjects', 'mediums', 'tuitionsDone', 'verified']) assert.ok(key in saved, key);

    // notes are private: a note can't be written for a tutor that isn't saved
    assert.equal((await call('PATCH', '/api/guardian/saved/15', { token: guardian.token, body: { note: 'x' } })).status, 404);
    // tutors and admins have no saved list
    assert.equal((await call('GET', '/api/guardian/saved', { token: tutor.token })).status, 403);

    assert.equal((await call('DELETE', '/api/guardian/saved/13', { token: guardian.token })).status, 204);
    assert.equal((await call('GET', '/api/guardian/saved', { token: guardian.token })).data.length, startCount);
});

test('guardian and tutor can report each other; admin closes the report', async () => {
    const noReason = await call('POST', '/api/guardian/reports', { token: guardian.token, body: { tutorId: 14 } });
    assert.equal(noReason.status, 400);
    const otherNeedsDetails = await call('POST', '/api/guardian/reports', { token: guardian.token, body: { tutorId: 14, reason: 'Other' } });
    assert.equal(otherNeedsDetails.status, 400);

    const sent = await call('POST', '/api/guardian/reports', { token: guardian.token, body: { tutorId: 14, reason: 'Spam or scam', details: 'Asked for money before any class.' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    const again = await call('POST', '/api/guardian/reports', { token: guardian.token, body: { tutorId: 14, reason: 'Spam or scam' } });
    assert.equal(again.status, 409, 'one open report per person');

    // a tutor can only report guardians they are in contact with
    const tutorReport = await call('POST', '/api/tutor/reports', { token: tutor.token, body: { guardianId: guardian.user.id, reason: 'Did not show up' } });
    assert.equal(tutorReport.status, 201, JSON.stringify(tutorReport.data));
    const stranger = await call('POST', '/api/tutor/reports', { token: tutor.token, body: { guardianId: 7, reason: 'Fake profile' } });
    assert.equal(stranger.status, 404);

    // only admins see reports
    assert.equal((await call('GET', '/api/admin/reports', { token: guardian.token })).status, 403);
    const open = await call('GET', '/api/admin/reports?status=OPEN', { token: admin.token });
    const mine = open.data.find((r) => r.id === sent.data.id);
    assert.equal(mine.reporter.id, guardian.user.id);
    assert.equal(mine.reported.id, 14);
    assert.equal((await call('GET', '/api/admin/stats', { token: admin.token })).data.openReports, open.data.length);

    const closed = await call('PATCH', `/api/admin/reports/${mine.id}`, { token: admin.token, body: { status: 'RESOLVED', adminNote: 'We warned the tutor.' } });
    assert.equal(closed.status, 200);
    assert.equal((await call('PATCH', `/api/admin/reports/${mine.id}`, { token: admin.token, body: { status: 'OPEN' } })).status, 400);

    // the guardian is told the result
    const notes = await call('GET', '/api/guardian/notifications', { token: guardian.token });
    assert.ok(notes.data.some((n) => n.title === 'Your report was reviewed' && n.body.includes('We warned the tutor.')));
    // and can report the same tutor again later if needed
    assert.equal((await call('POST', '/api/guardian/reports', { token: guardian.token, body: { tutorId: 14, reason: 'Did not show up' } })).status, 201);
});

test('admin announcements show to the right people and can be hidden', async () => {
    const forTutors = await call('POST', '/api/admin/announcements', { token: admin.token, body: { message: 'Tutors: update your CV', audience: 'TUTOR', level: 'WARNING' } });
    assert.equal(forTutors.status, 201, JSON.stringify(forTutors.data));
    assert.equal((await call('POST', '/api/admin/announcements', { token: admin.token, body: { message: '' } })).status, 400);
    assert.equal((await call('POST', '/api/admin/announcements', { token: admin.token, body: { message: 'old', endsAt: '2020-01-01' } })).status, 400);
    assert.equal((await call('POST', '/api/admin/announcements', { token: tutor.token, body: { message: 'hi' } })).status, 403);

    const shown = async (audience) => (await call('GET', `/api/public/announcements${audience ? `?audience=${audience}` : ''}`)).data.map((a) => a.id);
    assert.ok((await shown('TUTOR')).includes(forTutors.data.id));
    assert.ok(!(await shown('GUARDIAN')).includes(forTutors.data.id));
    assert.ok(!(await shown('')).includes(forTutors.data.id), 'public pages only show ALL');
    assert.ok((await shown('')).length >= 1, 'the sample welcome banner is shown to everyone');

    assert.equal((await call('PATCH', `/api/admin/announcements/${forTutors.data.id}`, { token: admin.token, body: { active: false } })).status, 200);
    assert.ok(!(await shown('TUTOR')).includes(forTutors.data.id));
    assert.equal((await call('DELETE', `/api/admin/announcements/${forTutors.data.id}`, { token: admin.token })).status, 204);
    assert.ok(!(await call('GET', '/api/admin/announcements', { token: admin.token })).data.some((a) => a.id === forTutors.data.id));
});

test('only admins can open the database viewer', async () => {
    // API: logged out -> 401, guardian/tutor -> 403
    for (const url of ['/api/db-viewer/info', '/api/db-viewer/tables']) {
        assert.equal((await call('GET', url)).status, 401, url);
        assert.equal((await call('GET', url, { token: guardian.token })).status, 403, url);
        assert.equal((await call('GET', url, { token: tutor.token })).status, 403, url);
    }
    for (const who of [guardian, tutor]) {
        const q = await call('POST', '/api/db-viewer/query', { token: who.token, body: { sql: 'SELECT * FROM users' } });
        assert.equal(q.status, 403);
    }
    // Page: logged out -> login page, guardian/tutor -> their own portal, admin -> the viewer
    const anon = await call('GET', '/db-viewer');
    assert.equal(anon.status, 302);
    assert.match(anon.res.headers.get('location'), /^\/login/);
    assert.equal((await call('GET', '/db-viewer', { cookie: guardian.token })).res.headers.get('location'), '/guardian');
    assert.equal((await call('GET', '/db-viewer', { cookie: tutor.token })).res.headers.get('location'), '/tutor');
    assert.equal((await call('GET', '/db-viewer', { cookie: admin.token })).status, 200);
    // The portals no longer expose table names / row counts
    assert.equal((await call('GET', '/api/guardian/health', { token: guardian.token })).status, 404);
    assert.equal((await call('GET', '/api/tutor/health', { token: tutor.token })).status, 404);
});

test('DB viewer is read-only and hides secrets', async () => {
    const tables = await call('GET', '/api/db-viewer/tables', { token: admin.token });
    assert.equal(tables.status, 200);
    const users = tables.data.find((t) => t.name === 'users');
    assert.ok(users.rows.every((r) => !String(r.password_hash).includes(':')), 'password hashes are masked');

    const bad = await call('POST', '/api/db-viewer/query', { token: admin.token, body: { sql: 'DELETE FROM users' } });
    assert.equal(bad.status, 400);
    const ok = await call('POST', '/api/db-viewer/query', { token: admin.token, body: { sql: 'SELECT COUNT(*) AS n FROM users' } });
    assert.equal(ok.status, 200);
});

test('logout ends the session', async () => {
    assert.equal((await call('POST', '/api/auth/logout', { token: guardian.token })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { token: guardian.token })).status, 401);
});
