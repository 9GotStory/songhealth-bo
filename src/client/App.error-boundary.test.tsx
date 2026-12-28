import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, ordinaryStaff, signedInAs } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { App } from './App';

// No API response can crash a page, because responses are validated. Crash the not-found page itself.
vi.mock('@/components/not-found-page', () => ({
  NotFoundPage: () => {
    throw new Error('Not-found page crashed');
  },
}));

describe('App when a page crashes', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeApi(signedInAs(ordinaryStaff));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the error fallback and keeps the menu', async () => {
    renderWithProviders(<App />, ['/does-not-exist']);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'หน้านี้เปิดไม่สำเร็จ' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'โหลดหน้านี้อีกครั้ง' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'เมนูหลัก' })).toBeInTheDocument();
  });

  it('recovers when navigating to another route', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/does-not-exist']);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'หน้านี้เปิดไม่สำเร็จ' }),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole('link', { name: 'ข้อมูลของฉัน' })[0]!);

    expect(await screen.findByRole('heading', { level: 1, name: 'ข้อมูลของฉัน' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'หน้านี้เปิดไม่สำเร็จ' })).not.toBeInTheDocument();
  });
});
