import { focusManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { thaiToday } from './thai-date';

const whenTabReturns = (update: () => void) => focusManager.subscribe(update);

/** The date in Thailand, looked at again when someone comes back to a tab left open overnight. */
export const useThaiToday = () => useSyncExternalStore(whenTabReturns, thaiToday);
