import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: React.ComponentProps<'span'>): React.JSX.Element {
  return (
    <span
      className={cn(
        'block rounded-14 bg-surface-soft motion-safe:animate-pulse forced-colors:border',
        className,
      )}
      {...props}
    />
  );
}
