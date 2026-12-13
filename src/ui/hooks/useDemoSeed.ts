import { useEffect } from 'react';
import { seedDemoData } from '@/db/demoSeed';
import { isDemoMode } from '@/env';

/** In demo mode, make sure the DB has synthetic data even when the page runs on its own. */
export function useDemoSeed(timezone: string | undefined): void {
  useEffect(() => {
    if (isDemoMode() && timezone) void seedDemoData(timezone);
  }, [timezone]);
}
