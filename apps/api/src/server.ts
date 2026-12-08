import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { ConfigError, loadConfig } from './config';
import { openDatabase } from './db/client';
import { seedIfEmpty } from './db/demo';
import { migrateDatabase } from './db/migrate';
import { bootstrapAdmin } from './modules/staff/service';

/** `BOOTSTRAP_ADMIN_*`: after the seed, so demo data (which has an admin) wins over it. */
async function createFirstAdmin(app: FastifyInstance): Promise<void> {
  const email = app.ctx.config.bootstrapAdmin?.email;
  const outcome = await bootstrapAdmin(app.ctx);
  if (outcome === 'CREATED') {
    app.log.warn(
      `Created the first admin account (${email}). Sign in, change the password, and remove BOOTSTRAP_ADMIN_PASSWORD from the environment.`,
    );
  } else if (outcome === 'ADMIN_EXISTS') {
    app.log.info('An admin account already exists: BOOTSTRAP_ADMIN_* was ignored');
  } else if (outcome === 'EMAIL_TAKEN') {
    app.log.error(
      `BOOTSTRAP_ADMIN_EMAIL (${email}) already belongs to a user who is not an admin: no admin was created`,
    );
  }
}

/** Process entry: load config, open and migrate the database, build the app, listen. */
async function main(): Promise<void> {
  const config = loadConfig();
  const database = await openDatabase(config);
  await migrateDatabase(database);

  const app = await buildApp({ db: database.db, config });
  if (config.seedOnEmpty) {
    const seeded = await seedIfEmpty(app.ctx);
    if (seeded) {
      app.log.info(`Empty database: loaded demo data (${seeded.tickets} tickets)`);
    }
  }
  await createFirstAdmin(app);

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await database.close();
  };
  process.once('SIGINT', () => void stop('SIGINT'));
  process.once('SIGTERM', () => void stop('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `Database: ${database.kind === 'postgres' ? 'Postgres' : `embedded PGlite (${config.pgliteDir})`}`,
  );
}

main().catch((error: unknown) => {
  // A bad environment is the operator's to fix: say what is wrong without a stack trace.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
