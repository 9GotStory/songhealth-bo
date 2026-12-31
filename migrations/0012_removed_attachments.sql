-- Lets a file that was taken out of a Task come back for 30 days (docs/adr/0007).
-- The reasons for each rule are in docs/discovery/schema-draft.md.

-- NULL also for a file taken out before this column was there.
ALTER TABLE task_attachments ADD COLUMN removed_by_staff_id INTEGER REFERENCES staff(id);
-- When Drive had the file in its trash. NULL on a row with `removed_at`: it has yet to go there.
ALTER TABLE task_attachments ADD COLUMN trashed_at TEXT
  CHECK (trashed_at IS NULL OR removed_at IS NOT NULL);

CREATE INDEX task_attachments_removed_by_task ON task_attachments(task_id, removed_at)
  WHERE removed_at IS NOT NULL;
