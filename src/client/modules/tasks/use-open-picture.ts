import { useLocation, useNavigate } from 'react-router';

/**
 * Whether this picture lies over the page. An open one has a place of its own in the history of the
 * browser, at the same address, so that the way back of a phone closes it and stays on the page.
 */
export function useOpenPicture(attachmentId: number) {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();

  return {
    isOpen: (state as { picture?: number } | null)?.picture === attachmentId,
    open: () =>
      // Beside what the page was told when it opened, such as the month to go back to.
      void navigate(pathname + search, {
        state: { ...(state as object | null), picture: attachmentId },
      }),
    /** Only while it is open, or it would leave the page. */
    close: () => void navigate(-1),
  };
}
