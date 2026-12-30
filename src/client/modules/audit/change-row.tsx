import type { Change } from '@shared/schemas/audit';
import type { Ref } from 'react';
import { Disclosure } from '@/components/disclosure';
import { PlainRow } from '@/components/row-link';
import { formatThaiMoment } from '@/lib/thai-date';
import { describeActor, describeChange, type ChangedValue, type Names } from './describe-change';

interface ChangeRowProps {
  change: Change;
  names: Names;
  /** On the page of the item itself, where the title need not say which one. */
  isOnItemPage?: boolean;
  ref?: Ref<HTMLLIElement>;
}

/** One change: what was done, by whom, when, and the values before and after. */
export function ChangeRow({ change, names, isOnItemPage, ref }: ChangeRowProps) {
  const { title, titleOnItemPage = title, values } = describeChange(change, names);
  // Something new or gone has every value to show, which would fill the list.
  const summary =
    change.before === null
      ? 'ดูค่าที่บันทึก'
      : change.after !== null
        ? undefined
        : // The file is only in the trash.
          change.action === 'attachment.delete'
          ? 'ดูค่าก่อนเอาออก'
          : 'ดูค่าก่อนลบ';

  return (
    <PlainRow
      ref={ref}
      title={isOnItemPage ? titleOnItemPage : title}
      heading={isOnItemPage ? 'h3' : 'h2'}
      isTall
      details={
        values.length === 0 ? undefined : summary ? (
          <Disclosure summary={summary} className="md:-mt-2.5">
            <ChangedValues values={values} />
          </Disclosure>
        ) : (
          <ChangedValues values={values} />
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

/** What each field held before and after, or only its one value when the item is new or gone. */
export function ChangedValues({ values }: { values: ChangedValue[] }) {
  return (
    <dl className="mt-2 space-y-3 md:mt-0">
      {values.map(({ label, before, after }) => (
        <div key={label}>
          <dt className="text-text-secondary">{label}</dt>
          {before === undefined || after === undefined ? (
            <dd>{before ?? after}</dd>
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
