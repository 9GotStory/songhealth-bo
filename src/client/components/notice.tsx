import { CircleAlert, CircleCheckBig } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface NoticeProps {
  /** `error` interrupts a screen reader; `success` waits for its turn. */
  tone: 'error' | 'success';
  title: string;
  children?: ReactNode;
}

/** What just happened to the whole form or page. A field's own problem stands under the field. */
export function Notice({ tone, title, children }: NoticeProps) {
  const isError = tone === 'error';
  const Icon = isError ? CircleAlert : CircleCheckBig;

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={cn(
        'mb-5 flex items-start gap-3 rounded-18 border-[1.5px] p-4',
        isError
          ? 'border-status-error bg-status-error-soft'
          : 'border-brand-primary bg-surface-soft',
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn('mt-1 size-5 shrink-0', isError ? 'text-status-error' : 'text-brand-primary')}
      />
      <div className="min-w-0 wrap-anywhere">
        <p className={cn('font-semibold', isError ? 'text-status-error' : 'text-brand-dark')}>
          {title}
        </p>
        {children && <p className="text-15">{children}</p>}
      </div>
    </div>
  );
}
