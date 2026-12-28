import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

/** An answer that asking again does not change. */
const isRefusal = (error: Error) => error instanceof ApiError && error.status < 500;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // `always` sends a request even when the device says it is offline, so it fails and the page
      // can say why. The default would wait in silence until the connection is back.
      queries: {
        networkMode: 'always',
        staleTime: 30_000,
        retry: (failures, error) => failures < 1 && !isRefusal(error),
      },
      mutations: { networkMode: 'always' },
    },
  });
}
