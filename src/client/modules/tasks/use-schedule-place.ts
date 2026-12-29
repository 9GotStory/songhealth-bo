import { monthSchema, taskStatusSchema } from '@shared/schemas/tasks';
import type { ListFilter } from '@/components/list-filters';
import { datesOf, monthOf } from '@/lib/calendar-date';
import { TASK_STATUS_LABELS } from '@/lib/task-status';
import { useAddressFilters } from '@/lib/use-address-filters';
import type { ScheduleFilters, ScheduleView } from './schedule';

const VIEWS: { value: ScheduleView; label: string }[] = [
  { value: '', label: 'ทุกรายการ' },
  { value: 'tasks', label: 'เฉพาะงาน' },
  { value: 'mine', label: 'งานของฉัน' },
  { value: 'created', label: 'งานที่ฉันสร้าง' },
];

const STATUSES = [
  { value: '' as const, label: 'ทุกสถานะ' },
  ...taskStatusSchema.options.map((value) => ({ value, label: TASK_STATUS_LABELS[value] })),
];

/**
 * Which part of the Schedule is open and what narrows it. All of it lives in the address, so the way
 * back leads to the same place. What the address names but no one can choose counts as not named.
 */
export function useSchedulePlace(today: string) {
  const { params, change, filter } = useAddressFilters();
  const thisMonth = monthOf(today);
  const day = readDay(params.get('day'));
  const month = monthSchema.safeParse(params.get('month'));
  const filters: ScheduleFilters = {
    search: params.get('q') ?? '',
    view: VIEWS.find(({ value }) => value === params.get('show'))?.value ?? '',
    status: STATUSES.find(({ value }) => value === params.get('status'))?.value ?? '',
  };
  const choices: ListFilter[] = [
    {
      label: 'แสดง',
      value: filters.view,
      choices: VIEWS,
      onChange: (view) => filter('show', view),
    },
    {
      label: 'สถานะ',
      value: filters.status,
      choices: STATUSES,
      onChange: (status) => filter('status', status),
    },
  ];

  return {
    /** The only day to show, when one was chosen. */
    day,
    month: day ? monthOf(day) : month.success ? month.data : thisMonth,
    showMonth: (next: string) =>
      change({ month: next === thisMonth ? undefined : next, day: undefined }),
    showDay: (date: string) => change({ day: date, month: undefined }),
    filters,
    choices,
    isNarrowed: Boolean(filters.search.trim() || filters.view || filters.status),
    searchFor: (words: string) => filter('q', words),
    /** The month and the day stay. */
    clearFilters: () => change({ q: undefined, show: undefined, status: undefined }),
  };
}

/** An old or mistyped address may name a day that no month has. */
function readDay(text: string | null) {
  const month = monthSchema.safeParse(text?.slice(0, 7));
  return text && month.success && datesOf(month.data).includes(text) ? text : undefined;
}
