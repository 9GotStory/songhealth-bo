import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router';
import { SYSTEM_NAME } from '@/components/brand';
import { ErrorBoundary } from '@/components/error-boundary';
import { HealthPage } from '@/modules/health/health-page';
import { ItemsPage } from '@/modules/items/items-page';
import { NotFoundPage } from '@/routes/not-found-page';

// The build replaces `import.meta.env.DEV` with `false`, so no deployed bundle holds the samples.
const DesignSample = import.meta.env.DEV
  ? lazy(async () => ({ default: (await import('@/routes/design/design-sample')).DesignSample }))
  : null;

export function App() {
  return (
    <Routes>
      {DesignSample && (
        <Route
          path="/design/*"
          element={
            <Suspense fallback={null}>
              <DesignSample />
            </Suspense>
          }
        />
      )}
      <Route path="*" element={<StarterApp />} />
    </Routes>
  );
}

/** The template's own pages, until the first real Module replaces them. */
function StarterApp() {
  const { pathname } = useLocation();

  return (
    <div lang="en" className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <span className="text-14 font-semibold tracking-tight">{SYSTEM_NAME}</span>
          <nav aria-label="Primary" className="flex items-center gap-4 text-14">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                isActive
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }
            >
              Items
            </NavLink>
            <NavLink
              to="/health"
              className={({ isActive }) =>
                isActive
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }
            >
              Health
            </NavLink>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        {/* Keyed by path so navigating away from a crashed page clears the fallback. */}
        <ErrorBoundary key={pathname}>
          <Routes>
            <Route path="/" element={<ItemsPage />} />
            <Route path="/health" element={<HealthPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
