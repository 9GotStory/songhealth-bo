import {
  categoryListResponseSchema,
  categoryResponseSchema,
  staffProfileResponseSchema,
  type Category,
  type CategoryChange,
  type StaffProfile,
} from '@shared/schemas/staff';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';

export const myProfileQueryOptions = queryOptions({
  queryKey: ['my-profile'] as const,
  queryFn: async (): Promise<StaffProfile> => {
    const response = await apiClient.api.staff.me.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(staffProfileResponseSchema, await response.json()).profile;
  },
});

/** The two lists that sort Staff, by the name that both the API and the page's address use. */
export type CategoryType = 'departments' | 'employment-types';

export const categoriesQueryOptions = (type: CategoryType) =>
  queryOptions({
    queryKey: ['categories', type] as const,
    queryFn: async (): Promise<Category[]> => {
      const response = await apiClient.api.staff[type].$get();
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(categoryListResponseSchema, await response.json()).categories;
    },
  });

export const useAddCategory = (type: CategoryType) =>
  useSaveCategory((name: string) => apiClient.api.staff[type].$post({ json: { name } }));

export const useChangeCategory = (type: CategoryType) =>
  useSaveCategory(({ id, change }: { id: number; change: CategoryChange }) =>
    apiClient.api.staff[type][':id'].$patch({ param: { id: String(id) }, json: change }),
  );

function useSaveCategory<Input>(
  send: (input: Input) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: Input): Promise<Category> => {
      const response = await send(input);
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(categoryResponseSchema, await response.json()).category;
    },
    // The name stands in many places, the menu among them, so everything loads again. That includes the
    // list, which is off screen now and must hold the change when the form leads back to it.
    onSuccess: () => queryClient.invalidateQueries({ refetchType: 'all' }),
  });
}
