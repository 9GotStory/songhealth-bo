import { useId, type ReactNode } from 'react';
import { Card } from '@/components/ui/card';

/** One part of a page about a single item: a card under a heading that names it. */
export function CardSection({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-6">
      <Card className="space-y-4 p-5 sm:p-7">
        <h2 id={titleId} className="text-card-title">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}
