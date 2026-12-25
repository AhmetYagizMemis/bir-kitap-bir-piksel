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
import { openDatabase } from '../src/database/db.ts';
import { SqliteRepository } from '../src/database/repositories/sqlite.repository.ts';
import { TokenService } from '../src/services/token.service.ts';

describe('Stage 3 — Canvas Grid, Overwrite Algorithm & Token Economy', () => {
  const TEST_JWT_SECRET = 'stage3-test-super-secret-jwt-key-98765';
  let db: DatabaseSync;
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let tokenService: TokenService;

  let userAToken: string;
  let userAId: number;
  let userBToken: string;
  let userBId: number;
  let richUserToken: string;
  let richUserId: number;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-bp-stage3-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    db = openDatabase(dbPath);
    tokenService = new TokenService(new SqliteRepository(db));

    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_PATH: dbPath,
      CANVAS_COLUMNS: '100',
      CANVAS_ROWS: '100',
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
    });

    const app = createApp({
      db,
      env,
      disableRateLimit: true,
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // Register test users (each gets 10 signup bonus tokens)
    const regA = await registerUser('bagisci_a', 'a@example.com');
    userAToken = regA.token;
    userAId = regA.id;

    const regB = await registerUser('bagisci_b', 'b@example.com');
    userBToken = regB.token;
    userBId = regB.id;

    const regRich = await registerUser('bagisci_rich', 'rich@example.com');
    richUserToken = regRich.token;
    richUserId = regRich.id;

    // Top up richUser via authoritative ledger transaction (+50 purchase) for large 3x3 & multi-overwrite tests
    await tokenService.applyMutation({
      userId: richUserId,
      amount: 50,
      transactionType: 'purchase',
      referenceId: 'test-seed-purchase-1',
      description: 'Test amaçlı token paketi (+50 Token)',
    });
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

  async function registerUser(username: string, email: string): Promise<{ id: number; token: string }> {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: { username, email, password: 'StrongPassword123!' },
    });
    assert.equal(res.status, 201);
    return {
      id: (res.json.user as { id: number }).id,
      token: res.json.token as string,
    };
  }

  it('1. places a component on an empty cell and deducts authoritative token cost', async () => {
    const res = await api('/api/canvas/place', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'pencil_set',
        x: 5,
        y: 5,
        color: 'green',
        confirmed: true,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json.token_cost, 2);
    assert.equal(res.json.new_balance, 8);

    const item = res.json.item as Record<string, unknown>;
    assert.equal(item.component_id, 'pencil_set');
    assert.equal(item.x, 5);
    assert.equal(item.y, 5);
    assert.equal(item.width, 1);
    assert.equal(item.height, 1);
    assert.equal(item.color, 'green');
    assert.equal(item.username, 'bagisci_a');

    // Public GET /api/canvas includes the newly placed item
    const canvasRes = await api('/api/canvas');
    assert.equal(canvasRes.status, 200);
    const items = canvasRes.json.items as Array<{ id: number; component_id: string }>;
    assert.ok(items.some((i) => i.id === item.id && i.component_id === 'pencil_set'));
  });

  it('2. rejects placement when user has insufficient token balance', async () => {
    // userA currently has 8 tokens; study_desk costs 15
    const res = await api('/api/canvas/place', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'study_desk',
        x: 20,
        y: 20,
        confirmed: true,
      },
    });

    assert.equal(res.status, 402);
    assert.equal((res.json.error as Record<string, unknown>).code, 'TOKEN_INSUFFICIENT_BALANCE');

    const bal = await api('/api/tokens/balance', { token: userAToken });
    assert.equal(bal.json.balance, 8);
    assert.equal(bal.json.ledger_sum, 8);
  });

  it('3. rejects placing a second component on an already occupied cell', async () => {
    const res = await api('/api/canvas/place', {
      method: 'POST',
      token: userBToken,
      body: {
        component_id: 'notebook',
        x: 5,
        y: 5,
        color: 'navy',
        confirmed: true,
      },
    });

    assert.equal(res.status, 409);
    assert.equal((res.json.error as Record<string, unknown>).code, 'CANVAS_CELLS_OCCUPIED');
  });

  it('4. enforces 2x2 cell collision detection across all 4 covered cells', async () => {
    // Cell (5,5) is occupied. Placing 2x2 at (4,4) covers (4,4),(5,4),(4,5),(5,5) -> overlaps (5,5)!
    const overlapRes = await api('/api/canvas/place', {
      method: 'POST',
      token: userBToken,
      body: {
        component_id: 'book_stack',
        x: 4,
        y: 4,
        color: 'terracotta',
        confirmed: true,
      },
    });
    assert.equal(overlapRes.status, 409);
    assert.equal((overlapRes.json.error as Record<string, unknown>).code, 'CANVAS_CELLS_OCCUPIED');

    // Placing 2x2 at (6,5) covers (6,5),(7,5),(6,6),(7,6) -> no overlap, succeeds!
    const okRes = await api('/api/canvas/place', {
      method: 'POST',
      token: userBToken,
      body: {
        component_id: 'book_stack',
        x: 6,
        y: 5,
        color: 'terracotta',
        confirmed: true,
      },
    });
    assert.equal(okRes.status, 201);
    assert.equal(okRes.json.token_cost, 5);
    assert.equal(okRes.json.new_balance, 5);
  });

  it('5. enforces 3x3 cell collision detection across all 9 covered cells', async () => {
    // Placing 3x3 at (5,4) covers x:5..7, y:4..6 -> overlaps (5,5) and (6,5)
    const overlapRes = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'study_desk',
        x: 5,
        y: 4,
        confirmed: true,
      },
    });
    assert.equal(overlapRes.status, 409);
    assert.equal((overlapRes.json.error as Record<string, unknown>).code, 'CANVAS_CELLS_OCCUPIED');
  });

  it('6. rejects placements that exceed canvas boundaries (100x100)', async () => {
    // 2x2 at (99, 10) -> x+2 = 101 > 100
    const res2x2 = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'globe',
        x: 99,
        y: 10,
        confirmed: true,
      },
    });
    assert.equal(res2x2.status, 400);
    assert.equal((res2x2.json.error as Record<string, unknown>).code, 'CANVAS_OUT_OF_BOUNDS');

    // 3x3 at (98, 98) -> x+3 = 101 > 100
    const res3x3 = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'study_desk',
        x: 98,
        y: 98,
        confirmed: true,
      },
    });
    assert.equal(res3x3.status, 400);
    assert.equal((res3x3.json.error as Record<string, unknown>).code, 'CANVAS_OUT_OF_BOUNDS');
  });

  it('7. rejects invalid component IDs', async () => {
    const res = await api('/api/canvas/place', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'nonexistent_item',
        x: 50,
        y: 50,
        confirmed: true,
      },
    });
    assert.equal(res.status, 400);
    assert.equal((res.json.error as Record<string, unknown>).code, 'VALIDATION_ERROR');
  });

  it('8. rejects unsupported color feature on components without color support', async () => {
    // globe does NOT support color
    const res = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'globe',
        x: 50,
        y: 50,
        color: 'green',
        confirmed: true,
      },
    });
    assert.equal(res.status, 400);
    assert.equal(
      (res.json.error as Record<string, unknown>).code,
      'CANVAS_FEATURE_NOT_SUPPORTED'
    );
  });

  it('9. rejects place and overwrite without explicit user confirmation', async () => {
    const placeNoConfirm = await api('/api/canvas/place', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'pencil_set',
        x: 50,
        y: 50,
      },
    });
    assert.equal(placeNoConfirm.status, 400);
    assert.equal((placeNoConfirm.json.error as Record<string, unknown>).code, 'CONFIRMATION_REQUIRED');

    const overwriteNoConfirm = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'microscope',
        x: 5,
        y: 5,
        confirmed: false,
      },
    });
    assert.equal(overwriteNoConfirm.status, 400);
    assert.equal((overwriteNoConfirm.json.error as Record<string, unknown>).code, 'VALIDATION_ERROR');
  });

  it('10. executes single-component overwrite and charges only the net token difference', async () => {
    // Place a 1x1 pencil_set (2 tokens) at (30,30) by userB (balance: 5 -> 3)
    const placeRes = await api('/api/canvas/place', {
      method: 'POST',
      token: userBToken,
      body: {
        component_id: 'pencil_set',
        x: 30,
        y: 30,
        color: 'green',
        confirmed: true,
      },
    });
    assert.equal(placeRes.status, 201);
    assert.equal(placeRes.json.new_balance, 3);

    // Overwrite (30,30) with 2x2 microscope (7 tokens) by userA (balance: 8)
    // Net cost: 7 - 2 = 5 tokens -> userA balance: 8 - 5 = 3
    const previewRes = await api('/api/canvas/overwrite/preview', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'microscope',
        x: 30,
        y: 30,
        color: 'green',
      },
    });
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.json.can_overwrite, true);
    assert.equal(previewRes.json.removed_total_cost, 2);
    assert.equal(previewRes.json.net_token_cost, 5);

    const overwriteRes = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: userAToken,
      body: {
        component_id: 'microscope',
        x: 30,
        y: 30,
        color: 'green',
        confirmed: true,
      },
    });
    assert.equal(overwriteRes.status, 200);
    assert.equal(overwriteRes.json.removed_total_cost, 2);
    assert.equal(overwriteRes.json.net_token_cost, 5);
    assert.equal(overwriteRes.json.new_balance, 3);
    assert.equal((overwriteRes.json.removed_items as unknown[]).length, 1);

    // Verify canvas_history preserved previous component
    const historyRes = await api('/api/canvas/history?page=1&limit=5');
    assert.equal(historyRes.status, 200);
    const latest = (historyRes.json.items as Array<Record<string, unknown>>)[0];
    assert.equal(latest.operation_type, 'overwrite');
    assert.equal(latest.previous_component_id, 'pencil_set');
    assert.equal(latest.new_component_id, 'microscope');
    assert.equal(latest.token_amount, 5);
  });

  it('11. rejects overwrite with equal token cost', async () => {
    // Cell (5,5) has pencil_set (2). Attempting overwrite with notebook (2) -> net = 0 -> rejected
    const res = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'notebook',
        x: 5,
        y: 5,
        color: 'navy',
        confirmed: true,
      },
    });
    assert.equal(res.status, 400);
    assert.equal((res.json.error as Record<string, unknown>).code, 'CANVAS_OVERWRITE_COST_TOO_LOW');
  });

  it('12. rejects overwrite with lower token cost', async () => {
    // Cell (30,30) has microscope (7). Attempting overwrite with pencil_set (2) -> net = -5 -> rejected
    const res = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'pencil_set',
        x: 30,
        y: 30,
        color: 'green',
        confirmed: true,
      },
    });
    assert.equal(res.status, 400);
    assert.equal((res.json.error as Record<string, unknown>).code, 'CANVAS_OVERWRITE_COST_TOO_LOW');
  });

  it('13. calculates multi-component overwrite net cost accurately (20 - 9 = 11)', async () => {
    // Setup exact spec example in region (60..62, 60..62):
    // - book_stack (2x2, 5 tokens) at (60,60)
    // - pencil_set (1x1, 2 tokens) at (62,60)
    // - notebook   (1x1, 2 tokens) at (60,62)
    // Total removed = 5 + 2 + 2 = 9 tokens
    // New component: bookshelf (3x3, 20 tokens) at (60,60) -> Net cost = 20 - 9 = 11 tokens!
    const p1 = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: { component_id: 'book_stack', x: 60, y: 60, color: 'green', confirmed: true },
    });
    assert.equal(p1.status, 201);

    const p2 = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: { component_id: 'pencil_set', x: 62, y: 60, color: 'navy', confirmed: true },
    });
    assert.equal(p2.status, 201);

    const p3 = await api('/api/canvas/place', {
      method: 'POST',
      token: richUserToken,
      body: { component_id: 'notebook', x: 60, y: 62, color: 'terracotta', confirmed: true },
    });
    assert.equal(p3.status, 201);

    const balBefore = (await api('/api/tokens/balance', { token: richUserToken })).json
      .balance as number;
    assert.equal(balBefore, 60 - 9); // 51

    const owRes = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: richUserToken,
      body: {
        component_id: 'bookshelf',
        x: 60,
        y: 60,
        color: 'green',
        confirmed: true,
      },
    });

    assert.equal(owRes.status, 200);
    assert.equal(owRes.json.removed_total_cost, 9);
    assert.equal(owRes.json.net_token_cost, 11);
    assert.equal(owRes.json.new_balance, balBefore - 11); // 40
    assert.equal((owRes.json.removed_items as unknown[]).length, 3);

    // Ensure none of the 3 old items remain on canvas
    const canvas = await api('/api/canvas');
    const items = canvas.json.items as Array<{ id: number; x: number; y: number; component_id: string }>;
    const inRegion = items.filter((i) => i.x >= 60 && i.x <= 62 && i.y >= 60 && i.y <= 62);
    assert.equal(inRegion.length, 1);
    assert.equal(inRegion[0].component_id, 'bookshelf');
  });

  it('14 & 15 & 16. rejects overwrite on insufficient balance and preserves old components & balances untouched', async () => {
    // userB has 3 tokens. Overwriting microscope (7) at (30,30) with study_desk (15) costs 15 - 7 = 8 > 3
    const beforeCanvas = await api('/api/canvas');
    const beforeItemsCount = (beforeCanvas.json.items as unknown[]).length;

    const failRes = await api('/api/canvas/overwrite', {
      method: 'POST',
      token: userBToken,
      body: {
        component_id: 'study_desk',
        x: 30,
        y: 30,
        confirmed: true,
      },
    });
    assert.equal(failRes.status, 402);
    assert.equal((failRes.json.error as Record<string, unknown>).code, 'TOKEN_INSUFFICIENT_BALANCE');

    // Old microscope at (30,30) must still be intact
    const afterCanvas = await api('/api/canvas');
    const afterItems = afterCanvas.json.items as Array<{
      x: number;
      y: number;
      component_id: string;
    }>;
    assert.equal(afterItems.length, beforeItemsCount);
    assert.ok(afterItems.some((i) => i.x === 30 && i.y === 30 && i.component_id === 'microscope'));

    // Balance and ledger sum must be unchanged
    const bal = await api('/api/tokens/balance', { token: userBToken });
    assert.equal(bal.json.balance, 3);
    assert.equal(bal.json.ledger_sum, 3);
  });

  it('17. records accurate immutable ledger entries with pagination and balance consistency', async () => {
    const ledgerRes = await api('/api/tokens/ledger?page=1&limit=10', { token: userAToken });
    assert.equal(ledgerRes.status, 200);

    const items = ledgerRes.json.items as Array<{
      amount: number;
      transaction_type: string;
      reference_id: string | null;
    }>;

    // userA had: signup_bonus (+10), placement (-2), overwrite (-5) => sum = 3
    assert.equal(items.length, 3);
    assert.equal(items[0].transaction_type, 'overwrite');
    assert.equal(items[0].amount, -5);
    assert.equal(items[1].transaction_type, 'placement');
    assert.equal(items[1].amount, -2);
    assert.equal(items[2].transaction_type, 'signup_bonus');
    assert.equal(items[2].amount, 10);

    const balRes = await api('/api/tokens/balance', { token: userAToken });
    assert.equal(balRes.json.balance, 3);
    assert.equal(balRes.json.ledger_sum, 3);
  });

  it('18. handles concurrent placements and overwrites on the same cell safely (only one wins)', async () => {
    // Two users race to place on empty cell (80,80)
    const [r1, r2] = await Promise.all([
      api('/api/canvas/place', {
        method: 'POST',
        token: userAToken,
        body: { component_id: 'pencil_set', x: 80, y: 80, color: 'green', confirmed: true },
      }),
      api('/api/canvas/place', {
        method: 'POST',
        token: userBToken,
        body: { component_id: 'notebook', x: 80, y: 80, color: 'navy', confirmed: true },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // Verify exactly 1 item occupies cell (80,80)
    const cellRows = db
      .prepare('SELECT canvas_item_id FROM canvas_cells WHERE x = 80 AND y = 80')
      .all();
    assert.equal(cellRows.length, 1);

    // Now two users race to overwrite (80,80) with same-cost 2x2 book_stack (5 tokens)
    const racer1 = await registerUser('racer_1', 'racer1@example.com');
    const racer2 = await registerUser('racer_2', 'racer2@example.com');

    const [ow1, ow2] = await Promise.all([
      api('/api/canvas/overwrite', {
        method: 'POST',
        token: racer1.token,
        body: { component_id: 'book_stack', x: 80, y: 80, color: 'green', confirmed: true },
      }),
      api('/api/canvas/overwrite', {
        method: 'POST',
        token: racer2.token,
        body: { component_id: 'book_stack', x: 80, y: 80, color: 'navy', confirmed: true },
      }),
    ]);

    // First wins (5 - 2 = 3 net), second sees book_stack (5) so 5 - 5 = 0 -> 400 COST_TOO_LOW
    const owStatuses = [ow1.status, ow2.status].sort();
    assert.deepEqual(owStatuses, [200, 400]);

    // Verify winner paid 3 (balance 7) and loser paid 0 (balance 10)
    const b1 = (await api('/api/tokens/balance', { token: racer1.token })).json.balance as number;
    const b2 = (await api('/api/tokens/balance', { token: racer2.token })).json.balance as number;
    assert.deepEqual([b1, b2].sort((a, b) => a - b), [7, 10]);
  });

  it('19. blocks unauthorized access to protected canvas and token endpoints', async () => {
    const placeRes = await api('/api/canvas/place', {
      method: 'POST',
      body: { component_id: 'pencil_set', x: 90, y: 90, confirmed: true },
    });
    assert.equal(placeRes.status, 401);

    const owRes = await api('/api/canvas/overwrite', {
      method: 'POST',
      body: { component_id: 'microscope', x: 5, y: 5, confirmed: true },
    });
    assert.equal(owRes.status, 401);

    const balRes = await api('/api/tokens/balance');
    assert.equal(balRes.status, 401);

    const ledgerRes = await api('/api/tokens/ledger');
    assert.equal(ledgerRes.status, 401);
  });

  it('20. computes public canvas statistics accurately', async () => {
    const statsRes = await api('/api/stats');
    assert.equal(statsRes.status, 200);

    const stats = statsRes.json;
    assert.equal(stats.canvas_columns, 100);
    assert.equal(stats.canvas_rows, 100);
    assert.equal(stats.total_cells, 10000);

    // Active components on canvas at this point:
    // 1. (5,5)   pencil_set 1x1 (1 cell,  2 tokens)
    // 2. (6,5)   book_stack 2x2 (4 cells, 5 tokens)
    // 3. (30,30) microscope 2x2 (4 cells, 7 tokens)
    // 4. (60,60) bookshelf  3x3 (9 cells, 20 tokens)
    // 5. (80,80) book_stack 2x2 (4 cells, 5 tokens)
    // Total active components = 5
    // Total occupied cells = 1 + 4 + 4 + 9 + 4 = 22
    // Total active canvas value = 2 + 5 + 7 + 20 + 5 = 39
    // Total tokens used across all placements & overwrites:
    //   2 + 5 + 2 + 5(ow) + 5 + 2 + 2 + 11(ow) + 2 + 3(ow) = 39
    assert.equal(stats.total_placed_components, 5);
    assert.equal(stats.occupied_cells, 22);
    assert.equal(stats.occupancy_rate, 0.0022);
    assert.equal(stats.occupancy_percentage, 0.22);
    assert.equal(stats.total_active_canvas_value, 39);
    assert.equal(stats.total_tokens_used, 39);
    assert.equal(typeof stats.total_donors, 'number');
    assert.ok((stats.total_donors as number) >= 3);
  });
});
