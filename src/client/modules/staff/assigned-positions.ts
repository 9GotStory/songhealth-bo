/** The rows of the form. The one marked as main goes first when they are saved. */
export interface AssignedRows {
  rows: { key: number; title: string }[];
  mainKey: number;
}

export const assignedRowsOf = (titles: string[]): AssignedRows => ({
  rows: titles.map((title, key) => ({ key, title })),
  mainKey: 0,
});

/** The name of a row's field in the form. */
export const assignedInputName = (key: number) => `assignedPosition-${key}`;

/** The titles to save, the main one first. A row that nothing was typed in does not count. */
export function titlesOf({ rows, mainKey }: AssignedRows): string[] {
  const filled = rows.filter(({ title }) => title.trim() !== '');
  return [
    ...filled.filter(({ key }) => key === mainKey),
    ...filled.filter(({ key }) => key !== mainKey),
  ].map(({ title }) => title.trim());
}

/** The first row that repeats one above it. */
export function repeatedRow({ rows }: AssignedRows): number | undefined {
  const titles = rows.map(({ title }) => title.trim());
  return rows.find((_, index) => titles[index] && titles.indexOf(titles[index]) < index)?.key;
}
