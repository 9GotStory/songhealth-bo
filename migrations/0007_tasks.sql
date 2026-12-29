-- Tasks and their Assignees.
-- The reasons for each rule are in docs/discovery/schema-draft.md.
-- Dates and times of a Task are Thai dates and times. A Task of several days has the same hours every day.

CREATE TABLE tasks (
  id                    INTEGER PRIMARY KEY,
  public_id             TEXT    NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),  -- for the Public API
  title                 TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  start_date            TEXT    NOT NULL CHECK (start_date IS date(start_date)),
  end_date              TEXT    NOT NULL CHECK (end_date IS date(end_date)),  -- one day: the start date
  start_time            TEXT    CHECK (start_time IS NULL OR start_time IS strftime('%H:%M', start_time)),  -- NULL: the whole day
  end_time              TEXT    CHECK (end_time IS NULL OR end_time IS strftime('%H:%M', end_time)),
  location              TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 200),
  description           TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  status                TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  is_all_staff          INTEGER NOT NULL DEFAULT 0 CHECK (is_all_staff IN (0, 1)),  -- 1: no row in task_assignees
  created_by_staff_id   INTEGER REFERENCES staff(id),  -- NULL: an Imported Task
  legacy_notion_page_id TEXT    UNIQUE,                -- NULL: created in this system
  created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (end_date >= start_date),
  CHECK (end_time IS NULL OR (start_time IS NOT NULL AND end_time > start_time))
) STRICT;
CREATE INDEX tasks_by_end_date ON tasks(end_date, start_date);

CREATE TABLE task_assignees (
  task_id    INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  staff_id   INTEGER NOT NULL REFERENCES staff(id),
  sort_order INTEGER NOT NULL DEFAULT 0,  -- lowest: shown first
  PRIMARY KEY (task_id, staff_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX task_assignees_by_staff ON task_assignees(staff_id, task_id);
