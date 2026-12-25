import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.ts';
import { loadEnv } from '../src/config/env.ts';
import { openDatabase } from '../src/database/db.ts';
import type { DecisionProvider } from '../src/services/decision.service.ts';
import { MESSAGES } from '../src/utils/messages.ts';

class ControllableMockDecisionProvider implements DecisionProvider {
  public handler: (intent: string) => Promise<string> = async () =>
    JSON.stringify({
      matched_component_id: 'microscope',
      confidence: 0.94,
      unsupported_request: false,
      color: 'green',
    });

  public async decideRaw(intent: string): Promise<string> {
    return this.handler(intent);
  }
}

describe('Stage 2 — Authentication & Deterministic Decision Model API (Mocked Gemini Provider)', () => {
  const TEST_JWT_SECRET = 'stage2-test-super-secret-jwt-key-12345';
  let db: DatabaseSync;
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let mockProvider: ControllableMockDecisionProvider;
  let registeredToken: string;
  let registeredUserId: number;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-stage2-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    db = openDatabase(dbPath);
    mockProvider = new ControllableMockDecisionProvider();

    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_PATH: dbPath,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_EXPIRES_IN: '1h',
      GEMINI_API_KEY: '',
      GEMINI_MODEL: 'gemini-3.8-flash',
      GEMINI_TIMEOUT_MS: '5000',
      CORS_ORIGIN: 'http://localhost:5173',
    });

    const app = createApp({
      db,
      env,
      decisionProvider: mockProvider,
      disableRateLimit: true,
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(
    endpoint: string,
    options: { method?: string; body?: unknown; token?: string } = {}
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it('1. registers a new user, awards 10 signup bonus tokens via ledger, and ignores client balance', async () => {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'zeynep_okur',
        email: 'Zeynep@Example.com',
        password: 'StrongPassword123!',
        token_balance: 999999, // must be ignored
      },
    });

    assert.equal(res.status, 201);
    const user = res.json.user as Record<string, unknown>;
    assert.equal(user.username, 'zeynep_okur');
    assert.equal(user.email, 'zeynep@example.com');
    assert.equal(user.token_balance, 10);
    assert.equal('password_hash' in user, false);
    assert.equal(typeof res.json.token, 'string');

    registeredToken = res.json.token as string;
    registeredUserId = user.id as number;

    // Verify /api/auth/me works with issued JWT
    const meRes = await api('/api/auth/me', { token: registeredToken });
    assert.equal(meRes.status, 200);
    assert.equal((meRes.json.user as Record<string, unknown>).id, registeredUserId);
    assert.equal((meRes.json.user as Record<string, unknown>).token_balance, 10);
  });

  it('2. rejects duplicate registration with the same email', async () => {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'farkli_kullanici',
        email: 'zeynep@example.com',
        password: 'AnotherPassword123!',
      },
    });

    assert.equal(res.status, 409);
    const error = res.json.error as Record<string, unknown>;
    assert.equal(error.code, 'AUTH_EMAIL_EXISTS');
    assert.equal(error.message, MESSAGES.AUTH_EMAIL_EXISTS);
  });

  it('3. logs in an existing user with valid credentials', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'zeynep@example.com',
        password: 'StrongPassword123!',
      },
    });

    assert.equal(res.status, 200);
    assert.equal(typeof res.json.token, 'string');
    assert.equal((res.json.user as Record<string, unknown>).email, 'zeynep@example.com');
  });

  it('4. rejects login with an incorrect password', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'zeynep@example.com',
        password: 'WrongPassword999!',
      },
    });

    assert.equal(res.status, 401);
    const error = res.json.error as Record<string, unknown>;
    assert.equal(error.code, 'AUTH_INVALID_CREDENTIALS');
    assert.equal(error.message, MESSAGES.AUTH_INVALID_CREDENTIALS);
  });

  it('5. rejects invalid, wrong-secret, and expired JWT tokens', async () => {
    const malformed = await api('/api/auth/me', { token: 'not.a.jwt' });
    assert.equal(malformed.status, 401);

    const wrongSecretToken = jwt.sign(
      { sub: registeredUserId, username: 'zeynep_okur' },
      'different-secret-key-that-does-not-match',
      { algorithm: 'HS256', expiresIn: '1h' }
    );
    const wrongSecret = await api('/api/auth/me', { token: wrongSecretToken });
    assert.equal(wrongSecret.status, 401);

    const expiredToken = jwt.sign(
      { sub: registeredUserId, username: 'zeynep_okur' },
      TEST_JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -10 }
    );
    const expired = await api('/api/auth/me', { token: expiredToken });
    assert.equal(expired.status, 401);
    assert.equal((expired.json.error as Record<string, unknown>).code, 'AUTH_INVALID_TOKEN');
  });

  it('6. guarantees signup bonus is recorded in token_ledger and granted only once', () => {
    const rows = db
      .prepare(
        "SELECT amount, transaction_type FROM token_ledger WHERE user_id = ? AND transaction_type = 'signup_bonus'"
      )
      .all(registeredUserId) as Array<{ amount: number; transaction_type: string }>;

    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, 10);

    // Direct second signup_bonus insert must be rejected by DB unique partial index
    assert.throws(() => {
      db.prepare(
        "INSERT INTO token_ledger (user_id, amount, transaction_type, description) VALUES (?, 10, 'signup_bonus', 'Duplicate attempt')"
      ).run(registeredUserId);
    });
  });

  it('7. returns authoritative catalog component and static message for valid Gemini output without mutating balance', async () => {
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'microscope',
        confidence: 0.94,
        unsupported_request: false,
        color: 'green',
      });

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Çocuklara yeşil bir mikroskop ve fen seti kazandırmak istiyorum.' },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.matched, true);
    assert.equal(res.json.unsupported_request, false);
    assert.equal(res.json.color, 'green');
    assert.equal(res.json.confidence, 0.94);
    assert.equal(res.json.message, 'Seçildi: Mikroskop / Fen Seti (%94 eşleşme) — 7 Token');

    const comp = res.json.component as Record<string, unknown>;
    assert.equal(comp.id, 'microscope');
    assert.equal(comp.token_cost, 7);
    assert.equal(comp.width, 2);
    assert.equal(comp.height, 2);

    // Ensure color is stripped to null when matched component does NOT support color
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'globe',
        confidence: 0.91,
        unsupported_request: false,
        color: 'green',
      });

    const globeRes = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Sınıfa dünya küresi almak istiyorum.' },
    });
    assert.equal(globeRes.status, 200);
    assert.equal(globeRes.json.color, null);

    // Confirm /api/decide NEVER modifies user token balance
    const meRes = await api('/api/auth/me', { token: registeredToken });
    assert.equal((meRes.json.user as Record<string, unknown>).token_balance, 10);
  });

  it('8. handles NONE decision output with static fallback message', async () => {
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'NONE',
        confidence: 0.25,
        unsupported_request: false,
        color: null,
      });

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Okula elektrikli otobüs bağışlamak istiyorum.' },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.matched, false);
    assert.equal(res.json.unsupported_request, false);
    assert.equal(res.json.component, null);
    assert.equal(res.json.message, MESSAGES.DECISION_NOT_FOUND);
  });

  it('9. handles unsupported feature request with static message', async () => {
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'NONE',
        confidence: 0.98,
        unsupported_request: true,
        color: null,
      });

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Tuvale kendi ismimi italik ve özel bir fontla yazdırmak istiyorum.' },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.matched, false);
    assert.equal(res.json.unsupported_request, true);
    assert.equal(res.json.component, null);
    assert.equal(res.json.message, MESSAGES.DECISION_UNSUPPORTED);
  });

  it('10. rejects component ID not present in frozen components.json', async () => {
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'quantum_computer_9000',
        confidence: 0.99,
        unsupported_request: false,
        color: null,
      });

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Kuantum bilgisayar hediye edeyim.' },
    });

    assert.equal(res.status, 502);
    const error = res.json.error as Record<string, unknown>;
    assert.equal(error.code, 'DECISION_INVALID_OUTPUT');
    assert.equal(error.message, MESSAGES.DECISION_INVALID_OUTPUT);
  });

  it('11. rejects malformed / invalid JSON output from model', async () => {
    mockProvider.handler = async () => '{"matched_component_id": "microscope", broken_json';

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Mikroskop bağışla' },
    });

    assert.equal(res.status, 502);
    assert.equal((res.json.error as Record<string, unknown>).code, 'DECISION_INVALID_OUTPUT');
  });

  it('12. returns safe static 503 error on Gemini API connection failure without leaking details', async () => {
    mockProvider.handler = async () => {
      throw new Error('ECONNREFUSED https://generativelanguage.googleapis.com secret_key_xyz');
    };

    const res = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Hikaye kitabı almak istiyorum.' },
    });

    assert.equal(res.status, 503);
    const error = res.json.error as Record<string, unknown>;
    assert.equal(error.code, 'DECISION_SERVICE_UNAVAILABLE');
    assert.equal(error.message, MESSAGES.DECISION_SERVICE_UNAVAILABLE);
    assert.equal(JSON.stringify(res.json).includes('secret_key_xyz'), false);
  });

  it('13. rejects free-text or extra-field generative model outputs', async () => {
    // Plain free-text response
    mockProvider.handler = async () =>
      'Harika bir fikir! Çocuklar için mikroskop seçtim, hemen tuvale yerleştirelim!';

    const freeTextRes = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Mikroskop bağışla' },
    });
    assert.equal(freeTextRes.status, 502);
    assert.equal(JSON.stringify(freeTextRes.json).includes('Harika bir fikir'), false);

    // JSON with injected extra free-text or price field
    mockProvider.handler = async () =>
      JSON.stringify({
        matched_component_id: 'microscope',
        confidence: 0.95,
        unsupported_request: false,
        color: 'green',
        custom_message: 'Merhaba!',
        token_cost: 1,
      });

    const extraFieldRes = await api('/api/decide', {
      method: 'POST',
      token: registeredToken,
      body: { intent: 'Mikroskop bağışla' },
    });
    assert.equal(extraFieldRes.status, 502);
    assert.equal((extraFieldRes.json.error as Record<string, unknown>).code, 'DECISION_INVALID_OUTPUT');
  });

  it('14. rejects unauthorized requests to protected endpoints', async () => {
    const meNoAuth = await api('/api/auth/me');
    assert.equal(meNoAuth.status, 401);
    assert.equal((meNoAuth.json.error as Record<string, unknown>).code, 'AUTH_UNAUTHORIZED');

    const decideNoAuth = await api('/api/decide', {
      method: 'POST',
      body: { intent: 'Defter bağışlamak istiyorum.' },
    });
    assert.equal(decideNoAuth.status, 401);
    assert.equal((decideNoAuth.json.error as Record<string, unknown>).code, 'AUTH_UNAUTHORIZED');
  });
});
