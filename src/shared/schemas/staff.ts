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

/** A Department or an Employment Type: one entry of the two lists that an admin sorts Staff into. */
export const categorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  /** `false` once closed: nobody new can be put in it, and those already in it keep its name. */
  isActive: z.boolean(),
});

export type Category = z.infer<typeof categorySchema>;

/** In the order an admin gave them, closed ones included. */
export const categoryListResponseSchema = z.object({ categories: z.array(categorySchema) });

export const categoryResponseSchema = z.object({ category: categorySchema });

export const CATEGORY_NAME_MAX_LENGTH = 100;

const categoryNameSchema = z.string().trim().min(1).max(CATEGORY_NAME_MAX_LENGTH);

export const newCategorySchema = z.object({ name: categoryNameSchema });

/** From the address of one entry. */
export const categoryIdSchema = z.object({ id: z.coerce.number().int().positive() });

/** Only what is sent changes. */
export const categoryChangeSchema = z.object({
  name: categoryNameSchema.optional(),
  isActive: z.boolean().optional(),
  /** Moves it behind this one, or to the top for `null`. */
  afterId: z.number().int().positive().nullable().optional(),
});

export type CategoryChange = z.infer<typeof categoryChangeSchema>;
