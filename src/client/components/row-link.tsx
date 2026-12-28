import { ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

interface RowProps {
  title: string;
  /** Stands under the title: what tells it apart, or a badge for what is not as usual. */
  children?: ReactNode;
  /** More about it, in a second column from `md`. */
  details?: ReactNode;
}

interface RowLinkProps extends RowProps {
  /** Where the one link that covers the row leads. The title names it. */
  to: string;
}

/** One row of a list in a card (DESIGN.md "หน้ารายการ"). */
export function RowLink({ to, ...row }: RowLinkProps) {
  const titleId = useId();

  return (
    <li className="py-1">
      <div className="relative flex items-center gap-4 rounded-18 px-3 py-3.5 hover:bg-surface-soft motion-safe:transition-colors">
        <RowContent titleId={titleId} {...row} />
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-brand-primary" />
        <Link to={to} aria-labelledby={titleId} className="absolute inset-0 rounded-18" />
      </div>
    </li>
  );
}

/** The same row when it says all there is, and so leads nowhere. */
export function PlainRow(row: RowProps) {
  return (
    <li className="flex px-3 py-4.5">
      <RowContent {...row} />
    </li>
  );
}

function RowContent({ title, titleId, children, details }: RowProps & { titleId?: string }) {
  return (
    <div
      className={cn(
        'grid min-w-0 flex-1 gap-x-6 gap-y-1',
        details !== undefined && 'md:grid-cols-2 md:items-center',
      )}
    >
      <div className="min-w-0 wrap-anywhere">
        <h2 id={titleId} className="text-row-title">
          {title}
        </h2>
        {children}
      </div>
      {details !== undefined && <div className="min-w-0 text-15 wrap-anywhere">{details}</div>}
    </div>
  );
}
