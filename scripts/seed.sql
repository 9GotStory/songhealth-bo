-- Fictional Staff for local development (idempotent). None of them is, or stands for, a real person.
-- This repository is public: never put real names, codes or birth dates here.

INSERT OR IGNORE INTO departments (name, sort_order) VALUES
  ('กลุ่มงานบริหารทั่วไป', 1),
  ('กลุ่มงานส่งเสริมสุขภาพ', 2),
  ('กลุ่มงานควบคุมโรค', 3);

INSERT OR IGNORE INTO employment_types (name, sort_order) VALUES
  ('ข้าราชการ', 1),
  ('พนักงานราชการ', 2),
  ('ลูกจ้างชั่วคราว', 3);

-- EX001 belongs to no department, EX002 has no Role Grant, and EX006 no longer works here.
INSERT OR IGNORE INTO staff
  (staff_code, prefix, first_name, last_name, department_id, position, employment_type_id, birth_date, status)
SELECT column1, column2, column3, column4,
       (SELECT id FROM departments WHERE name = column5), column6,
       (SELECT id FROM employment_types WHERE name = column7), column8, column9
FROM (VALUES
  ('EX001', 'นาย', 'ตัวอย่าง', 'นำทาง', NULL, 'นักวิชาการสาธารณสุขชำนาญการพิเศษ', 'ข้าราชการ', '1970-01-15', 'active'),
  ('EX002', 'นางสาว', 'สมมติ', 'ตั้งใจงาน', 'กลุ่มงานส่งเสริมสุขภาพ', 'นักวิชาการสาธารณสุขชำนาญการ', 'ข้าราชการ', '1985-04-02', 'active'),
  ('EX003', 'นาย', 'ทดลอง', 'ใจเย็น', 'กลุ่มงานควบคุมโรค', 'เจ้าพนักงานสาธารณสุขชำนาญงาน', 'ข้าราชการ', '1990-02-28', 'active'),
  ('EX004', 'นาง', 'ตัวแทน', 'ช่วยเหลือ', 'กลุ่มงานบริหารทั่วไป', 'เจ้าพนักงานธุรการปฏิบัติงาน', 'พนักงานราชการ', NULL, 'active'),
  ('EX006', 'นาย', 'จำลอง', 'ย้ายแล้ว', 'กลุ่มงานควบคุมโรค', 'นักวิชาการสาธารณสุขปฏิบัติการ', 'ข้าราชการ', '1992-11-09', 'inactive')
);

INSERT OR IGNORE INTO staff_assigned_positions (staff_id, title, sort_order)
SELECT id, 'สาธารณสุขอำเภอ', 0 FROM staff WHERE staff_code = 'EX001';

INSERT OR IGNORE INTO role_grants (staff_id, role)
SELECT id, 'admin' FROM staff WHERE staff_code = 'EX004';

INSERT OR IGNORE INTO role_grants (staff_id, role)
SELECT id, 'schedule_manager' FROM staff WHERE staff_code = 'EX003';

-- LINE Bindings to review: two accounts ask for EX002, one replaces the account that EX003 has, one
-- typed a code that matches no one, and one is for EX006, who no longer works here.
INSERT OR IGNORE INTO line_bindings
  (staff_id, entered_staff_code, line_user_id, line_display_name, status, request_id, requested_at,
   reviewed_by_staff_id, reviewed_at, review_note)
SELECT (SELECT id FROM staff WHERE staff_code = column1), column2, column3, column4, column5, column6, column7,
       (SELECT id FROM staff WHERE staff_code = column8), column9, column10
FROM (VALUES
  ('EX003', 'EX003', 'U-sample-1', 'ใจเย็น (เครื่องเก่า)', 'approved', 'sample-1', '2026-12-01T02:00:00.000Z', 'EX004', '2026-12-01T03:00:00.000Z', ''),
  ('EX003', 'EX003', 'U-sample-2', 'บัญชีแปลก', 'rejected', 'sample-2', '2026-12-02T02:00:00.000Z', 'EX004', '2026-12-02T03:00:00.000Z', 'ไม่ใช่เจ้าตัว'),
  ('EX002', 'EX002', 'U-sample-3', 'ฟ้าใส', 'pending', 'sample-3', '2026-12-20T01:15:00.000Z', NULL, NULL, ''),
  (NULL, 'EX999', 'U-sample-4', 'พิมพ์รหัสผิด', 'pending', 'sample-4', '2026-12-20T02:00:00.000Z', NULL, NULL, ''),
  ('EX002', 'ex002', 'U-sample-5', 'ฟ้าใสบัญชีใหม่', 'pending', 'sample-5', '2026-12-21T01:15:00.000Z', NULL, NULL, ''),
  ('EX003', 'EX003', 'U-sample-6', 'ใจเย็น', 'pending', 'sample-6', '2026-12-21T04:30:00.000Z', NULL, NULL, ''),
  ('EX006', 'EX006', 'U-sample-7', 'ย้ายแล้ว', 'pending', 'sample-7', '2026-12-22T06:00:00.000Z', NULL, NULL, '')
);
