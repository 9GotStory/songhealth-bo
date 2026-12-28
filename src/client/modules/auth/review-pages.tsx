import { Route, Routes, useParams } from 'react-router';
import { NotFoundPage } from '@/components/not-found-page';
import { RequestListPage } from './request-list-page';
import { ReviewRequestPage } from './review-request-page';

/** Where an admin decides Binding Requests, for a route at `/binding-requests/*`. */
export function ReviewPages() {
  return (
    <Routes>
      <Route index element={<RequestListPage />} />
      <Route path=":id" element={<OneRequest />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function OneRequest() {
  const { id = '' } = useParams();
  return /^[1-9]\d*$/.test(id) ? <ReviewRequestPage key={id} id={Number(id)} /> : <NotFoundPage />;
}
