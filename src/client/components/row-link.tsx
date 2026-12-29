import { ChevronRight } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';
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

interface PlainRowProps extends RowProps {
  /** To move focus here, when the row has just joined the list. */
  ref?: Ref<HTMLLIElement>;
  /** Keeps the title at the top when the details are many lines. */
  isTall?: boolean;
  /** `h3` when the list stands under a heading of its own. */
  heading?: 'h2' | 'h3';
}

/** The same row when it says all there is, and so leads nowhere. */
export function PlainRow({ ref, ...row }: PlainRowProps) {
  return (
    <li
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      className="flex px-3 py-4.5 focus-visible:rounded-18"
    >
      <RowContent {...row} />
    </li>
  );
}

interface RowContentProps extends RowProps {
  titleId?: string;
  isTall?: boolean;
  heading?: 'h2' | 'h3';
}

function RowContent({
  title,
  titleId,
  children,
  details,
  isTall,
  heading: Heading = 'h2',
}: RowContentProps) {
  return (
    <div
      className={cn(
        'grid min-w-0 flex-1 gap-x-6 gap-y-1',
        details !== undefined && 'md:grid-cols-2',
        details !== undefined && !isTall && 'md:items-center',
      )}
    >
      <div className="min-w-0 wrap-anywhere">
        <Heading id={titleId} className="text-row-title">
          {title}
        </Heading>
        {children}
      </div>
      {details !== undefined && <div className="min-w-0 text-15 wrap-anywhere">{details}</div>}
    </div>
  );
}
