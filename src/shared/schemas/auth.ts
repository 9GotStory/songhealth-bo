import { z } from 'zod';
import { staffIdentitySchema, staffOptionSchema } from './staff';

export const sessionResponseSchema = z.object({ staff: staffIdentitySchema });

/** The fictional Staff that a developer can sign in as. */
export const localStaffResponseSchema = z.object({ staff: z.array(staffOptionSchema) });

export const localSignInSchema = z.object({ staffId: z.number().int().positive() });

/** The LIFF app that the page signs in through. */
export const lineConfigResponseSchema = z.object({ liffId: z.string().min(1) });

/** All that the browser sends. LINE, not the browser, then says whose account it is. */
export const lineSignInSchema = z.object({ idToken: z.string().min(1).max(4096) });

export const lineSignInResponseSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('signed-in'), staff: staffIdentitySchema }),
  z.object({
    /**
     * Why LINE knows this account but it gets no session: it has never asked for a LINE Binding, waits
     * for an admin, was rejected, or belongs to someone who is no longer active.
     */
    outcome: z.enum(['unbound', 'pending', 'rejected', 'inactive']),
  }),
]);
export type LineSignInResponse = z.infer<typeof lineSignInResponseSchema>;
