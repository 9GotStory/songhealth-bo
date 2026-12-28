import type * as React from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './input';

export function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>): React.JSX.Element {
  return <textarea rows={3} className={cn(controlClass, 'py-3', className)} {...props} />;
}
