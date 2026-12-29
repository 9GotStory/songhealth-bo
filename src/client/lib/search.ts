/** Whether any of the texts holds what was typed, in either case. Every text holds an empty search. */
export function matchesSearch(search: string, texts: string[]): boolean {
  const words = search.trim().toLowerCase();
  return texts.some((text) => text.toLowerCase().includes(words));
}
