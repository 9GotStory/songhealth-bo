import { z } from 'zod';
import { staffIdentitySchema, staffOptionSchema } from './staff';

export const sessionResponseSchema = z.object({ staff: staffIdentitySchema });

/** The fictional Staff that a developer can sign in as. */
export const localStaffResponseSchema = z.object({ staff: z.array(staffOptionSchema) });

export const localSignInSchema = z.object({ staffId: z.number().int().positive() });
