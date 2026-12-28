import { useQuery } from '@tanstack/react-query';
import { Route, Routes, useParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton } from '@/components/states';
import { NotFoundPage } from '@/components/not-found-page';
import { CategoryForm } from './category-form';
import { CategoryListPage, CategoryLoadError } from './category-list-page';
import { CATEGORY_NOUNS } from './category-nouns';
import { categoriesQueryOptions, type CategoryType } from './queries';

/** Everything an admin does with one of the two lists that sort Staff, for a route at `/<type>/*`. */
export function CategoryPages({ type }: { type: CategoryType }) {
  return (
    <Routes>
      <Route index element={<CategoryListPage type={type} />} />
      <Route path="new" element={<NewCategoryPage type={type} />} />
      <Route path=":id" element={<EditCategoryPage type={type} />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function NewCategoryPage({ type }: { type: CategoryType }) {
  return (
    <>
      <FormHeader type={type} title={`เพิ่ม${CATEGORY_NOUNS[type]}`} />
      <CategoryForm type={type} />
    </>
  );
}

function EditCategoryPage({ type }: { type: CategoryType }) {
  const { id } = useParams();
  const list = useQuery(categoriesQueryOptions(type));
  const category = list.data?.find((entry) => String(entry.id) === id);

  if (list.data && !category) {
    return <NotFoundPage />;
  }
  return (
    <>
      <FormHeader type={type} title={`แก้ไข${CATEGORY_NOUNS[type]}`} />
      {category ? (
        <CategoryForm type={type} editing={{ category, list: list.data ?? [] }} />
      ) : list.isError ? (
        <CategoryLoadError type={type} error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <ListSkeleton label={`กำลังโหลด${CATEGORY_NOUNS[type]}`} />
      )}
    </>
  );
}

function FormHeader({ type, title }: { type: CategoryType; title: string }) {
  return <PageHeader title={title} back={{ to: `/${type}`, label: CATEGORY_NOUNS[type] }} />;
}
