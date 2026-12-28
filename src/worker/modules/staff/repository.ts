import type { Role, StaffIdentity, StaffOption, StaffProfile } from '@shared/schemas/staff';

interface StaffIdentityRow {
  id: number;
  name: string;
  department: string | null;
  position: string;
  assigned_positions: string;
  roles: string;
}

/** Returns `null` for someone who does not exist or no longer works here. */
export async function findActiveStaff(
  db: D1Database,
  staffId: number,
): Promise<StaffIdentity | null> {
  const row = await db
    .prepare(
      `SELECT staff.id,
              staff.prefix || staff.first_name || ' ' || staff.last_name AS name,
              departments.name AS department,
              staff.position,
              (SELECT json_group_array(title ORDER BY sort_order, id)
                 FROM staff_assigned_positions WHERE staff_id = staff.id) AS assigned_positions,
              (SELECT json_group_array(role ORDER BY role)
                 FROM role_grants WHERE staff_id = staff.id) AS roles
         FROM staff
         LEFT JOIN departments ON departments.id = staff.department_id
        WHERE staff.id = ?1 AND staff.status = 'active'`,
    )
    .bind(staffId)
    .first<StaffIdentityRow>();

  return (
    row && {
      id: row.id,
      name: row.name,
      department: row.department,
      position: row.position,
      assignedPositions: JSON.parse(row.assigned_positions) as string[],
      roles: JSON.parse(row.roles) as Role[],
    }
  );
}

type StaffOptionRow = Pick<StaffIdentityRow, 'id' | 'name' | 'position' | 'roles'>;

export async function listActiveStaff(db: D1Database): Promise<StaffOption[]> {
  const { results } = await db
    .prepare(
      `SELECT id,
              prefix || first_name || ' ' || last_name AS name,
              position,
              (SELECT json_group_array(role ORDER BY role)
                 FROM role_grants WHERE staff_id = staff.id) AS roles
         FROM staff
        WHERE status = 'active'
        ORDER BY id
        LIMIT 500`,
    )
    .all<StaffOptionRow>();

  return results.map((row) => ({ ...row, roles: JSON.parse(row.roles) as Role[] }));
}

/** What a profile adds to a `StaffIdentity`. */
type StaffDetails = Omit<StaffProfile, keyof StaffIdentity>;

export async function findStaffDetails(
  db: D1Database,
  staffId: number,
): Promise<StaffDetails | null> {
  return db
    .prepare(
      `SELECT staff.staff_code AS code,
              employment_types.name AS employmentType,
              staff.birth_date AS birthDate
         FROM staff
         JOIN employment_types ON employment_types.id = staff.employment_type_id
        WHERE staff.id = ?1`,
    )
    .bind(staffId)
    .first<StaffDetails>();
}
