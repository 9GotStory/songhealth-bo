import type { Category, StaffListEntry } from '@shared/schemas/staff';
import { Search } from 'lucide-react';
import { Fragment, useRef, type ReactNode } from 'react';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useAddressFilters } from '@/lib/use-address-filters';

/** Stands in the address for people who belong to none. */
const NO_DEPARTMENT = 'none';

interface StaffFinderProps<Person> {
  staff: Person[];
  departments: Pick<Category, 'id' | 'name'>[];
  /** What the search looks through, in words and for one person. */
  searchHint: string;
  searched: (person: Person) => string[];
  /** The page's own filters, which have already narrowed `staff`. */
  moreFilters?: ReactNode;
  /** What to try when nobody is found. */
  advice: string;
  /** One person's row, as an `li`. */
  row: (person: Person) => ReactNode;
}

/** A list of Staff that is searched and narrowed by department (DESIGN.md "หน้ารายการ"). */
export function StaffFinder<Person extends Pick<StaffListEntry, 'id' | 'departmentId'>>({
  staff,
  departments,
  searchHint,
  searched,
  moreFilters,
  advice,
  row,
}: StaffFinderProps<Person>) {
  const searchRef = useRef<HTMLInputElement>(null);
  const { params, filter, clear } = useAddressFilters();
  const search = params.get('q') ?? '';
  const department = params.get('department') ?? '';

  const words = search.trim().toLowerCase();
  const found = staff.filter(
    (person) =>
      (department === '' || String(person.departmentId ?? NO_DEPARTMENT) === department) &&
      searched(person).some((text) => text.toLowerCase().includes(words)),
  );

  return (
    <>
      <div className="mb-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-dark"
            />
            <Input
              ref={searchRef}
              type="search"
              aria-label="ค้นหาบุคลากร"
              placeholder={searchHint}
              autoComplete="off"
              className="pl-11"
              value={search}
              onChange={(event) => filter('q', event.target.value)}
            />
          </div>
          <NativeSelect
            aria-label="กลุ่มงาน"
            value={department}
            onChange={(event) => filter('department', event.target.value)}
          >
            <option value="">ทุกกลุ่มงาน</option>
            {departments.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value={NO_DEPARTMENT}>ไม่สังกัดกลุ่มงาน</option>
          </NativeSelect>
        </div>
        {moreFilters}
      </div>
      <p role="status" className="mb-2 text-15 text-text-secondary">
        พบ {found.length} คน
      </p>
      {found.length > 0 ? (
        <Card>
          <ul className="divide-y px-2 py-1 sm:px-3">
            {found.map((person) => (
              <Fragment key={person.id}>{row(person)}</Fragment>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          title="ไม่พบบุคลากรที่ตรงกับตัวกรอง"
          action={
            <Button
              variant="outline"
              onClick={() => {
                clear();
                searchRef.current?.focus();
              }}
            >
              ล้างตัวกรอง
            </Button>
          }
        >
          {advice}
        </EmptyState>
      )}
    </>
  );
}
