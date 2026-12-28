import type { ReactNode } from 'react';

/** Pairs of a name and its value inside a card (DESIGN.md "หน้าข้อมูล"). */
export function FactList({ children }: { children: ReactNode }) {
  return <dl className="divide-y">{children}</dl>;
}

interface FactProps {
  term: string;
  /** One value, or several that each take a line. */
  children: ReactNode | ReactNode[];
}

export function Fact({ term, children }: FactProps) {
  const values = Array.isArray(children) ? children : [children];

  return (
    <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[14rem_minmax(0,1fr)]">
      <dt className="text-15 text-text-secondary">{term}</dt>
      {values.map((value, index) => (
        <dd key={index} className="font-medium wrap-anywhere sm:col-start-2">
          {value}
        </dd>
      ))}
    </div>
  );
}
