import type {
  Category,
  CategoryChange,
  NewStaff,
  Role,
  StaffChange,
  StaffRecord,
} from '@shared/schemas/staff';
import {
  addStaff,
  findAvailability,
  findStaffRecord,
  listCategories,
  revokeRole,
  saveCategory,
  saveStaff,
  type CategoryType,
} from './repository';

type CategoryRefusal = 'CATEGORY_NOT_FOUND' | 'NAME_TAKEN' | 'CHANGED_MEANWHILE';

/** Renames, closes, opens or moves one category, all as one change in the history. */
export async function changeCategory(
  db: D1Database,
  type: CategoryType,
  id: number,
  { afterId, ...values }: CategoryChange,
  actorStaffId: number,
): Promise<{ category: Category } | { refusal: CategoryRefusal }> {
  const list = await listCategories(db, type);
  const category = list.find((entry) => entry.id === id);
  if (!category) {
    return { refusal: 'CATEGORY_NOT_FOUND' };
  }
  if (list.some((entry) => entry.id !== id && entry.name === values.name)) {
    return { refusal: 'NAME_TAKEN' };
  }

  const order = list.map((entry) => entry.id);
  const newOrder = afterId === undefined ? order : moveBehind(order, id, afterId);
  if (!newOrder) {
    return { refusal: 'CATEGORY_NOT_FOUND' };
  }

  const changed: Category = { ...category, ...values };
  const isSame =
    changed.name === category.name &&
    changed.isActive === category.isActive &&
    newOrder.indexOf(id) === order.indexOf(id);
  if (isSame) {
    return { category };
  }

  const isSaved = await saveCategory(
    db,
    type,
    { category, order },
    { category: changed, order: newOrder },
    actorStaffId,
  );
  return isSaved ? { category: changed } : { refusal: 'CHANGED_MEANWHILE' };
}

/** Returns `null` when there is no other one with the id `afterId`. */
function moveBehind(order: number[], id: number, afterId: number | null): number[] | null {
  const others = order.filter((other) => other !== id);
  const place = afterId === null ? 0 : others.indexOf(afterId) + 1;
  return afterId !== null && place === 0 ? null : others.toSpliced(place, 0, id);
}

type StaffRefusal =
  | 'STAFF_NOT_FOUND'
  | 'STAFF_CODE_TAKEN'
  | 'DEPARTMENT_UNAVAILABLE'
  | 'EMPLOYMENT_TYPE_UNAVAILABLE'
  | 'LAST_ADMIN'
  | 'CHANGED_MEANWHILE';

export async function createStaff(
  db: D1Database,
  values: NewStaff,
  actorStaffId: number,
): Promise<{ staff: StaffRecord } | { refusal: StaffRefusal }> {
  const id = await addStaff(db, values, actorStaffId);
  return id === null
    ? { refusal: await whyNotSaved(db, null, values) }
    : { staff: { id, ...values, status: 'active', roles: [] } };
}

/** Saves everything sent, the status included, as one change in the history. */
export async function changeStaff(
  db: D1Database,
  id: number,
  change: StaffChange,
  actorStaffId: number,
): Promise<{ staff: StaffRecord } | { refusal: StaffRefusal }> {
  const before = await findStaffRecord(db, id);
  if (!before) {
    return { refusal: 'STAFF_NOT_FOUND' };
  }
  const after: StaffRecord = { ...before, ...change };
  if (JSON.stringify(after) === JSON.stringify(before)) {
    return { staff: before };
  }
  return (await saveStaff(db, before, after, actorStaffId))
    ? { staff: after }
    : { refusal: await whyNotSaved(db, before, after) };
}

export async function withdrawRole(
  db: D1Database,
  id: number,
  role: Role,
  actorStaffId: number,
): Promise<{ staff: StaffRecord } | { refusal: StaffRefusal }> {
  const staff = await revokeRole(db, id, role, actorStaffId);
  if (!staff) {
    return { refusal: 'STAFF_NOT_FOUND' };
  }
  // Only the last admin keeps a role that was to go.
  return staff.roles.includes(role) ? { refusal: 'LAST_ADMIN' } : { staff };
}

/** The write itself refuses the values. This looks afterwards for the reason to give. */
async function whyNotSaved(
  db: D1Database,
  before: StaffRecord | null,
  values: NewStaff | StaffRecord,
): Promise<StaffRefusal> {
  const available = await findAvailability(db, before?.id ?? null, values);
  if (!available.isCodeFree) {
    return 'STAFF_CODE_TAKEN';
  }
  const { departmentId, employmentTypeId } = values;
  if (
    departmentId !== null &&
    departmentId !== before?.departmentId &&
    !available.isDepartmentOpen
  ) {
    return 'DEPARTMENT_UNAVAILABLE';
  }
  if (employmentTypeId !== before?.employmentTypeId && !available.isEmploymentTypeOpen) {
    return 'EMPLOYMENT_TYPE_UNAVAILABLE';
  }
  if (available.isLastAdmin && 'status' in values && values.status === 'inactive') {
    return 'LAST_ADMIN';
  }
  return 'CHANGED_MEANWHILE';
}
