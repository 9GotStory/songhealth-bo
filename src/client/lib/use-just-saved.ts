import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** What the page that led here has just saved, in its words. Coming back or loading the page again does not repeat it. */
export function useJustSaved(): string | undefined {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const [saved] = useState(() => (state as { saved?: string } | null)?.saved);

  useEffect(() => {
    const { saved: told, ...rest } = (state ?? {}) as { saved?: string };
    if (told !== undefined) {
      void navigate(pathname + search, { replace: true, state: rest });
    }
  }, [navigate, pathname, search, state]);

  return saved;
}
