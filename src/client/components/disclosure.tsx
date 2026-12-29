import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface DisclosureProps {
  summary: string;
  /** For the line that opens it. */
  className?: string;
  /** Opens or folds it when this changes. In between, whoever reads the page decides. */
  open?: boolean;
  children: ReactNode;
}

/** Details that are seldom needed, folded away until asked for. The arrow points down while open. */
export function Disclosure({ summary, className, open, children }: DisclosureProps) {
  return (
    <details open={open} className="group">
      <summary
        className={cn(
          'flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 font-medium text-brand-dark underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden',
          className,
        )}
      >
        <ChevronRight aria-hidden="true" className="-ml-1 size-5 shrink-0 group-open:rotate-90" />
        {summary}
      </summary>
      {children}
    </details>
  );
}
