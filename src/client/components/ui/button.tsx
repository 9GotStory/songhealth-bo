import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex min-h-12 cursor-pointer items-center justify-center gap-2.5 rounded-pill border-2 px-6 py-2 text-center text-copy font-semibold motion-safe:transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'border-brand-dark bg-brand-dark text-surface-base hover:border-brand-primary hover:bg-brand-primary',
        secondary:
          'border-transparent bg-surface-soft text-brand-dark hover:bg-plain-visual-to forced-colors:border-current',
        outline: 'border-brand-dark bg-transparent text-brand-dark hover:bg-surface-soft',
        ghost: 'border-transparent bg-transparent text-brand-dark hover:bg-surface-soft',
        destructive:
          'border-status-error bg-status-error text-surface-base hover:border-brand-dark hover:bg-brand-dark',
      },
      size: {
        default: '',
        sm: 'min-h-11 px-4 py-1.5 text-15',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps): React.JSX.Element {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { buttonVariants };
