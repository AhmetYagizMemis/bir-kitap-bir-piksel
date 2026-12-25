import { Pool, type PoolClient, type PoolConfig } from 'pg';

export interface CreatePgPoolOptions {
  connectionString: string;
  max?: number;
  connectionTimeoutMs?: number;
  idleTimeoutMs?: number;
}

/**
 * Validates DATABASE_URL format without ever echoing credentials in errors or logs.
 */
export function validateDatabaseUrl(connectionString?: string): string {
  const trimmed = connectionString?.trim() ?? '';
  if (trimmed.length === 0) {
    throw new Error(
      'DATABASE_URL environment variable is not set. Configure your Supabase PostgreSQL Transaction Pooler URI.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'DATABASE_URL is not a valid PostgreSQL connection URI.'
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      'DATABASE_URL must use the postgres:// or postgresql:// protocol.'
    );
  }

  return trimmed;
}

/**
 * Determines SSL configuration for Supabase cloud vs local PostgreSQL.
 */
export function resolvePgSslConfig(
  connectionString: string
): PoolConfig['ssl'] {
  const parsed = new URL(connectionString);
  const host = parsed.hostname.toLowerCase();
  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();

  if (sslMode === 'disable') {
    return false;
  }

  const isLocal =
    host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLocal && sslMode !== 'require') {
    return false;
  }

  return { rejectUnauthorized: false };
}

/**
 * Creates a pg.Pool configured for Supabase Supavisor Transaction Mode (port 6543).
 * - Uses unnamed parameterized queries ($1, $2) only (no named prepared statements).
 * - Keeps pool size bounded for serverless / container safety.
 */
export function createPgPool(options: CreatePgPoolOptions): Pool {
  const connectionString = validateDatabaseUrl(options.connectionString);

  const pool = new Pool({
    connectionString,
    max: options.max ?? 5,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 10_000,
    idleTimeoutMillis: options.idleTimeoutMs ?? 30_000,
    allowExitOnIdle: true,
    ssl: resolvePgSslConfig(connectionString),
  });

  // Log only safe error metadata — never connection strings or credentials
  pool.on('error', (err: Error & { code?: string }) => {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'pg_pool_idle_client_error',
        code: err.code ?? 'UNKNOWN',
        name: err.name,
      })
    );
  });

  return pool;
}

/**
 * Verifies PostgreSQL connectivity at server startup without leaking secrets.
 */
export async function verifyPgConnection(pool: Pool): Promise<void> {
  try {
    const res = await pool.query<{ ok: number }>('SELECT 1 AS ok');
    if (res.rows[0]?.ok !== 1) {
      throw new Error('Unexpected PostgreSQL health check response.');
    }
  } catch (err) {
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : 'CONNECTION_FAILED';
    throw new Error(
      `PostgreSQL connection verification failed (code: ${pgCode}). Check DATABASE_URL and network access.`
    );
  }
}

/**
 * Runs an atomic PostgreSQL transaction (BEGIN -> fn -> COMMIT / ROLLBACK).
 * Compatible with Supabase Supavisor Transaction Mode (port 6543).
 */
export async function withPgTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback failure if connection was already dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Acquires a transaction-scoped advisory lock to serialize concurrent canvas
 * placements and multi-cell overwrites safely under Supavisor Transaction Mode.
 * Automatically released when the enclosing transaction commits or rolls back.
 */
export async function acquireCanvasWriteLockInTx(client: PoolClient): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext('bir_kitap_bir_piksel_canvas_write'))"
  );
}
