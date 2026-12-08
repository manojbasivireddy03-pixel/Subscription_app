import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { AppConfig } from '../config';
import * as schema from './schema';

export { schema };

/**
 * The one database type the application code sees. PGlite, node-postgres and a transaction
 * on either are all assignable to it, so services never care which driver is underneath.
 */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseHandle {
  db: Db;
  kind: 'pglite' | 'postgres';
  /** Apply pending SQL migrations from the given folder. */
  migrate(migrationsFolder: string): Promise<void>;
  close(): Promise<void>;
}

export const IN_MEMORY_PGLITE = 'memory://';

/** Embedded Postgres. `dataDir` is a folder, or `memory://` for a throwaway database. */
export async function openPglite(dataDir: string = IN_MEMORY_PGLITE): Promise<DatabaseHandle> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');

  const inMemory = dataDir.startsWith(IN_MEMORY_PGLITE);
  if (!inMemory) mkdirSync(path.dirname(path.resolve(dataDir)), { recursive: true });
  const client = inMemory ? new PGlite() : new PGlite(path.resolve(dataDir));
  await client.waitReady;
  const db = drizzle(client, { schema });

  return {
    db,
    kind: 'pglite',
    migrate: (migrationsFolder) => migrate(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

export async function openPostgres(databaseUrl: string): Promise<DatabaseHandle> {
  const { default: pg } = await import('pg');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');

  const pool = new pg.Pool({ connectionString: databaseUrl });
  // An idle connection dropped by the server (restart, failover) must not take the API down:
  // without a listener the pool's "error" event is an uncaught exception.
  pool.on('error', (error) => {
    console.error(`Postgres connection lost: ${error.message}`);
  });
  const db = drizzle(pool, { schema });

  return {
    db,
    kind: 'postgres',
    migrate: (migrationsFolder) => migrate(db, { migrationsFolder }),
    close: () => pool.end(),
  };
}

export function openDatabase(
  config: Pick<AppConfig, 'databaseUrl' | 'pgliteDir'>,
): Promise<DatabaseHandle> {
  return config.databaseUrl ? openPostgres(config.databaseUrl) : openPglite(config.pgliteDir);
}
