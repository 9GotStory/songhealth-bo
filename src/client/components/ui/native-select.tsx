import { ChevronDown } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './input';

/**
 * The browser's own list of choices, which phones show as their familiar picker. Its padding stops
 * growing on a narrow screen, so a short choice still fits when text is enlarged to 200%.
 */
export function NativeSelect({
  className,
  ...props
}: React.ComponentProps<'select'>): React.JSX.Element {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select
        className={cn(
          controlClass,
          'cursor-pointer appearance-none pr-[min(2.75rem,16vw)] pl-[min(1rem,5vw)]',
        )}
        {...props}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-[min(0.75rem,3vw)] size-5 -translate-y-1/2 text-brand-dark"
      />
    </span>
  );
}
