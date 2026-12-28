import type { StaffRecord } from '@shared/schemas/staff';

/** Written the way the API writes the name of a Staff everywhere else. */
export const staffName = ({
  prefix,
  firstName,
  lastName,
}: Pick<StaffRecord, 'prefix' | 'firstName' | 'lastName'>) => `${prefix}${firstName} ${lastName}`;
