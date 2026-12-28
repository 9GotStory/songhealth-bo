import { ChevronDown } from 'lucide-react';
import type * as React from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './input';

/** The browser's own list of choices, which phones show as their familiar picker. */
export function NativeSelect({
  className,
  ...props
}: React.ComponentProps<'select'>): React.JSX.Element {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select className={cn(controlClass, 'cursor-pointer appearance-none pr-11')} {...props} />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-brand-dark"
      />
    </span>
  );
}
