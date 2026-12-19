// =====================================================================
//  lib/auth.js - who is calling the API?
//
//  After the OTP is confirmed the browser gets a random session token
//  (table: sessions). Pages send it as "Authorization: Bearer <token>".
//  The same token is also kept in an HttpOnly cookie, which is accepted
//  ONLY for GET requests (so file links like a CV or an ID scan can open
//  in a new tab). Anything that changes data needs the header.
// =====================================================================
const { ApiError } = require('./helpers');

const COOKIE_NAME = 'htf_session';

function readCookie(req, name) {
    for (const part of String(req.headers.cookie || '').split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return decodeURIComponent(v.join('='));
    }
    return '';
}

function tokenFrom(req) {
    const header = (req.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (header) return header;
    if (req.method === 'GET' || req.method === 'HEAD') return readCookie(req, COOKIE_NAME);
    return '';
}

module.exports = function createAuth(db) {
    const findSession = db.prepare(
        `SELECT u.* FROM sessions s JOIN users u ON u.user_id = s.user_id
          WHERE s.token = ? AND s.expires_at > datetime('now')`);

    // Attaches req.user (or fails with 401)
    function requireAuth(req, _res, next) {
        const token = tokenFrom(req);
        const user = token && findSession.get(token);
        if (!user) return next(new ApiError(401, 'Please log in to continue.'));
        req.user = user;
        req.token = token;
        next();
    }

    // Only lets the given role(s) through
    function requireRole(...roles) {
        return (req, res, next) => requireAuth(req, res, (err) => {
            if (err) return next(err);
            if (!roles.includes(req.user.role)) {
                return next(new ApiError(403, `This page is only for ${roles.join(' / ')} accounts.`));
            }
            next();
        });
    }

    function setSessionCookie(res, token, remember) {
        const maxAge = remember ? `; Max-Age=${7 * 24 * 3600}` : '';
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax${maxAge}`);
    }
    function clearSessionCookie(res) {
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    }

    return { requireAuth, requireRole, setSessionCookie, clearSessionCookie };
};
