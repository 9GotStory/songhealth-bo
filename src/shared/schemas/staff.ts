import { z } from 'zod';
// Node runs `scripts/set-admin.ts` as it is, and finds a file only by its whole name.
import { thaiToday } from '../thai-time.ts';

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

/** From the address of one entry or one Staff. */
export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

/** From the address of one Role Grant of one Staff. */
export const roleParamSchema = idParamSchema.extend({ role: roleSchema });

/** Only what is sent changes. */
export const categoryChangeSchema = z.object({
  name: categoryNameSchema.optional(),
  isActive: z.boolean().optional(),
  /** Moves it behind this one, or to the top for `null`. */
  afterId: z.number().int().positive().nullable().optional(),
});

export type CategoryChange = z.infer<typeof categoryChangeSchema>;

export const NAME_PREFIXES = ['นาย', 'นาง', 'นางสาว'] as const;

export const staffStatusSchema = z.enum(['active', 'inactive']);

export type StaffStatus = z.infer<typeof staffStatusSchema>;

/** One Staff as an admin edits them. */
export const staffRecordSchema = z.object({
  id: z.number().int().positive(),
  code: z.string().min(1),
  prefix: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  /** `null` for the head of the office, who belongs to no department. */
  departmentId: z.number().int().positive().nullable(),
  position: z.string(),
  /** The main one first. */
  assignedPositions: z.array(z.string()),
  employmentTypeId: z.number().int().positive(),
  /** A Thai date, as in `1985-04-02`. `null` when nobody has entered it. */
  birthDate: z.iso.date().nullable(),
  status: staffStatusSchema,
  /** Given and taken away one by one, never together with the values above. */
  roles: z.array(roleSchema),
});

export type StaffRecord = z.infer<typeof staffRecordSchema>;

/** One Staff in the list that an admin searches. */
export const staffListEntrySchema = staffIdentitySchema.extend(
  staffRecordSchema.pick({ code: true, departmentId: true, status: true }).shape,
);

export type StaffListEntry = z.infer<typeof staffListEntrySchema>;

/** Those who work here first, then by Staff Code. */
export const staffListResponseSchema = z.object({ staff: z.array(staffListEntrySchema) });

/** Everyone who ever worked here, by name alone. Those who still do come first, then by Staff Code. */
export const staffNameListResponseSchema = z.object({
  staff: z.array(staffListEntrySchema.pick({ id: true, name: true })),
});

export type StaffName = z.infer<typeof staffNameListResponseSchema>['staff'][number];

/** One Staff as every other Staff sees them. Each field here is shown to everyone who signs in. */
export const staffDirectoryEntrySchema = staffListEntrySchema
  .pick({
    id: true,
    name: true,
    departmentId: true,
    department: true,
    position: true,
    assignedPositions: true,
  })
  .extend({
    /** A month and a day, as in `04-02`. The year is for an admin and the person alone. */
    birthday: z
      .string()
      .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
      .nullable(),
  });

export type StaffDirectoryEntry = z.infer<typeof staffDirectoryEntrySchema>;

/** Those who work here: first who belongs to no department, then by department in the admin's order. */
export const staffDirectoryResponseSchema = z.object({
  staff: z.array(staffDirectoryEntrySchema),
});

export const staffRecordResponseSchema = z.object({ staff: staffRecordSchema });

/** The same length as the code that a Binding Request can hold. */
export const STAFF_CODE_MAX_LENGTH = 50;

/** For each name and each position. */
export const STAFF_TEXT_MAX_LENGTH = 100;

const staffTextSchema = z.string().trim().min(1).max(STAFF_TEXT_MAX_LENGTH);

/** Far more than anyone holds. It bounds what one request can write. */
export const ASSIGNED_POSITIONS_MAX = 20;

/** Refuses a year typed in the wrong era and a day that has not come yet in Thailand. */
export const birthDateSchema = z.iso
  .date()
  .refine((date) => date >= '1900-01-01' && date <= thaiToday());

export const newStaffSchema = z.object({
  code: z.string().trim().min(1).max(STAFF_CODE_MAX_LENGTH),
  prefix: z.enum(NAME_PREFIXES),
  firstName: staffTextSchema,
  lastName: staffTextSchema,
  departmentId: z.number().int().positive().nullable(),
  position: staffTextSchema,
  /** The main one first. */
  assignedPositions: z
    .array(staffTextSchema)
    .max(ASSIGNED_POSITIONS_MAX)
    .refine((titles) => new Set(titles).size === titles.length),
  employmentTypeId: z.number().int().positive(),
  birthDate: birthDateSchema.nullable(),
});

export type NewStaff = z.infer<typeof newStaffSchema>;

/** Only what is sent changes. */
export const staffChangeSchema = newStaffSchema.extend({ status: staffStatusSchema }).partial();

export type StaffChange = z.infer<typeof staffChangeSchema>;
