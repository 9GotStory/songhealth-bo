import type { Change } from '@shared/schemas/audit';
import { ChevronRight } from 'lucide-react';
import type { Ref } from 'react';
import { PlainRow } from '@/components/row-link';
import { formatThaiMoment } from '@/lib/thai-date';
import { describeActor, describeChange, type ChangedValue, type Names } from './describe-change';

interface ChangeRowProps {
  change: Change;
  names: Names;
  ref?: Ref<HTMLLIElement>;
}

/** One change: what was done, by whom, when, and the values before and after. */
export function ChangeRow({ change, names, ref }: ChangeRowProps) {
  const { title, values } = describeChange(change, names);
  const isNew = change.before === null;

  return (
    <PlainRow
      ref={ref}
      title={title}
      isTall
      details={
        values.length === 0 ? undefined : isNew ? (
          <details className="group">
            <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 font-medium text-brand-dark underline-offset-4 hover:underline md:-mt-2.5 [&::-webkit-details-marker]:hidden">
              <ChevronRight
                aria-hidden="true"
                className="-ml-1 size-5 shrink-0 group-open:rotate-90"
              />
              ดูค่าที่บันทึก
            </summary>
            <Values values={values} />
          </details>
        ) : (
          <Values values={values} />
        )
      }
    >
      <p className="text-15">โดย {describeActor(change.actor, names)}</p>
      <p className="text-14 text-text-secondary">
        <time dateTime={change.occurredAt}>{formatThaiMoment(change.occurredAt)}</time>
      </p>
      {change.note && <p className="mt-1 text-15">เหตุผล: {change.note}</p>}
    </PlainRow>
  );
}

function Values({ values }: { values: ChangedValue[] }) {
  return (
    <dl className="mt-2 space-y-3 md:mt-0">
      {values.map(({ label, before, after }) => (
        <div key={label}>
          <dt className="text-text-secondary">{label}</dt>
          {before === undefined ? (
            <dd>{after}</dd>
          ) : (
            <>
              <dd>
                <span className="text-text-secondary">เดิม</span> {before}
              </dd>
              <dd className="font-medium">
                <span className="font-normal text-text-secondary">ใหม่</span> {after}
              </dd>
            </>
          )}
        </div>
      ))}
    </dl>
  );
}
