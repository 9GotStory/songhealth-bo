# ร่าง schema

ร่างสำหรับทบทวน ยังไม่ใช่ migration จริง กลุ่มบุคลากรและกลุ่มตารางงานทบทวนแล้ว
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

## กลุ่มตารางงาน

ร่างและทบทวนกับเจ้าของระบบเมื่อ 28 ธ.ค. 2026 (ข้อ 59 ถึง 64 ใน decisions.md)

```sql
CREATE TABLE tasks (                  -- งาน
  id                    INTEGER PRIMARY KEY,
  public_id             TEXT    NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),  -- รหัสสุ่มสำหรับ API สาธารณะ
  title                 TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  start_date            TEXT    NOT NULL CHECK (start_date IS date(start_date)),       -- YYYY-MM-DD เวลาไทย
  end_date              TEXT    NOT NULL CHECK (end_date IS date(end_date)),           -- งานวันเดียว = วันเดียวกับวันเริ่ม
  start_time            TEXT    CHECK (start_time IS NULL OR start_time IS strftime('%H:%M', start_time)),  -- NULL = งานทั้งวัน
  end_time              TEXT    CHECK (end_time IS NULL OR end_time IS strftime('%H:%M', end_time)),
  location              TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 200),
  description           TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  status                TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  is_all_staff          INTEGER NOT NULL DEFAULT 0 CHECK (is_all_staff IN (0, 1)),     -- งานของทุกคน
  created_by_staff_id   INTEGER REFERENCES staff(id),                                  -- NULL = งานที่นำเข้า
  legacy_notion_page_id TEXT    UNIQUE,                                                -- NULL = งานที่สร้างในระบบนี้
  created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (end_date >= start_date),
  CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time))
) STRICT;
CREATE INDEX tasks_by_end_date ON tasks(end_date, start_date);

CREATE TABLE task_assignees (         -- ผู้รับผิดชอบ
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  sort_order INTEGER NOT NULL DEFAULT 0,   -- น้อยสุด = แสดงเป็นคนแรก
  PRIMARY KEY (task_id, staff_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX task_assignees_by_staff ON task_assignees(staff_id, task_id);

CREATE TABLE task_attachments (       -- รายการไฟล์แนบ ตัวไฟล์อยู่ใน Google Drive
  id                   INTEGER PRIMARY KEY,
  task_id              INTEGER REFERENCES tasks(id) ON DELETE SET NULL,   -- NULL = งานถูกลบแล้ว
  drive_file_id        TEXT    NOT NULL UNIQUE,
  file_name            TEXT    NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 255),
  mime_type            TEXT    NOT NULL CHECK (length(trim(mime_type)) > 0),
  size_bytes           INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  uploaded_by_staff_id INTEGER NOT NULL REFERENCES staff(id),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  removed_at           TEXT,                                              -- NULL = ยังใช้อยู่
  CHECK (task_id IS NOT NULL OR removed_at IS NOT NULL)
) STRICT;
CREATE INDEX task_attachments_by_task ON task_attachments(task_id) WHERE removed_at IS NULL;
```

คำสั่งดึงข้อมูลของ API สาธารณะ (ข้อ 42) ระบุช่องทีละช่องและกรองสถานะที่ฐานข้อมูล:

```sql
SELECT public_id, title, start_date, end_date, start_time, end_time, location
FROM tasks
WHERE status = 'confirmed' AND end_date >= :first_day AND start_date <= :last_day
ORDER BY start_date, start_time;
```

### เหตุผลของการออกแบบ

- **วันสิ้นสุดมีเสมอ:** งานวันเดียวเก็บวันสิ้นสุดเท่ากับวันเริ่ม การหางานในช่วงเดือนจึงใช้เงื่อนไขเดียว
  คือ "สิ้นสุดไม่ก่อนต้นช่วง และเริ่มไม่หลังปลายช่วง"
- **งานทั้งวัน:** ไม่มีช่องแยก งานที่เวลาเริ่มว่างคืองานทั้งวัน
- **เวลาสิ้นสุด:** ต้องมีเวลาเริ่มก่อน และต้องหลังเวลาเริ่ม เพราะงานหลายวันใช้เวลาเดียวกันทุกวัน (ข้อ 5)
  งานที่คร่อมเที่ยงคืนจึงบันทึกเวลาสิ้นสุดไม่ได้ ข้อมูลเดิมไม่มีงานแบบนี้ (ข้อ 59)
- **รหัสสาธารณะ:** ฐานข้อมูลสุ่มให้เองตอนเพิ่มแถว โค้ดจึงลืมใส่ไม่ได้ และไม่ผูกกับรหัสหน้า Notion
- **สถานะ:** ฐานข้อมูลคุมแค่ค่าที่อนุญาต กติกาการเปลี่ยนสถานะ (ข้อ 53) อยู่ในโมดูลสิทธิ์ของโค้ด
  งานที่ยังเป็นร่างแปลว่าไม่เคยยืนยัน เพราะถอยจากยืนยันแล้วกลับเป็นร่างไม่ได้ จึงไม่ต้องมีช่องจำว่าเคยยืนยัน
- **งานของทุกคน:** เป็นช่องติ๊กในงาน ไม่มีแถวใน `task_assignees` หน้าจอและสรุปเช้าจึงแสดงคำว่า "ทุกคน" คำเดียว
  ไม่ไล่ชื่อทั้งหน่วยงาน งานหนึ่งเลือกได้อย่างเดียวระหว่าง "ทุกคน" กับรายชื่อบุคคล โดยตรวจในโค้ดตอนบันทึก (ข้อ 61)
- **ลำดับผู้รับผิดชอบ:** เก็บใน `sort_order` ตามที่ผู้บันทึกจัดเรียง และแสดงตามลำดับนั้นทุกที่ (ข้อ 62)
  ลำดับไม่มีผลต่อสิทธิ์ และคนแรกไม่ได้มีความหมายพิเศษในระบบ
- **ผู้รับผิดชอบที่ย้ายออก:** แถวเดิมยังอยู่ งานเก่าจึงยังแสดงชื่อ การห้ามเลือกคนที่ไม่ปฏิบัติงานแล้ว
  ตรวจตอนบันทึกในโค้ด (ข้อ 10)
- **รายการสถานที่แนะนำ:** ดึงจากสถานที่ที่เคยใช้ในตาราง `tasks` ไม่มีตารางแยก
- **ประวัติการแก้ไข:** อยู่ใน `audit_log` ของกลุ่มส่วนกลาง ทุกครั้งที่เพิ่ม แก้ เปลี่ยนสถานะ หรือลบงาน
  เก็บค่าก่อนและหลัง (ข้อ 13 และ 32)
- **การลบงาน:** ลบแถวจริง โดย `audit_log` เก็บสำเนาของงานไว้ ไม่ใช้ช่องซ่อนงาน
  เพราะช่องซ่อนต้องกรองในทุกคำสั่ง ถ้าลืมหนึ่งจุด งานที่ลบแล้วจะโผล่ใน API สาธารณะ (ข้อ 60)
- **ไฟล์แนบที่เอาออก:** ตั้ง `removed_at` ก่อน แล้วจึงย้ายไฟล์ลงถังขยะของ Drive เมื่อ Drive ตอบสำเร็จจึงลบแถว
  ถ้า Drive ล้มเหลว แถวยังค้างอยู่และงานประจำวันลองใหม่ ไฟล์จึงไม่ค้างใน Drive โดยไม่มีใครรู้
- **ลบงานที่มีไฟล์แนบ:** ฐานข้อมูลไม่ยอมให้ลบงานที่ยังมีไฟล์ซึ่งไม่ได้ตั้ง `removed_at`
  โค้ดจึงต้องตั้งค่าไฟล์ทุกไฟล์ในคำสั่งชุดเดียวกับการลบงาน
- **เพดาน 10 ไฟล์ต่องานและชนิดไฟล์ที่รับ:** ตรวจในโค้ดตอนอัปโหลด (ข้อ 19)
- **ดัชนี:** `tasks_by_end_date` ใช้กับการดึงเป็นช่วงเดือน และ `task_assignees_by_staff` ใช้กับ "งานของฉัน"
  และการตรวจงานชนวันลา

ร่างนี้ลองกับ SQLite 3.54 ในเครื่องแล้ว ทั้งแถวที่ควรผ่านและแถวที่ควรถูกปฏิเสธ
ยังไม่ได้ลองบน D1 จริง

### ข้อที่ขึ้นกับเรื่องที่ยังไม่ได้ทดลอง

- `task_attachments` เขียนโดยถือว่าแถวถูกเพิ่มหลัง Drive ยืนยันว่ารับไฟล์แล้ว
  ถ้าเลือกให้เบราว์เซอร์ส่งไฟล์ไป Drive โดยตรง ต้องเพิ่มสถานะ "กำลังอัปโหลด" (ดูเรื่องที่ยังไม่ได้ตกลงใน decisions.md)
- ค่าเริ่มต้นแบบสุ่มของ `public_id` และ `STRICT` ต้องยืนยันบน D1 ด้วยชุดทดสอบของ Worker

### การนำเข้า

- 3 คนที่ชีตเดิมใส่ตำแหน่งที่ได้รับมอบหมายไว้ ต้องเติมตำแหน่งจริง
  และตำแหน่งที่ได้รับมอบหมายอื่นก่อนนำเข้า
- ผู้ดูแลระบบในชีต Settings กลายเป็นแถวใน `role_grants`
- แถวที่ผูก LINE แล้วในชีต Staff กลายเป็นแถวสถานะ `approved` ใน `line_bindings`

## กลุ่มตารางงาน

ร่างและทบทวนกับเจ้าของระบบเมื่อ 28 ธ.ค. 2026 (ข้อ 59 ถึง 64 ใน decisions.md)

```sql
CREATE TABLE tasks (                  -- งาน
  id                    INTEGER PRIMARY KEY,
  public_id             TEXT    NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),  -- รหัสสุ่มสำหรับ API สาธารณะ
  title                 TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  start_date            TEXT    NOT NULL CHECK (start_date IS date(start_date)),       -- YYYY-MM-DD เวลาไทย
  end_date              TEXT    NOT NULL CHECK (end_date IS date(end_date)),           -- งานวันเดียว = วันเดียวกับวันเริ่ม
  start_time            TEXT    CHECK (start_time IS NULL OR start_time IS strftime('%H:%M', start_time)),  -- NULL = งานทั้งวัน
  end_time              TEXT    CHECK (end_time IS NULL OR end_time IS strftime('%H:%M', end_time)),
  location              TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 200),
  description           TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  status                TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  is_all_staff          INTEGER NOT NULL DEFAULT 0 CHECK (is_all_staff IN (0, 1)),     -- งานของทุกคน
  created_by_staff_id   INTEGER REFERENCES staff(id),                                  -- NULL = งานที่นำเข้า
  legacy_notion_page_id TEXT    UNIQUE,                                                -- NULL = งานที่สร้างในระบบนี้
  created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (end_date >= start_date),
  CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time))
) STRICT;
CREATE INDEX tasks_by_end_date ON tasks(end_date, start_date);

CREATE TABLE task_assignees (         -- ผู้รับผิดชอบ
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  sort_order INTEGER NOT NULL DEFAULT 0,   -- น้อยสุด = แสดงเป็นคนแรก
  PRIMARY KEY (task_id, staff_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX task_assignees_by_staff ON task_assignees(staff_id, task_id);

CREATE TABLE task_attachments (       -- รายการไฟล์แนบ ตัวไฟล์อยู่ใน Google Drive
  id                   INTEGER PRIMARY KEY,
  task_id              INTEGER REFERENCES tasks(id) ON DELETE SET NULL,   -- NULL = งานถูกลบแล้ว
  drive_file_id        TEXT    NOT NULL UNIQUE,
  file_name            TEXT    NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 255),
  mime_type            TEXT    NOT NULL CHECK (length(trim(mime_type)) > 0),
  size_bytes           INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  uploaded_by_staff_id INTEGER NOT NULL REFERENCES staff(id),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  removed_at           TEXT,                                              -- NULL = ยังใช้อยู่
  CHECK (task_id IS NOT NULL OR removed_at IS NOT NULL)
) STRICT;
CREATE INDEX task_attachments_by_task ON task_attachments(task_id) WHERE removed_at IS NULL;
```

คำสั่งดึงข้อมูลของ API สาธารณะ (ข้อ 42) ระบุช่องทีละช่องและกรองสถานะที่ฐานข้อมูล:

```sql
SELECT public_id, title, start_date, end_date, start_time, end_time, location
FROM tasks
WHERE status = 'confirmed' AND end_date >= :first_day AND start_date <= :last_day
ORDER BY start_date, start_time;
```

### เหตุผลของการออกแบบ

- **วันสิ้นสุดมีเสมอ:** งานวันเดียวเก็บวันสิ้นสุดเท่ากับวันเริ่ม การหางานในช่วงเดือนจึงใช้เงื่อนไขเดียว
  คือ "สิ้นสุดไม่ก่อนต้นช่วง และเริ่มไม่หลังปลายช่วง"
- **งานทั้งวัน:** ไม่มีช่องแยก งานที่เวลาเริ่มว่างคืองานทั้งวัน
- **เวลาสิ้นสุด:** ต้องมีเวลาเริ่มก่อน และต้องหลังเวลาเริ่ม เพราะงานหลายวันใช้เวลาเดียวกันทุกวัน (ข้อ 5)
  งานที่คร่อมเที่ยงคืนจึงบันทึกเวลาสิ้นสุดไม่ได้ ข้อมูลเดิมไม่มีงานแบบนี้ (ข้อ 59)
- **รหัสสาธารณะ:** ฐานข้อมูลสุ่มให้เองตอนเพิ่มแถว โค้ดจึงลืมใส่ไม่ได้ และไม่ผูกกับรหัสหน้า Notion
- **สถานะ:** ฐานข้อมูลคุมแค่ค่าที่อนุญาต กติกาการเปลี่ยนสถานะ (ข้อ 53) อยู่ในโมดูลสิทธิ์ของโค้ด
  งานที่ยังเป็นร่างแปลว่าไม่เคยยืนยัน เพราะถอยจากยืนยันแล้วกลับเป็นร่างไม่ได้ จึงไม่ต้องมีช่องจำว่าเคยยืนยัน
- **งานของทุกคน:** เป็นช่องติ๊กในงาน ไม่มีแถวใน `task_assignees` หน้าจอและสรุปเช้าจึงแสดงคำว่า "ทุกคน" คำเดียว
  ไม่ไล่ชื่อทั้งหน่วยงาน งานหนึ่งเลือกได้อย่างเดียวระหว่าง "ทุกคน" กับรายชื่อบุคคล โดยตรวจในโค้ดตอนบันทึก (ข้อ 61)
- **ลำดับผู้รับผิดชอบ:** เก็บใน `sort_order` ตามที่ผู้บันทึกจัดเรียง และแสดงตามลำดับนั้นทุกที่ (ข้อ 62)
  ลำดับไม่มีผลต่อสิทธิ์ และคนแรกไม่ได้มีความหมายพิเศษในระบบ
- **ผู้รับผิดชอบที่ย้ายออก:** แถวเดิมยังอยู่ งานเก่าจึงยังแสดงชื่อ การห้ามเลือกคนที่ไม่ปฏิบัติงานแล้ว
  ตรวจตอนบันทึกในโค้ด (ข้อ 10)
- **รายการสถานที่แนะนำ:** ดึงจากสถานที่ที่เคยใช้ในตาราง `tasks` ไม่มีตารางแยก
- **ประวัติการแก้ไข:** อยู่ใน `audit_log` ของกลุ่มส่วนกลาง ทุกครั้งที่เพิ่ม แก้ เปลี่ยนสถานะ หรือลบงาน
  เก็บค่าก่อนและหลัง (ข้อ 13 และ 32)
- **การลบงาน:** ลบแถวจริง โดย `audit_log` เก็บสำเนาของงานไว้ ไม่ใช้ช่องซ่อนงาน
  เพราะช่องซ่อนต้องกรองในทุกคำสั่ง ถ้าลืมหนึ่งจุด งานที่ลบแล้วจะโผล่ใน API สาธารณะ (ข้อ 60)
- **ไฟล์แนบที่เอาออก:** ตั้ง `removed_at` ก่อน แล้วจึงย้ายไฟล์ลงถังขยะของ Drive เมื่อ Drive ตอบสำเร็จจึงลบแถว
  ถ้า Drive ล้มเหลว แถวยังค้างอยู่และงานประจำวันลองใหม่ ไฟล์จึงไม่ค้างใน Drive โดยไม่มีใครรู้
- **ลบงานที่มีไฟล์แนบ:** ฐานข้อมูลไม่ยอมให้ลบงานที่ยังมีไฟล์ซึ่งไม่ได้ตั้ง `removed_at`
  โค้ดจึงต้องตั้งค่าไฟล์ทุกไฟล์ในคำสั่งชุดเดียวกับการลบงาน
- **เพดาน 10 ไฟล์ต่องานและชนิดไฟล์ที่รับ:** ตรวจในโค้ดตอนอัปโหลด (ข้อ 19)
- **ดัชนี:** `tasks_by_end_date` ใช้กับการดึงเป็นช่วงเดือน และ `task_assignees_by_staff` ใช้กับ "งานของฉัน"
  และการตรวจงานชนวันลา

ร่างนี้ลองกับ SQLite 3.54 ในเครื่องแล้ว ทั้งแถวที่ควรผ่านและแถวที่ควรถูกปฏิเสธ
ยังไม่ได้ลองบน D1 จริง

### ข้อที่ขึ้นกับเรื่องที่ยังไม่ได้ทดลอง

- `task_attachments` เขียนโดยถือว่าแถวถูกเพิ่มหลัง Drive ยืนยันว่ารับไฟล์แล้ว
  ถ้าเลือกให้เบราว์เซอร์ส่งไฟล์ไป Drive โดยตรง ต้องเพิ่มสถานะ "กำลังอัปโหลด" (ดูเรื่องที่ยังไม่ได้ตกลงใน decisions.md)
- ค่าเริ่มต้นแบบสุ่มของ `public_id` และ `STRICT` ต้องยืนยันบน D1 ด้วยชุดทดสอบของ Worker

### ข้อที่รอเจ้าของระบบยืนยัน

1. งานที่คร่อมเที่ยงคืน เช่น 20:00 ถึง 02:00 ไม่รองรับในรุ่นแรก
2. การลบงานเป็นการลบแถวจริง โดยเก็บสำเนาไว้ในประวัติ
3. เลือก "งานของทุกคน" แล้วใส่ชื่อบุคคลเพิ่มไม่ได้ (ข้อมูลเดิมไม่มีงานที่ใส่ทั้งสองอย่าง)
4. ไม่เก็บลำดับของผู้รับผิดชอบ
5. ช่อง "หมายเหตุ" ของ Notion ซึ่งไม่เคยใช้ไม่ยกมา และไม่มีช่องเหตุผลการยกเลิก
6. ความยาวสูงสุด: ชื่องาน 300 ตัวอักษร สถานที่ 200 และรายละเอียด 5,000
   (ข้อมูลเดิมยาวสุด 264, 62 และ 25 ตามลำดับ)

### การนำเข้า

| Notion     | ช่องใน `tasks`                                                                          |
| ---------- | -------------------------------------------------------------------------------------- |
| รหัสหน้า     | `legacy_notion_page_id` ใช้เป็นกุญแจให้สคริปต์รันซ้ำได้โดยไม่เกิดงานซ้ำ (ข้อ 26)                    |
| งาน        | `title`                                                                                |
| วันที่ - เวลา | แปลงจาก UTC เป็นเวลาไทยก่อน แล้วแยกเป็น `start_date`, `end_date`, `start_time`, `end_time` |
| สถานะงาน   | ร่างเป็น `draft` ส่วนยืนยันแล้ว เสร็จสิ้น และว่าง เป็น `confirmed` (ข้อ 2 และ 58)                  |
| ผู้รับผิดชอบ   | ชื่อต้นจับคู่เป็นแถวใน `task_assignees` ตามลำดับเดิม ส่วน "ทุกคน" เป็น `is_all_staff = 1`          |
| สถานที่      | `location`                                                                             |
| รายละเอียด  | `description`                                                                          |
| หมายเหตุ    | ไม่นำเข้า เพราะว่างทุกงาน                                                                  |
| ไฟล์แนบ     | 1 ไฟล์ ย้ายด้วยมือผ่านหน้าเว็บในวันสลับระบบ (ข้อ 19)                                             |

- งานที่นำเข้าไม่มีผู้สร้าง `created_by_staff_id` จึงว่าง
- งานที่ไม่มีวันสิ้นสุดใน Notion ใช้วันเริ่มเป็นวันสิ้นสุด
- การรันสคริปต์ซ้ำต้องไม่เปลี่ยน `public_id` ของงานที่นำเข้าแล้ว
- สคริปต์ต้องหยุดและรายงาน เมื่อพบชื่อผู้รับผิดชอบที่จับคู่กับบุคลากรไม่ได้

## กลุ่มที่ยังไม่ได้ร่าง

| กลุ่ม     | ตารางที่คาดว่าจะมี                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| ใบลา    | `leave_types`, `leave_requests`, `leave_approvals`, `approval_routes`, `leave_quota_rules`, `leave_balance_adjustments` |
| ส่วนกลาง | `holidays`, `settings`, `audit_log`, `notifications`, `sessions`                                                        |

ข้อที่รู้แล้วสำหรับกลุ่มถัดไป:

- สายอนุมัติต้องระบุว่าผู้อนุมัติลงนามในตำแหน่งไหน และใบลาบันทึกข้อความตำแหน่งไว้ตอนอนุมัติ
  เพื่อให้ใบเก่าไม่เปลี่ยนตามเมื่อตำแหน่งเปลี่ยนภายหลัง
- `notifications` แทนทั้งชีต Logs และช่องสถานะการแจ้งของใบลา
- `audit_log` ต้องเก็บสำเนาของงานที่ถูกลบ และให้ผู้ดูแลตารางงานดูได้เฉพาะแถวของงาน (ข้อ 32)
