import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** The name that a form has just saved. Coming back or loading the page again does not repeat it. */
export function useJustSaved(): string | undefined {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const [saved] = useState(() => (state as { saved?: string } | null)?.saved);

  useEffect(() => {
    if (state) {
      void navigate(pathname + search, { replace: true, state: null });
    }
  }, [navigate, pathname, search, state]);

  return saved;
}
