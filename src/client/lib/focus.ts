/** Used as a `ref`: moves focus to what has just appeared, so a screen reader reads it. */
export const focusOnMount = (element: HTMLElement | null) => element?.focus();

/** The same, without scrolling away from the top of a page that has just opened. */
export const focusInPlace = (element: HTMLElement | null) =>
  element?.focus({ preventScroll: true });
