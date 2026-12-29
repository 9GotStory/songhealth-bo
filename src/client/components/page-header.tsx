import { ChevronLeft } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { SYSTEM_NAME } from '@/components/brand';

interface PageHeaderProps {
  /** The page's H1, and its name in the browser tab. */
  title: string;
  lead?: string;
  /** The page this one was opened from. `state` is what to tell it. */
  back?: { to: string; label: string; state?: unknown };
  /** The page's one main action. */
  action?: ReactNode;
}

export function PageHeader({ title, lead, back, action }: PageHeaderProps) {
  useEffect(() => {
    document.title = `${title} | ${SYSTEM_NAME}`;
  }, [title]);

  return (
    <div className="mb-6 lg:mb-8">
      {back && (
        <Link
          to={back.to}
          state={back.state}
          className="-mt-2 mb-1 -ml-1 inline-flex min-h-11 items-center gap-1 font-medium text-brand-dark underline-offset-4 hover:underline"
        >
          <ChevronLeft aria-hidden="true" className="size-5 shrink-0" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-page-title wrap-anywhere">{title}</h1>
          {lead && <p className="mt-1 max-w-[65ch] text-text-secondary">{lead}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
