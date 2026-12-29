import { useLocation } from 'react-router';

/** What a page is told when it opens, so that its way back leads to the same month. */
export interface OpenedFrom {
  /** The search part of the Schedule's address, as in `?month=2027-03`. */
  schedule?: string;
}

/** Pass it on as the `state` of each link that opens a page of a Task, from the Schedule or beyond. */
export function useOpenedFrom(): OpenedFrom {
  const { pathname, search, state } = useLocation();
  return {
    schedule: pathname === '/tasks' ? search : (state as OpenedFrom | null)?.schedule,
  };
}

export const scheduleAddress = ({ schedule = '' }: OpenedFrom) => `/tasks${schedule}`;
