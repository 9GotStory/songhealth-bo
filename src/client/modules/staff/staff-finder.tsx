import type { Category, StaffListEntry } from '@shared/schemas/staff';
import { Search } from 'lucide-react';
import { Fragment, useRef, type ReactNode } from 'react';
import { ListFilters, type ListFilter } from '@/components/list-filters';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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
  moreFilters?: ListFilter[];
  /** Whom the count is of, when `staff` holds only some of them. */
  counted?: string;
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
  moreFilters = [],
  counted = 'คน',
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

  const departmentChoices = [
    { value: '', label: 'ทุกกลุ่มงาน' },
    ...departments.map(({ id, name }) => ({ value: String(id), label: name })),
    { value: NO_DEPARTMENT, label: 'ไม่สังกัดกลุ่มงาน' },
  ];
  // An old link may name one that is gone. It finds nobody, so what it asks for must be in sight.
  if (!departmentChoices.some(({ value }) => value === department)) {
    departmentChoices.push({ value: department, label: 'กลุ่มงานที่ไม่มีในรายการ' });
  }

  return (
    <>
      <ListFilters
        count={`พบ ${found.length} ${counted}`}
        filters={[
          {
            label: 'กลุ่มงาน',
            value: department,
            choices: departmentChoices,
            onChange: (value) => filter('department', value),
          },
          ...moreFilters,
        ]}
        search={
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
        }
      />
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
