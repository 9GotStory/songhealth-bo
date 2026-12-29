import { useParams } from 'react-router';

/** The id that a part of an address holds, or `null` when it names no Task. */
export const readTaskId = (text: string) => (/^[1-9]\d*$/.test(text) ? Number(text) : null);

/** The id in an address such as `/tasks/7`. */
export function useTaskId(): number | null {
  const { id = '' } = useParams();
  return readTaskId(id);
}
