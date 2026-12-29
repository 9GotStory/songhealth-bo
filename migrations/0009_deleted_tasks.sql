-- The ids of deleted Tasks. The history names a Task by its id, so a new Task must never get one of these.
-- `tasks.id` alone does not see to that: SQLite gives the highest id again once its row is deleted.
CREATE TABLE deleted_tasks (
  id INTEGER PRIMARY KEY
) STRICT;
CREATE TRIGGER tasks_deleted AFTER DELETE ON tasks
BEGIN INSERT INTO deleted_tasks (id) VALUES (OLD.id); END;
