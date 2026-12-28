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

export const lineBindingStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  /** An approved one that ended. */
  'revoked',
  /** Taken back by the one who asked. */
  'withdrawn',
]);

export type LineBindingStatus = z.infer<typeof lineBindingStatusSchema>;

/**
 * One Binding Request and what became of it, for an admin. It never holds the LINE user ID, which stays
 * in the Worker.
 */
export const lineBindingRecordSchema = z.object({
  id: z.number().int().positive(),
  /** `null` when the code matches no one. */
  staffId: z.number().int().positive().nullable(),
  /** The account's name in LINE when it asked. Empty when LINE did not tell. */
  displayName: z.string(),
  /** The Staff Code as it was typed. */
  enteredCode: z.string(),
  status: lineBindingStatusSchema,
  /** In UTC. */
  requestedAt: z.iso.datetime(),
  /** When it last changed: decided, revoked, or taken back. */
  reviewedAt: z.iso.datetime().nullable(),
  /** The Staff who decided or revoked it. `null` when nobody did, or the one who asked took it back. */
  reviewedBy: z.number().int().positive().nullable(),
  /** What that Staff wrote. */
  note: z.string(),
});

export type LineBindingRecord = z.infer<typeof lineBindingRecordSchema>;

export const lineBindingListResponseSchema = z.object({
  bindings: z.array(lineBindingRecordSchema),
});

export const lineBindingRecordResponseSchema = z.object({ binding: lineBindingRecordSchema });

/** The same length as the database keeps. */
export const REVIEW_NOTE_MAX_LENGTH = 500;

/** What an admin may write when they reject a request or revoke a LINE Binding. */
export const reviewSchema = z.object({ note: z.string().trim().max(REVIEW_NOTE_MAX_LENGTH) });

export type Review = z.infer<typeof reviewSchema>;

/** Repeats what the admin saw, so nothing else is approved, and no account is revoked unasked. */
export const approvalSchema = reviewSchema.extend({
  /** The Staff, even when the code matches one. */
  staffId: z.number().int().positive(),
  /** The LINE Binding that this revokes. `null` when the Staff has none. */
  replaces: z.number().int().positive().nullable(),
});

export type Approval = z.infer<typeof approvalSchema>;
