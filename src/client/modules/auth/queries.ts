import { localStaffResponseSchema, sessionResponseSchema } from '@shared/schemas/auth';
import type { StaffIdentity, StaffOption } from '@shared/schemas/staff';
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';
import { forgetSignIn, rememberSignIn } from './session-memory';

const isSignInRequired = (error: unknown) =>
  error instanceof ApiError && error.code === 'UNAUTHENTICATED';

/** Who is signed in, or `null` for nobody. */
export const sessionQueryOptions = queryOptions({
  queryKey: ['session'] as const,
  queryFn: async (): Promise<StaffIdentity | null> => {
    const response = await apiClient.api.auth.session.$get();
    if (!response.ok) {
      const error = await apiErrorFrom(response);
      if (isSignInRequired(error)) {
        return null;
      }
      throw error;
    }
    return parseApiResponse(sessionResponseSchema, await response.json()).staff;
  },
});

/** Puts another person, or nobody, in charge of the screen. Nothing loaded for the last one stays. */
async function changePerson(queryClient: QueryClient, staff: StaffIdentity | null) {
  await queryClient.cancelQueries();
  queryClient.setQueryData(sessionQueryOptions.queryKey, staff);
  queryClient.removeQueries({
    predicate: ({ queryKey }) => queryKey[0] !== sessionQueryOptions.queryKey[0],
  });
}

/**
 * Who is signed in, kept true for as long as the app is open: when the API answers any request with
 * "sign-in required", the session is over.
 */
export function useSession() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQueryOptions);
  const isSignedIn = Boolean(session.data);

  useEffect(() => {
    if (isSignedIn) {
      rememberSignIn();
    }
  }, [isSignedIn]);

  useEffect(() => {
    const endOn = (error: unknown) => {
      if (isSignInRequired(error)) {
        queryClient.setQueryData(sessionQueryOptions.queryKey, null);
      }
    };
    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') {
        endOn(event.action.error);
      }
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') {
        endOn(event.action.error);
      }
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [queryClient]);

  return session;
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: async () => {
      const response = await apiClient.api.auth['sign-out'].$post();
      if (!response.ok) {
        const error = await apiErrorFrom(response);
        // The session had already ended, which is what the person asked for.
        if (!isSignInRequired(error)) {
          throw error;
        }
      }
    },
    onSuccess: async () => {
      forgetSignIn();
      await changePerson(queryClient, null);
      // The next person starts at the first page, not at the last one's.
      await navigate('/', { replace: true });
    },
  });
}

/** The fictional Staff that a developer can sign in as. */
export const localStaffQueryOptions = queryOptions({
  queryKey: ['local-staff'] as const,
  queryFn: async (): Promise<StaffOption[]> => {
    const response = await apiClient.api.auth.local.staff.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(localStaffResponseSchema, await response.json()).staff;
  },
});

export function useLocalSignIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (staffId: number): Promise<StaffIdentity> => {
      const response = await apiClient.api.auth.local['sign-in'].$post({ json: { staffId } });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(sessionResponseSchema, await response.json()).staff;
    },
    onSuccess: (staff) => changePerson(queryClient, staff),
  });
}
