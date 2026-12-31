import type { RefObject } from 'react';

/** A phone takes two taps for a double tap up to about 350 ms apart. */
const SECOND_TAP_MS = 400;

/**
 * Closes a sheet once something in it was chosen, a moment later. The second tap of a double tap
 * would otherwise land on the page under it, where a link of the bar at the foot leaves the form.
 */
export function closeAfterChoice(sheetRef: RefObject<HTMLDialogElement | null>) {
  setTimeout(() => sheetRef.current?.close(), SECOND_TAP_MS);
}
