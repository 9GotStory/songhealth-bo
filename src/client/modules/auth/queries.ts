import {
  lineBindingListResponseSchema,
  lineBindingRecordResponseSchema,
  lineConfigResponseSchema,
  lineSignInResponseSchema,
  localStaffResponseSchema,
  sessionResponseSchema,
  type Approval,
  type LineBindingRecord,
  type LineSignInResponse,
  type NewBindingRequest,
  type Review,
} from '@shared/schemas/auth';
import type { StaffIdentity, StaffOption } from '@shared/schemas/staff';
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type MutationCacheNotifyEvent,
  type QueryCacheNotifyEvent,
  type QueryClient,
} from '@tanstack/react-query';
import type { ClientResponse } from 'hono/client';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { apiClient, apiErrorFrom, hasErrorCode, parseApiResponse } from '@/lib/api';
import { getLineToken, withoutLineParameters } from '@/lib/line';
import { rememberSignOut, rememberSignIn } from './session-memory';

const isSignInRequired = (error: unknown) => hasErrorCode(error, 'UNAUTHENTICATED');

const isForbidden = (error: unknown) => hasErrorCode(error, 'FORBIDDEN');

/** Who is signed in, or `null` for nobody. */
export const sessionQueryOptions = queryOptions({
  queryKey: ['session'] as const,
  queryFn: async ({ client }): Promise<StaffIdentity | null> => {
    const staff = await loadSession();
    // Another tab may have signed someone else in since this one last asked.
    if (staff?.id !== client.getQueryData<StaffIdentity | null>(['session'])?.id) {
      dropPersonalData(client);
    }
    return staff;
  },
});

async function loadSession(): Promise<StaffIdentity | null> {
  const response = await apiClient.api.auth.session.$get();
  if (!response.ok) {
    const error = await apiErrorFrom(response);
    if (isSignInRequired(error)) {
      return null;
    }
    throw error;
  }
  return parseApiResponse(sessionResponseSchema, await response.json()).staff;
}

/** Forgets everything loaded for the person who was signed in. */
function dropPersonalData(queryClient: QueryClient) {
  queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' });
}

/** Puts another person, or nobody, in charge of the screen. */
async function changePerson(queryClient: QueryClient, staff: StaffIdentity | null) {
  await queryClient.cancelQueries();
  queryClient.setQueryData(sessionQueryOptions.queryKey, staff);
  dropPersonalData(queryClient);
}

/**
 * Who is signed in, kept true for as long as the app is open: when the API answers any request with
 * "sign-in required", the session is over. Each page that opens, and each answer of "forbidden", asks for
 * the Role Grants again, so the menu follows them.
 */
export function useSession() {
  const queryClient = useQueryClient();
  const session = useQuery(sessionQueryOptions);
  const isSignedIn = Boolean(session.data);
  const { pathname } = useLocation();
  const shownPath = useRef(pathname);

  useEffect(() => {
    if (shownPath.current !== pathname && isSignedIn) {
      void queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey });
    }
    shownPath.current = pathname;
  }, [queryClient, pathname, isSignedIn]);

  useEffect(() => {
    if (isSignedIn) {
      rememberSignIn();
    }
  }, [isSignedIn]);

  useEffect(() => {
    const watch = (event: QueryCacheNotifyEvent | MutationCacheNotifyEvent) => {
      if (event.type !== 'updated' || event.action.type !== 'error') {
        return;
      }
      if (isSignInRequired(event.action.error)) {
        queryClient.setQueryData(sessionQueryOptions.queryKey, null);
      } else if (isForbidden(event.action.error)) {
        void queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey });
      }
    };
    const stopQueries = queryClient.getQueryCache().subscribe(watch);
    const stopMutations = queryClient.getMutationCache().subscribe(watch);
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
    // Forgotten before the answer, because another request may learn first that the session is over.
    onMutate: () => {
      rememberSignOut();
    },
    onError: () => {
      rememberSignIn();
    },
    onSuccess: async () => {
      await changePerson(queryClient, null);
      // The next person starts at the first page, not at the last one's.
      await navigate('/', { replace: true });
    },
  });
}

const lineConfigQueryOptions = queryOptions({
  queryKey: ['line-config'] as const,
  staleTime: Infinity,
  queryFn: async () => {
    const response = await apiClient.api.auth.line.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(lineConfigResponseSchema, await response.json());
  },
});

async function readAnswer(response: ClientResponse<unknown>): Promise<LineSignInResponse> {
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(lineSignInResponseSchema, await response.json());
}

/** Opens the page that was asked for, when the answer about a LINE account came with a session. */
function useOpenSession() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  return async (answer: LineSignInResponse) => {
    if (answer.outcome === 'signed-in') {
      // The router still holds the address as LINE left it, with the code in it.
      await navigate({ pathname, search: withoutLineParameters(search) }, { replace: true });
      await changePerson(queryClient, answer.staff);
    }
  };
}

/** Signs in with the person's LINE account, or tells why it opens nothing. */
export function useLineSignIn() {
  const queryClient = useQueryClient();
  const openSession = useOpenSession();

  return useMutation({
    mutationFn: async ({ renew }: { renew: boolean }) => {
      const { liffId } = await queryClient.fetchQuery(lineConfigQueryOptions);
      const idToken = await getLineToken(liffId, { renew });
      const response = await apiClient.api.auth.line['sign-in'].$post({ json: { idToken } });
      return { idToken, answer: await readAnswer(response) };
    },
    onSuccess: ({ answer }) => openSession(answer),
  });
}

export function useSendBindingRequest() {
  const openSession = useOpenSession();

  return useMutation({
    mutationFn: async (json: NewBindingRequest) =>
      readAnswer(await apiClient.api.auth.line['binding-requests'].$post({ json })),
    onSuccess: openSession,
  });
}

/** Withdraws the request of the LINE account that `idToken` proves. */
export function useWithdrawBindingRequest() {
  const openSession = useOpenSession();

  return useMutation({
    mutationFn: async (idToken: string) =>
      readAnswer(
        await apiClient.api.auth.line['binding-requests'].withdraw.$post({ json: { idToken } }),
      ),
    onSuccess: openSession,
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
