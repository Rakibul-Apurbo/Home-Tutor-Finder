// =====================================================================
//  htf-session.js - shared by every HTF page
//  Keeps the login token, sends it with API calls, and sends the user
//  to the right page (login page if logged out, own portal if wrong role).
// =====================================================================
(function () {
    const TOKEN_KEY = 'htf_session_token';

    const HTF = {
        token() {
            return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
        },
        saveToken(token, remember) {
            HTF.clearToken();
            (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
        },
        clearToken() {
            localStorage.removeItem(TOKEN_KEY);
            sessionStorage.removeItem(TOKEN_KEY);
        },
        goToLogin() {
            const next = encodeURIComponent(location.pathname + location.hash);
            location.href = `/login?next=${next}`;
        },

        // fetch() wrapper: JSON or FormData body, token header, { error } messages
        async request(url, options = {}) {
            const isForm = options.body instanceof FormData;
            const headers = { ...(options.headers || {}) };
            if (options.body && !isForm) headers['Content-Type'] = 'application/json';
            const token = HTF.token();
            if (token) headers.Authorization = `Bearer ${token}`;

            let res;
            try {
                res = await fetch(url, {
                    ...options,
                    headers,
                    body: options.body ? (isForm ? options.body : JSON.stringify(options.body)) : undefined,
                });
            } catch {
                throw new Error('Cannot reach the HTF server. Is it running? (npm start)');
            }
            if (res.status === 204) return null;
            const data = await res.json().catch(() => ({}));
            if (res.status === 401 && !options.allow401) {
                HTF.clearToken();
                HTF.goToLogin();
            }
            if (!res.ok) {
                const err = new Error(data.error || `Request failed (${res.status})`);
                err.status = res.status;
                throw err;
            }
            return data;
        },

        // Current user or null (never redirects)
        async me() {
            if (!HTF.token()) return null;
            try {
                return (await HTF.request('/api/auth/me', { allow401: true })).user;
            } catch {
                HTF.clearToken();
                return null;
            }
        },

        // Call at the top of a portal page: returns the user, or redirects away
        async requireRole(role) {
            const user = await HTF.me();
            if (!user) { HTF.goToLogin(); return new Promise(() => {}); }
            if (user.role !== role) { location.href = user.home; return new Promise(() => {}); }
            return user;
        },

        async logout() {
            try { await HTF.request('/api/auth/logout', { method: 'POST', allow401: true }); } catch { /* already logged out */ }
            HTF.clearToken();
            location.href = '/login';
        },
    };

    // ------------------------------------------------------------------
    //  Announcement banner (written by the admin, see Admin > Announcements)
    //  Shown above the page content; each one can be closed with x and
    //  stays closed on this browser.
    // ------------------------------------------------------------------
    const DISMISSED_KEY = 'htf_dismissed_announcements';
    const dismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISSED_KEY)) || []; } catch { return []; } };
    const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const ICONS = {
        INFO: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
        WARNING: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    };

    HTF.showAnnouncements = async function () {
        const main = document.querySelector('main');
        if (!main) return;
        // The banner goes above <main> only where that makes a full-width row (not in a side-by-side layout such as the DB viewer)
        const parent = getComputedStyle(main.parentNode);
        if (parent.display.includes('flex') && !parent.flexDirection.startsWith('column')) return;
        // Which banners this page shows: portals add their own audience, the admin page previews all
        const audience = { '/guardian': 'GUARDIAN', '/tutor': 'TUTOR', '/admin': 'EVERYONE' }[location.pathname.replace(/\/$/, '')] || '';
        let list = [];
        try {
            const res = await fetch(`/api/public/announcements${audience ? `?audience=${audience}` : ''}`);
            if (res.ok) list = await res.json();
        } catch { /* server offline: no banner */ }
        const hidden = dismissed();
        list = list.filter((a) => !hidden.includes(a.id));

        let box = document.getElementById('htf-announcements');
        if (!box) {
            box = document.createElement('div');
            box.id = 'htf-announcements';
            main.parentNode.insertBefore(box, main);
        }
        box.innerHTML = list.map((a) => {
            const warn = a.level === 'WARNING';
            return `<div role="status" class="flex items-center gap-3 px-6 py-2.5 text-xs font-medium border-b ${warn ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-sky-50 text-sky-900 border-sky-200'}">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">${ICONS[warn ? 'WARNING' : 'INFO']}</svg>
                <span class="flex-1">${escapeHtml(a.message)}</span>
                <button type="button" data-id="${a.id}" title="Close" aria-label="Close announcement" class="htf-ann-close px-1.5 text-base leading-none opacity-60 hover:opacity-100">&times;</button>
            </div>`;
        }).join('');
        box.querySelectorAll('.htf-ann-close').forEach((btn) => btn.addEventListener('click', () => {
            localStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissed(), Number(btn.dataset.id)]));
            btn.parentElement.remove();
        }));
    };

    document.addEventListener('DOMContentLoaded', () => HTF.showAnnouncements());

    window.HTF = HTF;
})();
