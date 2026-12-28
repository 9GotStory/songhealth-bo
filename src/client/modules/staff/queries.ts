import { staffProfileResponseSchema, type StaffProfile } from '@shared/schemas/staff';
import { queryOptions } from '@tanstack/react-query';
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
