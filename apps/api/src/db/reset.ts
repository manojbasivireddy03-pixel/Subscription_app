import { rm } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config';
import { openDatabase } from './client';
import { wipeDatabase } from './demo';
import { migrateDatabase } from './migrate';
import { scriptContext, seedAndReport } from './script-support';

/** `npm run db:reset`: wipe every table and the uploaded photos, then load the demo data. */
async function main(): Promise<void> {
  const config = loadConfig();
  if (config.isProduction) {
    throw new Error('Refusing to reset the database when NODE_ENV=production');
  }
  const database = await openDatabase(config);
  try {
    await migrateDatabase(database);
    await wipeDatabase(database.db);
    // Photo files belong to the tickets that were just deleted.
    await rm(path.join(config.storageDir, 'tickets'), { recursive: true, force: true });
    await seedAndReport(scriptContext(database.db, config));
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
