-- The Attachments of a Task. The files themselves are in Google Drive (docs/adr/0007).
-- The reasons for each rule are in docs/discovery/schema-draft.md.

CREATE TABLE task_attachments (
  id                   INTEGER PRIMARY KEY,
  task_id              INTEGER REFERENCES tasks(id) ON DELETE SET NULL,  -- NULL: the Task is deleted
  drive_file_id        TEXT    NOT NULL UNIQUE,  -- asked for before the file is sent
  file_name            TEXT    NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 255),
  mime_type            TEXT    NOT NULL CHECK (length(trim(mime_type)) > 0),  -- what the Worker found it to be
  size_bytes           INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  -- A row that is still 'uploading' after an hour is a file that never arrived. Nothing shows or counts it.
  status               TEXT    NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'stored')),
  uploaded_by_staff_id INTEGER NOT NULL REFERENCES staff(id),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  removed_at           TEXT,  -- NULL: in use. The row goes once Drive has the file in its trash.
  -- So a Task cannot be deleted while a file of it is in use.
  CHECK (task_id IS NOT NULL OR removed_at IS NOT NULL)
) STRICT;
CREATE INDEX task_attachments_by_task ON task_attachments(task_id) WHERE removed_at IS NULL;
