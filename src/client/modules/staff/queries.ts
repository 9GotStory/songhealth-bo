import { lineBindingResponseSchema, type LineBindingSummary } from '@shared/schemas/auth';
import {
  categoryListResponseSchema,
  categoryResponseSchema,
  staffDirectoryResponseSchema,
  staffListResponseSchema,
  staffNameListResponseSchema,
  staffProfileResponseSchema,
  staffRecordResponseSchema,
  type Category,
  type CategoryChange,
  type NewStaff,
  type Role,
  type StaffChange,
  type StaffDirectoryEntry,
  type StaffListEntry,
  type StaffName,
  type StaffProfile,
  type StaffRecord,
} from '@shared/schemas/staff';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';
import { isLastAdminRefusal } from './last-admin';

/** Everything the system keeps about the person signed in. */
export const myProfileQueryOptions = queryOptions({
  queryKey: ['my-profile'] as const,
  queryFn: async () => {
    const [profile, lineBinding] = await Promise.all([loadMyProfile(), loadMyLineBinding()]);
    return { profile, lineBinding };
  },
});

async function loadMyProfile(): Promise<StaffProfile> {
  const response = await apiClient.api.staff.me.$get();
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(staffProfileResponseSchema, await response.json()).profile;
}

async function loadMyLineBinding(): Promise<LineBindingSummary | null> {
  const response = await apiClient.api.auth.line.binding.$get();
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(lineBindingResponseSchema, await response.json()).binding;
}

/** Who works here, for everyone. */
export const staffDirectoryQueryOptions = queryOptions({
  queryKey: ['staff-directory'] as const,
  queryFn: async (): Promise<StaffDirectoryEntry[]> => {
    const response = await apiClient.api.staff.directory.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(staffDirectoryResponseSchema, await response.json()).staff;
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

const readCategory = (body: unknown) => parseApiResponse(categoryResponseSchema, body).category;

export const useAddCategory = (type: CategoryType) =>
  useSave((name: string) => apiClient.api.staff[type].$post({ json: { name } }), readCategory);

export const useChangeCategory = (type: CategoryType) =>
  useSave(
    ({ id, change }: { id: number; change: CategoryChange }) =>
      apiClient.api.staff[type][':id'].$patch({ param: { id: String(id) }, json: change }),
    readCategory,
  );

/** The name of everyone who ever worked here, for whoever reads the history. */
export const staffNamesQueryOptions = queryOptions({
  queryKey: ['staff-names'] as const,
  queryFn: async (): Promise<StaffName[]> => {
    const response = await apiClient.api.staff.names.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(staffNameListResponseSchema, await response.json()).staff;
  },
});

/** Everyone, for an admin. */
export const staffListQueryOptions = queryOptions({
  queryKey: ['staff'] as const,
  queryFn: async (): Promise<StaffListEntry[]> => {
    const response = await apiClient.api.staff.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(staffListResponseSchema, await response.json()).staff;
  },
});

const readStaff = (body: unknown) => parseApiResponse(staffRecordResponseSchema, body).staff;

/** One Staff as an admin edits them. */
export const staffRecordQueryOptions = (id: number) =>
  queryOptions({
    queryKey: ['staff', id] as const,
    queryFn: async (): Promise<StaffRecord> => {
      const response = await apiClient.api.staff[':id'].$get({ param: { id: String(id) } });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return readStaff(await response.json());
    },
  });

export const useAddStaff = () =>
  useSave((staff: NewStaff) => apiClient.api.staff.$post({ json: staff }), readStaff);

export const useChangeStaff = () =>
  useSave(
    ({ id, change }: { id: number; change: StaffChange }) =>
      apiClient.api.staff[':id'].$patch({ param: { id: String(id) }, json: change }),
    readStaff,
  );

export interface RoleChange {
  role: Role;
  action: 'grant' | 'revoke';
}

export const useChangeRole = (id: number) =>
  useSave(({ role, action }: RoleChange) => {
    const grant = apiClient.api.staff[':id'].roles[':role'];
    const address = { param: { id: String(id), role } };
    return action === 'grant' ? grant.$put(address) : grant.$delete(address);
  }, readStaff);

function useSave<Input, Saved>(
  send: (input: Input) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>,
  read: (body: unknown) => Saved,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: Input): Promise<Saved> => {
      const response = await send(input);
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return read(await response.json());
    },
    // The name stands in many places, the menu among them, so everything loads again. That includes the
    // list, which is off screen now and must hold the change when the form leads back to it.
    onSuccess: () => queryClient.invalidateQueries({ refetchType: 'all' }),
    onError: (error) => {
      // The other admins on the screen are gone, and so must be the buttons that counted on them.
      if (isLastAdminRefusal(error)) {
        void queryClient.invalidateQueries();
      }
    },
  });
}
