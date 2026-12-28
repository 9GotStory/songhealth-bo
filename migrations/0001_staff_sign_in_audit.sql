-- Staff, LINE Bindings, Role Grants, sessions and the audit log.
-- The reasons for each rule are in docs/discovery/schema-draft.md.
-- Times the system records are UTC in ISO-8601. Dates that people enter are Thai dates.

CREATE TABLE departments (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE employment_types (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
) STRICT;

CREATE TABLE staff (
  id                 INTEGER PRIMARY KEY,
  staff_code         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  prefix             TEXT    NOT NULL,
  first_name         TEXT    NOT NULL,
  last_name          TEXT    NOT NULL,
  department_id      INTEGER REFERENCES departments(id),  -- NULL: belongs to no department
  position           TEXT    NOT NULL,
  employment_type_id INTEGER NOT NULL REFERENCES employment_types(id),
  birth_date         TEXT    CHECK (birth_date IS NULL OR birth_date IS date(birth_date)),
  status             TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE staff_assigned_positions (
  id         INTEGER PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  title      TEXT    NOT NULL CHECK (length(trim(title)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,  -- lowest: the main position
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (staff_id, title)
) STRICT;

-- Every Binding Request is one row and stays as history.
CREATE TABLE line_bindings (
  id                   INTEGER PRIMARY KEY,
  staff_id             INTEGER REFERENCES staff(id),  -- NULL: the code matches no one
  entered_staff_code   TEXT    NOT NULL CHECK (length(entered_staff_code) BETWEEN 1 AND 50),
  line_user_id         TEXT    NOT NULL CHECK (length(line_user_id) > 0),
  line_display_name    TEXT    NOT NULL DEFAULT '',
  status               TEXT    NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'revoked', 'withdrawn')),
  request_id           TEXT    NOT NULL UNIQUE,       -- a request sent twice makes one row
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

CREATE TABLE role_grants (
  staff_id            INTEGER NOT NULL REFERENCES staff(id),
  role                TEXT    NOT NULL CHECK (role IN ('admin', 'schedule_manager')),
  granted_by_staff_id INTEGER REFERENCES staff(id),  -- NULL: imported, or set by the System Owner
  granted_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (staff_id, role)
) STRICT, WITHOUT ROWID;

CREATE TABLE sessions (
  token_hash TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),  -- SHA-256 of the cookie value
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT    NOT NULL,
  CHECK (expires_at > created_at)
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_by_staff  ON sessions(staff_id);
CREATE INDEX sessions_by_expiry ON sessions(expires_at);

-- Whichever code withdraws someone's access, their sessions end with it.
CREATE TRIGGER staff_inactive_ends_sessions AFTER UPDATE OF status ON staff
WHEN NEW.status = 'inactive'
BEGIN DELETE FROM sessions WHERE staff_id = NEW.id; END;
CREATE TRIGGER line_binding_ended_ends_sessions AFTER UPDATE OF status ON line_bindings
WHEN OLD.status = 'approved' AND NEW.status <> 'approved'
BEGIN DELETE FROM sessions WHERE staff_id = OLD.staff_id; END;

CREATE TABLE audit_log (
  id             INTEGER PRIMARY KEY,
  occurred_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_kind     TEXT    NOT NULL CHECK (actor_kind IN ('staff', 'system', 'owner', 'legacy')),
  actor_staff_id INTEGER REFERENCES staff(id),
  action         TEXT    NOT NULL CHECK (length(trim(action)) > 0),
  entity_type    TEXT    NOT NULL CHECK (entity_type IN (
                   'task', 'leave_request', 'staff', 'line_binding', 'role_grant', 'department',
                   'employment_type', 'leave_type', 'approval_route', 'leave_quota_rule',
                   'leave_balance_adjustment', 'holiday', 'setting')),
  entity_id      TEXT    NOT NULL,
  request_id     TEXT,
  before_json    TEXT    CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json     TEXT    CHECK (after_json IS NULL OR json_valid(after_json)),
  note           TEXT    NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  legacy_key     TEXT    UNIQUE,
  CHECK ((actor_kind = 'staff') = (actor_staff_id IS NOT NULL) OR actor_kind = 'legacy')
) STRICT;
CREATE UNIQUE INDEX audit_log_request ON audit_log(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX audit_log_by_entity ON audit_log(entity_type, entity_id, id);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
-- INSERT OR REPLACE deletes the old row without firing the delete trigger.
CREATE TRIGGER audit_log_no_replace BEFORE INSERT ON audit_log
WHEN EXISTS (SELECT 1 FROM audit_log
             WHERE id = NEW.id OR request_id = NEW.request_id OR legacy_key = NEW.legacy_key)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
