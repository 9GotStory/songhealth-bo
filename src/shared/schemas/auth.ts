import { z } from 'zod';
import { STAFF_CODE_MAX_LENGTH, staffIdentitySchema, staffOptionSchema } from './staff';

export const sessionResponseSchema = z.object({ staff: staffIdentitySchema });

/** The fictional Staff that a developer can sign in as. */
export const localStaffResponseSchema = z.object({ staff: z.array(staffOptionSchema) });

export const localSignInSchema = z.object({ staffId: z.number().int().positive() });

/** The LIFF app that the page signs in through. */
export const lineConfigResponseSchema = z.object({ liffId: z.string().min(1) });

/** All that the browser sends. LINE, not the browser, then says whose account it is. */
export const lineSignInSchema = z.object({ idToken: z.string().min(1).max(4096) });

/** How many Binding Requests one LINE account may send, whatever becomes of them. */
export const BINDING_REQUESTS_PER_HOUR = 5;

export const newBindingRequestSchema = lineSignInSchema.extend({
  staffCode: z.string().trim().min(1).max(STAFF_CODE_MAX_LENGTH),
  /** Made by the browser, so a request that it sends twice is kept once. */
  requestId: z.uuid(),
});
export type NewBindingRequest = z.infer<typeof newBindingRequestSchema>;

export const lineSignInResponseSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('signed-in'), staff: staffIdentitySchema }),
  z.object({
    /**
     * Why LINE knows this account but it gets no session: it has never asked for a LINE Binding, waits
     * for an admin, or belongs to someone who is no longer active.
     */
    outcome: z.enum(['unbound', 'pending', 'inactive']),
  }),
  /** An admin rejected its latest request, and `note` says why. Empty when they wrote nothing. */
  z.object({ outcome: z.literal('rejected'), note: z.string() }),
]);
export type LineSignInResponse = z.infer<typeof lineSignInResponseSchema>;

/** The LINE account that the person signed in is bound to. */
export const lineBindingResponseSchema = z.object({
  binding: z
    .object({
      /** Its name in LINE when it asked for the LINE Binding. Empty when LINE did not tell. */
      displayName: z.string(),
    })
    .nullable(),
});
export type LineBindingSummary = NonNullable<z.infer<typeof lineBindingResponseSchema>['binding']>;
