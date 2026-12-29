import { SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

export interface ListFilter {
  label: string;
  value: string;
  /** Where it stands while nobody has narrowed the list. */
  usual?: string;
  choices: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

interface ListFiltersProps {
  filters: ListFilter[];
  /** The page's search box, which the button then stands beside. */
  search?: ReactNode;
  /** How many were found, in words. */
  count?: string;
  /** The button, where focus goes once the filters are cleared on a page without a search box. */
  ref?: RefObject<HTMLButtonElement | null>;
}

/** The filters of a list, folded behind one button (DESIGN.md "หน้ารายการ"). */
export function ListFilters({ filters, search, count, ref }: ListFiltersProps) {
  const [open, setOpen] = useState(false);
  const ownRef = useRef<HTMLButtonElement>(null);
  const buttonRef = ref ?? ownRef;
  const panelId = useId();
  const inUse = filters.filter(({ value, usual = '' }) => value !== usual);

  useEffect(() => {
    if (!open) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Or the browser would empty the search box as well.
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open, buttonRef]);

  const button = (
    <Button
      ref={buttonRef}
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      // As tall as the search box that it stands beside.
      className={cn('shrink-0 px-3', search && 'min-h-13', open && 'bg-surface-soft')}
      onClick={(event) => {
        setOpen(!open);
        // Safari leaves focus where it was when a button is pressed.
        event.currentTarget.focus();
      }}
    >
      <SlidersHorizontal aria-hidden="true" />
      กรอง{inUse.length > 0 && ` (${inUse.length})`}
    </Button>
  );

  return (
    <>
      {search && (
        <div className="mb-3 flex flex-wrap gap-2">
          <div className="min-w-0 flex-[1_1_9rem]">{search}</div>
          {button}
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3">
        <p role="status" className="text-15 text-text-secondary">
          {count}
        </p>
        {!search && button}
      </div>
      {open ? (
        <Card id={panelId} className="mb-4 grid gap-4 p-5 sm:p-7 md:grid-cols-2">
          {filters.map(({ label, value, choices, onChange }) => (
            <FormField key={label} label={label}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={value}
                  onChange={(event) => onChange(event.target.value)}
                >
                  {choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          ))}
        </Card>
      ) : (
        inUse.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {inUse.map(({ label, value, usual = '', choices, onChange }) => {
              const chosen = choices.find((choice) => choice.value === value)?.label;
              return (
                <button
                  key={label}
                  type="button"
                  aria-label={`เลิกกรอง ${chosen}`}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-pill bg-surface-soft px-4 py-1.5 text-left text-15 font-medium text-brand-dark hover:bg-plain-visual-to motion-safe:transition-colors forced-colors:border"
                  onClick={() => {
                    onChange(usual);
                    // This tag is about to go.
                    buttonRef.current?.focus();
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">{chosen}</span>
                  <X aria-hidden="true" className="size-4 shrink-0" />
                </button>
              );
            })}
          </div>
        )
      )}
    </>
  );
}
