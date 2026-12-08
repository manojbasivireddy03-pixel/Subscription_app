import { loadConfig } from '../config';
import { openDatabase } from './client';
import { isDatabaseEmpty } from './demo';
import { migrateDatabase } from './migrate';
import { assertDemoDataAllowed, scriptContext, seedAndReport } from './script-support';

/** `npm run db:seed`: load the demo data into an empty database. */
async function main(): Promise<void> {
  const config = loadConfig();
  assertDemoDataAllowed(config, 'load the demo data');
  const database = await openDatabase(config);
  try {
    await migrateDatabase(database);
    if (!(await isDatabaseEmpty(database.db))) {
      console.log('The database already has data. Run `npm run db:reset` to wipe and reseed it.');
      return;
    }
    await seedAndReport(scriptContext(database.db, config));
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
