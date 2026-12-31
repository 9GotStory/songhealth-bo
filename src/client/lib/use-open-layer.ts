import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * Whether the modal of this name lies over the page. An open one has a place of its own in the
 * history of the browser, at the same address, so that the way back of a phone closes it and stays
 * on the page.
 */
export function useOpenLayer(name: string) {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();

  return {
    isOpen: (state as { layer?: string } | null)?.layer === name,
    open: () =>
      // Beside what the page was told when it opened, such as the month to go back to.
      void navigate(pathname + search, {
        state: { ...(state as object | null), layer: name },
      }),
    /** Only while it is open, or it would leave the page. */
    close: () => void navigate(-1),
  };
}

/**
 * The same for a sheet of a form. It is not open again when the form is, such as on the way forward
 * from what was saved, where it would lie over empty fields.
 */
export function useOpenSheet() {
  const [name] = useState(() => `sheet-${Math.random()}`);
  return useOpenLayer(name);
}
