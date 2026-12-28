-- Departments and Employment Types are always listed in the order an admin gave them.
CREATE INDEX departments_by_order ON departments(sort_order);
CREATE INDEX employment_types_by_order ON employment_types(sort_order);
