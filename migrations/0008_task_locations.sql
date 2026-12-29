-- For the locations that the form of a Task suggests, which come from confirmed Tasks alone.
CREATE INDEX tasks_by_location ON tasks(location) WHERE status = 'confirmed' AND location <> '';
