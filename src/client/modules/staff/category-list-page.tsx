import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ClipboardDrawing } from '@/components/illustrations';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { RowLink } from '@/components/row-link';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { CATEGORY_NOUNS } from './category-nouns';
import { categoriesQueryOptions, type CategoryType } from './queries';

export function CategoryListPage({ type }: { type: CategoryType }) {
  const noun = CATEGORY_NOUNS[type];
  const saved = useJustSaved();
  const list = useQuery(categoriesQueryOptions(type));
  const isEmpty = list.data?.length === 0;

  const addLink = (
    <Button asChild>
      <Link to={`/${type}/new`}>
        <Plus aria-hidden="true" />
        เพิ่ม{noun}
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader
        title={noun}
        lead={`เพิ่ม แก้ชื่อ จัดลำดับ และปิดใช้${noun}ของหน่วยงาน`}
        action={!isEmpty && addLink}
      />
      {saved && <Notice tone="success" title={`บันทึก ${saved} แล้ว`} ref={focusOnMount} />}
      {isEmpty ? (
        <EmptyState title={`ยังไม่มี${noun}`} drawing={<ClipboardDrawing />} action={addLink}>
          เพิ่มรายการแรก แล้วจึงเลือกให้บุคลากรได้
        </EmptyState>
      ) : list.data ? (
        <Card>
          <ol className="divide-y px-2 py-1 sm:px-3">
            {list.data.map(({ id, name, isActive }) => (
              <RowLink key={id} to={`/${type}/${id}`} title={name}>
                {!isActive && (
                  <Badge variant="closed" className="mt-1">
                    ปิดใช้
                  </Badge>
                )}
              </RowLink>
            ))}
          </ol>
        </Card>
      ) : list.isError ? (
        <CategoryLoadError type={type} error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <ListSkeleton label={`กำลังโหลด${noun}`} />
      )}
    </>
  );
}

const focusOnMount = (element: HTMLElement | null) => element?.focus({ preventScroll: true });

/** The name that the form has just saved. Coming back or loading the page again does not repeat it. */
function useJustSaved(): string | undefined {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const [saved] = useState(() => (state as { saved?: string } | null)?.saved);

  useEffect(() => {
    if (state) {
      void navigate(pathname, { replace: true, state: null });
    }
  }, [navigate, pathname, state]);

  return saved;
}

interface CategoryLoadErrorProps {
  type: CategoryType;
  error: Error;
  onRetry: () => void;
}

export function CategoryLoadError({ type, error, onRetry }: CategoryLoadErrorProps) {
  const noun = CATEGORY_NOUNS[type];
  return (
    <LoadError title={`โหลด${noun}ไม่สำเร็จ`} retryLabel={`โหลด${noun}อีกครั้ง`} onRetry={onRetry}>
      {failureAdvice(error)}
    </LoadError>
  );
}
