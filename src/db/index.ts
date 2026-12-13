import { GaiaDb } from './schema';

/** Shared Dexie instance. Same origin for background, options and popup, so data is shared. */
export const db = new GaiaDb();
