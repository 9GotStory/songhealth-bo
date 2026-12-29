import { useLocation } from 'react-router';

/** What a page is told when it opens, so that its way back leads to the same month. */
export interface OpenedFrom {
  /** The search part of the Schedule's address, as in `?month=2027-03`. */
  schedule?: string;
}

export function useOpenedFrom(): OpenedFrom {
  const { state } = useLocation();
  return { schedule: (state as OpenedFrom | null)?.schedule };
}

export const scheduleAddress = ({ schedule = '' }: OpenedFrom) => `/tasks${schedule}`;
