-- The history is read newest first, as a whole or for one kind of item or one person who made changes.
CREATE INDEX audit_log_by_type ON audit_log(entity_type, id);
CREATE INDEX audit_log_by_actor ON audit_log(actor_staff_id, id);
