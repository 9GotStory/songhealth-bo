-- The one who may lose neither the admin Role Grant nor their active status. Empty while there are
-- several. Whoever no longer works here cannot sign in, so they do not count as an admin.
CREATE VIEW last_admin AS
SELECT min(staff.id) AS staff_id
  FROM role_grants
  JOIN staff ON staff.id = role_grants.staff_id
 WHERE role_grants.role = 'admin' AND staff.status = 'active'
HAVING count(*) = 1;
