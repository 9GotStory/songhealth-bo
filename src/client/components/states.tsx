import { CircleAlert, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface EmptyStateProps {
  title: string;
  /** What to do next, in one sentence. */
  children: ReactNode;
  /** A drawing for a page with no data yet. A filter that finds nothing takes none. */
  drawing?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, children, drawing, action }: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-center gap-2 px-5 py-10 text-center sm:py-14">
      {drawing}
      <h2 className="mt-2 text-card-title">{title}</h2>
      <p className="max-w-[45ch] text-text-secondary">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

interface LoadErrorProps {
  title: string;
  /** The cause and what the person can do about it. */
  children: ReactNode;
  retryLabel: string;
  onRetry: () => void;
}

export function LoadError({ title, children, retryLabel, onRetry }: LoadErrorProps) {
  return (
    <Card className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:p-7">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-14 bg-status-error-soft text-status-error">
        <CircleAlert aria-hidden="true" className="size-6" />
      </span>
      <div className="min-w-0">
        <div role="alert">
          <h2 className="text-card-title">{title}</h2>
          <p className="mt-1 max-w-[65ch]">{children}</p>
        </div>
        <Button
          variant="outline"
          className="mt-4"
          onClick={(event) => {
            // What loads next replaces this button, so focus moves to the page before it goes.
            event.currentTarget.closest('main')?.focus({ preventScroll: true });
            onRetry();
          }}
        >
          <RefreshCw aria-hidden="true" />
          {retryLabel}
        </Button>
      </div>
    </Card>
  );
}

/** Holds a list's place while it loads. The words are for a screen reader. */
export function ListSkeleton({ label }: { label: string }) {
  return (
    <Card>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden="true" className="divide-y px-5 sm:px-7">
        {Array.from({ length: 5 }, (_, row) => (
          <div key={row} className="space-y-2.5 py-5">
            <Skeleton className="h-5 w-3/5 max-w-64" />
            <Skeleton className="h-4 w-4/5 max-w-96" />
          </div>
        ))}
      </div>
    </Card>
  );
}
