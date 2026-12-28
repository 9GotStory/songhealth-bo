import { changeListResponseSchema, type ChangeList, type ChangeQuery } from '@shared/schemas/audit';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';

export type ChangeFilters = Pick<ChangeQuery, 'type' | 'actor'>;

/** The history, one page after another. */
export const changesQueryOptions = ({ type, actor }: ChangeFilters) =>
  infiniteQueryOptions({
    queryKey: ['history', { type, actor }] as const,
    queryFn: async ({ pageParam }): Promise<ChangeList> => {
      const response = await apiClient.api.audit.$get({
        query: { type, actor: actor?.toString(), before: pageParam?.toString() },
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(changeListResponseSchema, await response.json());
    },
    initialPageParam: null as number | null,
    getNextPageParam: ({ nextBefore }) => nextBefore,
  });
