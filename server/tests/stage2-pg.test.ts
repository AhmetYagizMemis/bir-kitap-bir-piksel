import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  createPgPool,
  resolvePgSslConfig,
  validateDatabaseUrl,
  verifyPgConnection,
  withPgTransaction,
} from '../src/database/pg.ts';
import { PgRepository } from '../src/database/repositories/pg.repository.ts';
import { computeOccupiedCells } from '../src/services/canvas.service.ts';
import { hashPassword, verifyPassword } from '../src/utils/password.ts';

describe('Migration Stage 2 — PostgreSQL Connection & Transaction Unit Tests', () => {
  it('validates DATABASE_URL and never leaks credentials in errors', () => {
    assert.throws(() => validateDatabaseUrl(''), /DATABASE_URL environment variable is not set/);
    assert.throws(() => validateDatabaseUrl('not-a-url'), /not a valid PostgreSQL connection URI/);

    let caughtMessage = '';
    try {
      validateDatabaseUrl('mysql://user:super_secret_pw_999@host:3306/db');
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : String(err);
    }
    assert.match(caughtMessage, /postgres:\/\/ or postgresql:\/\//);
    assert.equal(caughtMessage.includes('super_secret_pw_999'), false);

    const valid = validateDatabaseUrl(
      'postgresql://postgres.ref:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'
    );
    assert.ok(valid.startsWith('postgresql://'));
  });

  it('resolves SSL config properly for Supabase pooler vs localhost', () => {
    const supabaseSsl = resolvePgSslConfig(
      'postgresql://postgres.ref:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres'
    );
    assert.deepEqual(supabaseSsl, { rejectUnauthorized: false });

    const localSsl = resolvePgSslConfig('postgresql://postgres:pw@127.0.0.1:5432/testdb');
    assert.equal(localSsl, false);

    const explicitDisable = resolvePgSslConfig(
      'postgresql://postgres.ref:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=disable'
    );
    assert.equal(explicitDisable, false);
  });

  it('executes BEGIN/COMMIT on success and BEGIN/ROLLBACK on failure in withPgTransaction', async () => {
    const executedSql: string[] = [];
    let released = false;

    const fakeClient = {
      query: async (sql: string) => {
        executedSql.push(sql);
        return { rows: [] };
      },
      release: () => {
        released = true;
      },
    } as unknown as PoolClient;

    const fakePool = {
      connect: async () => fakeClient,
    } as unknown as Pool;

    const okVal = await withPgTransaction(fakePool, async (client) => {
      await client.query('SELECT 1');
      return 42;
    });
    assert.equal(okVal, 42);
    assert.deepEqual(executedSql, ['BEGIN', 'SELECT 1', 'COMMIT']);
    assert.equal(released, true);

    executedSql.length = 0;
    released = false;

    await assert.rejects(
      () =>
        withPgTransaction(fakePool, async (client) => {
          await client.query('INSERT INTO test VALUES ($1)');
          throw new Error('Simulated TX failure');
        }),
      /Simulated TX failure/
    );
    assert.deepEqual(executedSql, ['BEGIN', 'INSERT INTO test VALUES ($1)', 'ROLLBACK']);
    assert.equal(released, true);
  });

  it('uses FOR UPDATE row lock and rejects negative token balance in applyTokenMutationInTx', async () => {
    const queries: string[] = [];
    const fakeClient = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FOR UPDATE')) {
          return { rows: [{ token_balance: 3 }] };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    const repo = new PgRepository({} as Pool);

    await assert.rejects(
      () =>
        repo.applyTokenMutationInTx(fakeClient, {
          userId: 1,
          amount: -7,
          transactionType: 'placement',
          referenceId: 'canvas_item:1',
          description: 'Test',
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: string }).code === 'TOKEN_INSUFFICIENT_BALANCE'
    );

    assert.ok(queries[0].includes('FOR UPDATE'));
    assert.equal(queries.length, 1, 'Must not insert ledger or update users when balance is insufficient');
  });

  it('acquires pg_advisory_xact_lock on placeCanvasItem and rolls back if token deduction fails', async () => {
    const queries: string[] = [];
    const fakeClient = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM public.canvas_cells')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO public.canvas_items')) {
          return { rows: [{ id: 101 }] };
        }
        if (sql.includes('FOR UPDATE')) {
          return { rows: [{ token_balance: 1 }] }; // insufficient for 7-token item
        }
        return { rows: [] };
      },
      release: () => {},
    } as unknown as PoolClient;

    const fakePool = { connect: async () => fakeClient } as unknown as Pool;
    const repo = new PgRepository(fakePool);

    await assert.rejects(
      () =>
        repo.placeCanvasItem({
          userId: 1,
          componentId: 'microscope',
          componentName: 'Mikroskop / Fen Seti',
          x: 0,
          y: 0,
          width: 2,
          height: 2,
          tokenCost: 7,
          color: 'green',
          badge: null,
          cells: computeOccupiedCells(0, 0, 2, 2),
        }),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: string }).code === 'TOKEN_INSUFFICIENT_BALANCE'
    );

    assert.equal(queries[0], 'BEGIN');
    assert.ok(queries[1].includes('pg_advisory_xact_lock'));
    assert.equal(queries[queries.length - 1], 'ROLLBACK');
  });
});

const TEST_PG_URL = process.env.TEST_DATABASE_URL?.trim();

describe(
  'Migration Stage 2 — Live PostgreSQL Integration Suite (requires TEST_DATABASE_URL, never touches prod)',
  { skip: !TEST_PG_URL ? 'TEST_DATABASE_URL is not configured (production Supabase untouched)' : false },
  () => {
    let pool: Pool;
    let repo: PgRepository;
    let userAId: number;
    let userBId: number;
    const runTag = crypto.randomBytes(4).toString('hex');

    before(async () => {
      pool = createPgPool({ connectionString: TEST_PG_URL!, max: 4 });
      repo = new PgRepository(pool);
    });

    after(async () => {
      await pool.end();
    });

    it('1. establishes PostgreSQL connection via verifyPgConnection', async () => {
      await verifyPgConnection(pool);
    });

    it('2, 3, 4, 5. creates users with single signup_bonus, verifies scrypt login, and checks balance=ledger_sum', async () => {
      const pwHash = await hashPassword('StrongPassword123!');
      const userA = await repo.createUserWithSignupBonus({
        username: `pg_user_a_${runTag}`,
        email: `pg_a_${runTag}@example.com`,
        passwordHash: pwHash,
        bonusTokens: 10,
        bonusDescription: 'İlk kayıt hediye tokenı (10 Token)',
      });
      userAId = userA.id;
      assert.equal(userA.token_balance, 10);

      const fetched = await repo.findUserByEmail(`pg_a_${runTag}@example.com`);
      assert.ok(fetched);
      assert.equal(await verifyPassword('StrongPassword123!', fetched.password_hash), true);

      const bal = await repo.getUserBalanceAndLedgerSum(userAId);
      assert.equal(bal.balance, 10);
      assert.equal(bal.ledger_sum, 10);

      // Duplicate signup_bonus must fail at DB unique partial index
      await assert.rejects(() =>
        pool.query(
          "INSERT INTO public.token_ledger (user_id, amount, transaction_type, description) VALUES ($1, 10, 'signup_bonus', 'dup')",
          [userAId]
        )
      );

      const userB = await repo.createUserWithSignupBonus({
        username: `pg_user_b_${runTag}`,
        email: `pg_b_${runTag}@example.com`,
        passwordHash: pwHash,
        bonusTokens: 10,
        bonusDescription: 'İlk kayıt hediye tokenı (10 Token)',
      });
      userBId = userB.id;
    });

    it('6. enforces immutable token_ledger (UPDATE and DELETE blocked by triggers)', async () => {
      await assert.rejects(
        () => pool.query('UPDATE public.token_ledger SET amount = 999 WHERE user_id = $1', [userAId]),
        /immutable/i
      );
      await assert.rejects(
        () => pool.query('DELETE FROM public.token_ledger WHERE user_id = $1', [userAId]),
        /cannot be deleted/i
      );
    });

    it('7. reads the 24 frozen components catalog', async () => {
      const comps = await repo.listComponents();
      assert.equal(comps.length, 24);
    });

    it('8, 9, 12. executes canvas place, transactional overwrite, and records canvas_history', async () => {
      const placed = await repo.placeCanvasItem({
        userId: userAId,
        componentId: 'pencil_set',
        componentName: 'Kalem & Silgi Seti',
        x: 1,
        y: 1,
        width: 1,
        height: 1,
        tokenCost: 2,
        color: 'green',
        badge: null,
        cells: computeOccupiedCells(1, 1, 1, 1),
      });
      assert.equal(placed.newBalance, 8);

      const overwritten = await repo.overwriteCanvasItems({
        userId: userAId,
        componentId: 'microscope',
        componentName: 'Mikroskop / Fen Seti',
        x: 1,
        y: 1,
        width: 2,
        height: 2,
        tokenCost: 7,
        color: 'green',
        badge: null,
        cells: computeOccupiedCells(1, 1, 2, 2),
      });
      assert.equal(overwritten.netTokenCost, 5);
      assert.equal(overwritten.newBalance, 3);

      const history = await repo.getCanvasHistoryPaginated(1, 10);
      assert.ok(history.items.some((h) => h.operation_type === 'overwrite' && h.previous_component_id === 'pencil_set'));
    });

    it('10. prevents negative token balance under concurrent deductions', async () => {
      // userB has 10 tokens; two concurrent 7-token placements -> strictly 1 succeeds, 1 fails with 402
      const results = await Promise.allSettled([
        repo.placeCanvasItem({
          userId: userBId,
          componentId: 'globe',
          componentName: 'Dünya Küresi',
          x: 10,
          y: 10,
          width: 2,
          height: 2,
          tokenCost: 7,
          color: null,
          badge: null,
          cells: computeOccupiedCells(10, 10, 2, 2),
        }),
        repo.placeCanvasItem({
          userId: userBId,
          componentId: 'globe',
          componentName: 'Dünya Küresi',
          x: 20,
          y: 20,
          width: 2,
          height: 2,
          tokenCost: 7,
          color: null,
          badge: null,
          cells: computeOccupiedCells(20, 20, 2, 2),
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);

      const bal = await repo.getUserBalanceAndLedgerSum(userBId);
      assert.equal(bal.balance, 3);
      assert.equal(bal.ledger_sum, 3);
    });

    it('10b. serializes concurrent canvas placements on the exact same cell (only one wins)', async () => {
      const results = await Promise.allSettled([
        repo.placeCanvasItem({
          userId: userAId,
          componentId: 'pencil_set',
          componentName: 'Kalem & Silgi Seti',
          x: 40,
          y: 40,
          width: 1,
          height: 1,
          tokenCost: 2,
          color: 'green',
          badge: null,
          cells: computeOccupiedCells(40, 40, 1, 1),
        }),
        repo.placeCanvasItem({
          userId: userBId,
          componentId: 'notebook',
          componentName: 'Kareli/Çizgili Defter',
          x: 40,
          y: 40,
          width: 1,
          height: 1,
          tokenCost: 2,
          color: 'navy',
          badge: null,
          cells: computeOccupiedCells(40, 40, 1, 1),
        }),
      ]);

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    });

    it('11. creates pending payment order and credits tokens atomically with concurrent webhook idempotency', async () => {
      const orderRef = `BKBP-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const order = await repo.createPendingOrder({
        userId: userAId,
        orderRef,
        packageSize: 25,
      });
      assert.equal(order.status, 'pending');

      const webhookInput = {
        orderRef,
        shopierOrderId: `PG-SHP-${runTag}`,
        buyerEmail: `pg_a_${runTag}@example.com`,
        paidPrice: 250.0,
        currency: 0,
        isPaymentSuccess: true,
        isTest: true,
        expectedCurrency: '0',
        resolvePackage: () => ({ tokens: 25 as const, expectedPrice: 250 }),
      };

      const [r1, r2] = await Promise.allSettled([
        repo.processShopierWebhookAtomic(webhookInput),
        repo.processShopierWebhookAtomic(webhookInput),
      ]);

      // Both resolve cleanly (one processed +25, one idempotent_duplicate +0) OR unique violation prevented double credit
      const credited = [r1, r2].reduce(
        (sum, r) => sum + (r.status === 'fulfilled' ? r.value.tokens_credited : 0),
        0
      );
      assert.equal(credited, 25);
    });
  }
);
