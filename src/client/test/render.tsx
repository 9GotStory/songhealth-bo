import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

export function renderWithProviders(
  ui: ReactNode,
  initialEntries: ComponentProps<typeof MemoryRouter>['initialEntries'] = ['/'],
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      {/* As in main.tsx, or a page could open before the address it was sent to. */}
      <MemoryRouter initialEntries={initialEntries} useTransitions={false}>
        {ui}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The page that opens after sign-in, by its name. */
export const firstPage = () => screen.findByRole('heading', { level: 1, name: 'ตารางงาน' });
