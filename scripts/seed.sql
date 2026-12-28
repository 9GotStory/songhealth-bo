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
