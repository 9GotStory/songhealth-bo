import { onlineManager, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { createQueryClient } from './query-client';

afterEach(() => {
  onlineManager.setOnline(true);
});

function Probe({ load }: { load: () => Promise<string> }) {
  const query = useQuery({ queryKey: ['probe'], queryFn: load });
  const mutation = useMutation({ mutationFn: load });
  return (
    <>
      <p>query {query.status}</p>
      <button onClick={() => mutation.mutate()}>mutation {mutation.status}</button>
    </>
  );
}

const show = (load: () => Promise<string>) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Probe load={load} />
    </QueryClientProvider>,
  );

describe('createQueryClient', () => {
  // By default a request without a connection waits in silence, so the page would never say why.
  it('fails without a connection instead of waiting for one', async () => {
    onlineManager.setOnline(false);
    show(() => Promise.reject(new TypeError('Failed to fetch')));

    expect(await screen.findByText('query error', {}, { timeout: 3000 })).toBeInTheDocument();
    screen.getByRole('button').click();
    expect(await screen.findByText('mutation error')).toBeInTheDocument();
  });

  it('does not repeat a request that the API refused', async () => {
    const load = vi.fn(() => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign-in')));
    show(load);

    expect(await screen.findByText('query error')).toBeInTheDocument();
    expect(load).toHaveBeenCalledOnce();
  });
});
