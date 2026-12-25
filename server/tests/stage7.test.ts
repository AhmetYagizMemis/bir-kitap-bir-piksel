import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.ts';
import { loadEnv, REPO_ROOT, validateProductionReadiness } from '../src/config/env.ts';
import { openDatabase } from '../src/database/db.ts';

describe('Stage 7 — Production Readiness, CSRF Origin Guard & SQLite Backup', () => {
  it('blocks production startup on weak JWT_SECRET or :memory: database, and warns on missing external keys', () => {
    const weakJwtEnv = loadEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'too-short-secret',
      DATABASE_PATH: '/var/data/app.sqlite',
    });
    assert.throws(() => validateProductionReadiness(weakJwtEnv), /JWT_SECRET/);

    const memDbEnv = loadEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'a-very-strong-production-secret-key-at-least-32-chars',
      DATABASE_PATH: ':memory:',
    });
    assert.throws(() => validateProductionReadiness(memDbEnv), /:memory:/);

    const validProdEnv = loadEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'a-very-strong-production-secret-key-at-least-32-chars',
      DATABASE_PATH: '/var/data/app.sqlite',
      GEMINI_API_KEY: '',
      SHOPIER_OSB_USERNAME: '',
      SHOPIER_OSB_KEY: '',
    });
    const report = validateProductionReadiness(validProdEnv);
    assert.ok(report.warnings.length >= 2);
  });

  describe('CSRF Origin/Referer verification for cookie-authenticated mutations', () => {
    let db: DatabaseSync;
    let tmpDir: string;
    let server: http.Server;
    let baseUrl: string;
    let cookiePair: string;

    before(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-stage7-'));
      const dbPath = path.join(tmpDir, 'test.sqlite');
      db = openDatabase(dbPath);

      const env = loadEnv({
        NODE_ENV: 'test',
        DATABASE_PATH: dbPath,
        JWT_SECRET: 'stage7-csrf-test-secret-key-1234567890',
        CORS_ORIGIN: 'https://birkitapbirpiksel.org',
      });

      const app = createApp({ db, env, disableRateLimit: true });
      server = await new Promise<http.Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'csrf_tester',
          email: 'csrf@example.com',
          password: 'StrongPassword123!',
        }),
      });
      assert.equal(reg.status, 201);
      cookiePair = (reg.headers.get('set-cookie') ?? '').split(';')[0];
    });

    after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('rejects cross-origin cookie POST requests (403 CSRF_ORIGIN_MISMATCH)', async () => {
      const res = await fetch(`${baseUrl}/api/canvas/place`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          Origin: 'https://evil-attacker.example',
        },
        body: JSON.stringify({
          component_id: 'pencil_set',
          x: 1,
          y: 1,
          confirmed: true,
        }),
      });
      assert.equal(res.status, 403);
      const json = (await res.json()) as { error: { code: string } };
      assert.equal(json.error.code, 'CSRF_ORIGIN_MISMATCH');
    });

    it('allows cookie POST requests from configured CORS_ORIGIN', async () => {
      const res = await fetch(`${baseUrl}/api/canvas/place`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          Origin: 'https://birkitapbirpiksel.org',
        },
        body: JSON.stringify({
          component_id: 'pencil_set',
          x: 1,
          y: 1,
          confirmed: true,
        }),
      });
      assert.equal(res.status, 201);
    });
  });

  it('creates a consistent online SQLite backup via scripts/backup-db.mjs', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-backup-'));
    const sourceDbPath = path.join(tmpDir, 'live.sqlite');
    const backupDir = path.join(tmpDir, 'backups');

    const db = openDatabase(sourceDbPath);
    try {
      const scriptPath = path.join(REPO_ROOT, 'scripts', 'backup-db.mjs');
      execFileSync('node', [scriptPath, sourceDbPath, backupDir], { stdio: 'pipe' });

      const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sqlite'));
      assert.equal(files.length, 1);

      const verifyDb = new DatabaseSync(path.join(backupDir, files[0]), { readOnly: true });
      try {
        const row = verifyDb.prepare('SELECT COUNT(*) as count FROM components').get() as {
          count: number;
        };
        assert.equal(row.count, 24);
      } finally {
        verifyDb.close();
      }
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
