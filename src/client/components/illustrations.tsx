import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * The Inspiration's drawings, copied from the website's src/components/drawings/ without their
 * motion. They stand only on the sign-in page and in an empty state (DESIGN.md "Illustrations").
 * The words beside a drawing already say what it shows, so a screen reader skips it.
 */
interface DrawingProps {
  className?: string;
}

function Drawing({ className, children }: DrawingProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      className={cn(
        'pointer-events-none size-24 overflow-visible fill-none stroke-brand-dark stroke-[2.6px] [stroke-linecap:round] [stroke-linejoin:round] **:[vector-effect:non-scaling-stroke]',
        className,
      )}
    >
      {children}
    </svg>
  );
}

export function PeopleDrawing(props: DrawingProps) {
  return (
    <Drawing {...props}>
      <circle className="fill-plain-visual-to stroke-none" cx="86" cy="46" r="12" />
      <path className="fill-plain-visual-to stroke-none" d="M66 100c0-16 9-26 22-26s22 10 22 26z" />
      <circle cx="84" cy="42" r="10" />
      <path d="M78 68c15-4 28 8 28 26" />
      <circle className="fill-surface-base" cx="46" cy="40" r="14" />
      <path className="fill-surface-base" d="M18 100c0-20 12-32 28-32s28 12 28 32z" />
    </Drawing>
  );
}

export function ClipboardDrawing(props: DrawingProps) {
  return (
    <Drawing {...props}>
      <rect className="fill-sage stroke-none" x="35" y="30" width="62" height="76" rx="8" />
      <rect className="fill-surface-base" x="27" y="22" width="62" height="76" rx="8" />
      <rect className="fill-accent-warm" x="45" y="14" width="26" height="15" rx="5" />
      <path
        className="stroke-2"
        d="M38 47l4 4 7-8M57 47h21M38 63l4 4 7-8M57 63h21M38 79l4 4 7-8M57 79h13"
      />
    </Drawing>
  );
}

export function HeartDrawing(props: DrawingProps) {
  return (
    <Drawing {...props}>
      <path
        className="fill-peach stroke-none"
        d="M67 105C31 81 27 53 45 43c12-6 20 2 22 8 2-6 10-14 22-8 18 10 14 38-22 62z"
      />
      <path
        className="fill-surface-base"
        d="M60 98C24 74 20 46 38 36c12-6 20 2 22 8 2-6 10-14 22-8 18 10 14 38-22 62z"
      />
      <path d="M14 66h26l6-13 9 25 8-18 4 6h14" />
      <circle className="fill-accent-warm stroke-none" cx="100" cy="24" r="7" />
    </Drawing>
  );
}

export function ShieldDrawing(props: DrawingProps) {
  return (
    <Drawing {...props}>
      <path
        className="fill-sky stroke-none"
        d="M67 24l34 12v28c0 22-16 38-34 46-18-8-34-24-34-46V36z"
      />
      <path
        className="fill-surface-base"
        d="M60 16l34 12v28c0 22-16 38-34 46-18-8-34-24-34-46V28z"
      />
      <path d="M45 60l11 11 20-23" />
      <path className="stroke-2" d="M104 12v12M98 18h12" />
    </Drawing>
  );
}

/** The wave the sign-in band ends in, in the page's own colour. */
export function BandWave({ className }: DrawingProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 140"
      preserveAspectRatio="none"
      className={cn('pointer-events-none fill-bg-page forced-colors:hidden', className)}
    >
      <path className="opacity-32" d="M0 60c180-50 360 40 600 10s420-70 840-10v80H0z" />
      <path className="opacity-58" d="M0 86c240-40 420 30 720 6s480-40 720 4v44H0z" />
      <path d="M0 112c300-30 540 24 840 4s420-20 600 0v24H0z" />
    </svg>
  );
}
