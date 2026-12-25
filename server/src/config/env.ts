import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

dotenv.config({ path: path.join(REPO_ROOT, '.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().default(''),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  DATABASE_PATH: z
    .string()
    .min(1)
    .default(path.join(REPO_ROOT, 'server', 'data', 'bir-kitap-bir-piksel.sqlite')),
  CANVAS_COLUMNS: z.coerce.number().int().min(10).max(500).default(100),
  CANVAS_ROWS: z.coerce.number().int().min(10).max(500).default(100),
  JWT_SECRET: z.string().default(''),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.8-flash'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  SERVE_FRONTEND_DIST: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SHOPIER_OSB_USERNAME: z.string().default(''),
  SHOPIER_OSB_KEY: z.string().default(''),
  SHOPIER_LINK_10: z.string().default(''),
  SHOPIER_LINK_25: z.string().default(''),
  SHOPIER_LINK_50: z.string().default(''),
  SHOPIER_PRICE_10: z.coerce.number().min(0).default(0),
  SHOPIER_PRICE_25: z.coerce.number().min(0).default(0),
  SHOPIER_PRICE_50: z.coerce.number().min(0).default(0),
  SHOPIER_CURRENCY: z.string().min(1).default('0'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(overrides?: Partial<Record<keyof AppEnv, string>>): Readonly<AppEnv> {
  const parsed = EnvSchema.parse({
    NODE_ENV: overrides?.NODE_ENV ?? process.env.NODE_ENV,
    PORT: overrides?.PORT ?? process.env.PORT,
    DATABASE_URL: overrides?.DATABASE_URL ?? process.env.DATABASE_URL,
    PG_POOL_MAX: overrides?.PG_POOL_MAX ?? process.env.PG_POOL_MAX,
    DATABASE_PATH: overrides?.DATABASE_PATH ?? process.env.DATABASE_PATH,
    CANVAS_COLUMNS: overrides?.CANVAS_COLUMNS ?? process.env.CANVAS_COLUMNS,
    CANVAS_ROWS: overrides?.CANVAS_ROWS ?? process.env.CANVAS_ROWS,
    JWT_SECRET: overrides?.JWT_SECRET ?? process.env.JWT_SECRET,
    JWT_EXPIRES_IN: overrides?.JWT_EXPIRES_IN ?? process.env.JWT_EXPIRES_IN,
    GEMINI_API_KEY: overrides?.GEMINI_API_KEY ?? process.env.GEMINI_API_KEY,
    GEMINI_MODEL: overrides?.GEMINI_MODEL ?? process.env.GEMINI_MODEL,
    GEMINI_TIMEOUT_MS: overrides?.GEMINI_TIMEOUT_MS ?? process.env.GEMINI_TIMEOUT_MS,
    CORS_ORIGIN: overrides?.CORS_ORIGIN ?? process.env.CORS_ORIGIN,
    SERVE_FRONTEND_DIST:
      (overrides?.SERVE_FRONTEND_DIST as string | undefined) ?? process.env.SERVE_FRONTEND_DIST,
    SHOPIER_OSB_USERNAME: overrides?.SHOPIER_OSB_USERNAME ?? process.env.SHOPIER_OSB_USERNAME,
    SHOPIER_OSB_KEY: overrides?.SHOPIER_OSB_KEY ?? process.env.SHOPIER_OSB_KEY,
    SHOPIER_LINK_10: overrides?.SHOPIER_LINK_10 ?? process.env.SHOPIER_LINK_10,
    SHOPIER_LINK_25: overrides?.SHOPIER_LINK_25 ?? process.env.SHOPIER_LINK_25,
    SHOPIER_LINK_50: overrides?.SHOPIER_LINK_50 ?? process.env.SHOPIER_LINK_50,
    SHOPIER_PRICE_10: overrides?.SHOPIER_PRICE_10 ?? process.env.SHOPIER_PRICE_10,
    SHOPIER_PRICE_25: overrides?.SHOPIER_PRICE_25 ?? process.env.SHOPIER_PRICE_25,
    SHOPIER_PRICE_50: overrides?.SHOPIER_PRICE_50 ?? process.env.SHOPIER_PRICE_50,
    SHOPIER_CURRENCY: overrides?.SHOPIER_CURRENCY ?? process.env.SHOPIER_CURRENCY,
  });

  return Object.freeze(parsed);
}

export interface ProductionReadinessReport {
  warnings: string[];
}

/**
 * Validates critical production invariants at startup without exposing secret values.
 */
export function validateProductionReadiness(env: Readonly<AppEnv>): ProductionReadinessReport {
  const warnings: string[] = [];

  if (env.NODE_ENV === 'production') {
    if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 32) {
      throw new Error(
        'Production startup blocked: JWT_SECRET must be at least 32 characters long.'
      );
    }
    if (env.DATABASE_PATH.trim() === ':memory:') {
      throw new Error(
        'Production startup blocked: DATABASE_PATH must point to a persistent disk file, not :memory:.'
      );
    }
    if (!env.GEMINI_API_KEY) {
      warnings.push('GEMINI_API_KEY is not set; /api/decide will return 503 until configured.');
    }
    if (!env.SHOPIER_OSB_USERNAME || !env.SHOPIER_OSB_KEY) {
      warnings.push('SHOPIER_OSB_USERNAME/KEY not set; Shopier webhook will reject requests until configured.');
    }
    if (!env.SHOPIER_LINK_10 || !env.SHOPIER_LINK_25 || !env.SHOPIER_LINK_50) {
      warnings.push('One or more SHOPIER_LINK_* values are not configured.');
    }
    if (env.SHOPIER_PRICE_10 <= 0 || env.SHOPIER_PRICE_25 <= 0 || env.SHOPIER_PRICE_50 <= 0) {
      warnings.push('One or more SHOPIER_PRICE_* values are not configured (> 0).');
    }
  }

  return { warnings };
}
