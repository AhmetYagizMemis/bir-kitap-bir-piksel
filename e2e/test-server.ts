import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/src/app.ts';
import { loadEnv } from '../server/src/config/env.ts';
import { openDatabase } from '../server/src/database/db.ts';
import type { DecisionProvider } from '../server/src/services/decision.service.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-e2e-'));
const dbPath = path.join(tmpDir, 'e2e.sqlite');

const mockDecisionProvider: DecisionProvider = {
  async decideRaw(intent: string): Promise<string> {
    const lower = intent.toLowerCase();
    if (lower.includes('hikaye') || lower.includes('hikâye') || lower.includes('kitap')) {
      return JSON.stringify({
        matched_component_id: 'story_book',
        confidence: 0.96,
        unsupported_request: false,
        color: null,
      });
    }
    if (lower.includes('mikroskop') || lower.includes('fen')) {
      return JSON.stringify({
        matched_component_id: 'microscope',
        confidence: 0.94,
        unsupported_request: false,
        color: 'green',
      });
    }
    return JSON.stringify({
      matched_component_id: 'NONE',
      confidence: 0.85,
      unsupported_request: false,
      color: null,
    });
  },
};

const port = Number(process.env.E2E_API_PORT || 3099);
const env = loadEnv({
  NODE_ENV: 'test',
  PORT: String(port),
  DATABASE_PATH: dbPath,
  CANVAS_COLUMNS: '100',
  CANVAS_ROWS: '100',
  JWT_SECRET: 'e2e-isolated-test-jwt-secret-key-2026',
  JWT_EXPIRES_IN: '2h',
  CORS_ORIGIN: 'http://127.0.0.1:5174,http://localhost:5174',
  SHOPIER_OSB_USERNAME: 'e2e_osb_user',
  SHOPIER_OSB_KEY: 'e2e_osb_secret_key',
  SHOPIER_LINK_10: 'https://www.shopier.com/ShowProductNew/products.php?id=100010',
  SHOPIER_LINK_25: 'https://www.shopier.com/ShowProductNew/products.php?id=100025',
  SHOPIER_LINK_50: 'https://www.shopier.com/ShowProductNew/products.php?id=100050',
  SHOPIER_PRICE_10: '100',
  SHOPIER_PRICE_25: '250',
  SHOPIER_PRICE_50: '500',
  SHOPIER_CURRENCY: '0',
});

const db = openDatabase(dbPath);
const app = createApp({
  db,
  env,
  decisionProvider: mockDecisionProvider,
  disableRateLimit: true,
});

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`[e2e-server] listening on http://127.0.0.1:${port} (db: ${dbPath})`);
});

function cleanup(): void {
  server.close(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(0);
  });
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
