import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { createApp } from '../server/src/app.ts';
import { loadEnv, validateProductionReadiness, type AppEnv } from '../server/src/config/env.ts';
import { createPgPool } from '../server/src/database/pg.ts';
import type { DecisionProvider } from '../server/src/services/decision.service.ts';

interface ServerlessState {
  pool: Pool;
  app: Express;
}

// Module-level singleton reused across warm Vercel Serverless Function invocations
let cachedState: ServerlessState | null = null;

export interface InitServerlessOptions {
  envOverrides?: Partial<Record<keyof AppEnv, string>>;
  poolFactory?: (connectionString: string, max: number) => Pool;
  decisionProvider?: DecisionProvider;
  disableRateLimit?: boolean;
}

export function getServerlessState(options?: InitServerlessOptions): ServerlessState {
  if (cachedState) {
    return cachedState;
  }

  const env = loadEnv(options?.envOverrides);
  const { warnings } = validateProductionReadiness(env);
  for (const warning of warnings) {
    console.warn(`[bir-kitap-bir-piksel][WARN] ${warning}`);
  }

  // Keep per-instance pool size bounded (max 1-2) for Supabase Supavisor Transaction Mode
  const serverlessPoolMax = Math.min(Math.max(1, env.PG_POOL_MAX), 2);
  const pool = options?.poolFactory
    ? options.poolFactory(env.DATABASE_URL, serverlessPoolMax)
    : createPgPool({
        connectionString: env.DATABASE_URL,
        max: serverlessPoolMax,
      });

  const app = createApp({
    pool,
    env,
    decisionProvider: options?.decisionProvider,
    disableRateLimit: options?.disableRateLimit,
  });

  cachedState = { pool, app };
  return cachedState;
}

export function resetServerlessStateForTest(): void {
  cachedState = null;
}

/**
 * Vercel Serverless Function entrypoint.
 * Reuses the existing Express app & singleton pg.Pool without calling app.listen().
 */
export default function handler(req: IncomingMessage, res: ServerResponse): void {
  try {
    const { app } = getServerlessState();
    app(req, res);
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'fatal',
        event: 'serverless_init_failed',
        message: err instanceof Error ? err.message : 'Serverless initialization failed',
      })
    );
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: {
          code: 'SERVERLESS_INIT_FAILED',
          message: 'Sunucu başlatma yapılandırması eksik veya hatalı.',
        },
      })
    );
  }
}
