# Home Tutor Finder (HTF) — merged project

Home Tutor Finder connects guardians/students in Bangladesh with verified home and online tutors.
This folder is the **merged, complete system**. The four modules built separately by the team now run
as **one Node.js server with one SQLite database**.

| Module | Built by | Now lives at |
|---|---|---|
| Login, sign-up, OTP verification | Zonayet | `/login` page + `routes/auth.js` |
| Guardian / student portal | Shihab | `/guardian` page + `routes/guardian.js` |
| Tutor workspace | Apurbo | `/tutor` page + `routes/tutor*.js` |
| Admin panel + DB viewer | Akib | `/admin`, `/db-viewer` + `routes/admin.js`, `routes/db-viewer.js` |
| Public "Search Tutors" page | Team (static mock-up, now connected to the database) | `/` + `routes/public.js` |

The separate module folders each member built were fully merged into this one, so they were removed.

---

## 1. Run it

Requirements: **Node.js 22.5 or newer** (it uses the built-in `node:sqlite`; tested on Node 24).

```powershell
cd Home-Tutor-Finder
npm install
npm start
```

Then open **http://localhost:3006**.

| Command | What it does |
|---|---|
| `npm start` | Starts the server on port 3006. Creates `db/htf.db` with sample data on the first run. |
| `npm run db:reset` | Deletes the database and uploaded files, then rebuilds everything from `db/schema.sql` + `db/seed.sql` (stop the server first). |
| `npm run db:show` | Prints every table in the terminal. You can also name tables, e.g. `npm run db:show -- users tutors`. |
| `npm test` | End-to-end test of all modules on a throwaway copy of the database (your real data is not touched). |

Port 3006 busy? Use `$env:PORT=3007; npm start` for that run.

### Sample accounts (password for all: `password123`)

| Role | Login | Notes |
|---|---|---|
| Admin | `admin@htf.com` | |
| Guardian | `rehana@example.com` | Has jobs with applicants, demos, messages |
| Tutor | `apurbo@example.com` | Verified; applied to JOB-901 |
| Other guardians | `kamrul@`, `shirin@`, `mahbub@`, `tanviralam@`, `rahim@example.com` | |
| Other tutors | `arif@`, `nusrat@`, `farhana@`, … `@example.com` | Run `npm run db:show -- users` to see them all |

The login page has **Demo accounts** buttons that fill these in for you.
**OTP:** no SMS gateway is connected, so the server runs in *demo mode*. The 4-digit code is shown on
the page and printed in the server terminal. Start with `$env:HTF_DEMO_MODE="false"` to hide it.

---

## 2. Pages

| URL | Who | What you can do |
|---|---|---|
| `/` | Everyone | Search and filter tutors from the database (subject, class, area, medium, mode, gender, fee, rating). Logged-in guardians can **book a demo** or **message** a tutor straight from here. |
| `/login` | Everyone | Sign up as Student/Parent or Tutor (tutors can attach NID / ID card), log in with email or phone, then confirm the OTP. You are sent to your own portal. |
| `/guardian` | Guardian | Post tuition requests · view applicants → shortlist / **hire** / reject · close or re-open requests · find tutors · **save tutors** (heart) with a private **note** and **compare** 2–3 side by side · book or cancel demos (the tutor's timetable is checked for clashes) · chat with tutors · **report** a tutor · write reviews · notifications |
| `/tutor` | Tutor | Job board (apply, see your application status, withdraw) · profile, education and CV upload · ID verification upload · demo classes and weekly schedule · chat with guardians · **report** a guardian · earnings and withdrawals · notifications |
| `/admin` | Admin | Dashboard stats · review verification documents → **approve (verified badge)** / reject · post jobs for a guardian · close / re-open jobs · search and remove tutors · **user reports** → resolve / dismiss (the reporter is told) · **announcements** (site banner for everyone, guardians or tutors, with an optional last day) |
| `/db-viewer` | Admin only, on the server computer | Read-only live view of every table and view, plus a SELECT-only SQL box. Password hashes and session tokens are masked. Guardians and tutors who open it are sent back to their own portal. |

Opening a portal without logging in sends you to `/login` and then back. Opening another role's portal
sends you to your own portal.

---

## 3. How the modules were joined

* **One login for everyone.** Zonayet's `users` table is the single account table, with role
  `guardian`, `tutor` or `admin`. Profiles extend it 1-to-1: `guardians.guardian_id` and
  `tutors.tutor_id` are the same number as `users.user_id`.
* **Sessions.** After the OTP is confirmed the server issues a token (table `sessions`). Pages keep it in
  the browser and send it as `Authorization: Bearer …`. The shared helper is `public/js/htf-session.js`.
  The old hard-coded IDs (`CURRENT_GUARDIAN_ID = 1`, `TUTOR_ID = 1`) are gone. Each portal uses the
  logged-in user.
* **One API, one namespace per role.** The modules all had their own `/api/jobs` and similar routes, so
  each module now has its own prefix, guarded by role:

  | Prefix | Guard |
  |---|---|
  | `/api/auth` | open (register, login, verify-otp, resend-otp) / logged in (me, logout) |
  | `/api/public` | open (tutor cards without phone/email, stats) |
  | `/api/guardian` | guardian |
  | `/api/tutor` | tutor; a tutor can only open their own `/tutors/:id/...` |
  | `/api/admin` | admin |
  | `/api/db-viewer` | admin, and only from this computer |
  | `/files/resumes/…` | any logged-in user |
  | `/files/verification/…` | the tutor who uploaded it, or an admin |

* **Database access is admin-only.** Guardians and tutors only see their own data through their portal's
  API. They cannot open the database viewer, and their portals do not show table names or row counts.
* **Cross-module features that did not exist before.** The four separate apps could not talk to each
  other, so these were added:
  * A guardian's job appears on the tutor job board. A tutor's application appears in the guardian's
    **applicants** list. Hiring sets the job to `ASSIGNED`, rejects the other applicants and notifies
    everyone.
  * Demo classes booked by a guardian appear in the tutor's schedule, and the reverse. One clash checker
    (`lib/schedule.js`) is used for both.
  * Messages work in both directions (guardian portal ↔ tutor workspace).
  * Documents uploaded by a tutor (at sign-up or later) go to the admin's verification queue. When the
    admin approves, the tutor gets the verified badge everywhere.
  * Notifications for both roles (`notifications` table): new applicant, hired/rejected, demo booked,
    verification result, job closed by admin.
  * The public search page reads the real database instead of a hard-coded list.

---

## 4. Database (`db/htf.db`, SQLite)

The schema is in `db/schema.sql` and the sample data in `db/seed.sql`.

```
users ─┬─ guardians ──┬── tuition_jobs ──── job_applications ─── tutors
       │              ├── demo_sessions ──────────────────────── tutors
       │              ├── messages ───────────────────────────── tutors
       │              ├── reviews ────────────────────────────── tutors
       │              └── payments ───────────────────────────── tutors
       ├─ tutors ─────┬── tutor_subjects ─── subjects
       │              ├── tutor_education
       │              ├── verification_requests ─── verification_documents
       │              ├── schedule_slots, sample_classes
       │              └── withdrawals
       ├─ otp_codes
       ├─ sessions
       ├─ notifications
       ├─ user_reports (reporter → reported user)
       └─ announcements
guardians ── saved_tutors (+ private note) ── tutors
```

| Table | Purpose |
|---|---|
| `users` | Every account (role, name, email, phone, scrypt password hash, location) |
| `otp_codes`, `sessions` | Phone OTPs and login sessions |
| `guardians` | Guardian profile (student class, avatar) |
| `tutors` | Tutor profile (university, gender, bio, rates, preferred classes and areas, mediums, CV, `is_verified`) |
| `subjects`, `tutor_subjects` | Subjects a tutor teaches (many-to-many) |
| `tutor_education` | Degrees and results |
| `verification_requests`, `verification_documents` | ID documents sent for admin review |
| `tuition_jobs` | Guardian requests (`OPEN` → `ASSIGNED` / `CLOSED`), shown as `JOB-<id>` |
| `job_applications` | Tutor applications (`PENDING`, `SHORTLISTED`, `HIRED`, `REJECTED`); one per tutor per job |
| `demo_sessions` | Trial classes, booked by the guardian or the tutor |
| `schedule_slots`, `sample_classes` | Tutor's weekly timetable and recorded sample lessons |
| `messages` | Guardian ↔ tutor chat |
| `reviews` | Ratings 1–5 |
| `notifications` | In-app notifications for any user |
| `payments`, `withdrawals` | Tutor earnings and payout requests |
| `saved_tutors` | A guardian's saved tutors, with a private note (used by Saved Tutors and Compare) |
| `user_reports` | Guardian ↔ tutor reports (`OPEN` → `RESOLVED` / `DISMISSED`), reviewed by an admin |
| `announcements` | Admin banner messages (audience, Info/Warning, optional end date, on/off) |
| `v_job_listings`, `v_tutor_cards` | Views used by the admin panel and the search pages |

When `schema.sql` changes, raise `SCHEMA_VERSION` in `db/database.js`. The schema is now **v2**: the
last three tables were added after the merge (the `@v2` block at the end of `schema.sql` and `seed.sql`).
A v1 database is upgraded in place the next time the server starts, so existing accounts and data are
kept. Any other older version is rebuilt from scratch.

---

## 5. Project layout

```
Home-Tutor-Finder/
├─ server.js              one Express server: API routes, protected files, pages, error handler
├─ package.json
├─ db/
│  ├─ schema.sql          all tables, indexes, views
│  ├─ seed.sql           merged sample data from all modules
│  ├─ database.js        open/create the DB (npm run db:reset)
│  └─ show.js            npm run db:show
├─ lib/
│  ├─ auth.js            session check, requireRole, cookie
│  ├─ helpers.js         validation, errors, uploads, notifications
│  ├─ schedule.js        demo/timetable clash detection
│  └─ community.js       report a user + announcements (shared by the portals and admin)
├─ routes/
│  ├─ auth.js            Zonayet  – register, login, OTP, me, logout
│  ├─ guardian.js        Shihab   – guardian portal API
│  ├─ tutor.js           Apurbo   – job board, applications, earnings, messages, notifications
│  ├─ tutor-profile.js   Apurbo   – profile, education, CV
│  ├─ tutor-verification.js Apurbo – ID document upload
│  ├─ tutor-schedule.js  Apurbo   – demo classes, weekly schedule
│  ├─ admin.js           Akib     – admin API
│  ├─ db-viewer.js       Akib     – read-only database viewer API
│  └─ public.js          public search page API
├─ public/
│  ├─ index.html         Search Tutors (home)
│  ├─ login.html         Log in / Sign up / OTP
│  ├─ guardian.html      Guardian portal
│  ├─ tutor.html         Tutor workspace
│  ├─ admin.html         Admin panel
│  ├─ db-viewer.html     Database viewer
│  └─ js/htf-session.js  shared login/session helper + announcement banner
├─ test/flows.test.js    end-to-end test (npm test)
└─ uploads/              CVs and ID documents (created automatically, not served publicly)
```

---

## 6. Suggested demo script (about 5 minutes)

1. Open `/` and filter tutors (e.g. *Math*, *Online*, *Mirpur*). Open a profile.
2. **Log in** as `rehana@example.com` and enter the OTP shown on the page. You land on the guardian portal.
3. **Post a tuition request** (e.g. Physics, Class 9, Dhanmondi).
4. In another browser (or a private window), **log in as the tutor** `apurbo@example.com`. The new job
   is on the job board. Click **Apply Now**.
5. Back in the guardian portal: **My Tuition Requests → View Applicants → Hire**. The tutor's bell shows
   "You were hired", and the job is now *Assigned*.
6. Guardian: **Find Tutors → Book Demo**. Booking the same slot again is refused (clash check). The demo
   appears under the tutor's **Demo Classes & Schedule**.
7. Send a message from either side. It appears on the other side.
8. Tutor: **ID Verification** → upload a document. **Log in as `admin@htf.com`** →
   **Verification Center → Inspect & Badge → Approve**. The tutor now shows the verified badge on the
   search page.
9. Guardian: **Find Tutors** → tap the heart on two or three tutors → **Saved Tutors**. Write a note,
   tick **Compare** on 2–3 tutors and click **Compare selected** (the best fee, experience and rating are
   highlighted). From a tutor's profile or the chat, click **Report**.
10. Admin: **User Reports** → resolve or dismiss the report (the guardian gets a notification).
    **Announcements** → publish a message for *Tutors only*; it appears at the top of the tutor workspace.
11. As the admin, click **Database Connected** in the header (or open `/db-viewer`) to show the rows changing live.

---

## 7. Notes and limits

* OTPs are not sent by SMS (demo mode). The social login buttons on the login page are only visual.
* Payments are sample data. There is no real payment gateway.
* Uploaded files are stored in `uploads/` and only served to logged-in users with the right role.
* Tailwind CSS and Lucide icons load from a CDN, so the pages need internet access for styling.
