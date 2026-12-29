import type {
  Category,
  NewStaff,
  Role,
  StaffDirectoryEntry,
  StaffIdentity,
  StaffListEntry,
  StaffName,
  StaffOption,
  StaffProfile,
  StaffRecord,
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

/** Finds those who no longer work here too. Upper and lower case are the same in a code. */
export async function findStaffIdByCode(db: D1Database, code: string): Promise<number | null> {
  return db.prepare('SELECT id FROM staff WHERE staff_code = ?1').bind(code).first<number>('id');
}

/** The names behind these ids, by id. Those who no longer work here keep theirs, and are told apart. */
export async function listStaffNames(
  db: D1Database,
  staffIds: number[],
): Promise<Map<number, { name: string; isActive: boolean }>> {
  const { results } = await db
    .prepare(
      `SELECT id, prefix || first_name || ' ' || last_name AS name, status = 'active' AS isActive
         FROM staff
        WHERE id IN (SELECT value FROM json_each(?1))
        LIMIT json_array_length(?1)`,
    )
    .bind(JSON.stringify([...new Set(staffIds)]))
    .all<{ id: number; name: string; isActive: number }>();

  return new Map(results.map(({ id, name, isActive }) => [id, { name, isActive: isActive === 1 }]));
}

/** Whether every one of these ids is someone who works here. No id may stand twice. */
export async function areActiveStaff(db: D1Database, staffIds: number[]): Promise<boolean> {
  const found = await db
    .prepare(
      `SELECT count(*) AS total FROM staff
        WHERE status = 'active' AND id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(staffIds))
    .first<number>('total');
  return found === staffIds.length;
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

/** A row whose Assigned Positions are still one JSON text. */
type RowOf<Person extends { assignedPositions: string[] }> = Omit<Person, 'assignedPositions'> & {
  assignedPositions: string;
};

/** A row whose Role Grants are one JSON text too. */
type RowWithRoles<Person extends { assignedPositions: string[]; roles: Role[] }> = Omit<
  RowOf<Person>,
  'roles'
> & { roles: string };

const readPositions = <Row extends { assignedPositions: string }>(row: Row) => ({
  ...row,
  assignedPositions: JSON.parse(row.assignedPositions) as string[],
});

const readPositionsAndRoles = <Row extends { assignedPositions: string; roles: string }>(
  row: Row,
) => ({ ...readPositions(row), roles: JSON.parse(row.roles) as Role[] });

export async function listStaff(db: D1Database): Promise<StaffListEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT staff.id,
              staff.staff_code AS code,
              staff.prefix || staff.first_name || ' ' || staff.last_name AS name,
              staff.department_id AS departmentId,
              departments.name AS department,
              staff.position,
              (SELECT json_group_array(title ORDER BY sort_order, id)
                 FROM staff_assigned_positions WHERE staff_id = staff.id) AS assignedPositions,
              (SELECT json_group_array(role ORDER BY role)
                 FROM role_grants WHERE staff_id = staff.id) AS roles,
              staff.status
         FROM staff
         LEFT JOIN departments ON departments.id = staff.department_id
        ORDER BY staff.status, staff.staff_code
        LIMIT 500`,
    )
    .all<RowWithRoles<StaffListEntry>>();

  return results.map(readPositionsAndRoles);
}

/** In the order of `listStaff`, and as many. */
export async function listEveryName(db: D1Database): Promise<StaffName[]> {
  const { results } = await db
    .prepare(
      `SELECT id, prefix || first_name || ' ' || last_name AS name
         FROM staff ORDER BY status, staff_code LIMIT 500`,
    )
    .all<StaffName>();
  return results;
}

/** Whatever this selects reaches every Staff, so it never selects a year of birth or a Staff Code. */
export async function listStaffDirectory(db: D1Database): Promise<StaffDirectoryEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT staff.id,
              staff.prefix || staff.first_name || ' ' || staff.last_name AS name,
              staff.department_id AS departmentId,
              departments.name AS department,
              staff.position,
              (SELECT json_group_array(title ORDER BY sort_order, id)
                 FROM staff_assigned_positions WHERE staff_id = staff.id) AS assignedPositions,
              strftime('%m-%d', staff.birth_date) AS birthday
         FROM staff
         LEFT JOIN departments ON departments.id = staff.department_id
        WHERE staff.status = 'active'
        ORDER BY departments.sort_order, departments.id, staff.staff_code
        LIMIT 500`,
    )
    .all<RowOf<StaffDirectoryEntry>>();

  return results.map(readPositions);
}

const staffRecordQuery = (db: D1Database, staffId: number) =>
  db
    .prepare(
      `SELECT id,
              staff_code AS code,
              prefix,
              first_name AS firstName,
              last_name AS lastName,
              department_id AS departmentId,
              position,
              (SELECT json_group_array(title ORDER BY sort_order, id)
                 FROM staff_assigned_positions WHERE staff_id = staff.id) AS assignedPositions,
              employment_type_id AS employmentTypeId,
              birth_date AS birthDate,
              status,
              (SELECT json_group_array(role ORDER BY role)
                 FROM role_grants WHERE staff_id = staff.id) AS roles
         FROM staff
        WHERE id = ?1`,
    )
    .bind(staffId);

type StaffRecordRow = RowWithRoles<StaffRecord>;

const readStaffRecord = (row: StaffRecordRow | null | undefined): StaffRecord | null =>
  row ? readPositionsAndRoles(row) : null;

export async function findStaffRecord(
  db: D1Database,
  staffId: number,
): Promise<StaffRecord | null> {
  return readStaffRecord(await staffRecordQuery(db, staffId).first<StaffRecordRow>());
}

/** Returns the new id, or `null` when the code is taken or a category is not open. */
export async function addStaff(
  db: D1Database,
  staff: NewStaff,
  actorStaffId: number,
): Promise<number | null> {
  // Each write after the first goes through only when the one just before it did (`changes()`).
  const [added] = await db.batch<{ id: number }>([
    db
      .prepare(
        `INSERT INTO staff
           (staff_code, prefix, first_name, last_name, department_id, position, employment_type_id, birth_date)
         SELECT ?1 ->> 'code', ?1 ->> 'prefix', ?1 ->> 'firstName', ?1 ->> 'lastName',
                ?1 ->> 'departmentId', ?1 ->> 'position', ?1 ->> 'employmentTypeId', ?1 ->> 'birthDate'
          WHERE (?1 ->> 'departmentId' IS NULL
                 OR EXISTS (SELECT 1 FROM departments WHERE id = ?1 ->> 'departmentId' AND is_active = 1))
            AND EXISTS (SELECT 1 FROM employment_types WHERE id = ?1 ->> 'employmentTypeId' AND is_active = 1)
         ON CONFLICT (staff_code) DO NOTHING
         RETURNING id`,
      )
      .bind(JSON.stringify(staff)),
    recordChange(db, {
      actorStaffId,
      action: 'staff.create',
      after: { ...staff, status: 'active' },
    }),
    db
      .prepare(
        `INSERT INTO staff_assigned_positions (staff_id, title, sort_order)
         SELECT staff.id, title.value, title.key
           FROM staff, json_each(?2) AS title
          WHERE staff.staff_code = ?1 AND changes() > 0`,
      )
      .bind(staff.code, JSON.stringify(staff.assignedPositions)),
  ]);
  return added?.results[0]?.id ?? null;
}

/**
 * The history names the person already, a Role Grant has a history of its own, and JSON leaves out what
 * is undefined.
 */
const valuesForHistory = (staff: StaffRecord) => ({ ...staff, id: undefined, roles: undefined });

/**
 * Returns whether it was saved. It is not when the code is taken, a new category is not open, the
 * last admin would stop working here, or someone else changed this person after `before` was read.
 */
export async function saveStaff(
  db: D1Database,
  before: StaffRecord,
  after: StaffRecord,
  actorStaffId: number,
): Promise<boolean> {
  const { id } = before;
  const titles = JSON.stringify(after.assignedPositions);

  // Each write after the first goes through only when the one just before it did (`changes()`).
  const [saved] = await db.batch([
    db
      .prepare(
        `UPDATE staff
            SET staff_code = ?3 ->> 'code',
                prefix = ?3 ->> 'prefix',
                first_name = ?3 ->> 'firstName',
                last_name = ?3 ->> 'lastName',
                department_id = ?3 ->> 'departmentId',
                position = ?3 ->> 'position',
                employment_type_id = ?3 ->> 'employmentTypeId',
                birth_date = ?3 ->> 'birthDate',
                status = ?3 ->> 'status',
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1
            AND staff_code COLLATE BINARY = ?2 ->> 'code'
            AND prefix = ?2 ->> 'prefix'
            AND first_name = ?2 ->> 'firstName'
            AND last_name = ?2 ->> 'lastName'
            AND department_id IS ?2 ->> 'departmentId'
            AND position = ?2 ->> 'position'
            AND employment_type_id = ?2 ->> 'employmentTypeId'
            AND birth_date IS ?2 ->> 'birthDate'
            AND status = ?2 ->> 'status'
            AND ?2 -> 'assignedPositions' = (SELECT json_group_array(title ORDER BY sort_order, id)
                                               FROM staff_assigned_positions WHERE staff_id = ?1)
            AND NOT EXISTS (SELECT 1 FROM staff WHERE staff_code = ?3 ->> 'code' AND id <> ?1)
            AND (?3 ->> 'departmentId' IS NULL
                 OR ?3 ->> 'departmentId' = department_id
                 OR EXISTS (SELECT 1 FROM departments WHERE id = ?3 ->> 'departmentId' AND is_active = 1))
            AND (?3 ->> 'employmentTypeId' = employment_type_id
                 OR EXISTS (SELECT 1 FROM employment_types WHERE id = ?3 ->> 'employmentTypeId' AND is_active = 1))
            AND (?3 ->> 'status' = 'active' OR ?1 NOT IN (SELECT staff_id FROM last_admin))
         RETURNING id`,
      )
      .bind(id, JSON.stringify(before), JSON.stringify(after)),
    recordChange(db, {
      actorStaffId,
      action: 'staff.update',
      entityId: id,
      before: valuesForHistory(before),
      after: valuesForHistory(after),
    }),
    // Left out when there are none, because it would then change nothing and stop the next write.
    ...(after.assignedPositions.length > 0
      ? [
          db
            .prepare(
              `INSERT INTO staff_assigned_positions (staff_id, title, sort_order)
               SELECT ?1, value, key FROM json_each(?2) WHERE changes() > 0
               ON CONFLICT (staff_id, title) DO UPDATE SET sort_order = excluded.sort_order`,
            )
            .bind(id, titles),
        ]
      : []),
    db
      .prepare(
        `DELETE FROM staff_assigned_positions
          WHERE staff_id = ?1 AND title NOT IN (SELECT value FROM json_each(?2)) AND changes() > 0`,
      )
      .bind(id, titles),
  ]);
  return (saved?.results.length ?? 0) > 0;
}

/** Returns the person as they are after it, or `null` when there is no such person. */
export async function grantRole(
  db: D1Database,
  staffId: number,
  role: Role,
  actorStaffId: number,
): Promise<StaffRecord | null> {
  const [, , found] = await db.batch<StaffRecordRow>([
    db
      .prepare(
        `INSERT INTO role_grants (staff_id, role, granted_by_staff_id)
         SELECT id, ?2, ?3 FROM staff WHERE id = ?1
         ON CONFLICT (staff_id, role) DO NOTHING`,
      )
      .bind(staffId, role, actorStaffId),
    recordChange(db, {
      actorStaffId,
      action: 'role_grant.create',
      entityId: staffId,
      after: { role },
    }),
    staffRecordQuery(db, staffId),
  ]);
  return readStaffRecord(found?.results[0]);
}

/**
 * Returns the person as they are after it, or `null` when there is no such person. The last admin
 * still has the role.
 */
export async function revokeRole(
  db: D1Database,
  staffId: number,
  role: Role,
  actorStaffId: number,
): Promise<StaffRecord | null> {
  const [, , found] = await db.batch<StaffRecordRow>([
    db
      .prepare(
        `DELETE FROM role_grants
          WHERE staff_id = ?1 AND role = ?2
            AND (?2 <> 'admin' OR ?1 NOT IN (SELECT staff_id FROM last_admin))`,
      )
      .bind(staffId, role),
    recordChange(db, {
      actorStaffId,
      action: 'role_grant.delete',
      entityId: staffId,
      before: { role },
    }),
    staffRecordQuery(db, staffId),
  ]);
  return readStaffRecord(found?.results[0]);
}

interface Availability {
  isLastAdmin: boolean;
  isCodeFree: boolean;
  isDepartmentOpen: boolean;
  isEmploymentTypeOpen: boolean;
}

/** What decides if these values can be saved, for someone who has the id `staffId` or none yet. */
export async function findAvailability(
  db: D1Database,
  staffId: number | null,
  {
    code,
    departmentId,
    employmentTypeId,
  }: Pick<StaffRecord, 'code' | 'departmentId' | 'employmentTypeId'>,
): Promise<Availability> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM last_admin WHERE staff_id = ?1) AS isLastAdmin,
              NOT EXISTS (SELECT 1 FROM staff WHERE staff_code = ?2 AND id IS NOT ?1) AS isCodeFree,
              EXISTS (SELECT 1 FROM departments WHERE id = ?3 AND is_active = 1) AS isDepartmentOpen,
              EXISTS (SELECT 1 FROM employment_types WHERE id = ?4 AND is_active = 1) AS isEmploymentTypeOpen`,
    )
    .bind(staffId, code, departmentId, employmentTypeId)
    .first<Record<keyof Availability, number>>();
  return {
    isLastAdmin: row?.isLastAdmin === 1,
    isCodeFree: row?.isCodeFree === 1,
    isDepartmentOpen: row?.isDepartmentOpen === 1,
    isEmploymentTypeOpen: row?.isEmploymentTypeOpen === 1,
  };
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
      entityId: id,
      before: values(before),
      after: values(after),
    }),
  ]);
  return (saved?.results.length ?? 0) > 0;
}
