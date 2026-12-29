-- The ids of deleted Tasks. The history names a Task by its id, so a new Task must never get one of these.
-- `tasks.id` alone does not see to that: SQLite gives the highest id again once its row is deleted.
CREATE TABLE deleted_tasks (
  id INTEGER PRIMARY KEY
) STRICT;
CREATE TRIGGER tasks_deleted AFTER DELETE ON tasks
BEGIN INSERT INTO deleted_tasks (id) VALUES (OLD.id); END;
-- Whoever adds a Task gives it an id above all of these. Without one this fails, rather than mix two histories.
CREATE TRIGGER tasks_never_reuse_id AFTER INSERT ON tasks
WHEN EXISTS (SELECT 1 FROM deleted_tasks WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'this id belonged to a deleted task'); END;
