import { z } from 'zod';
import { staffIdentitySchema, staffOptionSchema } from './staff';

export const sessionResponseSchema = z.object({ staff: staffIdentitySchema });

export type SessionResponse = z.infer<typeof sessionResponseSchema>;

/** The fictional Staff that a developer can sign in as. */
export const localStaffResponseSchema = z.object({ staff: z.array(staffOptionSchema) });

export type LocalStaffResponse = z.infer<typeof localStaffResponseSchema>;

export const localSignInSchema = z.object({ staffId: z.number().int().positive() });

export type LocalSignInInput = z.infer<typeof localSignInSchema>;
