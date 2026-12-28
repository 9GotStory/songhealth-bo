import {
  lineBindingListResponseSchema,
  lineBindingRecordResponseSchema,
  type Approval,
  type LineBindingRecord,
  type Review,
} from '@shared/schemas/auth';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { ClientResponse } from 'hono/client';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';

async function readList(response: ClientResponse<unknown>): Promise<LineBindingRecord[]> {
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(lineBindingListResponseSchema, await response.json()).bindings;
}

/** Every Binding Request that waits for an admin. Those for the same Staff stand together. */
export const pendingRequestsQueryOptions = queryOptions({
  queryKey: ['line-bindings', 'pending'] as const,
  queryFn: async () => readList(await apiClient.api.auth['line-bindings'].pending.$get()),
});

/** Every Binding Request that was for one Staff, newest first. */
export const staffBindingsQueryOptions = (staffId: number) =>
  queryOptions({
    queryKey: ['line-bindings', 'staff', staffId] as const,
    // What it says about the account they have now decides what an admin is asked.
    staleTime: 0,
    queryFn: async () =>
      readList(
        await apiClient.api.auth['line-bindings'].staff[':id'].$get({
          param: { id: String(staffId) },
        }),
      ),
  });

/** The one that a Staff signs in with now. */
export const approvedOf = (bindings: LineBindingRecord[]) =>
  bindings.find(({ status }) => status === 'approved');

type ReviewInput = { binding: LineBindingRecord } & (
  { action: 'approve'; json: Approval } | { action: 'reject' | 'revoke'; json: Review }
);

function sendReview(input: ReviewInput) {
  const binding = apiClient.api.auth['line-bindings'][':id'];
  const param = { id: String(input.binding.id) };
  switch (input.action) {
    case 'approve':
      return binding.approve.$post({ param, json: input.json });
    case 'reject':
      return binding.reject.$post({ param, json: input.json });
    case 'revoke':
      return binding.revoke.$post({ param, json: input.json });
  }
}

/** Decides a request that waits, or revokes a LINE Binding. */
export function useReviewBinding() {
  const queryClient = useQueryClient();
  const loadAgain = () => queryClient.invalidateQueries({ refetchType: 'all' });

  return useMutation({
    mutationFn: async (input: ReviewInput): Promise<LineBindingRecord> => {
      const response: ClientResponse<unknown> = await sendReview(input);
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(lineBindingRecordResponseSchema, await response.json()).binding;
    },
    onSuccess: loadAgain,
    // A refusal means that what the page shows is out of date.
    onError: () => void loadAgain(),
  });
}
