-- An admin's list of Staff puts those who work here first, then follows the Staff Code.
CREATE INDEX staff_by_status_and_code ON staff(status, staff_code);
