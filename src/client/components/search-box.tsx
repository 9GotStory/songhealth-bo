import { Search } from 'lucide-react';
import type { Ref } from 'react';
import { Input } from '@/components/ui/input';

interface SearchBoxProps {
  /** Names the box to a screen reader. The page shows no label (DESIGN.md "หน้ารายการ"). */
  label: string;
  /** What the search looks through, in words. */
  hint: string;
  value: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
}

/** The search of a list, to stand beside the button of `ListFilters`. */
export function SearchBox({ label, hint, value, onChange, ref }: SearchBoxProps) {
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-dark"
      />
      <Input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={hint}
        autoComplete="off"
        className="pl-11"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
