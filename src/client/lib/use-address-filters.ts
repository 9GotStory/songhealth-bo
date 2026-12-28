import { useSearchParams } from 'react-router';

/** Every filter of a list lives in the address, and one that is back at its usual value leaves it. */
export function useAddressFilters() {
  const [params, setParams] = useSearchParams();

  const filter = (name: string, value: string, usual = '') =>
    setParams(
      (current) => {
        if (value === usual) {
          current.delete(name);
        } else {
          current.set(name, value);
        }
        return current;
      },
      { replace: true },
    );

  return { params, filter, clear: () => setParams({}, { replace: true }) };
}
