import { openTrialResponseSchema, type TrialFile } from '@shared/schemas/open-trial';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';
import { startLineWindow } from '@/lib/line';
import { lineConfigQueryOptions } from '../auth';

/** The made-up files. Production answers that there is no such route. */
export const trialFilesQueryOptions = queryOptions({
  queryKey: ['open-trial'] as const,
  queryFn: async (): Promise<TrialFile[]> => {
    const response = await apiClient.api['open-trial'].$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(openTrialResponseSchema, await response.json()).files;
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
export const privateAddressOf = ({ kind }: TrialFile) =>
  apiClient.api['open-trial'].files[':kind'].$path({ param: { kind } });

/** For anyone, because the phone's own browser holds no session. */
export const publicAddressOf = ({ kind }: TrialFile) =>
  apiClient.api['open-trial']['public-files'][':kind'].$path({ param: { kind } });
