import { z } from 'zod';

export const roleSchema = z.enum(['admin', 'schedule_manager']);

export type Role = z.infer<typeof roleSchema>;

/** A Staff as shown to themselves after sign-in, and to the code that decides what they may do. */
export const staffIdentitySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  /** `null` for the head of the office, who belongs to no department. */
  department: z.string().nullable(),
  position: z.string(),
  /** The main one first. */
  assignedPositions: z.array(z.string()),
  roles: z.array(roleSchema),
});

export type StaffIdentity = z.infer<typeof staffIdentitySchema>;

/** What it takes to pick one Staff from a list. */
export const staffOptionSchema = staffIdentitySchema.pick({
  id: true,
  name: true,
  position: true,
  roles: true,
});

export type StaffOption = z.infer<typeof staffOptionSchema>;

/** Everything the system keeps about a Staff, for that person's own eyes. */
export const staffProfileSchema = staffIdentitySchema.extend({
  code: z.string().min(1),
  employmentType: z.string(),
  /** A Thai date, as in `1985-04-02`. `null` when nobody has entered it. */
  birthDate: z.iso.date().nullable(),
});

export type StaffProfile = z.infer<typeof staffProfileSchema>;

export const staffProfileResponseSchema = z.object({ profile: staffProfileSchema });
