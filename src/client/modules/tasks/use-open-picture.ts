import { useLocation, useNavigate } from 'react-router';

/**
 * The picture that lies over the page. It has a place of its own in the history of the browser, at the
 * same address, so that the way back of a phone closes the picture and stays on the page.
 */
export function useOpenPicture() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();

  return {
    openPictureId: (state as { picture?: number } | null)?.picture,
    openPicture: (id: number) =>
      // Beside what the page was told when it opened, such as the month to go back to.
      void navigate(pathname + search, { state: { ...(state as object | null), picture: id } }),
    /** Only while one is open, or it would leave the page. */
    closePicture: () => void navigate(-1),
  };
}
