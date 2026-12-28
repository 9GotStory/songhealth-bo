import { cn } from '@/lib/utils';

/** The name people see. The project's code name stays out of the screen. */
export const SYSTEM_NAME = 'ระบบงานภายใน';

/** Browsers break อำเภอ|สอง, so the district's name is held together. */
export function OfficeName() {
  return (
    <>
      สำนักงานสาธารณสุข<span className="whitespace-nowrap">อำเภอสอง</span>
    </>
  );
}

/**
 * The mark beside the office's name. It is the website's placeholder until the office's approved
 * emblem is added (DESIGN.md "Navigation").
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-[44px] shrink-0 items-center justify-center rounded-14 bg-brand-primary text-surface-base forced-colors:border',
        className,
      )}
    >
      <svg className="size-[24px]" viewBox="0 0 24 24" fill="currentColor">
        <path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z" />
      </svg>
    </span>
  );
}

export function BrandName() {
  return (
    <span className="min-w-0">
      <span className="block font-heading text-[clamp(0.875rem,3.9vw,1rem)] leading-[1.35] font-medium wrap-anywhere text-brand-dark">
        <OfficeName />
      </span>
      <span className="block text-13 leading-[1.4] text-text-secondary">{SYSTEM_NAME}</span>
    </span>
  );
}
