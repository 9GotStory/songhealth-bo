import { useParams } from 'react-router';

/** The id in an address such as `/tasks/7`, or `null` when it names no Task. */
export function useTaskId(): number | null {
  const { id = '' } = useParams();
  return /^[1-9]\d*$/.test(id) ? Number(id) : null;
}
