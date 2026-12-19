-- =====================================================================
--  HTF sample data (merged from the sample data of every module)
--  Every account's password is "password123" ({{PASSWORD_HASH}} is filled in by db/database.js).
-- =====================================================================

-- ---------------------------------------------------------------- accounts
INSERT INTO users (user_id, role, full_name, email, phone, password_hash, location, is_phone_verified, created_at) VALUES
 -- admin
 (1,  'admin',    'HTF Admin',          'admin@htf.com',        '01700000000', '{{PASSWORD_HASH}}', 'Bashundhara, Dhaka', 1, datetime('now', '-120 days')),
 -- guardians / students
 (2,  'guardian', 'Rehana Parveen',     'rehana@example.com',   '01711111111', '{{PASSWORD_HASH}}', 'Dhanmondi, Dhaka',   1, datetime('now', '-60 days')),
 (3,  'guardian', 'Kamrul Hasan',       'kamrul@example.com',   '01722222222', '{{PASSWORD_HASH}}', 'Mirpur, Dhaka',      1, datetime('now', '-55 days')),
 (4,  'guardian', 'Shirin Akter',       'shirin@example.com',   '01733333333', '{{PASSWORD_HASH}}', 'Uttara, Dhaka',      1, datetime('now', '-50 days')),
 (5,  'guardian', 'Mahbub Alam',        'mahbub@example.com',   '01744444444', '{{PASSWORD_HASH}}', 'Gulshan, Dhaka',     1, datetime('now', '-45 days')),
 (6,  'guardian', 'Tanvir Alam',        'tanviralam@example.com','01755555555','{{PASSWORD_HASH}}', 'Mirpur 10, Dhaka',   1, datetime('now', '-40 days')),
 (7,  'guardian', 'Rahim Ahmed',        'rahim@example.com',    '01766666666', '{{PASSWORD_HASH}}', 'Dhanmondi, Dhaka',   1, datetime('now', '-10 days')),
 -- tutors
 (10, 'tutor',    'Apurbo',             'apurbo@example.com',   '01811111110', '{{PASSWORD_HASH}}', 'Dhaka',              1, datetime('now', '-90 days')),
 (11, 'tutor',    'Arif Hossain',       'arif@example.com',     '01811111111', '{{PASSWORD_HASH}}', 'Dhanmondi',          1, datetime('now', '-80 days')),
 (12, 'tutor',    'Nusrat Jahan',       'nusrat@example.com',   '01811111112', '{{PASSWORD_HASH}}', 'Mirpur',             1, datetime('now', '-75 days')),
 (13, 'tutor',    'Dr. Farhana Islam',  'farhana@example.com',  '01811111113', '{{PASSWORD_HASH}}', 'Uttara',             1, datetime('now', '-100 days')),
 (14, 'tutor',    'Tanvir Ahmed',       'tanvir@example.com',   '01811111114', '{{PASSWORD_HASH}}', 'Dhanmondi',          1, datetime('now', '-70 days')),
 (15, 'tutor',    'Maliha Chowdhury',   'maliha@example.com',   '01811111115', '{{PASSWORD_HASH}}', 'Gulshan',            1, datetime('now', '-65 days')),
 (16, 'tutor',    'Sabbir Rahman',      'sabbir@example.com',   '01811111116', '{{PASSWORD_HASH}}', 'Bashundhara',        1, datetime('now', '-6 days')),
 (17, 'tutor',    'Sadman Sakib',       'sadman@example.com',   '01811111117', '{{PASSWORD_HASH}}', 'Mohammadpur',        1, datetime('now', '-5 days')),
 (18, 'tutor',    'Tasnim Ahmed',       'tasnim@example.com',   '01811111118', '{{PASSWORD_HASH}}', 'Mirpur',             1, datetime('now', '-2 days')),
 (19, 'tutor',    'Rakib Hasan',        'rakib@example.com',    '01811111119', '{{PASSWORD_HASH}}', 'Uttara',             1, datetime('now', '-1 days')),
 (20, 'tutor',    'Mahmudur Rahman',    'mahmud@example.com',   '01811111120', '{{PASSWORD_HASH}}', 'Gulshan',            1, datetime('now', '-45 days'));

INSERT INTO guardians (guardian_id, student_class, avatar_url) VALUES
 (2, 'Class 10', 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&auto=format&fit=crop&q=80'),
 (3, 'HSC 1st Year', NULL),
 (4, 'Class 8', NULL),
 (5, 'O-Levels', NULL),
 (6, 'Class 10', NULL),
 (7, 'Class 7', NULL);

INSERT INTO tutors (tutor_id, university, department, gender, bio, preferred_classes, preferred_areas, teaching_mode, mediums,
                    hourly_rate, expected_salary, experience_years, is_verified) VALUES
 (10, 'NSU', 'CSE', 'Male',
      'CSE undergraduate at North South University. I enjoy making Math and Physics simple with lots of practice problems.',
      'Class 8 - HSC', 'Dhanmondi, Mirpur, Mohammadpur', 'Both', 'Bangla Medium, English Version', 450, 8000, 2, 1),
 (11, 'BUET', 'CSE', 'Male',
      'Dedicated tutor specializing in Physics and Higher Mathematics for Class 9-12 and admission examinees.',
      'Class 9-10 (SSC), HSC, Admission', 'Dhanmondi, Mohammadpur', 'Home Tutoring', 'Bangla Medium, English Version', 500, 12000, 4, 1),
 (12, 'Dhaka University', 'English Literature', 'Female',
      'English literature graduate. Focuses on grammar, composition and spoken English for SSC/HSC students.',
      'Class 6-8 (JSC), Class 9-10 (SSC), HSC', 'Mirpur, Uttara', 'Both', 'Bangla Medium, English Medium', 400, 8000, 3, 1),
 (13, 'Dhaka Medical College', 'MBBS', 'Female',
      'Medical doctor teaching Biology and Chemistry with clear diagrams and exam-focused notes.',
      'Class 9-10 (SSC), HSC, Medical Admission', 'Uttara, Dhanmondi', 'Both', 'Bangla Medium, English Version', 700, 15000, 6, 1),
 (14, 'BUET', 'Mechanical Engineering', 'Male',
      'Mechanical engineering student. Makes Physics practical with real-life examples. Also teaches ICT.',
      'Class 8 (JSC), Class 9-10 (SSC), HSC', 'Dhanmondi, Lalmatia', 'Online 1-on-1', 'Bangla Medium', 450, 9000, 2, 1),
 (15, 'BRAC University', 'English', 'Female',
      'O/A-Level English and ICT tutor with 4 years of experience in English-medium schools.',
      'O-Levels, A-Levels, Class 9-10 (SSC)', 'Gulshan, Banani', 'Both', 'English Medium', 550, 14000, 4, 1),
 (16, 'North South University', 'BBA', 'Male',
      'Business student teaching Accounting and General Math. Verification documents under review.',
      'Class 6-8 (JSC), Class 9-10 (SSC)', 'Bashundhara, Badda', 'Home Tutoring', 'Bangla Medium', 350, 6000, 1, 0),
 (17, 'North South University', 'BBA / Finance', 'Male',
      'Finance major. Teaches Accounting and Economics for SSC, HSC and O-Levels.',
      'Class 9-10 (SSC), HSC, O-Levels', 'Mohammadpur, Dhanmondi', 'Both', 'Bangla Medium, English Medium', 450, 8000, 1, 0),
 (18, 'BRAC University', 'Electrical & Electronic Engineering', 'Female',
      'EEE student who loves teaching Math and Physics to junior classes.',
      'Class 1-5, Class 6-8 (JSC)', 'Mirpur, Kafrul', 'Home Tutoring', 'Bangla Medium', 450, 5000, 1, 0),
 (19, 'IUT', 'Mechanical Engineering', 'Male',
      'IUT student preparing HSC and admission candidates in Higher Math and ICT.',
      'HSC, Admission', 'Uttara, Tongi', 'Online 1-on-1', 'Bangla Medium, English Version', 400, 7000, 1, 0),
 (20, 'Dhaka University', 'Physics', 'Male',
      'Physics graduate with 5 years of HSC and A-Level teaching experience.',
      'HSC, A-Levels, Admission', 'Gulshan, Banani, Badda', 'Both', 'English Medium, English Version', 550, 13000, 5, 1);

INSERT INTO subjects (subject_id, name) VALUES
 (1, 'Higher Math'), (2, 'Physics'), (3, 'Chemistry'), (4, 'ICT'), (5, 'English'), (6, 'Grammar'),
 (7, 'Biology'), (8, 'Accounting'), (9, 'General Math'), (10, 'Economics'), (11, 'English Literature'), (12, 'Bangla');

INSERT INTO tutor_subjects (tutor_id, subject_id) VALUES
 (10, 1), (10, 2), (10, 3), (10, 4),
 (11, 1), (11, 2), (11, 4),
 (12, 5), (12, 6), (12, 11),
 (13, 7), (13, 3),
 (14, 2), (14, 4),
 (15, 5), (15, 4),
 (16, 8), (16, 9),
 (17, 8), (17, 10),
 (18, 9), (18, 2),
 (19, 1), (19, 4),
 (20, 2), (20, 1);

INSERT INTO tutor_education (tutor_id, degree, institution, major, result, passing_year) VALUES
 (10, 'SSC',        'Dhaka Residential Model College', 'Science',          'GPA 5.00',            2020),
 (10, 'HSC',        'Notre Dame College',              'Science',          'GPA 5.00',            2022),
 (10, 'BSc in CSE', 'North South University',          'Computer Science', 'CGPA 3.60 (running)', NULL),
 (11, 'BSc in CSE', 'BUET',                            'Computer Science', 'CGPA 3.75 (running)', NULL),
 (13, 'MBBS',       'Dhaka Medical College',           'Medicine',         'Passed',              2019);

-- ---------------------------------------------------------------- verification
INSERT INTO verification_requests (request_id, tutor_id, document_type, document_number, status, admin_note, submitted_at, reviewed_at) VALUES
 (1, 10, 'Student ID',  '2211234042',    'APPROVED', 'Student ID matches NSU records.', datetime('now', '-20 days'), datetime('now', '-19 days')),
 (2, 11, 'National ID', '1995123456789', 'APPROVED', 'Document verified.',              datetime('now', '-78 days'), datetime('now', '-77 days')),
 (3, 12, 'National ID', '1996223456789', 'APPROVED', 'Document verified.',              datetime('now', '-73 days'), datetime('now', '-72 days')),
 (4, 13, 'National ID', '1990323456789', 'APPROVED', 'NID + BMDC registration checked.', datetime('now', '-98 days'), datetime('now', '-97 days')),
 (5, 14, 'Student ID',  '1810045',       'APPROVED', 'Document verified.',              datetime('now', '-68 days'), datetime('now', '-67 days')),
 (6, 15, 'Passport',    'BX0912345',     'APPROVED', 'Document verified.',              datetime('now', '-63 days'), datetime('now', '-62 days')),
 (7, 20, 'National ID', '1992723456789', 'APPROVED', 'Graduation certificate checked.', datetime('now', '-44 days'), datetime('now', '-43 days')),
 (8, 16, 'National ID', NULL,            'PENDING',  NULL, datetime('now', '-1 days'),    NULL),
 (9, 17, 'National ID', NULL,            'PENDING',  NULL, datetime('now', '-20 hours'),  NULL),
 (10, 18, 'National ID', NULL,           'PENDING',  NULL, datetime('now', '-5 hours'),   NULL),
 (11, 19, 'Student ID', '190011223',     'PENDING',  NULL, datetime('now', '-30 minutes'), NULL);

-- stored_file is NULL for sample rows (no real file); uploads made in the app store a real file
INSERT INTO verification_documents (request_id, doc_label, original_name, stored_file) VALUES
 (1, 'Front side', 'NSU_STUDENT_ID_FRONT.JPG', NULL),
 (2, 'National ID (NID)', 'NID_ARIF.PDF', NULL),
 (2, 'University ID / Certificate', 'BUET_STUDENT_ID.JPG', NULL),
 (3, 'National ID (NID)', 'NID_NUSRAT.PDF', NULL),
 (3, 'University ID / Certificate', 'DU_STUDENT_ID.JPG', NULL),
 (4, 'National ID (NID)', 'NID_FARHANA.PDF', NULL),
 (4, 'University ID / Certificate', 'BMDC_REG.PDF', NULL),
 (5, 'Front side', 'BUET_ID_TANVIR.JPG', NULL),
 (6, 'Front side', 'PASSPORT_MALIHA.PDF', NULL),
 (7, 'National ID (NID)', 'NID_MAHMUD.PDF', NULL),
 (7, 'University ID / Certificate', 'DU_GRAD_CERT.PDF', NULL),
 (8, 'National ID (NID)', 'NID_SABBIR.PDF', NULL),
 (8, 'University ID / Certificate', 'NSU_TRANSCRIPT.PDF', NULL),
 (9, 'National ID (NID)', 'NID_SADMAN.PDF', NULL),
 (9, 'University ID / Certificate', 'NSU_STUDENT_ID.JPG', NULL),
 (10, 'National ID (NID)', 'NID_TASNIM.PDF', NULL),
 (10, 'University ID / Certificate', 'BRACU_STUDENT_ID.JPG', NULL),
 (11, 'Front side', 'IUT_STUDENT_ID_FRONT.JPG', NULL),
 (11, 'Back side', 'IUT_STUDENT_ID_BACK.JPG', NULL);

-- ---------------------------------------------------------------- jobs (shown as JOB-<id>)
INSERT INTO tuition_jobs (job_id, guardian_id, subject, class_level, monthly_budget, preferred_gender, location, teaching_mode, status, assigned_tutor_id, created_at) VALUES
 (870, 2, 'Biology',               'Class 10 (SSC)', 9000,  'Any',    'Dhanmondi, Dhaka', 'Home Tutoring', 'ASSIGNED', 13,   datetime('now', '-40 days')),
 (901, 2, 'Higher Math & Physics', 'Class 10 (SSC)', 8000,  'Any',    'Dhanmondi, Dhaka', 'Home Tutoring', 'OPEN',     NULL, datetime('now', '-3 days')),
 (902, 6, 'General Math & ICT',    'Class 8 (JSC)',  6000,  'Any',    'Mirpur 10, Dhaka', 'Home Tutoring', 'OPEN',     NULL, datetime('now', '-5 hours')),
 (903, 3, 'Chemistry & Physics',   'HSC 1st Year',   10000, 'Any',    'Mirpur DOHS',      'Online 1-on-1', 'ASSIGNED', 10,   datetime('now', '-30 days')),
 (904, 5, 'Higher Math Calculus',  'HSC 2nd Year',   12000, 'Any',    'Gulshan 2, Dhaka', 'Home Tutoring', 'OPEN',     NULL, datetime('now', '-2 days')),
 (905, 2, 'English & Chemistry',   'Class 10 (SSC)', 7500,  'Female', 'Dhanmondi, Dhaka', 'Online 1-on-1', 'OPEN',     NULL, datetime('now', '-1 days')),
 (906, 4, 'General English & ICT', 'Class 8 (JSC)',  6000,  'Any',    'Uttara Sector 4',  'Home Tutoring', 'ASSIGNED', 12,   datetime('now', '-20 days')),
 (907, 7, 'All Science Subjects',  'Class 7',        5500,  'Any',    'Dhanmondi, Dhaka', 'Home Tutoring', 'OPEN',     NULL, datetime('now', '-1 days')),
 (908, 5, 'A-Level Chemistry',     'A-Levels',       12000, 'Any',    'Gulshan 2, Dhaka', 'Home Tutoring', 'OPEN',     NULL, datetime('now', '-4 days'));

INSERT INTO job_applications (job_id, tutor_id, expected_fee, availability, proposal_note, status, applied_at) VALUES
 (870, 13, 9000,  '3 Days/Week (5 PM - 6 PM)', 'Biology is my specialty. I will follow the SSC board syllabus closely.', 'HIRED',       datetime('now', '-38 days')),
 (901, 10, 8000,  '3 Days/Week (4 PM - 6 PM)', 'I am a CSE student at NSU with 2 years of SSC Math & Physics tutoring experience.', 'PENDING', datetime('now', '-1 hours')),
 (901, 11, 8000,  '4 Days/Week (Evening)',     'BUET CSE student. I have taught 10+ SSC candidates Higher Math.', 'PENDING',     datetime('now', '-10 minutes')),
 (901, 14, 7500,  '3 Days/Week (After 5 PM)',  'I make Physics practical with real-life examples.', 'SHORTLISTED', datetime('now', '-2 days')),
 (901, 12, 8000,  'Weekends',                  'Can also help with English if needed.', 'PENDING',     datetime('now', '-2 days')),
 (901, 15, 8500,  '2 Days/Week',               'Experienced with board exam preparation.', 'PENDING',     datetime('now', '-1 days')),
 (903, 10, 10000, '3 Days/Week (7 PM - 8 PM)', 'Comfortable teaching HSC Chemistry & Physics online with a digital whiteboard.', 'HIRED', datetime('now', '-29 days')),
 (904, 20, 12000, '3 Days/Week (Morning)',     'Physics graduate, strong in Calculus.', 'PENDING',     datetime('now', '-1 days')),
 (905, 12, 7500,  '3 Days/Week (Online)',      'Happy to do a free trial class online.', 'PENDING',   datetime('now', '-20 hours')),
 (905, 13, 7500,  '2 Days/Week (Online)',      'Chemistry with clear diagrams and notes.', 'PENDING', datetime('now', '-12 hours')),
 (905, 15, 8000,  '3 Days/Week (Online)',      'English-medium background, very patient.', 'PENDING', datetime('now', '-5 hours')),
 (906, 12, 6000,  '3 Days/Week',               'Grammar and composition focused.', 'HIRED',     datetime('now', '-18 days')),
 (908, 13, 12000, '2 Days/Week',               'A-Level Chemistry with past papers.', 'PENDING', datetime('now', '-3 days'));

-- ---------------------------------------------------------------- demo classes & timetable
INSERT INTO demo_sessions (tutor_id, guardian_id, job_id, title, scheduled_at, duration_minutes, mode, location_or_link, notes, booked_by, status) VALUES
 (14, 2, NULL, 'Class 10 Physics: Mechanics & Force Demo', strftime('%Y-%m-%d 17:00', 'now', 'localtime'), 60,
      'Online 1-on-1', 'https://meet.google.com/htf-demo-phy', NULL, 'GUARDIAN', 'SCHEDULED'),
 (10, 2, 901,  'Higher Math & Physics Demo (JOB-901)', strftime('%Y-%m-%d 18:00', 'now', 'localtime', '+2 days'), 60,
      'Home Tutoring', 'House 12, Road 5, Dhanmondi', 'Bring SSC Higher Math test papers.', 'TUTOR', 'SCHEDULED'),
 (10, 3, 903,  'Chemistry & Physics Demo (JOB-903)', strftime('%Y-%m-%d 19:00', 'now', 'localtime', '-32 days'), 45,
      'Online 1-on-1', 'https://meet.google.com/abc-defg-hij', 'Covered Chemistry chapter 3 basics.', 'TUTOR', 'COMPLETED'),
 (20, 5, 904,  'Calculus Demo (JOB-904)', strftime('%Y-%m-%d 10:00', 'now', 'localtime', '+3 days'), 60,
      'Home Tutoring', 'Road 90, Gulshan 2', NULL, 'TUTOR', 'SCHEDULED'),
 (12, 4, 906,  'English & ICT Demo (JOB-906)', strftime('%Y-%m-%d 16:00', 'now', 'localtime', '-19 days'), 60,
      'Home Tutoring', 'Uttara Sector 4', NULL, 'TUTOR', 'COMPLETED');

INSERT INTO sample_classes (tutor_id, title, duration) VALUES
 (11, 'Higher Math - Calculus Intro',   '05:40'),
 (13, 'Organic Chemistry Shortcuts',    '08:15'),
 (12, 'Grammar & Sentence Composition', '04:20');

-- 0 = Sunday ... 6 = Saturday
INSERT INTO schedule_slots (tutor_id, day_of_week, start_time, end_time, title, location) VALUES
 (10, 0, '16:00', '17:30', 'Class 10 Chemistry - Tanvir Alam',    'Mirpur'),
 (10, 2, '16:00', '17:30', 'Class 10 Chemistry - Tanvir Alam',    'Mirpur'),
 (10, 4, '16:00', '17:30', 'Class 10 Chemistry - Tanvir Alam',    'Mirpur'),
 (10, 1, '19:00', '20:30', 'HSC Chemistry & Physics - Kamrul Hasan', 'Online (Google Meet)'),
 (10, 3, '19:00', '20:30', 'HSC Chemistry & Physics - Kamrul Hasan', 'Online (Google Meet)'),
 (10, 6, '10:00', '11:30', 'HSC Chemistry & Physics - Kamrul Hasan', 'Online (Google Meet)');

-- ---------------------------------------------------------------- messages, reviews, notifications
INSERT INTO messages (guardian_id, tutor_id, sender, body, job_id, is_read, sent_at) VALUES
 (2, 11, 'TUTOR',    'Assalamu Alaikum. I saw your request for Class 10 Higher Math. I have 3 years experience teaching SSC candidates.', 901, 1, datetime('now', '-2 hours')),
 (2, 11, 'GUARDIAN', 'Walaikum Assalam Arif. What days are you available in Dhanmondi?', 901, 1, datetime('now', '-117 minutes')),
 (2, 11, 'TUTOR',    'I am free on Sunday, Tuesday and Thursday evenings.', 901, 0, datetime('now', '-30 minutes')),
 (2, 12, 'TUTOR',    'Hello! I applied for the English & Chemistry job. Happy to do a free trial class online.', 905, 0, datetime('now', '-20 hours')),
 (2, 13, 'TUTOR',    'Your daughter did very well in this week''s Biology test. We will start Genetics next class.', 870, 0, datetime('now', '-1 days')),
 (2, 10, 'TUTOR',    'Hello, I applied for JOB-901 (Higher Math & Physics). I have scheduled a demo class at your home, please let me know if the time suits you.', 901, 1, datetime('now', '-50 minutes')),
 (2, 10, 'GUARDIAN', 'Thank you Apurbo. The time is fine. Please bring some practice sheets.', 901, 0, datetime('now', '-40 minutes')),
 (3, 10, 'GUARDIAN', 'Can we shift Monday''s class to 7:30 PM this week?', 903, 0, datetime('now', '-3 hours'));

INSERT INTO reviews (guardian_id, tutor_id, rating, comment, created_at) VALUES
 (2, 13, 5, 'Dr. Farhana explained complex biology concepts with very neat diagrams. My daughter is very satisfied with the regular classes.', datetime('now', '-30 days')),
 (3, 13, 5, 'Excellent chemistry teacher, very punctual.', datetime('now', '-60 days')),
 (3, 11, 5, 'Arif makes Higher Math feel easy.', datetime('now', '-70 days')),
 (4, 11, 5, 'Very patient and well prepared.', datetime('now', '-80 days')),
 (5, 11, 4, 'Good teacher, sometimes a little late.', datetime('now', '-90 days')),
 (3, 12, 5, 'My son''s English writing improved a lot.', datetime('now', '-50 days')),
 (4, 12, 4, 'Good grammar lessons.', datetime('now', '-15 days')),
 (4, 14, 5, 'Physics experiments at home were a great idea!', datetime('now', '-40 days')),
 (5, 14, 4, 'Explains well but gives a lot of homework.', datetime('now', '-100 days')),
 (5, 15, 5, 'Perfect for O-Level English.', datetime('now', '-35 days')),
 (3, 10, 5, 'Apurbo explains HSC Physics step by step. Very helpful online classes.', datetime('now', '-10 days')),
 (5, 20, 5, 'Strong in Physics and very organised.', datetime('now', '-20 days'));

INSERT INTO notifications (user_id, title, body, link_tab, is_read, created_at) VALUES
 (2,  'New Tutor Applied!',   'Arif Hossain (BUET) applied for JOB-901 Higher Math & Physics.', 'jobs',  0, datetime('now', '-10 minutes')),
 (2,  'Demo Scheduled Today', 'Physics Demo with Tanvir Ahmed at 5:00 PM.',                      'demos', 0, datetime('now', '-1 hours')),
 (10, 'You were hired!',      'Kamrul Hasan hired you for JOB-903 (Chemistry & Physics).',       'jobs',  1, datetime('now', '-28 days')),
 (10, 'Verification approved','Your Student ID was verified. The verified badge is now shown to guardians.', 'verification', 1, datetime('now', '-19 days')),
 (10, 'New message',          'Rehana Parveen replied about JOB-901.',                           'messages', 0, datetime('now', '-40 minutes'));

-- ---------------------------------------------------------------- money
INSERT INTO payments (tutor_id, guardian_id, job_id, description, amount, paid_at) VALUES
 (10, 6, NULL, 'Monthly Tuition Fee - Class 10 Chemistry',   8500,  datetime('now', '-3 days')),
 (10, 3, 903,  'Monthly Tuition Fee - HSC Chemistry & Physics', 16000, datetime('now', '-1 days')),
 (13, 2, 870,  'Monthly Tuition Fee - Class 10 Biology',     9000,  datetime('now', '-8 days')),
 (12, 4, 906,  'Monthly Tuition Fee - Class 8 English & ICT', 6000, datetime('now', '-5 days'));

-- ---------------------------------------------------------------- @v2 saved tutors, reports, announcements
-- (also added to an existing v1 database when it is upgraded, if these sample users still exist)
INSERT INTO saved_tutors (guardian_id, tutor_id, note, saved_at) VALUES
 (2, 11, 'Free Sun/Tue/Thu evenings. Ask about a trial class for Higher Math.', datetime('now', '-2 days')),
 (2, 12, 'Offered a free online trial. Good for English.',                     datetime('now', '-1 days')),
 (2, 14, NULL,                                                                  datetime('now', '-5 hours'));

INSERT INTO user_reports (reporter_id, reported_id, reason, details, status, admin_note, created_at, reviewed_at) VALUES
 (3, 19, 'Did not show up', 'Booked a demo class for Saturday 5 PM but the tutor did not come or reply to messages.', 'OPEN', NULL, datetime('now', '-6 hours'), NULL),
 (12, 5, 'Payment problem', 'Guardian has not paid last month''s fee after two reminders.', 'RESOLVED', 'Talked to the guardian. Fee was paid on the next day.', datetime('now', '-9 days'), datetime('now', '-7 days'));

INSERT INTO announcements (message, level, audience, is_active, created_by, created_at) VALUES
 ('Welcome to Home Tutor Finder! Always meet tutors for a demo class before hiring.', 'INFO', 'ALL', 1, 1, datetime('now', '-3 days'));
