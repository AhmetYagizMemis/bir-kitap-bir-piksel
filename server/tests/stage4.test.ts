import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.ts';
import { loadEnv } from '../src/config/env.ts';
import { openDatabase, withTransaction } from '../src/database/db.ts';
import { computeShopierOsbHash } from '../src/utils/shopier.ts';

function buildSignedWebhookBody(
  payload: Record<string, unknown>,
  osbUsername: string,
  osbKey: string
): string {
  const resBase64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const hash = computeShopierOsbHash(resBase64, osbUsername, osbKey);
  const form = new URLSearchParams();
  form.set('res', resBase64);
  form.set('hash', hash);
  return form.toString();
}

describe('Stage 4 — Shopier Real Payment & OSB Webhook System', () => {
  const TEST_JWT_SECRET = 'stage4-test-super-secret-jwt-key-55555';
  const TEST_OSB_USER = 'test_shopier_osb_user';
  const TEST_OSB_KEY = 'test_shopier_osb_secret_key_999';

  let db: DatabaseSync;
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;

  let userAToken: string;
  let userAEmail: string;
  let userBToken: string;

  let order10Id: number;
  let order10Ref: string;
  let order25Ref: string;
  let order50Ref: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-stage4-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    db = openDatabase(dbPath);

    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_PATH: dbPath,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_EXPIRES_IN: '1h',
      SHOPIER_OSB_USERNAME: TEST_OSB_USER,
      SHOPIER_OSB_KEY: TEST_OSB_KEY,
      SHOPIER_LINK_10: 'https://www.shopier.com/ShowProductNew/products.php?id=100010',
      SHOPIER_LINK_25: 'https://www.shopier.com/ShowProductNew/products.php?id=100025',
      SHOPIER_LINK_50: 'https://www.shopier.com/ShowProductNew/products.php?id=100050',
      SHOPIER_PRICE_10: '100',
      SHOPIER_PRICE_25: '250',
      SHOPIER_PRICE_50: '500',
      SHOPIER_CURRENCY: '0',
    });

    const app = createApp({ db, env, disableRateLimit: true });
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    userAEmail = 'odeme_a@example.com';
    const regA = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username: 'odeme_a', email: userAEmail, password: 'StrongPassword123!' },
    });
    assert.equal(regA.status, 201);
    userAToken = regA.json.token as string;

    const regB = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { username: 'odeme_b', email: 'odeme_b@example.com', password: 'StrongPassword123!' },
    });
    assert.equal(regB.status, 201);
    userBToken = regB.json.token as string;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function apiJson(
    urlBase: string,
    endpoint: string,
    options: { method?: string; body?: unknown; token?: string } = {}
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    const res = await fetch(`${urlBase}${endpoint}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  async function postWebhook(
    urlBase: string,
    formBody: string,
    extraHeaders: Record<string, string> = {}
  ): Promise<{ status: number; text: string }> {
    const res = await fetch(`${urlBase}/api/payment/shopier-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...extraHeaders,
      },
      body: formBody,
    });
    const text = await res.text();
    return { status: res.status, text };
  }

  it('1, 2, 3. creates pending orders for +10, +25, and +50 token packages with unique order_ref', async () => {
    const pkgRes = await apiJson(baseUrl, '/api/payment/packages');
    assert.equal(pkgRes.status, 200);
    const packages = pkgRes.json.packages as Array<{ id: number; tokens: number; available: boolean }>;
    assert.equal(packages.length, 3);
    assert.ok(packages.every((p) => p.available === true));

    const r10 = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 10 },
    });
    assert.equal(r10.status, 201);
    assert.equal(r10.json.payment_url, 'https://www.shopier.com/ShowProductNew/products.php?id=100010');
    assert.match(r10.json.order_ref as string, /^BKBP-[A-F0-9]{16}$/);
    order10Ref = r10.json.order_ref as string;
    order10Id = (r10.json.order as { id: number }).id;

    const r25 = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 25 },
    });
    assert.equal(r25.status, 201);
    assert.equal(r25.json.payment_url, 'https://www.shopier.com/ShowProductNew/products.php?id=100025');
    order25Ref = r25.json.order_ref as string;

    const r50 = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 50 },
    });
    assert.equal(r50.status, 201);
    assert.equal(r50.json.payment_url, 'https://www.shopier.com/ShowProductNew/products.php?id=100050');
    order50Ref = r50.json.order_ref as string;

    // All refs must be unique and balance must still be 10 (no tokens credited before payment)
    assert.equal(new Set([order10Ref, order25Ref, order50Ref]).size, 3);
    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 10);
  });

  it('4. rejects invalid package IDs', async () => {
    const res = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 100 },
    });
    assert.equal(res.status, 400);
    assert.equal((res.json.error as Record<string, unknown>).code, 'VALIDATION_ERROR');
  });

  it('5. returns safe 503 error when Shopier product link is not configured for a package', async () => {
    const envNoLink = loadEnv({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      JWT_SECRET: TEST_JWT_SECRET,
      SHOPIER_LINK_10: 'https://www.shopier.com/ShowProductNew/products.php?id=100010',
      SHOPIER_LINK_25: '',
      SHOPIER_LINK_50: '',
    });
    const memDb = openDatabase(':memory:');
    const appNoLink = createApp({ db: memDb, env: envNoLink, disableRateLimit: true });
    const srv = await new Promise<http.Server>((resolve) => {
      const s = appNoLink.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      const reg = await apiJson(url, '/api/auth/register', {
        method: 'POST',
        body: { username: 'nolink_u', email: 'nolink@example.com', password: 'StrongPassword123!' },
      });
      const token = reg.json.token as string;

      const pkgs = await apiJson(url, '/api/payment/packages');
      const list = pkgs.json.packages as Array<{ id: number; available: boolean }>;
      assert.equal(list.find((p) => p.id === 10)?.available, true);
      assert.equal(list.find((p) => p.id === 50)?.available, false);

      const create50 = await apiJson(url, '/api/payment/create-order', {
        method: 'POST',
        token,
        body: { package_size: 50 },
      });
      assert.equal(create50.status, 503);
      assert.equal(
        (create50.json.error as Record<string, unknown>).code,
        'PAYMENT_LINK_NOT_CONFIGURED'
      );
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      memDb.close();
    }
  });

  it('6. rejects unauthorized order creation', async () => {
    const res = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      body: { package_size: 10 },
    });
    assert.equal(res.status, 401);
  });

  it('7. processes valid Shopier OSB webhook, credits exact tokens, and returns "success"', async () => {
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-1001',
        email: userAEmail,
        price: 100,
        currency: 0,
        customernote: `Bağış notu: ${order10Ref}`,
        istest: 0,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 200);
    assert.equal(res.text, 'success');

    // User A balance: 10 (signup) + 10 (purchase) = 20
    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);
    assert.equal(bal.json.ledger_sum, 20);

    // Order status updated to paid
    const orderDetail = await apiJson(baseUrl, `/api/payment/orders/${order10Id}`, {
      token: userAToken,
    });
    assert.equal(orderDetail.status, 200);
    const order = orderDetail.json.order as Record<string, unknown>;
    assert.equal(order.status, 'paid');
    assert.equal(order.shopier_order_id, 'SHP-ORDER-1001');
    assert.equal(order.amount, 100);
  });

  it('8. rejects webhook with invalid HMAC-SHA256 signature without modifying DB', async () => {
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-BADSIG',
        email: userAEmail,
        price: 250,
        currency: 0,
        customernote: order25Ref,
      },
      TEST_OSB_USER,
      'totally-wrong-osb-key'
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 401);

    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);
  });

  it('9. rejects webhook with missing res or hash parameters', async () => {
    const missingHash = await postWebhook(baseUrl, 'res=abc123');
    assert.equal(missingHash.status, 400);

    const missingRes = await postWebhook(baseUrl, 'hash=deadbeef');
    assert.equal(missingRes.status, 400);
  });

  it('10. handles failed payment notification without crediting tokens', async () => {
    const failOrder = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 10 },
    });
    const failRef = failOrder.json.order_ref as string;
    const failId = (failOrder.json.order as { id: number }).id;

    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-FAIL-1',
        email: userAEmail,
        price: 100,
        currency: 0,
        status: 'failed',
        customernote: failRef,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 200);
    assert.equal(res.text, 'success');

    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);

    const orderDetail = await apiJson(baseUrl, `/api/payment/orders/${failId}`, {
      token: userAToken,
    });
    assert.equal((orderDetail.json.order as { status: string }).status, 'failed');
  });

  it('11. handles duplicate replay of the same shopier_order_id idempotently without crediting twice', async () => {
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-1001',
        email: userAEmail,
        price: 100,
        currency: 0,
        customernote: order10Ref,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 200);
    assert.equal(res.text, 'success');

    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);
  });

  it('12. blocks duplicate payment attempt using same order_ref with a different shopier_order_id', async () => {
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-DIFFERENT-9999',
        email: userAEmail,
        price: 100,
        currency: 0,
        customernote: order10Ref,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 409);

    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);
  });

  it('13. rejects webhook when buyer email does not match order owner', async () => {
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-MISMATCH-1',
        email: 'someone_else@example.com',
        price: 250,
        currency: 0,
        customernote: order25Ref,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 403);

    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 20);
  });

  it('14. prevents client-side manipulation of token amounts on order creation and webhook', async () => {
    // Attempt to inject extra tokens field on create-order -> rejected by strict Zod schema
    const badCreate = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 10, tokens: 99999 },
    });
    assert.equal(badCreate.status, 400);

    // Attempt to send inflated token/productcount values inside webhook payload for a 25-token order
    const form = buildSignedWebhookBody(
      {
        orderid: 'SHP-ORDER-2501',
        email: userAEmail,
        price: 250,
        currency: 0,
        productcount: 999,
        tokens: 99999,
        package_size: 99999,
        customernote: order25Ref,
      },
      TEST_OSB_USER,
      TEST_OSB_KEY
    );

    const res = await postWebhook(baseUrl, form);
    assert.equal(res.status, 200);
    assert.equal(res.text, 'success');

    // Must credit ONLY the server-stored package_size (25): 20 + 25 = 45
    const bal = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 45);
    assert.equal(bal.json.ledger_sum, 45);
  });

  it('15. preserves balance and payment state if a transaction fails mid-way', () => {
    const beforeBal = (
      db.prepare("SELECT token_balance FROM users WHERE email = ?").get(userAEmail) as {
        token_balance: number;
      }
    ).token_balance;

    assert.throws(() => {
      withTransaction(db, () => {
        db.prepare(
          "UPDATE payments SET status = 'paid', shopier_order_id = 'SHP-ROLLBACK' WHERE order_ref = ?"
        ).run(order50Ref);
        db.prepare("UPDATE users SET token_balance = token_balance + 50 WHERE email = ?").run(
          userAEmail
        );
        throw new Error('Simulated mid-transaction crash');
      });
    }, /Simulated mid-transaction crash/);

    const afterBal = (
      db.prepare("SELECT token_balance FROM users WHERE email = ?").get(userAEmail) as {
        token_balance: number;
      }
    ).token_balance;
    const orderRow = db
      .prepare('SELECT status, shopier_order_id FROM payments WHERE order_ref = ?')
      .get(order50Ref) as { status: string; shopier_order_id: string | null };

    assert.equal(afterBal, beforeBal);
    assert.equal(orderRow.status, 'pending');
    assert.equal(orderRow.shopier_order_id, null);
  });

  it('16. records accurate purchase ledger entries matching balance', async () => {
    const ledgerRes = await apiJson(baseUrl, '/api/tokens/ledger?page=1&limit=10', {
      token: userAToken,
    });
    assert.equal(ledgerRes.status, 200);

    const items = ledgerRes.json.items as Array<{
      amount: number;
      transaction_type: string;
      reference_id: string | null;
    }>;

    // userA: signup_bonus (+10), purchase (+10), purchase (+25) => 45
    const purchases = items.filter((i) => i.transaction_type === 'purchase');
    assert.equal(purchases.length, 2);
    assert.deepEqual(
      purchases.map((p) => p.amount).sort((a, b) => a - b),
      [10, 25]
    );
    assert.ok(purchases.every((p) => p.reference_id?.startsWith('payment:BKBP-')));
  });

  it('17. blocks accessing another user order details and scopes GET /api/payment/orders', async () => {
    const forbidden = await apiJson(baseUrl, `/api/payment/orders/${order10Id}`, {
      token: userBToken,
    });
    assert.equal(forbidden.status, 403);
    assert.equal((forbidden.json.error as Record<string, unknown>).code, 'PAYMENT_ORDER_FORBIDDEN');

    const userBOrders = await apiJson(baseUrl, '/api/payment/orders', { token: userBToken });
    assert.equal(userBOrders.status, 200);
    assert.equal((userBOrders.json.orders as unknown[]).length, 0);

    const userAOrders = await apiJson(baseUrl, '/api/payment/orders', { token: userAToken });
    assert.equal(userAOrders.status, 200);
    assert.ok((userAOrders.json.orders as unknown[]).length >= 3);
  });

  it('18. strictly blocks mock and test-mode webhooks in production environment', async () => {
    const prodDb = openDatabase(':memory:');
    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      DATABASE_PATH: ':memory:',
      JWT_SECRET: TEST_JWT_SECRET,
      SHOPIER_OSB_USERNAME: TEST_OSB_USER,
      SHOPIER_OSB_KEY: TEST_OSB_KEY,
      SHOPIER_LINK_10: 'https://www.shopier.com/ShowProductNew/products.php?id=100010',
    });

    const prodApp = createApp({ db: prodDb, env: prodEnv, disableRateLimit: true });
    const prodSrv = await new Promise<http.Server>((resolve) => {
      const s = prodApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const prodUrl = `http://127.0.0.1:${(prodSrv.address() as AddressInfo).port}`;

    try {
      const reg = await apiJson(prodUrl, '/api/auth/register', {
        method: 'POST',
        body: { username: 'prod_u', email: 'prod@example.com', password: 'StrongPassword123!' },
      });
      const token = reg.json.token as string;

      const orderRes = await apiJson(prodUrl, '/api/payment/create-order', {
        method: 'POST',
        token,
        body: { package_size: 10 },
      });
      const ref = orderRes.json.order_ref as string;

      // Case A: x-mock-webhook header blocked in production
      const mockHeaderForm = buildSignedWebhookBody(
        {
          orderid: 'SHP-PROD-MOCK-1',
          email: 'prod@example.com',
          price: 100,
          currency: 0,
          customernote: ref,
          istest: 0,
        },
        TEST_OSB_USER,
        TEST_OSB_KEY
      );
      const resA = await postWebhook(prodUrl, mockHeaderForm, { 'x-mock-webhook': 'true' });
      assert.equal(resA.status, 403);

      // Case B: Shopier istest: 1 payload blocked in production
      const isTestForm = buildSignedWebhookBody(
        {
          orderid: 'SHP-PROD-TEST-1',
          email: 'prod@example.com',
          price: 100,
          currency: 0,
          customernote: ref,
          istest: 1,
        },
        TEST_OSB_USER,
        TEST_OSB_KEY
      );
      const resB = await postWebhook(prodUrl, isTestForm);
      assert.equal(resB.status, 403);

      // Balance must remain untouched (10)
      const bal = await apiJson(prodUrl, '/api/tokens/balance', { token });
      assert.equal(bal.json.balance, 10);
    } finally {
      await new Promise<void>((resolve) => prodSrv.close(() => resolve()));
      prodDb.close();
    }
  });

  it('19. rejects lower price, higher price, missing price, and wrong currency on Shopier OSB webhook', async () => {
    const orderRes = await apiJson(baseUrl, '/api/payment/create-order', {
      method: 'POST',
      token: userAToken,
      body: { package_size: 10 },
    });
    assert.equal(orderRes.status, 201);
    const ref = orderRes.json.order_ref as string;
    const balBefore = (await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken })).json
      .balance as number;

    // Lower price (expected 100, received 50)
    const lowRes = await postWebhook(
      baseUrl,
      buildSignedWebhookBody(
        { orderid: 'SHP-LOW-1', email: userAEmail, price: 50, currency: 0, customernote: ref },
        TEST_OSB_USER,
        TEST_OSB_KEY
      )
    );
    assert.equal(lowRes.status, 400);

    // Higher price (expected 100, received 150)
    const highRes = await postWebhook(
      baseUrl,
      buildSignedWebhookBody(
        { orderid: 'SHP-HIGH-1', email: userAEmail, price: 150, currency: 0, customernote: ref },
        TEST_OSB_USER,
        TEST_OSB_KEY
      )
    );
    assert.equal(highRes.status, 400);

    // Missing price field
    const missingPriceRes = await postWebhook(
      baseUrl,
      buildSignedWebhookBody(
        { orderid: 'SHP-NOPRICE-1', email: userAEmail, currency: 0, customernote: ref },
        TEST_OSB_USER,
        TEST_OSB_KEY
      )
    );
    assert.equal(missingPriceRes.status, 400);

    // Wrong currency (USD = 1 instead of TL = 0)
    const wrongCurRes = await postWebhook(
      baseUrl,
      buildSignedWebhookBody(
        { orderid: 'SHP-USD-1', email: userAEmail, price: 100, currency: 1, customernote: ref },
        TEST_OSB_USER,
        TEST_OSB_KEY
      )
    );
    assert.equal(wrongCurRes.status, 400);

    // Balance & ledger sum must be completely untouched
    const balAfter = await apiJson(baseUrl, '/api/tokens/balance', { token: userAToken });
    assert.equal(balAfter.json.balance, balBefore);
    assert.equal(balAfter.json.ledger_sum, balBefore);
  });

  it('20. issues HttpOnly SameSite=Lax session cookie on login and clears it on logout', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userAEmail, password: 'StrongPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes('bkbp_session='), 'Must set bkbp_session cookie');
    assert.ok(setCookie.toLowerCase().includes('httponly'), 'Cookie must be HttpOnly');
    assert.ok(setCookie.toLowerCase().includes('samesite=lax'), 'Cookie must be SameSite=Lax');

    const cookiePair = setCookie.split(';')[0];

    // Authenticate /api/auth/me using ONLY the HttpOnly cookie (no Bearer header)
    const meWithCookie = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meWithCookie.status, 200);
    const meJson = (await meWithCookie.json()) as { user: { email: string } };
    assert.equal(meJson.user.email, userAEmail);

    // Logout clears cookie (with valid browser Origin header)
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair, Origin: 'http://localhost:5173' },
    });
    assert.equal(logoutRes.status, 200);
    const clearHeader = logoutRes.headers.get('set-cookie') ?? '';
    assert.ok(clearHeader.includes('bkbp_session=;'), 'Logout must clear bkbp_session cookie');
  });
});
