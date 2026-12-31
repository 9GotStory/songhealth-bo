import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

/** A sheet closes a moment after something in it was chosen. */
export const sheetIsGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
