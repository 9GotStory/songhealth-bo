import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { App } from './App';

// No API response can crash a page, because responses are validated. Crash the not-found page itself.
vi.mock('@/routes/not-found-page', () => ({
  NotFoundPage: () => {
    throw new Error('Not-found page crashed');
  },
}));

describe('App when a page crashes', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ status: 'ok', environment: 'local', database: 'connected' }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the error fallback and keeps the primary navigation', () => {
    renderWithProviders(<App />, ['/does-not-exist']);

    expect(screen.getByRole('heading', { name: 'หน้านี้เปิดไม่สำเร็จ' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'โหลดหน้านี้อีกครั้ง' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('recovers when navigating to another route', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/does-not-exist']);

    expect(screen.getByRole('heading', { name: 'หน้านี้เปิดไม่สำเร็จ' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Health' }));

    expect(await screen.findByText('connected')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'หน้านี้เปิดไม่สำเร็จ' })).not.toBeInTheDocument();
  });
});
