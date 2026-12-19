-- =====================================================================
--  Home Tutor Finder (HTF) - unified database schema (SQLite)
--
--  One database shared by every part of the system:
--    * Login / Sign-up          (Zonayet)  users, otp_codes, sessions
--    * Student & Guardian Portal (Shihab)  guardians, tuition_jobs, demo_sessions,
--                                          messages, reviews, notifications
--    * Tutor Workspace          (Apurbo)   tutors, tutor_education, job_applications,
--                                          verification_*, schedule_slots, payments, withdrawals
--    * Admin Control Panel      (Akib)     verification review, job + tutor management
--
--  Every person has ONE row in `users` (role = guardian / tutor / admin).
--  Guardians and tutors have an extra profile row (1-to-1, same id).
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
--  Accounts & authentication
-- ---------------------------------------------------------------------

-- Every account. Password is stored as scrypt "salt:hash", never plain text.
CREATE TABLE users (
    user_id            INTEGER PRIMARY KEY AUTOINCREMENT,
    role               TEXT    NOT NULL CHECK (role IN ('guardian', 'tutor', 'admin')),
    full_name          TEXT    NOT NULL,
    email              TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    phone              TEXT    NOT NULL UNIQUE,
    password_hash      TEXT    NOT NULL,
    location           TEXT    NOT NULL,                 -- city / area
    is_phone_verified  INTEGER NOT NULL DEFAULT 0 CHECK (is_phone_verified IN (0, 1)),
    created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
    last_login_at      TEXT
);

-- One-time SMS codes for sign-up and login (5 minute expiry, max 5 wrong tries).
CREATE TABLE otp_codes (
    otp_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    code        TEXT    NOT NULL,
    purpose     TEXT    NOT NULL CHECK (purpose IN ('register', 'login')),
    expires_at  TEXT    NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    is_used     INTEGER NOT NULL DEFAULT 0 CHECK (is_used IN (0, 1)),
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Login sessions (random token given to the browser after the OTP is confirmed).
CREATE TABLE sessions (
    token       TEXT    PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at  TEXT    NOT NULL
);

-- ---------------------------------------------------------------------
--  Profiles
-- ---------------------------------------------------------------------

-- Parent / student profile (1-to-1 with users).
CREATE TABLE guardians (
    guardian_id    INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    student_class  TEXT,                                 -- e.g. 'Class 10'
    avatar_url     TEXT
);

-- Tutor profile + resume data (1-to-1 with users).
CREATE TABLE tutors (
    tutor_id            INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    university          TEXT,
    department          TEXT,
    gender              TEXT    CHECK (gender IN ('Male', 'Female', 'Other') OR gender IS NULL),
    bio                 TEXT,
    preferred_classes   TEXT,                            -- e.g. 'Class 9-10 (SSC), HSC'
    preferred_areas     TEXT,                            -- e.g. 'Dhanmondi, Mirpur'
    teaching_mode       TEXT    NOT NULL DEFAULT 'Both'
                                CHECK (teaching_mode IN ('Home Tutoring', 'Online 1-on-1', 'Both')),
    mediums             TEXT,                            -- e.g. 'Bangla Medium, English Version'
    hourly_rate         INTEGER CHECK (hourly_rate IS NULL OR hourly_rate > 0),         -- BDT / hour
    expected_salary     INTEGER CHECK (expected_salary IS NULL OR expected_salary > 0), -- BDT / month
    experience_years    INTEGER NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 60),
    resume_file         TEXT,                            -- stored file name in uploads/resumes
    resume_original     TEXT,
    resume_uploaded_at  TEXT,
    is_verified         INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0, 1)),   -- verified badge
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Subject catalogue + which tutor teaches which subject (many-to-many).
CREATE TABLE subjects (
    subject_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE tutor_subjects (
    tutor_id    INTEGER NOT NULL REFERENCES tutors(tutor_id)     ON DELETE CASCADE,
    subject_id  INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
    PRIMARY KEY (tutor_id, subject_id)
);

-- Education history shown on the tutor's resume.
CREATE TABLE tutor_education (
    education_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id      INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    degree        TEXT    NOT NULL,
    institution   TEXT    NOT NULL,
    major         TEXT,
    result        TEXT,
    passing_year  INTEGER CHECK (passing_year IS NULL OR passing_year BETWEEN 1950 AND 2100)
);

-- ---------------------------------------------------------------------
--  Tutor verification (reviewed by an admin)
-- ---------------------------------------------------------------------

CREATE TABLE verification_requests (
    request_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id         INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    document_type    TEXT    NOT NULL CHECK (document_type IN ('National ID', 'Passport', 'Student ID', 'Birth Certificate')),
    document_number  TEXT,                               -- NULL when uploaded during sign-up
    status           TEXT    NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    admin_note       TEXT,
    submitted_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    reviewed_at      TEXT
);

CREATE TABLE verification_documents (
    document_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id     INTEGER NOT NULL REFERENCES verification_requests(request_id) ON DELETE CASCADE,
    doc_label      TEXT    NOT NULL,                     -- e.g. 'National ID (NID)', 'Front side'
    original_name  TEXT    NOT NULL,                     -- file name the tutor uploaded
    stored_file    TEXT                                  -- file name in uploads/verification (NULL for sample data)
);

-- ---------------------------------------------------------------------
--  Tuition jobs, applications, demo classes
-- ---------------------------------------------------------------------

-- Tuition requests posted by guardians (or by an admin for a guardian). Shown as JOB-<job_id>.
CREATE TABLE tuition_jobs (
    job_id             INTEGER PRIMARY KEY AUTOINCREMENT,
    guardian_id        INTEGER NOT NULL REFERENCES guardians(guardian_id) ON DELETE CASCADE,
    subject            TEXT    NOT NULL,
    class_level        TEXT    NOT NULL,
    monthly_budget     INTEGER NOT NULL CHECK (monthly_budget > 0),          -- BDT / month
    preferred_gender   TEXT    NOT NULL DEFAULT 'Any' CHECK (preferred_gender IN ('Any', 'Male', 'Female')),
    location           TEXT    NOT NULL,
    teaching_mode      TEXT    NOT NULL DEFAULT 'Home Tutoring' CHECK (teaching_mode IN ('Home Tutoring', 'Online 1-on-1')),
    status             TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ASSIGNED', 'CLOSED')),
    assigned_tutor_id  INTEGER REFERENCES tutors(tutor_id) ON DELETE SET NULL,
    created_at         TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- A tutor's proposal for a job. The guardian can shortlist, hire or reject it.
CREATE TABLE job_applications (
    application_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id          INTEGER NOT NULL REFERENCES tuition_jobs(job_id) ON DELETE CASCADE,
    tutor_id        INTEGER NOT NULL REFERENCES tutors(tutor_id)     ON DELETE CASCADE,
    expected_fee    INTEGER CHECK (expected_fee IS NULL OR expected_fee > 0),
    availability    TEXT,
    proposal_note   TEXT,
    status          TEXT    NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SHORTLISTED', 'HIRED', 'REJECTED')),
    applied_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (job_id, tutor_id)                            -- one application per tutor per job
);

-- Trial classes. Booked by a guardian from a tutor's profile, or scheduled by a tutor for a job.
CREATE TABLE demo_sessions (
    demo_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id          INTEGER NOT NULL REFERENCES tutors(tutor_id)       ON DELETE CASCADE,
    guardian_id       INTEGER NOT NULL REFERENCES guardians(guardian_id) ON DELETE CASCADE,
    job_id            INTEGER          REFERENCES tuition_jobs(job_id)   ON DELETE SET NULL,
    title             TEXT    NOT NULL,
    scheduled_at      TEXT    NOT NULL,                  -- local time 'YYYY-MM-DD HH:MM'
    duration_minutes  INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 240),
    mode              TEXT    NOT NULL CHECK (mode IN ('Home Tutoring', 'Online 1-on-1')),
    location_or_link  TEXT    NOT NULL,
    notes             TEXT,
    booked_by         TEXT    NOT NULL CHECK (booked_by IN ('GUARDIAN', 'TUTOR')),
    status            TEXT    NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'COMPLETED', 'CANCELLED')),
    created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Public pre-recorded intro classes shown in the guardian's Demo Session Hub.
CREATE TABLE sample_classes (
    class_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id   INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    title      TEXT    NOT NULL,
    duration   TEXT    NOT NULL                          -- e.g. '05:40'
);

-- The tutor's recurring weekly timetable.
CREATE TABLE schedule_slots (
    slot_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id     INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    day_of_week  INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),   -- 0 = Sunday
    start_time   TEXT    NOT NULL,                       -- 'HH:MM'
    end_time     TEXT    NOT NULL,
    title        TEXT    NOT NULL,
    location     TEXT,
    CHECK (end_time > start_time)
);

-- ---------------------------------------------------------------------
--  Communication & feedback
-- ---------------------------------------------------------------------

CREATE TABLE messages (
    message_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    guardian_id  INTEGER NOT NULL REFERENCES guardians(guardian_id) ON DELETE CASCADE,
    tutor_id     INTEGER NOT NULL REFERENCES tutors(tutor_id)       ON DELETE CASCADE,
    sender       TEXT    NOT NULL CHECK (sender IN ('GUARDIAN', 'TUTOR')),
    body         TEXT    NOT NULL,
    job_id       INTEGER REFERENCES tuition_jobs(job_id) ON DELETE SET NULL,
    is_read      INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    sent_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Ratings left by guardians. A tutor's rating = AVG(rating).
CREATE TABLE reviews (
    review_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    guardian_id  INTEGER NOT NULL REFERENCES guardians(guardian_id) ON DELETE CASCADE,
    tutor_id     INTEGER NOT NULL REFERENCES tutors(tutor_id)       ON DELETE CASCADE,
    rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment      TEXT,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Bell-icon notifications for any user.
CREATE TABLE notifications (
    notification_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    title            TEXT    NOT NULL,
    body             TEXT    NOT NULL,
    link_tab         TEXT,                               -- portal tab to open when clicked
    is_read          INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
--  Money
-- ---------------------------------------------------------------------

CREATE TABLE payments (
    payment_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id     INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    guardian_id  INTEGER          REFERENCES guardians(guardian_id) ON DELETE SET NULL,
    job_id       INTEGER          REFERENCES tuition_jobs(job_id)   ON DELETE SET NULL,
    description  TEXT    NOT NULL,
    amount       INTEGER NOT NULL CHECK (amount > 0),
    paid_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE withdrawals (
    withdrawal_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    tutor_id       INTEGER NOT NULL REFERENCES tutors(tutor_id) ON DELETE CASCADE,
    amount         INTEGER NOT NULL CHECK (amount > 0),
    method         TEXT    NOT NULL DEFAULT 'bKash/Nagad',
    status         TEXT    NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'PAID', 'FAILED')),
    requested_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
--  Indexes (columns used in WHERE / JOIN)
-- ---------------------------------------------------------------------
CREATE INDEX idx_otp_user            ON otp_codes(user_id);
CREATE INDEX idx_sessions_user       ON sessions(user_id);
CREATE INDEX idx_education_tutor     ON tutor_education(tutor_id);
CREATE INDEX idx_verif_tutor         ON verification_requests(tutor_id);
CREATE INDEX idx_verif_status        ON verification_requests(status);
CREATE INDEX idx_docs_request        ON verification_documents(request_id);
CREATE INDEX idx_jobs_guardian       ON tuition_jobs(guardian_id);
CREATE INDEX idx_jobs_status         ON tuition_jobs(status);
CREATE INDEX idx_apps_job            ON job_applications(job_id);
CREATE INDEX idx_apps_tutor          ON job_applications(tutor_id);
CREATE INDEX idx_demo_tutor          ON demo_sessions(tutor_id);
CREATE INDEX idx_demo_guardian       ON demo_sessions(guardian_id);
CREATE INDEX idx_schedule_tutor      ON schedule_slots(tutor_id, day_of_week);
CREATE INDEX idx_msgs_conversation   ON messages(guardian_id, tutor_id);
CREATE INDEX idx_reviews_tutor       ON reviews(tutor_id);
CREATE INDEX idx_notifications_user  ON notifications(user_id);
CREATE INDEX idx_payments_tutor      ON payments(tutor_id);
CREATE INDEX idx_withdrawals_tutor   ON withdrawals(tutor_id);

-- ---------------------------------------------------------------------
--  Views
-- ---------------------------------------------------------------------

-- A job posting with its guardian, assigned tutor and number of applicants.
CREATE VIEW v_job_listings AS
SELECT  j.job_id,
        'JOB-' || j.job_id                         AS job_code,
        g.full_name                                AS guardian_name,
        j.subject, j.class_level, j.monthly_budget, j.location, j.teaching_mode, j.status,
        t.full_name                                AS assigned_tutor,
        (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.job_id) AS applicants,
        j.created_at
FROM    tuition_jobs j
JOIN    users g      ON g.user_id = j.guardian_id
LEFT JOIN users t    ON t.user_id = j.assigned_tutor_id;

-- Tutor card data used by search pages: profile + subjects + average rating.
CREATE VIEW v_tutor_cards AS
SELECT  t.tutor_id, u.full_name, u.email, u.phone, u.location, t.university, t.department, t.gender, t.bio,
        t.preferred_classes, t.preferred_areas, t.teaching_mode, t.mediums, t.hourly_rate, t.expected_salary,
        t.experience_years, t.is_verified, u.created_at,
        (SELECT GROUP_CONCAT(s.name, '|') FROM tutor_subjects ts JOIN subjects s ON s.subject_id = ts.subject_id
          WHERE ts.tutor_id = t.tutor_id)                                     AS subjects,
        (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.tutor_id = t.tutor_id) AS rating,
        (SELECT COUNT(*) FROM reviews r WHERE r.tutor_id = t.tutor_id)        AS review_count,
        (SELECT COUNT(*) FROM job_applications a WHERE a.tutor_id = t.tutor_id AND a.status = 'HIRED') AS tuitions_done
FROM    tutors t
JOIN    users u ON u.user_id = t.tutor_id;

-- =====================================================================
--  @v2  Added after the merge: saved tutors (with notes), user reports,
--       announcements. An existing v1 database gets this block added
--       on start-up (see db/database.js), so no data is lost.
-- =====================================================================

-- Tutors a guardian saved to look at later, with a private note.
CREATE TABLE saved_tutors (
    guardian_id  INTEGER NOT NULL REFERENCES guardians(guardian_id) ON DELETE CASCADE,
    tutor_id     INTEGER NOT NULL REFERENCES tutors(tutor_id)       ON DELETE CASCADE,
    note         TEXT,                                   -- only the guardian sees this
    saved_at     TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (guardian_id, tutor_id)
);

-- A guardian reporting a tutor, or a tutor reporting a guardian. Reviewed by an admin.
CREATE TABLE user_reports (
    report_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id  INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    reported_id  INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    reason       TEXT    NOT NULL CHECK (reason IN ('Fake profile', 'Rude or unsafe behaviour', 'Spam or scam',
                                                    'Payment problem', 'Did not show up', 'Other')),
    details      TEXT,
    status       TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
    admin_note   TEXT,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    reviewed_at  TEXT,
    CHECK (reporter_id <> reported_id)
);

-- Site-wide messages from the admin, shown as a banner at the top of the pages.
CREATE TABLE announcements (
    announcement_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    message          TEXT    NOT NULL,
    level            TEXT    NOT NULL DEFAULT 'INFO' CHECK (level IN ('INFO', 'WARNING')),
    audience         TEXT    NOT NULL DEFAULT 'ALL'  CHECK (audience IN ('ALL', 'GUARDIAN', 'TUTOR')),
    is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    ends_at          TEXT,                               -- hidden after this time (NULL = until turned off)
    created_by       INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_saved_tutor         ON saved_tutors(tutor_id);
CREATE INDEX idx_reports_status      ON user_reports(status);
CREATE INDEX idx_reports_reported    ON user_reports(reported_id);
CREATE INDEX idx_announcements_live  ON announcements(is_active);
