import { CircleAlert, CircleCheckBig, TriangleAlert } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'error' | 'success' | 'attention';

interface NoticeProps {
  /**
   * `error` interrupts a screen reader and `success` waits for its turn. `attention` is something to
   * act on that was there before the page opened, so it is read in its place.
   */
  tone: Tone;
  title: string;
  children?: ReactNode;
  /** To move focus here, when the notice stands away from the button that caused it. */
  ref?: Ref<HTMLDivElement>;
}

const TONES = {
  error: {
    icon: CircleAlert,
    role: 'alert',
    box: 'border-status-error bg-status-error-soft',
    iconColor: 'text-status-error',
    titleColor: 'text-status-error',
  },
  success: {
    icon: CircleCheckBig,
    role: 'status',
    box: 'border-brand-primary bg-surface-soft',
    iconColor: 'text-brand-primary',
    titleColor: 'text-brand-dark',
  },
  attention: {
    icon: TriangleAlert,
    role: 'note',
    box: 'border-accent-warm bg-surface-base',
    iconColor: 'text-brand-dark',
    titleColor: 'text-brand-dark',
  },
} as const satisfies Record<Tone, unknown>;

/** What just happened to the whole form or page, or what needs attention there. A field's own problem stands under the field. */
export function Notice({ tone, title, children, ref }: NoticeProps) {
  const { icon: Icon, role, box, iconColor, titleColor } = TONES[tone];

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={role}
      className={cn('mb-6 flex flex-wrap items-start gap-3 rounded-18 border-[1.5px] p-4', box)}
    >
      <Icon aria-hidden="true" className={cn('mt-1 size-5 shrink-0', iconColor)} />
      {/* The words move under the icon when enlarged text leaves them too little room beside it. */}
      <div className="min-w-0 flex-1 basis-32 wrap-anywhere">
        <p className={cn('font-semibold', titleColor)}>{title}</p>
        {children && <p className="text-15">{children}</p>}
      </div>
    </div>
  );
}
