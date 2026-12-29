import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

// The space around the words stops growing on a narrow screen, so they still fit at 200% text size.
const buttonVariants = cva(
  'inline-flex min-h-12 cursor-pointer items-center justify-center gap-[min(0.625rem,3vw)] rounded-pill border-2 px-[min(1.5rem,7.5vw)] py-2 text-center text-copy font-semibold motion-safe:transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0',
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
        sm: 'min-h-11 px-[min(1rem,5vw)] py-1.5 text-15',
        // For an icon alone, which needs an `aria-label` (DESIGN.md "ไอคอน").
        icon: 'min-h-11 w-[min(2.75rem,15vw)] shrink-0 px-0 py-1.5',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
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
