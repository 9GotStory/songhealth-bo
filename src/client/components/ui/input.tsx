import type * as React from 'react';
import { cn } from '@/lib/utils';

export const controlClass =
  'block min-h-13 w-full min-w-0 rounded-14 border-[1.5px] border-border-input bg-surface-base px-4 text-copy text-text-primary placeholder:text-text-secondary-on-soft disabled:bg-status-closed disabled:text-text-secondary-on-soft aria-invalid:border-status-error';

export function Input({ className, ...props }: React.ComponentProps<'input'>): React.JSX.Element {
  return <input className={cn(controlClass, className)} {...props} />;
}
