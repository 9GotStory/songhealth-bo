import { useSearchParams } from 'react-router';

/** Every filter of a list lives in the address, and one that is back at its usual value leaves it. */
export function useAddressFilters() {
  const [params, setParams] = useSearchParams();

  /** Several at once, since a second call would not see the first. What is undefined leaves the address. */
  const change = (changes: Record<string, string | undefined>) =>
    setParams(
      (current) => {
        for (const [name, value] of Object.entries(changes)) {
          if (value === undefined) {
            current.delete(name);
          } else {
            current.set(name, value);
          }
        }
        return current;
      },
      { replace: true },
    );
  const filter = (name: string, value: string, usual = '') =>
    change({ [name]: value === usual ? undefined : value });

  return { params, change, filter, clear: () => setParams({}, { replace: true }) };
}
