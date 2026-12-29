import { changeListResponseSchema, type ChangeList, type ChangeQuery } from '@shared/schemas/audit';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';

export type ChangeFilters = Pick<ChangeQuery, 'type' | 'actor'>;

/**
 * Which history to read: that of one Task, or the whole one as the filters narrow it. An admin gets
 * everything from the same address that gives a schedule manager only what happened to Tasks, so what was
 * loaded for one never stands in for the other.
 */
export type HistoryScope = { taskId: number } | (ChangeFilters & { readsEverything: boolean });

/** Every history on the screen or kept from before. */
export const HISTORY_KEY = ['history'] as const;

function loadPage(scope: HistoryScope, before: string | undefined) {
  if ('taskId' in scope) {
    return apiClient.api.audit.tasks[':id'].$get({
      param: { id: String(scope.taskId) },
      query: { before },
    });
  }
  return apiClient.api.audit.$get({
    query: { type: scope.type, actor: scope.actor?.toString(), before },
  });
}

/** One page after another, newest first. */
export const changesQueryOptions = (scope: HistoryScope) =>
  infiniteQueryOptions({
    queryKey: [...HISTORY_KEY, scope] as const,
    // As for the Task whose page it stands on: no button updates it, so coming back does.
    staleTime: 0,
    queryFn: async ({ pageParam }): Promise<ChangeList> => {
      const response = await loadPage(scope, pageParam?.toString());
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(changeListResponseSchema, await response.json());
    },
    initialPageParam: null as number | null,
    getNextPageParam: ({ nextBefore }) => nextBefore,
  });
