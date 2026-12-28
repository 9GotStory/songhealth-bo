-- An admin reads every request for one person, newest first.
CREATE INDEX line_bindings_by_staff ON line_bindings(staff_id, requested_at);
