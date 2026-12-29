import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Ref } from 'react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { addMonths } from '@/lib/calendar-date';
import { formatThaiMonth } from '@/lib/thai-date';

interface MonthPickerProps {
  /** As `2026-12`. */
  month: string;
  onChange: (month: string) => void;
  /** The list of months, where focus goes when a button that changed the month has gone. */
  ref?: Ref<HTMLSelectElement>;
}

/**
 * One month, with the one before and the one after beside it. The list holds a year each way and
 * follows the month shown, so no month is out of reach.
 */
export function MonthPicker({ month, onChange, ref }: MonthPickerProps) {
  const months = Array.from({ length: 25 }, (_, index) => addMonths(month, index - 12));

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label="เดือนก่อนหน้า"
        className="w-[min(2.75rem,15vw)] shrink-0 px-0"
        onClick={() => onChange(addMonths(month, -1))}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <NativeSelect
        ref={ref}
        aria-label="เดือน"
        value={month}
        onChange={(event) => onChange(event.target.value)}
        className="flex-1"
      >
        {months.map((choice) => (
          <option key={choice} value={choice}>
            {formatThaiMonth(choice)}
          </option>
        ))}
      </NativeSelect>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label="เดือนถัดไป"
        className="w-[min(2.75rem,15vw)] shrink-0 px-0"
        onClick={() => onChange(addMonths(month, 1))}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  );
}
