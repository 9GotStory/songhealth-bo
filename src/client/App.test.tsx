import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { App } from './App';

describe('App', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ status: 'ok', environment: 'local', database: 'connected' }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('navigates to the health route and renders worker status', async () => {
    renderWithProviders(<App />, ['/health']);

    expect(await screen.findByText('connected')).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
  });

  it('shows a not-found page with the primary navigation and a way back to the first page', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/does-not-exist']);

    expect(screen.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'กลับหน้าแรก' }));

    expect(await screen.findByText('connected')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'ไม่พบหน้านี้' })).not.toBeInTheDocument();
  });
});
