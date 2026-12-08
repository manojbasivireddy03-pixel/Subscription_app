import { MIGRATIONS_DIR } from '../paths';
import type { DatabaseHandle } from './client';

/** Bring the database up to the latest committed migration. Safe to run on every boot. */
export function migrateDatabase(handle: DatabaseHandle): Promise<void> {
  return handle.migrate(MIGRATIONS_DIR);
}
