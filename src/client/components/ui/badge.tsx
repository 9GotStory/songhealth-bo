import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-pill border border-transparent px-3 text-14 font-medium',
  {
    variants: {
      variant: {
        default: 'bg-surface-soft text-brand-dark',
        attention: 'bg-accent-warm text-brand-dark',
        closed: 'bg-status-closed text-text-primary',
        error: 'bg-status-error-soft text-status-error',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps): React.JSX.Element {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
