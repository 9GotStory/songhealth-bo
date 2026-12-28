import type {
  Category,
  Role,
  StaffIdentity,
  StaffOption,
  StaffProfile,
} from '@shared/schemas/staff';
import { recordChange } from '../audit';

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

/** The two lists that sort Staff. Each has its own table, and the audit log calls it by this name. */
export type CategoryType = 'department' | 'employment_type';

const LIST_CATEGORIES: Record<CategoryType, string> = {
  department: `SELECT id, name, is_active FROM departments ORDER BY sort_order, id LIMIT 200`,
  employment_type: `SELECT id, name, is_active FROM employment_types ORDER BY sort_order, id LIMIT 200`,
};

interface CategoryRow {
  id: number;
  name: string;
  is_active: number;
}

const toCategory = (row: CategoryRow): Category => ({
  id: row.id,
  name: row.name,
  isActive: row.is_active === 1,
});

export async function listCategories(db: D1Database, type: CategoryType): Promise<Category[]> {
  const { results } = await db.prepare(LIST_CATEGORIES[type]).all<CategoryRow>();
  return results.map(toCategory);
}

const ADD_CATEGORY: Record<CategoryType, string> = {
  department: `INSERT INTO departments (name, sort_order)
               SELECT ?1, coalesce(max(sort_order), 0) + 1 FROM departments WHERE true
               ON CONFLICT (name) DO NOTHING
               RETURNING id, name, is_active`,
  employment_type: `INSERT INTO employment_types (name, sort_order)
                    SELECT ?1, coalesce(max(sort_order), 0) + 1 FROM employment_types WHERE true
                    ON CONFLICT (name) DO NOTHING
                    RETURNING id, name, is_active`,
};

/** Adds it at the end of the list. Returns `null` when the name is taken. */
export async function addCategory(
  db: D1Database,
  type: CategoryType,
  name: string,
  actorStaffId: number,
): Promise<Category | null> {
  const [added] = await db.batch<CategoryRow>([
    db.prepare(ADD_CATEGORY[type]).bind(name),
    recordChange(db, {
      actorStaffId,
      action: `${type}.create`,
      entityType: type,
      after: { name, isActive: true },
    }),
  ]);
  const row = added?.results[0];
  return row ? toCategory(row) : null;
}

// The last three conditions let it through only while the list is as the caller read it and the name
// is still free.
const CHANGE_CATEGORY: Record<CategoryType, string> = {
  department: `UPDATE departments
        SET name = iif(departments.id = ?1, ?2, departments.name),
            is_active = iif(departments.id = ?1, ?3, departments.is_active),
            sort_order = place.key + 1,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       FROM json_each(?4) AS place
      WHERE departments.id = place.value
        AND (departments.id = ?1 OR departments.sort_order <> place.key + 1)
        AND EXISTS (SELECT 1 FROM departments WHERE id = ?1 AND name = ?5 AND is_active = ?6)
        AND NOT EXISTS (SELECT 1 FROM departments WHERE id <> ?1 AND name = ?2)
        AND ?7 = (SELECT json_group_array(id ORDER BY sort_order, id)
                    FROM (SELECT id, sort_order FROM departments ORDER BY sort_order, id LIMIT 200))
      RETURNING id`,
  employment_type: `UPDATE employment_types
        SET name = iif(employment_types.id = ?1, ?2, employment_types.name),
            is_active = iif(employment_types.id = ?1, ?3, employment_types.is_active),
            sort_order = place.key + 1
       FROM json_each(?4) AS place
      WHERE employment_types.id = place.value
        AND (employment_types.id = ?1 OR employment_types.sort_order <> place.key + 1)
        AND EXISTS (SELECT 1 FROM employment_types WHERE id = ?1 AND name = ?5 AND is_active = ?6)
        AND NOT EXISTS (SELECT 1 FROM employment_types WHERE id <> ?1 AND name = ?2)
        AND ?7 = (SELECT json_group_array(id ORDER BY sort_order, id)
                    FROM (SELECT id, sort_order FROM employment_types ORDER BY sort_order, id LIMIT 200))
      RETURNING id`,
};

/** A category and the whole list's order, as ids. */
interface CategoryInOrder {
  category: Category;
  order: number[];
}

/** Returns whether it was saved. It is not when someone else changed the list after `before` was read. */
export async function saveCategory(
  db: D1Database,
  type: CategoryType,
  before: CategoryInOrder,
  after: CategoryInOrder,
  actorStaffId: number,
): Promise<boolean> {
  const values = ({ category: { id, name, isActive }, order }: CategoryInOrder) => ({
    name,
    isActive,
    position: order.indexOf(id) + 1,
  });
  const { id, name, isActive } = after.category;

  const [saved] = await db.batch([
    db
      .prepare(CHANGE_CATEGORY[type])
      .bind(
        id,
        name,
        isActive ? 1 : 0,
        JSON.stringify(after.order),
        before.category.name,
        before.category.isActive ? 1 : 0,
        JSON.stringify(before.order),
      ),
    recordChange(db, {
      actorStaffId,
      action: `${type}.update`,
      entityType: type,
      entityId: id,
      before: values(before),
      after: values(after),
    }),
  ]);
  return (saved?.results.length ?? 0) > 0;
}
