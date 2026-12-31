# ร่าง schema

ร่างสำหรับทบทวน 8 ตารางของ spec ฉบับที่ 1 เป็น migration จริงแล้วใน `migrations/0001_staff_sign_in_audit.sql`
และ `tasks` กับ `task_assignees` ใน `migrations/0007_tasks.sql` กับ `0008_task_locations.sql` และ `task_attachments` ใน `0010_task_attachments.sql` กับ `0012_removed_attachments.sql`
กับ `attachment_links` ใน `0011_attachment_links.sql`
ส่วนที่เหลือยังเป็นร่าง ทั้ง 4 กลุ่มและตารางบันทึกงานตามเวลาทบทวนกับเจ้าของระบบแล้ว รวม 23 ตาราง
ไม่นับ `attachment_links` ซึ่งเพิ่มภายหลังตามข้อ 159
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

D1 บังคับ foreign key ให้อยู่แล้วโดยไม่ต้องตั้งค่า ส่วนตารางแบบ `STRICT` สร้างบน D1 จริงได้แล้ว (Staging, #26)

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

-- เพิ่มตอนทำ #20 ใน 0002_category_order.sql
CREATE INDEX departments_by_order      ON departments(sort_order);
CREATE INDEX employment_types_by_order ON employment_types(sort_order);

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

-- เพิ่มตอนทำ #21 ใน 0003_staff_list_order.sql
CREATE INDEX staff_by_status_and_code ON staff(status, staff_code);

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
  staff_id             INTEGER REFERENCES staff(id),           -- NULL = รหัสที่พิมพ์ไม่ตรงกับบุคลากรคนใด
  entered_staff_code   TEXT    NOT NULL CHECK (length(entered_staff_code) BETWEEN 1 AND 50),
  line_user_id         TEXT    NOT NULL CHECK (length(line_user_id) > 0),
  line_display_name    TEXT    NOT NULL DEFAULT '',
  status               TEXT    NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'revoked', 'withdrawn')),
  request_id           TEXT    NOT NULL UNIQUE,                -- กันส่งคำขอซ้ำ
  requested_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  reviewed_by_staff_id INTEGER REFERENCES staff(id),
  reviewed_at          TEXT,
  review_note          TEXT    NOT NULL DEFAULT '' CHECK (length(review_note) <= 500),
  CHECK (status NOT IN ('approved', 'revoked') OR staff_id IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX line_bindings_approved_staff ON line_bindings(staff_id)     WHERE status = 'approved';
CREATE UNIQUE INDEX line_bindings_approved_line  ON line_bindings(line_user_id) WHERE status = 'approved';
CREATE UNIQUE INDEX line_bindings_pending_line   ON line_bindings(line_user_id) WHERE status = 'pending';
CREATE INDEX line_bindings_by_line ON line_bindings(line_user_id, requested_at);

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
- **การผูก LINE เก็บทุกคำขอ:** คำขอทุกครั้งเป็นหนึ่งแถว รวมถึงคำขอที่รหัสไม่ตรงกับบุคลากรคนใด
  ซึ่ง `staff_id` ว่างและ admin เห็นรหัสที่พิมพ์มาใน `entered_staff_code` (ข้อ 75)
  ผู้ขอจึงเห็นสถานะ "รออนุมัติ" เหมือนกันทุกกรณี และคนนอกแยกรหัสจริงออกจากรหัสปลอมไม่ได้
- **ข้อบังคับของการผูก LINE:** index แบบมีเงื่อนไขบังคับว่าบุคลากรหนึ่งคนผูกได้บัญชีเดียว
  บัญชี LINE หนึ่งบัญชีผูกได้คนเดียว และบัญชี LINE หนึ่งบัญชีมีคำขอค้างได้ครั้งละหนึ่ง
  บุคลากรหนึ่งคนมีคำขอค้างจากหลายบัญชี LINE ได้ คนที่รู้รหัสของผู้อื่นจึงขวางเจ้าตัวไม่ได้
  และ admin เป็นผู้เลือกว่าคำขอใดเป็นของเจ้าตัวจริง
- **สถานะ `withdrawn`:** ผู้ขอยกเลิกคำขอของตัวเองเพื่อส่งใหม่ แถวเดิมยังอยู่
  เพดาน 5 ครั้งต่อชั่วโมงต่อบัญชี LINE (ข้อ 57) จึงนับจากตารางนี้ได้โดยไม่ต้องมีตารางนับแยก
- **อนุมัติคำขอที่รหัสไม่ตรง:** admin ต้องเลือกบุคลากรก่อน ฐานข้อมูลไม่ยอมให้แถวที่อนุมัติแล้วไม่มีบุคลากร
- **อายุของคำขอที่รหัสไม่ตรง:** แถวที่ `staff_id` ว่างและสถานะเป็น `rejected` หรือ `withdrawn`
  ลบหลัง 90 วัน ส่วนแถวที่ยังรออนุมัติเก็บไว้จนกว่า admin จะตัดสิน (ข้อ 87)
- **session หมดเมื่อสิทธิ์เข้าใช้หมด:** trigger 2 ตัวในกลุ่มส่วนกลางลบ session ของบุคลากร
  เมื่อถูกเปลี่ยนเป็น `inactive` หรือเมื่อการผูก LINE ที่อนุมัติแล้วเปลี่ยนเป็นสถานะอื่น (ข้อ 83)
  โค้ดส่วนใดเป็นผู้แก้ก็ได้ผลเดียวกัน และ Module บุคลากรไม่ต้องเรียก Module การเข้าใช้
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
  โดย `entered_staff_code` ใช้รหัสบุคลากรของคนนั้น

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
CREATE INDEX tasks_by_location ON tasks(location) WHERE status = 'confirmed' AND location <> '';

CREATE TABLE task_assignees (         -- ผู้รับผิดชอบ
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  sort_order INTEGER NOT NULL DEFAULT 0,   -- น้อยสุด = แสดงเป็นคนแรก
  PRIMARY KEY (task_id, staff_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX task_assignees_by_staff ON task_assignees(staff_id, task_id);

CREATE TABLE deleted_tasks (          -- เลขของงานที่ลบแล้ว
  id INTEGER PRIMARY KEY
) STRICT;
CREATE TRIGGER tasks_deleted AFTER DELETE ON tasks
BEGIN INSERT INTO deleted_tasks (id) VALUES (OLD.id); END;
CREATE TRIGGER tasks_never_reuse_id AFTER INSERT ON tasks
WHEN EXISTS (SELECT 1 FROM deleted_tasks WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'this id belonged to a deleted task'); END;

CREATE TABLE task_attachments (       -- รายการไฟล์แนบ ตัวไฟล์อยู่ใน Google Drive
  id                   INTEGER PRIMARY KEY,
  task_id              INTEGER REFERENCES tasks(id) ON DELETE SET NULL,   -- NULL = งานถูกลบแล้ว
  drive_file_id        TEXT    NOT NULL UNIQUE,
  file_name            TEXT    NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 255),
  mime_type            TEXT    NOT NULL CHECK (length(trim(mime_type)) > 0),
  size_bytes           INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  status               TEXT    NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'stored')),
  uploaded_by_staff_id INTEGER NOT NULL REFERENCES staff(id),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  removed_at           TEXT,                                              -- NULL = ยังใช้อยู่
  removed_by_staff_id  INTEGER REFERENCES staff(id),                      -- NULL = ยังใช้อยู่ หรือไม่รู้ว่าใคร
  trashed_at           TEXT CHECK (trashed_at IS NULL OR removed_at IS NOT NULL),   -- NULL = ยังไม่รู้ว่าอยู่ในถังขยะ
  CHECK (task_id IS NOT NULL OR removed_at IS NOT NULL)
) STRICT;
CREATE INDEX task_attachments_by_task ON task_attachments(task_id) WHERE removed_at IS NULL;
CREATE INDEX task_attachments_removed_by_task ON task_attachments(task_id, removed_at)
  WHERE removed_at IS NOT NULL;

CREATE TABLE attachment_links (       -- ลิงก์ชั่วคราวที่เปิดไฟล์แนบหนึ่งไฟล์โดยไม่ต้องล็อกอิน
  token_hash         TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),   -- เก็บเฉพาะค่าแฮช
  session_token_hash TEXT    NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  attachment_id      INTEGER NOT NULL REFERENCES task_attachments(id) ON DELETE CASCADE,
  expires_at         TEXT    NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX attachment_links_by_session    ON attachment_links(session_token_hash);
CREATE INDEX attachment_links_by_attachment ON attachment_links(attachment_id);
CREATE INDEX attachment_links_by_expiry     ON attachment_links(expires_at);
```

คำสั่งดึงข้อมูลของ API สาธารณะ (ข้อ 42) ระบุช่องทีละช่องและกรองสถานะที่ฐานข้อมูล:

```sql
SELECT public_id, title, start_date, end_date, start_time, end_time, location
FROM tasks
WHERE status = 'confirmed' AND end_date >= :first_day AND start_date <= :last_day
ORDER BY start_date, start_time
LIMIT 2001;   -- เพดาน 2,000 งานต่อคำขอ (ข้อ 81) แถวที่ 2,001 ใช้บอกว่าถูกตัด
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
- **เลขของงานที่ลบแล้ว:** SQLite ให้เลขสูงสุดซ้ำเมื่อแถวนั้นถูกลบ งานใหม่จึงได้ประวัติของงานเก่าติดไปด้วย
  `deleted_tasks` จดเลขไว้ และการเพิ่มงานให้เลขที่สูงกว่าทุกเลขที่เคยใช้
  ถ้าลืม ฐานข้อมูลปฏิเสธการเพิ่ม (เพิ่มตอนทำ #64)
- **ไฟล์แนบที่เอาออก:** ตั้ง `removed_at` กับ `removed_by_staff_id` ก่อน แล้วจึงย้ายไฟล์ลงถังขยะของ Drive
  เมื่อ Drive ตอบสำเร็จจึงตั้ง `trashed_at` แถวยังอยู่เพื่อให้กู้คืนได้ 30 วัน (ข้อ 173 ถึง 188)
  ถ้า Drive ล้มเหลว `trashed_at` ยังว่างและงานประจำวันลองใหม่ ไฟล์จึงไม่ค้างใน Drive โดยไม่มีใครรู้
  แถวที่กู้คืนไม่ได้ลบเมื่อไฟล์ลงถังขยะแล้ว คือไฟล์ของงานที่ลบและไฟล์ที่ส่งไม่สำเร็จ
- **การกู้คืนไฟล์แนบ:** ล้าง `trashed_at` ก่อนขอไฟล์จาก Drive และแสดงไฟล์ในงานเฉพาะเมื่อ `trashed_at` ยังว่าง
  ถ้าการย้ายลงถังขยะเบื้องหลังเสร็จระหว่างนั้น ช่องนี้จะมีค่าอีกครั้ง ระบบจึงรู้ว่าต้องขอไฟล์ใหม่
- **ลบงานที่มีไฟล์แนบ:** ฐานข้อมูลไม่ยอมให้ลบงานที่ยังมีไฟล์ซึ่งไม่ได้ตั้ง `removed_at`
  โค้ดจึงต้องตั้งค่าไฟล์ทุกไฟล์ในคำสั่งชุดเดียวกับการลบงาน
- **ลิงก์ชั่วคราวหายตาม session และไฟล์:** ลบ session หรือแถวของไฟล์แล้วลิงก์ถูกลบไปด้วย
  ถ้าไม่ใช้ `ON DELETE CASCADE` ลิงก์ที่ยังอยู่จะทำให้ออกจากระบบ ถอนสิทธิ์ หรือเก็บกวาดไฟล์ไม่สำเร็จ
  แถวที่หมดอายุลบเมื่อมีการขอลิงก์ใหม่ จึงไม่มีงานตามเวลาเพิ่ม (ข้อ 159 และ 164)
- **เพดาน 10 ไฟล์ต่องานและชนิดไฟล์ที่รับ:** ตรวจในโค้ดตอนอัปโหลด (ข้อ 19)
- **ดัชนี:** `tasks_by_end_date` ใช้กับการดึงเป็นช่วงเดือน และ `task_assignees_by_staff` ใช้กับ "งานของฉัน"
  และการตรวจงานชนวันลา

ร่างนี้ลองกับ SQLite 3.54 ในเครื่องแล้ว ทั้งแถวที่ควรผ่านและแถวที่ควรถูกปฏิเสธ
ยังไม่ได้ลองบน D1 จริง

### ข้อที่ขึ้นกับเรื่องที่ยังไม่ได้ทดลอง

- `task_attachments` ได้แถวพร้อมรหัสไฟล์ก่อนส่งไฟล์ไป Drive (ข้อ 127) จึงมีสถานะ `uploading` กับ `stored`
  แถวที่ค้าง `uploading` เกิน 1 ชั่วโมงคือไฟล์ที่ส่งไม่สำเร็จ (ข้อ 139) ไม่แสดงและไม่นับในเพดาน
- ค่าเริ่มต้นแบบสุ่มของ `public_id` ผ่านบน D1 แบบ local ด้วยชุดทดสอบของ Worker แล้ว (`src/worker/test/schema.test.ts`)
  ยังต้องยืนยันบน D1 จริงเมื่อขึ้น Staging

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

## กลุ่มใบลา

ร่างและทบทวนกับเจ้าของระบบเมื่อ 28 ธ.ค. 2026 (ข้อ 65 ถึง 67 ใน decisions.md) เขียนจากการไล่โค้ดใบลาของระบบเดิมทั้งหมด
ตามข้อ 14 ที่ให้ยกกติกามาโดยไม่เปลี่ยนพฤติกรรม

```sql
CREATE TABLE leave_types (            -- ประเภทการลา
  id         INTEGER PRIMARY KEY,
  code       TEXT    UNIQUE CHECK (code IN ('sick', 'personal', 'vacation', 'maternity', 'ordination', 'paternity')),  -- NULL = ไม่มีกติกาเฉพาะ
  name       TEXT    NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
) STRICT;

CREATE TABLE approval_routes (        -- สายอนุมัติ หนึ่งแถวต่อกลุ่มงาน
  department_id      INTEGER PRIMARY KEY REFERENCES departments(id),
  forwards_to_second INTEGER NOT NULL DEFAULT 0 CHECK (forwards_to_second IN (0, 1))   -- ส่งต่อให้ผู้อนุมัติขั้นสอง
) STRICT;

CREATE TABLE leave_approvers (        -- ผู้อนุมัติใบลา ทั้งขั้นแรกและขั้นสอง
  id               INTEGER PRIMARY KEY,
  stage            TEXT    NOT NULL CHECK (stage IN ('first', 'second')),
  department_id    INTEGER REFERENCES approval_routes(department_id),   -- ขั้นแรกต้องมี ขั้นสองว่าง
  staff_id         INTEGER NOT NULL REFERENCES staff(id),
  signing_position TEXT    NOT NULL CHECK (length(trim(signing_position)) > 0),  -- ตำแหน่งที่ใช้ลงนาม
  CHECK ((stage = 'first') = (department_id IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX leave_approvers_first  ON leave_approvers(department_id, staff_id) WHERE stage = 'first';
CREATE UNIQUE INDEX leave_approvers_second ON leave_approvers(staff_id)                WHERE stage = 'second';

CREATE TABLE leave_requests (         -- ใบลา
  id                    INTEGER PRIMARY KEY,
  request_id            TEXT    NOT NULL UNIQUE,                  -- รหัสจากฟอร์ม กันยื่นซ้ำ
  staff_id              INTEGER NOT NULL REFERENCES staff(id),    -- ผู้ลา
  department_id         INTEGER REFERENCES departments(id),       -- กลุ่มงาน ณ วันที่ยื่น
  leave_type_id         INTEGER NOT NULL REFERENCES leave_types(id),
  start_date            TEXT    NOT NULL CHECK (start_date IS date(start_date)),
  end_date              TEXT    NOT NULL CHECK (end_date IS date(end_date)),
  period                TEXT    NOT NULL DEFAULT 'full' CHECK (period IN ('full', 'morning', 'afternoon')),
  working_days          REAL    NOT NULL CHECK (working_days >= 0 AND working_days * 2 = CAST(working_days * 2 AS INTEGER)),
  quota_days            REAL    NOT NULL CHECK (quota_days > 0 AND quota_days * 2 = CAST(quota_days * 2 AS INTEGER)),
  reason                TEXT    NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  substitute_staff_id   INTEGER REFERENCES staff(id),             -- ผู้ปฏิบัติงานแทน
  status                TEXT    NOT NULL CHECK (status IN ('pending_first', 'pending_second', 'approved', 'rejected', 'cancelled')),
  system_note           TEXT    NOT NULL DEFAULT '',              -- ยอดสิทธิ์และคำเตือน ณ วันที่ยื่น
  fiscal_year           INTEGER GENERATED ALWAYS AS (CAST(strftime('%Y', start_date, '+3 months') AS INTEGER)) STORED,
  legacy_notion_page_id TEXT    UNIQUE,
  created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (end_date >= start_date),
  CHECK (period = 'full' OR start_date = end_date),
  CHECK (strftime('%Y', start_date, '+3 months') = strftime('%Y', end_date, '+3 months')),
  CHECK (substitute_staff_id IS NULL OR substitute_staff_id <> staff_id)
) STRICT;
CREATE INDEX leave_requests_by_staff_year ON leave_requests(staff_id, fiscal_year);
CREATE INDEX leave_requests_by_end_date   ON leave_requests(end_date, start_date);

CREATE TABLE leave_approval_steps (   -- การส่งใบลาให้ผู้อนุมัติหนึ่งรอบ
  id                  INTEGER PRIMARY KEY,
  leave_request_id    INTEGER NOT NULL REFERENCES leave_requests(id),
  stage               TEXT    NOT NULL CHECK (stage IN ('first', 'second')),
  needs_second        INTEGER NOT NULL CHECK (needs_second IN (0, 1)),   -- จำไว้ ณ วันที่ยื่น
  assigned_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  outcome             TEXT    CHECK (outcome IN ('approved', 'rejected', 'replaced', 'withdrawn')),  -- NULL = รออยู่
  decided_by_staff_id INTEGER REFERENCES staff(id),
  decided_position    TEXT    NOT NULL DEFAULT '',                -- ตำแหน่งของผู้อนุมัติ ณ ตอนกด
  closed_at           TEXT,
  reminded_at         TEXT,                                       -- เตือนผู้อนุมัติแล้วเมื่อ
  escalated_at        TEXT,                                       -- แจ้งผู้อนุมัติขั้นสองแล้วเมื่อ
  CHECK ((outcome IS NULL) = (closed_at IS NULL)),
  CHECK ((decided_by_staff_id IS NOT NULL) = (outcome IS NOT NULL AND outcome IN ('approved', 'rejected')))
) STRICT;
CREATE UNIQUE INDEX leave_approval_steps_open ON leave_approval_steps(leave_request_id) WHERE outcome IS NULL;
CREATE INDEX leave_approval_steps_by_request ON leave_approval_steps(leave_request_id);

CREATE TABLE leave_approval_step_approvers (   -- คนที่กดอนุมัติรอบนั้นได้
  step_id  INTEGER NOT NULL REFERENCES leave_approval_steps(id),
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  PRIMARY KEY (step_id, staff_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX leave_approval_step_approvers_by_staff ON leave_approval_step_approvers(staff_id, step_id);

CREATE TABLE leave_quota_rules (      -- โควตาลา
  id                 INTEGER PRIMARY KEY,
  fiscal_year        INTEGER CHECK (fiscal_year BETWEEN 1957 AND 2156),   -- NULL = ทุกปี
  employment_type_id INTEGER REFERENCES employment_types(id),             -- NULL = ค่าตั้งต้นของทุกประเภทบุคลากร
  leave_type_id      INTEGER NOT NULL REFERENCES leave_types(id),
  quota_days         REAL    NOT NULL CHECK (quota_days >= 0),            -- 0 = ไม่มีสิทธิ์
  note               TEXT    NOT NULL DEFAULT '',
  CHECK (employment_type_id IS NOT NULL OR fiscal_year IS NULL)
) STRICT;
CREATE UNIQUE INDEX leave_quota_rules_year      ON leave_quota_rules(employment_type_id, leave_type_id, fiscal_year) WHERE fiscal_year IS NOT NULL;
CREATE UNIQUE INDEX leave_quota_rules_all_years ON leave_quota_rules(employment_type_id, leave_type_id) WHERE fiscal_year IS NULL AND employment_type_id IS NOT NULL;
CREATE UNIQUE INDEX leave_quota_rules_default   ON leave_quota_rules(leave_type_id) WHERE employment_type_id IS NULL;

CREATE TABLE leave_balance_adjustments (   -- สมุดปรับยอด
  id                   INTEGER PRIMARY KEY,
  request_id           TEXT    NOT NULL UNIQUE,
  fiscal_year          INTEGER NOT NULL CHECK (fiscal_year BETWEEN 1957 AND 2156),
  staff_id             INTEGER NOT NULL REFERENCES staff(id),
  leave_type_id        INTEGER NOT NULL REFERENCES leave_types(id),
  carried_days         REAL    NOT NULL DEFAULT 0 CHECK (carried_days BETWEEN 0 AND 366 AND carried_days * 2 = CAST(carried_days * 2 AS INTEGER)),
  extra_used_days      REAL    NOT NULL DEFAULT 0 CHECK (extra_used_days BETWEEN 0 AND 366 AND extra_used_days * 2 = CAST(extra_used_days * 2 AS INTEGER)),
  reason               TEXT    NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 500),
  recorded_by_staff_id INTEGER NOT NULL REFERENCES staff(id),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (carried_days > 0 OR extra_used_days > 0)
) STRICT;
CREATE INDEX leave_balance_adjustments_by_staff_year ON leave_balance_adjustments(staff_id, fiscal_year);
```

### เหตุผลของการออกแบบ

- **ประเภทการลามีรหัสคงที่:** ระบบเดิมผูกกติกาเฉพาะไว้กับชื่อภาษาไทยของประเภท เช่น ลาครึ่งวันได้เฉพาะ
  ลาป่วย ลากิจ และลาพักร้อน ร่างนี้ผูกกับ `code` แทน admin จึงแก้ชื่อประเภทได้โดยกติกาไม่หลุด
  ประเภทที่ admin เพิ่มเองไม่มี `code` และได้พฤติกรรมเดียวกับระบบเดิม คือนับเป็นวันทำการ
  ลาครึ่งวันไม่ได้ และไม่จำกัดสิทธิ์จนกว่าจะตั้งโควตา
- **สายอนุมัติ:** กลุ่มงานหนึ่งมีได้หนึ่งสาย ผู้อนุมัติขั้นแรกมีได้หลายคน คนใดคนหนึ่งกดก็ถือว่าตัดสินแล้ว
  ผู้อนุมัติขั้นสองไม่ผูกกับกลุ่มงาน กลุ่มงานที่ไม่มีแถวใน `approval_routes` ยื่นลาไม่ได้เมื่อเปิดโหมดอนุมัติ
  เหมือนระบบเดิม
- **ตำแหน่งที่ลงนาม:** `leave_approvers.signing_position` บอกว่าผู้อนุมัติลงนามในตำแหน่งใด
  เมื่อกดอนุมัติ ระบบคัดลอกข้อความนั้นลง `decided_position` ใบลาเก่าจึงไม่เปลี่ยนตามเมื่อตำแหน่งเปลี่ยนภายหลัง
  admin เป็นผู้กำหนดข้อความนี้ตอนตั้งสายอนุมัติ (ข้อ 66)
- **หนึ่งรอบการส่งคือหนึ่งแถว:** `leave_approval_steps` แทนช่อง "ผู้อนุมัติปัจจุบัน" กับ "บันทึกการอนุมัติ"
  ของระบบเดิม การแก้ใบลาหรือการเปลี่ยนผู้อนุมัติปิดรอบเดิมเป็น `replaced` แล้วเปิดรอบใหม่
  ผู้ลายกเลิกปิดรอบเป็น `withdrawn` ประวัติจึงครบทุกรอบ ระบบเดิมตัดข้อความที่ยาวเกิน 2,000 ตัวอักษรทิ้ง
- **รอได้ครั้งละหนึ่งรอบ:** ดัชนี `leave_approval_steps_open` บังคับ และการกดอนุมัติเขียนเป็นคำสั่งที่มีผล
  เฉพาะเมื่อรอบนั้นยังรออยู่ คนที่กดทีหลังจึงไม่ทับคนแรก
- **การเตือนผู้อนุมัติ:** `reminded_at` กับ `escalated_at` กันการเตือนซ้ำในรอบเดียวกัน รอบใหม่เริ่มนับใหม่
  เหมือนระบบเดิม
- **จำนวนวันเก็บไว้ตอนยื่น:** `working_days` คือวันทำการ และ `quota_days` คือวันที่นับเข้าโควตา
  ซึ่งต่างกันในประเภทที่นับเป็นวันปฏิทิน คือลาคลอดและลาอุปสมบท ทั้งสองค่าไม่คำนวณใหม่
  เมื่อวันหยุดถูกแก้ภายหลัง เหมือนระบบเดิม
- **ปีงบประมาณ:** ฐานข้อมูลคำนวณ `fiscal_year` จากวันเริ่มลาให้เอง เก็บเป็นปี ค.ศ. ที่ปีงบประมาณสิ้นสุด
  เช่น 2027 คือปีงบประมาณ 2570 (1 ต.ค. 2026 ถึง 30 ก.ย. 2027) หน้าจอแสดงเป็น พ.ศ.
  และฐานข้อมูลไม่รับใบลาที่คร่อมสองปีงบประมาณ
- **ลาครึ่งวัน:** ฐานข้อมูลรับเฉพาะใบลาวันเดียว ส่วนประเภทใดลาครึ่งวันได้ตรวจในโค้ด
- **การกันลาซ้อนวัน:** ตรวจในคำสั่งเดียวกับการเพิ่มใบลา ไม่ใช้ `CHECK` เพราะต้องดูใบอื่นของคนเดียวกัน
- **โควตามี 3 ชั้น:** แถวเฉพาะปี แถวทุกปี และแถวตั้งต้นของทุกประเภทบุคลากร ใช้ตามลำดับนี้
  แถวตั้งต้นแทนตัวเลขที่ระบบเดิมฝังไว้ในโค้ด ประเภทที่ไม่มีแถวใดเลยคือไม่จำกัดสิทธิ์
  และโควตา 0 คือไม่มีสิทธิ์
- **สมุดปรับยอดอ้างคนด้วย `staff_id`:** ระบบเดิมอ้างด้วยชื่อและสกุล ซึ่งหลุดเมื่อเปลี่ยนชื่อ
  ยอดคงเหลือไม่เก็บ คำนวณจากโควตา ยอดยกมา ยอดใช้เพิ่ม และใบลาทุกครั้งที่ดู
- **กลุ่มงานและชื่อของผู้ลา:** เก็บรหัสกลุ่มงาน ณ วันที่ยื่น คนที่ย้ายกลุ่มงานภายหลังไม่ทำให้ใบเก่าย้ายตาม
  ส่วนชื่อไม่เก็บสำเนา ใบลาเก่าแสดงชื่อปัจจุบันของบุคลากร (ข้อ 65)
- **ผู้ปฏิบัติงานแทน:** อ้างด้วย `staff_id` และฐานข้อมูลไม่รับผู้ลาเป็นผู้ปฏิบัติงานแทนของตัวเอง
- **สิ่งที่ไม่อยู่ในกลุ่มนี้:** สถานะการส่งการ์ดและข้อความอยู่ใน `notifications`
  การแก้ใบลา การยกเลิก การปรับโดย admin และการเปลี่ยนผู้อนุมัติ บันทึกใน `audit_log` พร้อมรหัสกันทำซ้ำ
  วันหยุดอยู่ใน `holidays` และสวิตช์ของระบบลาอยู่ใน `settings` ทั้งหมดอยู่กลุ่มส่วนกลาง

กติกาที่อยู่ในโค้ด ไม่ใช่ในฐานข้อมูล: การเลือกผู้อนุมัติของใบลา การนับวันทำการ ช่วงวันที่ยื่นได้
(ย้อนหลัง 90 วัน ล่วงหน้า 365 วัน) การยกเลิกได้เฉพาะก่อนวันเริ่มลา คำเตือนตามระเบียบ 9 ข้อ
และผู้อนุมัติขั้นสองยื่นลาในระบบไม่ได้ ทั้งหมดยกมาตามโค้ดและชุดทดสอบของระบบเดิม

ร่างนี้ลองกับ SQLite 3.54 ในเครื่องแล้วร่วมกับสองกลุ่มแรก ทั้งแถวที่ควรผ่านและแถวที่ควรถูกปฏิเสธ
ยังไม่ได้ลองบน D1 จริง โดยเฉพาะช่องที่ฐานข้อมูลคำนวณเอง (`fiscal_year`)

### จุดที่โค้ดเดิมกับคำอธิบายไม่ตรงกัน

- **เส้นตายการยกเลิก:** คำอธิบายในโค้ดเดิมเขียนว่ายกเลิกได้ถึงวันสิ้นสุดลา แต่โค้ดและชุดทดสอบ
  ให้ยกเลิกได้เฉพาะก่อนวันเริ่มลา ร่างนี้ถือตามโค้ดและชุดทดสอบ
- **การจัดกลุ่มในรายงาน:** สรุปรายเดือนของระบบเดิมจัดกลุ่มด้วยข้อความชื่อ ส่วนรายงานของ admin
  จัดด้วยรหัสผู้ใช้ LINE ระบบใหม่จัดด้วย `staff_id` ทั้งสองที่
- **การไม่อนุมัติ:** ระบบเดิมไม่เก็บเหตุผล เพราะผู้อนุมัติกดปุ่มในการ์ด LINE ระบบใหม่ก็ไม่เก็บ (ข้อ 67)

### การนำเข้า

- ใบลา 9 ใบ (อนุมัติ 8 ยกเลิก 1): ผู้ลาจับคู่จากรหัสผู้ใช้ LINE เป็น `staff_id`
  สถานะแปลงเป็น `approved` กับ `cancelled` และ `request_id` ใช้ค่าเดิมที่มีทุกใบ
- ทั้ง 9 ใบยื่นตอนปิดโหมดอนุมัติ จึงไม่มีแถวใน `leave_approval_steps`
- ช่วงวันที่ว่างในข้อมูลเดิมหมายถึงเต็มวัน
- `working_days` ใช้ค่าที่เก็บไว้เดิม ไม่คำนวณใหม่ ส่วน `quota_days` คำนวณตามประเภทการลา
- สายอนุมัติ 4 กลุ่มงานและผู้อนุมัติขั้นสอง 1 คน: ต้องเติมตำแหน่งที่ลงนามก่อนนำเข้า
  เพราะข้อมูลเดิมมีแต่ชื่อ
- โควตา 36 แถวนำเข้าเป็นแถวทุกปี และเพิ่มแถวตั้งต้น 5 แถวจากตัวเลขในโค้ดเดิม
- สมุดปรับยอดไม่มีข้อมูลให้นำเข้า

## กลุ่มส่วนกลาง

ร่างและทบทวนกับเจ้าของระบบเมื่อ 28 ธ.ค. 2026 (ข้อ 68 และ 69 ใน decisions.md)

```sql
CREATE TABLE holidays (               -- วันหยุด ใช้นับวันทำการของใบลา
  date TEXT PRIMARY KEY CHECK (date IS date(date)),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('regular', 'substitute', 'special'))   -- ราชการปกติ ชดเชย กรณีพิเศษ
) STRICT, WITHOUT ROWID;

CREATE TABLE settings (               -- การตั้งค่า หนึ่งแถวต่อหนึ่งคีย์
  key                 TEXT PRIMARY KEY CHECK (length(trim(key)) > 0),
  value               TEXT NOT NULL,
  updated_by_staff_id INTEGER REFERENCES staff(id),            -- NULL = ค่าตั้งต้นหรือนำเข้า
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT, WITHOUT ROWID;

CREATE TABLE sessions (               -- session ของผู้ที่ล็อกอินอยู่
  token_hash TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),   -- SHA-256 ของค่าใน cookie
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT    NOT NULL,
  CHECK (expires_at > created_at)
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_by_staff  ON sessions(staff_id);
CREATE INDEX sessions_by_expiry ON sessions(expires_at);
CREATE TRIGGER staff_inactive_ends_sessions AFTER UPDATE OF status ON staff
WHEN NEW.status = 'inactive'
BEGIN DELETE FROM sessions WHERE staff_id = NEW.id; END;
CREATE TRIGGER line_binding_ended_ends_sessions AFTER UPDATE OF status ON line_bindings
WHEN OLD.status = 'approved' AND NEW.status <> 'approved'
BEGIN DELETE FROM sessions WHERE staff_id = OLD.staff_id; END;

CREATE TABLE audit_log (              -- ประวัติการแก้ไข เพิ่มได้อย่างเดียว
  id             INTEGER PRIMARY KEY,
  occurred_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_kind     TEXT    NOT NULL CHECK (actor_kind IN ('staff', 'system', 'owner', 'legacy')),
  actor_staff_id INTEGER REFERENCES staff(id),
  action         TEXT    NOT NULL CHECK (length(trim(action)) > 0),        -- เช่น task.update, leave.cancel
  entity_type    TEXT    NOT NULL CHECK (entity_type IN (
                   'task', 'leave_request', 'staff', 'line_binding', 'role_grant', 'department',
                   'employment_type', 'leave_type', 'approval_route', 'leave_quota_rule',
                   'leave_balance_adjustment', 'holiday', 'setting')),
  entity_id      TEXT    NOT NULL,                                         -- รหัสของแถว หรือคีย์ของการตั้งค่า หรือวันที่ของวันหยุด
  request_id     TEXT,                                                     -- กันการทำซ้ำ
  before_json    TEXT    CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json     TEXT    CHECK (after_json IS NULL OR json_valid(after_json)),
  note           TEXT    NOT NULL DEFAULT '' CHECK (length(note) <= 500),  -- เหตุผลที่ผู้ทำกรอก
  legacy_key     TEXT    UNIQUE,                                           -- แถวที่นำเข้าจากระบบเดิม
  CHECK ((actor_kind = 'staff') = (actor_staff_id IS NOT NULL) OR actor_kind = 'legacy')
) STRICT;
CREATE UNIQUE INDEX audit_log_request ON audit_log(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX audit_log_by_entity ON audit_log(entity_type, entity_id, id);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_replace BEFORE INSERT ON audit_log
WHEN EXISTS (SELECT 1 FROM audit_log
             WHERE id = NEW.id OR request_id = NEW.request_id OR legacy_key = NEW.legacy_key)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE notifications (          -- ข้อความ LINE ที่ระบบส่ง หนึ่งแถวต่อหนึ่งข้อความ
  id                 INTEGER PRIMARY KEY,
  kind               TEXT    NOT NULL CHECK (kind IN ('daily_summary', 'leave_card', 'leave_text', 'approver_reminder')),
  dedupe_key         TEXT    UNIQUE,                                       -- เช่น daily_summary:2027-01-05
  recipient_kind     TEXT    NOT NULL CHECK (recipient_kind IN ('group', 'staff')),
  recipient_staff_id INTEGER REFERENCES staff(id),
  leave_request_id   INTEGER REFERENCES leave_requests(id),
  status             TEXT    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'sent', 'failed', 'needs_review', 'suppressed')),
  attempts           INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at    TEXT,                                                 -- NULL = ไม่ลองใหม่
  last_error         TEXT    NOT NULL DEFAULT '' CHECK (length(last_error) <= 500),
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at            TEXT,
  CHECK ((recipient_kind = 'staff') = (recipient_staff_id IS NOT NULL)),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
) STRICT;
CREATE INDEX notifications_due        ON notifications(next_attempt_at) WHERE next_attempt_at IS NOT NULL;
CREATE INDEX notifications_by_created ON notifications(created_at);
CREATE INDEX notifications_by_leave   ON notifications(leave_request_id) WHERE leave_request_id IS NOT NULL;
```

### เหตุผลของการออกแบบ

- **วันหยุด:** วันที่เป็นกุญแจหลัก จึงซ้ำไม่ได้ ระบบเดิมอ่านเฉพาะวันที่ และข้ามแถวที่รูปแบบวันที่ผิดไปเงียบๆ
  ร่างนี้ไม่รับแถวที่วันที่ผิดตั้งแต่ตอนบันทึก
- **การตั้งค่า:** หนึ่งแถวต่อหนึ่งคีย์เหมือนชีต Settings เดิม โค้ดเป็นผู้ตรวจค่าของแต่ละคีย์
  คีย์ที่ยกมามี 15 คีย์ (ดูหัวข้อการนำเข้า) รายการตัวเลือกที่เคยอยู่ในการตั้งค่ากลายเป็นตารางของตัวเองแล้ว
- **session:** เก็บเฉพาะค่าแฮชของค่าใน cookie (ข้อ 50) คนที่ได้สำเนาฐานข้อมูลไปจึงนำไปล็อกอินไม่ได้
  การตัดสิทธิ์คือลบแถวของบุคลากรคนนั้น และงานประจำวันลบแถวที่หมดอายุ
- **ประวัติการแก้ไขเพิ่มได้อย่างเดียว:** ฐานข้อมูลไม่ยอมให้แก้หรือลบแถวใน `audit_log` ไม่ว่าโค้ดส่วนใดสั่ง
  ตรงกับข้อ 24 ที่ให้เก็บตลอดไป
  `INSERT OR REPLACE` ลบแถวเดิมโดย trigger ของการลบไม่ทำงาน จึงมี `audit_log_no_replace` กันอีกตัว (เพิ่มตอนทำ #18)
  การเพิ่มแถวด้วยรหัสกันทำซ้ำเดิมจึงล้มเหลวเสมอ แม้ใช้ `INSERT OR IGNORE` โค้ดที่ต้องรันซ้ำได้ เช่น การนำเข้า ให้ใช้ `WHERE NOT EXISTS`
- **หนึ่งการกระทำคือหนึ่งแถว:** เก็บค่าก่อนและหลังเป็น JSON การลบงานเก็บสำเนาของงานทั้งรายการ
  รวมผู้รับผิดชอบและรายการไฟล์แนบ ระบบเดิมเก็บค่าก่อนและหลังได้แค่ 500 ตัวอักษร
- **รหัสกันทำซ้ำ:** คำขอที่ส่งซ้ำด้วยรหัสเดิมไม่เกิดแถวที่สอง ใช้กับการแก้ใบลา การยกเลิก
  การปรับโดย admin และการเปลี่ยนผู้อนุมัติ แทนการฝังเครื่องหมายไว้ในข้อความของระบบเดิม
- **ผู้ทำมี 4 แบบ:** บุคลากร ระบบ (งานตามเวลา) เจ้าของระบบ (คำสั่งตรงกับฐานข้อมูล ข้อ 18) และแถวที่นำเข้า
- **ขอบเขตของประวัติ:** ครอบคลุมทุกตารางที่คนแก้ได้ รวมสมุดปรับยอด โควตา วันหยุด และการตั้งค่า
  ซึ่งระบบเดิมไม่บันทึก (ข้อ 32) ผู้ดูแลตารางงานเห็นเฉพาะแถวของงาน โดยตรวจในโมดูลสิทธิ์
- **ข้อความ LINE ทุกข้อความเป็นหนึ่งแถว:** `notifications` แทนชีต Logs และช่องสถานะการแจ้งของใบลา
  ข้อความไม่ถูกเก็บ เก็บเฉพาะชนิด ผู้รับ สถานะ และข้อผิดพลาด เพราะข้อความมีข้อมูลการลา
  เมื่อต้องส่งใหม่ ระบบสร้างข้อความจากข้อมูลล่าสุดเหมือนระบบเดิม
- **สรุปเช้าไม่ส่งซ้ำ:** งานตามเวลาจองแถวของวันนั้นด้วย `dedupe_key` ก่อนส่ง รอบที่มาทีหลังจองไม่ได้จึงไม่ส่ง
- **การส่งใหม่:** ใช้กับการ์ดใบลาเท่านั้น เหมือนระบบเดิม คือลองใหม่ทุก 30 นาที ครบ 5 ครั้งเปลี่ยนเป็น
  "ต้องตรวจสอบ" (`needs_review`) ส่วน "งดแจ้ง" (`suppressed`) คือการยื่นลาตอนปิดการ์ดเข้ากลุ่ม
- **การเก็บ 90 วัน:** งานประจำวันลบแถวของ `notifications` ที่เก่ากว่า 90 วัน (ข้อ 24)
- **คำนำหน้าและตำแหน่ง:** รายการคำนำหน้าชื่ออยู่ในโค้ด และรายการตำแหน่งแนะนำดึงจากตำแหน่งที่บุคลากรใช้อยู่
  ทั้งสองไม่เป็นการตั้งค่า เพราะ admin เป็นผู้กรอกข้อมูลบุคลากรเอง (ข้อ 68)
- **ไม่มีตารางสำหรับข้อผิดพลาดทั่วไป:** ข้อผิดพลาดของการส่งข้อความอยู่ใน `notifications`
  ส่วนข้อผิดพลาดอื่นของระบบอยู่ในบันทึกของ Cloudflare ซึ่งเห็นเฉพาะเจ้าของระบบ (ข้อ 69)

ร่างนี้ลองกับ SQLite 3.54 ในเครื่องแล้วร่วมกับสามกลุ่มแรก รวม 22 ตาราง
ทั้งแถวที่ควรผ่านและแถวที่ควรถูกปฏิเสธ ผลบน D1 จริงอยู่ในหัวข้อสถานะการตรวจ

### ข้อที่ขึ้นกับเรื่องที่ยังไม่ได้ตรวจ

- ระยะเวลาที่ Cloudflare เก็บบันทึกของ Worker: ตรวจแล้ว คือ 7 วัน จึงเพิ่มตาราง `job_runs` (ข้อ 70)

### การนำเข้า

| ระบบเดิม            | ระบบใหม่                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| ชีต Holidays 22 วัน  | `holidays` และต้องเพิ่มวันหยุดปี 2027 ก่อนใช้ระบบลา                                |
| ชีต AuditLog 28 แถว | `audit_log` แบบ `legacy` ผู้ทำและรายการจับคู่เป็นรหัสใหม่เท่าที่จับคู่ได้ เวลาแปลงเป็น UTC |
| ชีต Logs 836 แถว    | ไม่นำเข้า (ข้อ 55)                                                            |
| ชีต Settings 24 คีย์  | ยกมา 15 คีย์ ที่เหลือกลายเป็นตารางหรือเลิกใช้ ตามตารางถัดไป                          |

| คีย์เดิม                                                                                                                         | ไปอยู่ที่                                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `enabled`, `notify_time`, `notify_lead_hours`, `notify_earliest_time`, `advance_notice_days`, `message_format`                | `settings`                                                        |
| `leave_system_enabled`, `leave_approval_enabled`, `leave_submit_group_notice_enabled`, `leave_closed_message`                 | `settings`                                                        |
| `monthly_leave_summary_enabled`, `leave_pending_reminder_hours`, `leave_pending_escalation_hours`, `leave_policy_reviewed_at` | `settings`                                                        |
| `line_group_id`                                                                                                               | `settings` โดยตั้งค่าใหม่ในแต่ละสภาพแวดล้อม ไม่คัดลอกจากระบบเดิมลง staging |
| `leave_type_options`, `employment_type_options`                                                                               | ตาราง `leave_types` และ `employment_types`                        |
| `second_approvers`, `admin_staff`                                                                                             | ตาราง `leave_approvers` และ `role_grants`                         |
| `prefix_options`, `position_options`                                                                                          | เลิกเป็นการตั้งค่า (ข้อ 68)                                             |
| `notion_database_id`, `leave_database_id`                                                                                     | เลิกใช้ เพราะไม่มี Notion แล้ว                                         |
| `logs_retention_days`                                                                                                         | เลิกใช้ เพราะตกลงเก็บ 90 วันตายตัว (ข้อ 24)                             |

สวิตช์ของระบบเดิมถือว่า "เปิด" เว้นแต่ค่าเป็น `FALSE` พฤติกรรมนี้ยกมาด้วย

## ตารางบันทึกงานตามเวลา

Cloudflare เก็บบันทึกของ Worker ไว้ 7 วัน และ admin เข้าดูไม่ได้ (ข้อ 69)
งานตามเวลาที่ล้มเหลวเงียบๆ จึงอาจไม่มีใครเห็น โดยเฉพาะการสำรองข้อมูลรายสัปดาห์
ซึ่งกว่าจะมีคนสงสัย บันทึกก็หมดอายุแล้ว ตารางนี้จึงเพิ่มเข้ามาตามข้อ 70 เพื่อให้หน้า backoffice บอกได้ว่า
งานแต่ละอย่างสำเร็จครั้งล่าสุดเมื่อไร และล้มเหลวเพราะอะไร เก็บ 90 วันเท่ากับ `notifications`

```sql
CREATE TABLE job_runs (               -- บันทึกการทำงานของงานตามเวลา เฉพาะรอบที่ทำงานจริงหรือล้มเหลว
  id          INTEGER PRIMARY KEY,
  job         TEXT    NOT NULL CHECK (job IN ('daily_summary', 'approver_reminder', 'notification_retry',
                'session_cleanup', 'notification_cleanup', 'attachment_cleanup', 'backup')),
  started_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at TEXT,
  status      TEXT    NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
  detail      TEXT    NOT NULL DEFAULT '' CHECK (length(detail) <= 500),
  CHECK ((status = 'running') = (finished_at IS NULL))
) STRICT;
CREATE INDEX job_runs_by_job ON job_runs(job, started_at);
```

งานที่รันทุก 15 นาทีแต่ไม่มีอะไรให้ทำไม่เขียนแถว ตารางจึงไม่โตตามจำนวนรอบ

## สถานะการตรวจ

ตรวจแล้วเมื่อ 28 ธ.ค. 2026:

- **SQLite ในเครื่อง:** โหลดร่างทั้งหมดเป็น schema เดียวได้ และลองแถวที่ควรผ่านกับแถวที่ควรถูกปฏิเสธของทุกกลุ่ม
- **D1 แบบ local:** รันร่างทั้งหมดผ่านชุดทดสอบของ Worker (ตัวจำลอง D1 ของ Cloudflare ที่ template ใช้)
  ด้วยไฟล์ทดสอบชั่วคราว 12 ชุด ผ่านทั้งหมด ครอบคลุม `STRICT`, ค่าเริ่มต้นแบบสุ่ม, การตรวจวันที่และเวลา,
  foreign key, ช่องที่ฐานข้อมูลคำนวณเอง, ดัชนีไม่ซ้ำแบบมีเงื่อนไข, ตัวกันการแก้และลบของ `audit_log`,
  การตรวจ JSON และการลบงานที่มีไฟล์แนบ ไฟล์ทดสอบชั่วคราวไม่ได้เก็บไว้ใน repo
  เพราะจะเขียนใหม่เป็นชุดทดสอบของ migration จริง

ตาราง `line_bindings` แก้ตามข้อ 75 และ trigger ลบ session 2 ตัวเพิ่มตามข้อ 83 หลังการตรวจข้างบน รุ่นที่แก้ตรวจกับ SQLite ในเครื่องแล้ว
และผ่านบน D1 แบบ local แล้วด้วยชุดทดสอบของ migration จริง (`src/worker/test/schema.test.ts`)

ยังไม่ได้ตรวจ:

- **D1 จริงบน Cloudflare:** ลองแถวที่ควรถูกปฏิเสธแล้วเฉพาะชื่อกลุ่มงานซ้ำ (#31) ยังไม่ได้ลองตัวกันการแก้และลบของ `audit_log` และการตรวจ JSON
  กลุ่มบุคลากร `sessions` และ `audit_log` สร้างบน Staging แล้ว SQL ตรงกับในเครื่อง (#26)
  กลุ่มที่เหลือยืนยันเมื่อ migration ของกลุ่มนั้นขึ้น Staging
- **วิธีอัปโหลดไฟล์แนบ:** ไฟล์ผ่าน Worker (ข้อ 127) migration ของฉบับที่ 2 เพิ่มสถานะของการอัปโหลดให้ `task_attachments`
