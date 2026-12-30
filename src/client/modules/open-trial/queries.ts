import { openTrialResponseSchema, type TrialFileKind } from '@shared/schemas/open-trial';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';
import { startLineWindow } from '@/lib/line';
import { lineConfigQueryOptions } from '../auth';

/** The kinds of made-up file. Production answers that there is no such route. */
export const trialKindsQueryOptions = queryOptions({
  queryKey: ['open-trial'] as const,
  queryFn: async (): Promise<TrialFileKind[]> => {
    const response = await apiClient.api['open-trial'].$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(openTrialResponseSchema, await response.json()).kinds;
  },
});

/** Starts LIFF once for as long as the page is open. */
export function useLineWindow() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['open-trial', 'line-window'] as const,
    staleTime: Infinity,
    queryFn: async () => {
      const { liffId } = await queryClient.fetchQuery(lineConfigQueryOptions);
      return startLineWindow(liffId);
    },
  });
}

/** For whoever is signed in, as the address of an Attachment is. */
export const privateAddressOf = (kind: TrialFileKind) =>
  apiClient.api['open-trial'].files[':kind'].$path({ param: { kind } });

/** For anyone, because the phone's own browser holds no session. */
export const publicAddressOf = (kind: TrialFileKind) =>
  apiClient.api['open-trial']['public-files'][':kind'].$path({ param: { kind } });
