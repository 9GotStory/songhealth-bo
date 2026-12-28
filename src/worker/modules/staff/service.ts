import type { Category, CategoryChange } from '@shared/schemas/staff';
import { listCategories, saveCategory, type CategoryType } from './repository';

type Refusal = 'CATEGORY_NOT_FOUND' | 'NAME_TAKEN' | 'CHANGED_MEANWHILE';

/** Renames, closes, opens or moves one category, all as one change in the history. */
export async function changeCategory(
  db: D1Database,
  type: CategoryType,
  id: number,
  { afterId, ...values }: CategoryChange,
  actorStaffId: number,
): Promise<{ category: Category } | { refusal: Refusal }> {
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
