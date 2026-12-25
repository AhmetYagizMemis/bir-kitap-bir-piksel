import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Pool } from 'pg';
import {
  getServerlessState,
  resetServerlessStateForTest,
} from '../../api/index.ts';
import { COMPONENT_CATALOG } from '../src/config/componentsCatalog.ts';
import { REPO_ROOT } from '../src/config/env.ts';

describe('Migration Stage 4 — Vercel Serverless Function & Configuration', () => {
  afterEach(() => {
    resetServerlessStateForTest();
  });

  it('validates vercel.json rewrites so /api/* routes never fall through to index.html', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf-8');
    const config = JSON.parse(raw) as {
      buildCommand: string;
      outputDirectory: string;
      rewrites: Array<{ source: string; destination: string }>;
    };

    assert.equal(config.buildCommand, 'npm run build');
    assert.equal(config.outputDirectory, 'dist');
    assert.equal(config.rewrites.length, 2);
    assert.equal(config.rewrites[0].source, '/api/(.*)');
    assert.equal(config.rewrites[0].destination, '/api');
    assert.equal(config.rewrites[1].destination, '/index.html');

    const spaRegex = new RegExp(`^${config.rewrites[1].source}$`);
    // Frontend SPA routes MUST match index.html
    assert.equal(spaRegex.test('/'), true);
    assert.equal(spaRegex.test('/tuval'), true);
    assert.equal(spaRegex.test('/panel'), true);
    assert.equal(spaRegex.test('/giris'), true);
    assert.equal(spaRegex.test('/kayit'), true);

    // API routes MUST NOT match index.html
    assert.equal(spaRegex.test('/api'), false);
    assert.equal(spaRegex.test('/api/health'), false);
    assert.equal(spaRegex.test('/api/auth/login'), false);
    assert.equal(spaRegex.test('/api/canvas/place'), false);
    assert.equal(spaRegex.test('/api/tokens/balance'), false);
    assert.equal(spaRegex.test('/api/payment/shopier-webhook'), false);
  });

  it('creates a module-level singleton pg.Pool (capped at max 2) and reuses the Express app', async () => {
    let poolCreateCalls = 0;
    let capturedMax = 0;

    const fakePool = {
      query: async () => ({ rows: [] }),
      connect: async () => {
        throw new Error('not used in health check');
      },
    } as unknown as Pool;

    const opts = {
      envOverrides: {
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://postgres:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres',
        PG_POOL_MAX: '10', // should be capped to 2 in serverless
        JWT_SECRET: 'stage4-vercel-test-secret-key-at-least-32-chars',
      },
      poolFactory: (_url: string, max: number) => {
        poolCreateCalls += 1;
        capturedMax = max;
        return fakePool;
      },
      disableRateLimit: true,
    };

    const first = getServerlessState(opts);
    const second = getServerlessState(opts);

    assert.equal(poolCreateCalls, 1, 'Pool must be created only once per warm instance');
    assert.equal(capturedMax, 2, 'Serverless pool max must be bounded to <= 2');
    assert.strictEqual(first.pool, second.pool);
    assert.strictEqual(first.app, second.app);

    // Verify real HTTP route resolution through the serverless Express app
    const srv = await new Promise<http.Server>((resolve) => {
      const s = first.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      const health = await fetch(`${baseUrl}/api/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { status: 'ok' });

      const pkgs = await fetch(`${baseUrl}/api/payment/packages`);
      assert.equal(pkgs.status, 200);
      const pkgsJson = (await pkgs.json()) as { packages: unknown[] };
      assert.equal(pkgsJson.packages.length, 3);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('loads 24 frozen components via static JSON import (zero filesystem ENOENT risk)', () => {
    assert.equal(COMPONENT_CATALOG.frozen, true);
    assert.equal(COMPONENT_CATALOG.components.length, 24);
    assert.equal(Object.isFrozen(COMPONENT_CATALOG), true);
  });
});
