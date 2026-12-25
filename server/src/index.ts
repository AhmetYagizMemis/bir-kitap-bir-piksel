import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import { createApp } from './app.ts';
import { loadEnv, validateProductionReadiness } from './config/env.ts';
import { openDatabase } from './database/db.ts';
import { createPgPool, verifyPgConnection } from './database/pg.ts';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const { warnings } = validateProductionReadiness(env);

  for (const warning of warnings) {
    console.warn(`[bir-kitap-bir-piksel][WARN] ${warning}`);
  }

  let pool: Pool | null = null;
  let sqliteDb: DatabaseSync | null = null;
  let dbEngine: 'postgresql' | 'sqlite';

  if (env.DATABASE_URL.trim().length > 0) {
    pool = createPgPool({
      connectionString: env.DATABASE_URL,
      max: env.PG_POOL_MAX,
    });
    await verifyPgConnection(pool);
    dbEngine = 'postgresql';
  } else {
    sqliteDb = openDatabase(env.DATABASE_PATH);
    dbEngine = 'sqlite';
  }

  const app = createApp({
    pool: pool ?? undefined,
    db: sqliteDb ?? undefined,
    env,
  });

  const server = app.listen(env.PORT, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        event: 'server_started',
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        dbEngine,
        serveFrontendDist: env.SERVE_FRONTEND_DIST,
      })
    );
  });

  let shuttingDown = false;
  async function shutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;

    server.close(async () => {
      try {
        if (pool) {
          await pool.end();
        }
        if (sqliteDb) {
          sqliteDb.close();
        }
      } finally {
        process.exit(0);
      }
    });
  }

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      event: 'server_startup_failed',
      message: err instanceof Error ? err.message : 'Unknown startup error',
    })
  );
  process.exit(1);
});
