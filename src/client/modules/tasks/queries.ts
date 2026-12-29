import { monthScheduleResponseSchema, type MonthSchedule } from '@shared/schemas/tasks';
import { queryOptions } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';

/** The Schedule of one month, as in `2026-12`. */
export const monthScheduleQueryOptions = (month: string) =>
  queryOptions({
    queryKey: ['tasks', month] as const,
    // There is no button to update it, so opening the page and coming back to the tab always do.
    staleTime: 0,
    queryFn: async (): Promise<MonthSchedule> => {
      const response = await apiClient.api.tasks.$get({ query: { month } });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(monthScheduleResponseSchema, await response.json());
    },
  });
