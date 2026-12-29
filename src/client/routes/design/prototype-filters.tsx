// PROTOTYPE for #53. Throwaway: it answers "what should filters look like on a phone?" and is never
// merged. Three variants on /design/staff and /design/history, chosen with ?variant=A|B|C.
// Verdict: C, on every screen size. The agent brief on #53 says where the real one differs from this.
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChoiceChips } from '@/components/choice-chips';
import { PageHeader } from '@/components/page-header';
import { RowLink } from '@/components/row-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';
import { DEPARTMENTS, STAFF } from './sample-data';

const VARIANTS = { A: 'แบบปัจจุบัน', B: 'ชิปแถวเดียว', C: 'พับหลังปุ่มกรอง' } as const;
type Variant = keyof typeof VARIANTS;
const KEYS = Object.keys(VARIANTS) as Variant[];

interface Filter {
  label: string;
  value: string;
  /** What it stands at when nobody has narrowed the list. */
  initial: string;
  choices: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  /** Shown as chips today: a few fixed choices. */
  chips?: boolean;
}

interface FiltersProps {
  filters: Filter[];
  search?: { value: string; onChange: (value: string) => void };
  count: string;
}

const labelOf = ({ choices, value }: Filter) =>
  choices.find((choice) => choice.value === value)?.label;

function Options({ choices }: Pick<Filter, 'choices'>) {
  return choices.map(({ value, label }) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

function SearchBox({ value, onChange }: NonNullable<FiltersProps['search']>) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-dark"
      />
      <Input
        type="search"
        aria-label="ค้นหาบุคลากร"
        placeholder="ชื่อ หรือรหัสบุคลากร"
        className="pl-11"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

const Count = ({ children }: { children: string }) => (
  <p role="status" className="mb-2 text-15 text-text-secondary">
    {children}
  </p>
);

function VariantA({ filters, search, count }: FiltersProps) {
  return (
    <>
      <div className="mb-4 space-y-3">
        <div
          className={cn(
            'grid gap-3',
            search ? 'md:grid-cols-[minmax(0,1fr)_18rem]' : 'md:grid-cols-2',
          )}
        >
          {search && <SearchBox {...search} />}
          {filters
            .filter(({ chips }) => !chips)
            .map((filter) => (
              <NativeSelect
                key={filter.label}
                aria-label={filter.label}
                value={filter.value}
                onChange={(event) => filter.onChange(event.target.value)}
              >
                <Options choices={filter.choices} />
              </NativeSelect>
            ))}
        </div>
        {filters
          .filter(({ chips }) => chips)
          .map((filter) => (
            <ChoiceChips key={filter.label} name={filter.label} {...filter} />
          ))}
      </div>
      <Count>{count}</Count>
    </>
  );
}

/** As wide as the chosen words: the browser's select lies unseen over a chip that shows them. */
function SelectChip(filter: Filter) {
  const isSet = filter.value !== filter.initial;
  return (
    <span
      className={cn(
        'relative inline-flex min-h-11 max-w-full items-center gap-1 rounded-pill border px-3.5 py-1 text-15 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-primary',
        isSet
          ? 'border-brand-primary bg-surface-soft font-semibold text-brand-dark'
          : 'border-border-input text-text-primary',
      )}
    >
      <span aria-hidden="true" className="truncate">
        {labelOf(filter)}
      </span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-brand-dark" />
      <select
        aria-label={filter.label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        value={filter.value}
        onChange={(event) => filter.onChange(event.target.value)}
      >
        <Options choices={filter.choices} />
      </select>
    </span>
  );
}

function VariantB({ filters, search, count }: FiltersProps) {
  return (
    <>
      <div className="mb-3 space-y-3">
        {search && <SearchBox {...search} />}
        <div className="flex flex-wrap gap-2">
          {filters.map((filter) => (
            <SelectChip key={filter.label} {...filter} />
          ))}
        </div>
      </div>
      <Count>{count}</Count>
    </>
  );
}

function VariantC({ filters, search, count }: FiltersProps) {
  const [isOpen, setIsOpen] = useState(false);
  const set = filters.filter(({ value, initial }) => value !== initial);
  const toggle = (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={() => setIsOpen(!isOpen)}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-14 px-3 text-15 font-semibold text-brand-dark hover:bg-surface-soft',
        search ? 'min-h-13' : 'min-h-11',
        isOpen && 'bg-surface-soft',
      )}
    >
      <SlidersHorizontal aria-hidden="true" className="size-5" />
      กรอง{set.length > 0 && ` (${set.length})`}
    </button>
  );

  return (
    <>
      {search && (
        <div className="mb-3 flex gap-1">
          <SearchBox {...search} />
          {toggle}
        </div>
      )}
      <div className="mb-2 flex items-center justify-between gap-3">
        <p role="status" className="text-15 text-text-secondary">
          {count}
        </p>
        {!search && toggle}
      </div>
      {isOpen && (
        <Card className="mb-4 space-y-4 p-5">
          {filters.map((filter) => (
            <label key={filter.label} className="block">
              <span className="mb-1 block text-15 font-semibold">{filter.label}</span>
              <NativeSelect
                value={filter.value}
                onChange={(event) => filter.onChange(event.target.value)}
              >
                <Options choices={filter.choices} />
              </NativeSelect>
            </label>
          ))}
        </Card>
      )}
      {!isOpen && set.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {set.map((filter) => (
            <button
              key={filter.label}
              type="button"
              aria-label={`เลิกกรอง ${labelOf(filter)}`}
              onClick={() => filter.onChange(filter.initial)}
              className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1 rounded-pill bg-surface-soft px-3.5 text-15 font-medium text-brand-dark"
            >
              <span className="truncate">{labelOf(filter)}</span>
              <X aria-hidden="true" className="size-4 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function useVariant() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('variant');
  const variant = KEYS.find((key) => key === asked) ?? 'A';
  const step = (by: number) => {
    const next = KEYS[(KEYS.indexOf(variant) + by + KEYS.length) % KEYS.length] ?? 'A';
    setParams((old) => {
      old.set('variant', next);
      return old;
    });
  };
  return { variant, step };
}

function Filters(props: FiltersProps) {
  const { variant } = useVariant();
  const Shown = { A: VariantA, B: VariantB, C: VariantC }[variant];
  return <Shown {...props} />;
}

function PrototypeSwitcher() {
  const { variant, step } = useVariant();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, select, textarea'))
        return;
      if (event.key === 'ArrowLeft') step(-1);
      if (event.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!import.meta.env.DEV) return null;

  return (
    <div
      data-prototype-switcher
      className="fixed bottom-28 left-1/2 z-50 flex -translate-x-1/2 items-center rounded-pill bg-text-primary text-14 whitespace-nowrap text-surface-base shadow-lift"
    >
      <button type="button" aria-label="แบบก่อนหน้า" className="p-3" onClick={() => step(-1)}>
        <ChevronLeft className="size-5" />
      </button>
      {variant} ({VARIANTS[variant]})
      <button type="button" aria-label="แบบถัดไป" className="p-3" onClick={() => step(1)}>
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}

const DEPARTMENT_CHOICES = [
  { value: '', label: 'ทุกกลุ่มงาน' },
  ...DEPARTMENTS.map((name) => ({ value: name as string, label: name as string })),
];
const STATUS_CHOICES = [
  { value: 'active', label: 'ปฏิบัติงานอยู่' },
  { value: 'inactive', label: 'ไม่ปฏิบัติงาน' },
  { value: 'all', label: 'ทั้งหมด' },
];

export function PrototypeStaffPage() {
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState('active');
  const found = STAFF.filter(
    (person) =>
      (status === 'all' || person.status === status) &&
      (department === '' || person.department === department) &&
      (person.name.includes(search.trim()) ||
        person.code.toLowerCase().includes(search.trim().toLowerCase())),
  );

  return (
    <>
      <PageHeader
        title="บุคลากร"
        lead="เพิ่มและแก้ไขข้อมูลบุคลากรของหน่วยงาน"
        action={
          <Button>
            <Plus aria-hidden="true" />
            เพิ่มบุคลากร
          </Button>
        }
      />
      <Filters
        search={{ value: search, onChange: setSearch }}
        count={`พบ ${found.length} คน`}
        filters={[
          {
            label: 'กลุ่มงาน',
            value: department,
            initial: '',
            choices: DEPARTMENT_CHOICES,
            onChange: setDepartment,
          },
          {
            label: 'สถานะ',
            value: status,
            initial: 'active',
            choices: STATUS_CHOICES,
            onChange: setStatus,
            chips: true,
          },
        ]}
      />
      <Card>
        <ul className="divide-y px-2 py-1 sm:px-3">
          {found.map((person) => (
            <RowLink
              key={person.code}
              to={`/design/staff/${person.code}`}
              title={person.name}
              details={
                <>
                  <p>{person.position}</p>
                  <p className="text-text-secondary-on-soft">
                    {person.department ?? 'ไม่สังกัดกลุ่มงาน'}
                  </p>
                </>
              }
            >
              <p className="text-14 text-text-secondary-on-soft">รหัส {person.code}</p>
              {person.status === 'inactive' && (
                <Badge variant="closed" className="mt-1">
                  ไม่ปฏิบัติงาน
                </Badge>
              )}
            </RowLink>
          ))}
        </ul>
      </Card>
      <PrototypeSwitcher />
    </>
  );
}

const TYPES = ['บุคลากร', 'กลุ่มงาน', 'ประเภทบุคลากร', 'สิทธิ์เสริม', 'การผูก LINE'];
const CHANGES = [
  { type: 'บุคลากร', what: 'แก้ไขบุคลากร', about: 'นายทดลอง ใจเย็น', actor: 'นางสาวสมมติ ตั้งใจงาน' },
  { type: 'สิทธิ์เสริม', what: 'ให้สิทธิ์เสริม', about: 'นางตัวแทน ช่วยเหลือ', actor: 'เจ้าของระบบ' },
  { type: 'กลุ่มงาน', what: 'เพิ่มกลุ่มงาน', about: 'กลุ่มงานควบคุมโรค', actor: 'นางสาวสมมติ ตั้งใจงาน' },
  {
    type: 'การผูก LINE',
    what: 'อนุมัติคำขอผูก LINE',
    about: 'นายทดลอง ใจเย็น',
    actor: 'นางสาวสมมติ ตั้งใจงาน',
  },
  { type: 'บุคลากร', what: 'เพิ่มบุคลากร', about: 'นายทดลอง ใจเย็น', actor: 'เจ้าของระบบ' },
];
const same = (value: string) => ({ value, label: value });

export function PrototypeHistoryPage() {
  const [type, setType] = useState('');
  const [actor, setActor] = useState('');
  const found = CHANGES.filter(
    (change) => (type === '' || change.type === type) && (actor === '' || change.actor === actor),
  );

  return (
    <>
      <PageHeader title="ประวัติการแก้ไข" lead="ดูได้อย่างเดียว ไม่มีใครแก้หรือลบได้" />
      <Filters
        count={`พบ ${found.length} รายการ`}
        filters={[
          {
            label: 'ประเภทรายการ',
            value: type,
            initial: '',
            choices: [{ value: '', label: 'ทุกประเภท' }, ...TYPES.map(same)],
            onChange: setType,
          },
          {
            label: 'ผู้ทำ',
            value: actor,
            initial: '',
            choices: [
              { value: '', label: 'ผู้ทำทุกคน' },
              same('เจ้าของระบบ'),
              ...STAFF.map(({ name }) => same(name)),
            ],
            onChange: setActor,
          },
        ]}
      />
      <Card>
        <ol className="divide-y px-2 py-1 sm:px-3">
          {found.map((change, index) => (
            <li key={index} className="px-3 py-4">
              <p className="font-heading text-row-title text-brand-dark">{change.what}</p>
              <p>{change.about}</p>
              <p className="text-14 text-text-secondary">
                28 ธ.ค. 2569 เวลา 10:{40 - index} น. โดย {change.actor}
              </p>
            </li>
          ))}
        </ol>
      </Card>
      <PrototypeSwitcher />
    </>
  );
}
