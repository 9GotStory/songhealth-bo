import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** The one button that every list keeps its filters behind. It may say how many are set. */
export const filterButton = () => screen.findByRole('button', { name: /^กรอง/ });

export const openFilters = async (user: UserEvent) => user.click(await filterButton());
