# ร่าง schema

ร่างสำหรับทบทวน ยังไม่ใช่ migration จริง กลุ่มบุคลากรร่างแล้ว
กลุ่มที่เหลือร่างต่อจากผล grill ใน [decisions.md](decisions.md)

## หลักที่ใช้

- SQL ตรงๆ เป็นไฟล์ migration ตาม `docs/adr/0002-raw-sql-wrangler-migrations.md`
- ทุกตารางอ้างคนด้วย `staff.id` เท่านั้น
- ค่าที่อนุญาตคุมด้วย `CHECK` และกติกาที่ต้องไม่ซ้ำคุมด้วย unique index
- เวลาที่ระบบบันทึกเอง เช่น เวลาสร้างและเวลาอนุมัติ เก็บเป็นข้อความ ISO-8601 แบบ UTC
- วันที่และเวลาที่คนกรอก เช่น วันและเวลาของงาน วันลา และวันหยุด เก็บตามเวลาไทย
  เป็น `YYYY-MM-DD` และ `HH:MM` เพราะงานหลายวันใช้เวลาเดียวกันทุกวัน (ข้อ 5)
- รายการตัวเลือกที่ระบบเดิมเก็บแบบคั่นด้วยจุลภาค แยกเป็นตาราง
- ไม่ลบแถวที่ตารางอื่นอ้างถึง ใช้สถานะแทน
- แถวที่นำเข้าเก็บรหัสเดิมจากระบบต้นทางไว้ เพื่อตรวจย้อนได้

D1 บังคับ foreign key ให้อยู่แล้วโดยไม่ต้องตั้งค่า ส่วน `STRICT` ยังไม่ได้ทดสอบบน D1 จริง
ต้องยืนยันด้วยชุดทดสอบของ Worker ตอนเขียน migration

## กลุ่มบุคลากร

```sql
CREATE TABLE departments (            -- กลุ่มงาน
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE employment_types (       -- ประเภทบุคลากร ใช้จับคู่โควตาลา
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
) STRICT;

CREATE TABLE staff (
  id                 INTEGER PRIMARY KEY,
  staff_code         TEXT    NOT NULL UNIQUE COLLATE NOCASE,   -- เช่น S2-1234
  prefix             TEXT    NOT NULL,
  first_name         TEXT    NOT NULL,
  last_name          TEXT    NOT NULL,
  department_id      INTEGER REFERENCES departments(id),       -- NULL = ไม่สังกัดกลุ่มงาน
  position           TEXT    NOT NULL,                         -- ตำแหน่งจริงตามสายงาน
  employment_type_id INTEGER NOT NULL REFERENCES employment_types(id),
  birth_date         TEXT    CHECK (birth_date IS NULL OR birth_date IS date(birth_date)),
  status             TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE staff_assigned_positions (   -- ตำแหน่งที่ได้รับมอบหมาย คนหนึ่งมีได้หลายแถว
  id         INTEGER PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  title      TEXT    NOT NULL CHECK (length(trim(title)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,   -- น้อยสุด = ตำแหน่งหลัก
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (staff_id, title)
) STRICT;

CREATE TABLE line_bindings (          -- คำขอผูก LINE ทุกครั้ง เก็บเป็นประวัติ
  id                   INTEGER PRIMARY KEY,
  staff_id             INTEGER NOT NULL REFERENCES staff(id),
  line_user_id         TEXT    NOT NULL,
  line_display_name    TEXT    NOT NULL DEFAULT '',
  status               TEXT    NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  request_id           TEXT    NOT NULL UNIQUE,                -- กันส่งคำขอซ้ำ
  requested_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  reviewed_by_staff_id INTEGER REFERENCES staff(id),
  reviewed_at          TEXT,
  review_note          TEXT    NOT NULL DEFAULT ''
) STRICT;
CREATE UNIQUE INDEX line_bindings_approved_staff ON line_bindings(staff_id)     WHERE status = 'approved';
CREATE UNIQUE INDEX line_bindings_approved_line  ON line_bindings(line_user_id) WHERE status = 'approved';
CREATE UNIQUE INDEX line_bindings_pending_staff  ON line_bindings(staff_id)     WHERE status = 'pending';

CREATE TABLE role_grants (            -- สิทธิ์เสริมรายคน
  staff_id            INTEGER NOT NULL REFERENCES staff(id),
  role                TEXT    NOT NULL CHECK (role IN ('admin', 'schedule_manager')),
  granted_by_staff_id INTEGER REFERENCES staff(id),            -- NULL = ตั้งตอนนำเข้า
  granted_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (staff_id, role)
) STRICT, WITHOUT ROWID;
```

### เหตุผลของการออกแบบ

- **ตำแหน่งมี 2 ชนิด:** ตำแหน่งจริงตามสายงานมีทุกคน จึงอยู่ใน `staff.position`
  ส่วนตำแหน่งที่ได้รับมอบหมายมีเฉพาะบางคนและมีได้หลายตำแหน่ง จึงเป็นตารางแยก
  เช่น ตำแหน่งจริง "นักวิชาการสาธารณสุขชำนาญการพิเศษ" และได้รับมอบหมายเป็น "สาธารณสุขอำเภอสอง"
- **ตำแหน่งหลัก:** ในจุดที่แสดงได้ตำแหน่งเดียว ใช้แถวที่ `sort_order` น้อยสุด
- **ผู้บริหารสูงสุดไม่สังกัดกลุ่มงาน:** `department_id` จึงว่างได้ ไม่สร้างกลุ่มงานปลอม
- **ระดับไม่แยกช่อง:** "ชำนาญการ" หรือ "ปฏิบัติการ" เก็บรวมในชื่อตำแหน่งจริง
  เพราะพนักงานราชการและลูกจ้างไม่มีระดับ
- **การผูก LINE เป็นแถว:** มีประวัติทุกคำขอ และรองรับคนที่เปลี่ยนบัญชี LINE
  index 3 ตัวบังคับว่าบุคลากรหนึ่งคนผูกได้บัญชีเดียว บัญชี LINE หนึ่งบัญชีผูกได้คนเดียว
  และมีคำขอค้างได้ครั้งละหนึ่ง
- **สิทธิ์เป็นแถว:** การถอนสิทธิ์คือลบแถว แล้วบันทึกลง audit log
- **ไม่ลบบุคลากร:** คนที่ย้ายออกเปลี่ยนเป็น `inactive` เพราะงานและใบลาเก่ายังอ้างถึง
- **รหัสบุคลากรไม่สนตัวพิมพ์:** ข้อมูลเดิมมีทั้งตัวพิมพ์เล็กและพิมพ์ใหญ่
- **ผู้อนุมัติใบลาไม่อยู่ในกลุ่มนี้:** มาจากสายอนุมัติในกลุ่มใบลา

### ข้อที่ยืนยันแล้วจาก grill

- วันเกิด: เก็บวันเดือนปีเต็ม เจ้าหน้าที่คนอื่นเห็นแค่วันกับเดือน ปีเกิดเห็นเฉพาะ admin (ข้อ 22)
- ตาราง `sessions` อยู่ในกลุ่มส่วนกลาง เก็บค่าแฮชของ session รหัสบุคลากร และเวลาหมดอายุ (ข้อ 17 และ 50)
- `role_grants.granted_by_staff_id` ว่างได้สองกรณี คือตั้งตอนนำเข้า และตั้งด้วยคำสั่งของเจ้าของระบบ (ข้อ 18 และ 39)

### การนำเข้า

- 3 คนที่ชีตเดิมใส่ตำแหน่งที่ได้รับมอบหมายไว้ ต้องเติมตำแหน่งจริง
  และตำแหน่งที่ได้รับมอบหมายอื่นก่อนนำเข้า
- ผู้ดูแลระบบในชีต Settings กลายเป็นแถวใน `role_grants`
- แถวที่ผูก LINE แล้วในชีต Staff กลายเป็นแถวสถานะ `approved` ใน `line_bindings`

## กลุ่มที่ยังไม่ได้ร่าง

| กลุ่ม      | ตารางที่คาดว่าจะมี                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------- |
| ตารางงาน | `tasks`, `task_assignees`, `task_attachments`                                                                           |
| ใบลา     | `leave_types`, `leave_requests`, `leave_approvals`, `approval_routes`, `leave_quota_rules`, `leave_balance_adjustments` |
| ส่วนกลาง  | `holidays`, `settings`, `audit_log`, `notifications`, `sessions`                                                        |

ข้อที่รู้แล้วสำหรับกลุ่มถัดไป:

- งานที่นำเข้าไม่มีผู้สร้าง ช่องผู้สร้างของ `tasks` จึงต้องว่างได้
- ตัวเลือก "ทุกคน" เป็นช่องติ๊กใน `tasks`
- `tasks` มีสถานะ 3 ค่า คือร่าง ยืนยันแล้ว และยกเลิก (ข้อ 2)
- `tasks` เก็บวันเริ่ม วันสิ้นสุด เวลาเริ่ม และเวลาสิ้นสุดแยกช่อง เวลาทั้งสองว่างได้ (ข้อ 5)
- `tasks` มีรหัสสาธารณะแบบสุ่มสำหรับ API แยกจากรหัสภายใน (ข้อ 42)
- ต้องมี index ตามวันที่ของงาน เพราะ API ดึงเป็นช่วงเดือน (ข้อ 43)
- สายอนุมัติต้องระบุว่าผู้อนุมัติลงนามในตำแหน่งไหน และใบลาบันทึกข้อความตำแหน่งไว้ตอนอนุมัติ
  เพื่อให้ใบเก่าไม่เปลี่ยนตามเมื่อตำแหน่งเปลี่ยนภายหลัง
- `notifications` แทนทั้งชีต Logs และช่องสถานะการแจ้งของใบลา
