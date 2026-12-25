import type { Pool, PoolClient } from 'pg';
import {
  acquireCanvasWriteLockInTx,
  withPgTransaction,
} from '../pg.ts';
import type {
  AllowedBadgeId,
  AllowedColorId,
  ApprovedComponentId,
} from '../../schemas/component.schema.ts';
import type { PackageSize } from '../../schemas/payment.schema.ts';
import type { LedgerTransactionType, TokenLedgerEntry } from '../../services/token.service.ts';
import type { PaymentOrderRecord } from '../../services/payment.service.ts';
import { AppError } from '../../utils/errors.ts';
import { MESSAGES } from '../../utils/messages.ts';
import {
  normalizeShopierCurrency,
  pricesMatchInMinorUnits,
} from '../../utils/shopier.ts';
import type {
  AppRepository,
  RepoAuditLogParams,
  RepoWebhookAtomicInput,
  RepoWebhookAtomicResult,
} from './repository.interface.ts';

export interface PgUserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  token_balance: number;
  created_at: string;
}

export interface PgPublicUser {
  id: number;
  username: string;
  email: string;
  token_balance: number;
  created_at: string;
}

export interface PgComponentRow {
  id: ApprovedComponentId;
  name: string;
  width: 1 | 2 | 3;
  height: 1 | 2 | 3;
  token_cost: number;
  supported_features: string[];
}

export interface PgCanvasItemRow {
  id: number;
  component_id: ApprovedComponentId;
  user_id: number;
  username: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: AllowedColorId | null;
  badge: AllowedBadgeId | null;
  token_cost: number;
  component_name: string;
  created_at: string;
  updated_at: string;
}

export interface PgCanvasHistoryRow {
  id: number;
  canvas_item_id: number | null;
  previous_component_id: string | null;
  previous_component_name: string | null;
  new_component_id: string;
  new_component_name: string;
  user_id: number;
  username: string;
  operation_type: 'place' | 'overwrite';
  token_amount: number;
  created_at: string;
}

export interface PgCellCoord {
  x: number;
  y: number;
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : String(val);
}

function mapPaymentRow(row: Record<string, unknown>): PaymentOrderRecord {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    order_ref: String(row.order_ref),
    shopier_order_id: row.shopier_order_id === null ? null : String(row.shopier_order_id),
    package_size: Number(row.package_size) as PackageSize,
    amount: Number(row.amount),
    status: String(row.status) as PaymentOrderRecord['status'],
    processed_at: row.processed_at === null ? null : toIsoString(row.processed_at as Date | string),
    created_at: toIsoString(row.created_at as Date | string),
  };
}

function mapLedgerRow(row: Record<string, unknown>): TokenLedgerEntry {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    amount: Number(row.amount),
    transaction_type: String(row.transaction_type) as LedgerTransactionType,
    reference_id: row.reference_id === null ? null : String(row.reference_id),
    description: String(row.description),
    created_at: toIsoString(row.created_at as Date | string),
  };
}

/**
 * Centralized, strictly parameterized PostgreSQL query repository.
 * Uses $1..$n unnamed queries only (Supavisor Transaction Mode compatible)
 * and enforces row-level (FOR UPDATE) & transaction-scoped advisory locking.
 */
export class PgRepository implements AppRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  // ---------------------------------------------------------------------------
  // USERS & SIGNUP BONUS
  // ---------------------------------------------------------------------------

  public async findUserByEmail(email: string): Promise<PgUserRow | null> {
    const res = await this.pool.query(
      `SELECT id, username, email, password_hash, token_balance, created_at
       FROM public.users
       WHERE email = $1`,
      [email]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      username: String(row.username),
      email: String(row.email),
      password_hash: String(row.password_hash),
      token_balance: Number(row.token_balance),
      created_at: toIsoString(row.created_at),
    };
  }

  public async findUserByUsername(username: string): Promise<{ id: number } | null> {
    const res = await this.pool.query(
      'SELECT id FROM public.users WHERE username = $1',
      [username]
    );
    return res.rows[0] ? { id: Number(res.rows[0].id) } : null;
  }

  public async findUserById(userId: number): Promise<PgPublicUser | null> {
    const res = await this.pool.query(
      `SELECT id, username, email, token_balance, created_at
       FROM public.users
       WHERE id = $1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      username: String(row.username),
      email: String(row.email),
      token_balance: Number(row.token_balance),
      created_at: toIsoString(row.created_at),
    };
  }

  public async createUserWithSignupBonus(params: {
    username: string;
    email: string;
    passwordHash: string;
    bonusTokens: number;
    bonusDescription: string;
  }): Promise<PgPublicUser> {
    return withPgTransaction(this.pool, async (client) => {
      const insertUser = await client.query<{ id: number }>(
        `INSERT INTO public.users (username, email, password_hash, token_balance)
         VALUES ($1, $2, $3, 0)
         RETURNING id`,
        [params.username, params.email, params.passwordHash]
      );
      const userId = Number(insertUser.rows[0].id);

      await client.query(
        `INSERT INTO public.token_ledger (user_id, amount, transaction_type, reference_id, description)
         VALUES ($1, $2, 'signup_bonus', $3, $4)`,
        [userId, params.bonusTokens, `signup:${userId}`, params.bonusDescription]
      );

      const updated = await client.query(
        `UPDATE public.users
         SET token_balance = token_balance + $1
         WHERE id = $2
         RETURNING id, username, email, token_balance, created_at`,
        [params.bonusTokens, userId]
      );

      const row = updated.rows[0];
      return {
        id: Number(row.id),
        username: String(row.username),
        email: String(row.email),
        token_balance: Number(row.token_balance),
        created_at: toIsoString(row.created_at),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // COMPONENTS CATALOG (FROZEN)
  // ---------------------------------------------------------------------------

  public async listComponents(): Promise<PgComponentRow[]> {
    const res = await this.pool.query(
      `SELECT id, name, width, height, token_cost, supported_features
       FROM public.components
       ORDER BY width ASC, token_cost ASC, id ASC`
    );
    return res.rows.map((r) => ({
      id: String(r.id) as ApprovedComponentId,
      name: String(r.name),
      width: Number(r.width) as 1 | 2 | 3,
      height: Number(r.height) as 1 | 2 | 3,
      token_cost: Number(r.token_cost),
      supported_features: Array.isArray(r.supported_features)
        ? (r.supported_features as string[])
        : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // TOKENS & APPEND-ONLY LEDGER
  // ---------------------------------------------------------------------------

  public async getUserBalanceAndLedgerSum(
    userId: number
  ): Promise<{ balance: number; ledger_sum: number }> {
    const userRes = await this.pool.query(
      'SELECT token_balance FROM public.users WHERE id = $1',
      [userId]
    );
    if (!userRes.rows[0]) {
      throw new AppError(404, 'USER_NOT_FOUND', MESSAGES.NOT_FOUND);
    }

    const ledgerRes = await this.pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM public.token_ledger WHERE user_id = $1',
      [userId]
    );

    return {
      balance: Number(userRes.rows[0].token_balance),
      ledger_sum: Number(ledgerRes.rows[0].total),
    };
  }

  public async getUserLedgerPaginated(
    userId: number,
    page: number,
    limit: number
  ): Promise<{ items: TokenLedgerEntry[]; total: number }> {
    const offset = (page - 1) * limit;

    const [countRes, itemsRes] = await Promise.all([
      this.pool.query(
        'SELECT COUNT(*) AS total FROM public.token_ledger WHERE user_id = $1',
        [userId]
      ),
      this.pool.query(
        `SELECT id, user_id, amount, transaction_type, reference_id, description, created_at
         FROM public.token_ledger
         WHERE user_id = $1
         ORDER BY id DESC
         LIMIT $2 OFFSET $3`,
        [userId, limit, offset]
      ),
    ]);

    return {
      total: Number(countRes.rows[0].total),
      items: itemsRes.rows.map((r) => mapLedgerRow(r)),
    };
  }

  /**
   * Must be called inside an active PostgreSQL transaction.
   * Acquires row-level FOR UPDATE lock on public.users so concurrent deductions
   * can never drive token_balance below zero.
   */
  public async applyTokenMutationInTx(
    client: PoolClient,
    params: {
      userId: number;
      amount: number;
      transactionType: LedgerTransactionType;
      referenceId: string | null;
      description: string;
    }
  ): Promise<number> {
    if (!Number.isInteger(params.amount) || params.amount === 0) {
      throw new AppError(500, 'INVALID_TOKEN_AMOUNT', MESSAGES.INTERNAL_ERROR);
    }

    const userRes = await client.query(
      'SELECT token_balance FROM public.users WHERE id = $1 FOR UPDATE',
      [params.userId]
    );
    if (!userRes.rows[0]) {
      throw new AppError(404, 'USER_NOT_FOUND', MESSAGES.NOT_FOUND);
    }

    const currentBalance = Number(userRes.rows[0].token_balance);
    const nextBalance = currentBalance + params.amount;
    if (nextBalance < 0) {
      throw new AppError(
        402,
        'TOKEN_INSUFFICIENT_BALANCE',
        MESSAGES.TOKEN_INSUFFICIENT_BALANCE
      );
    }

    await client.query(
      `INSERT INTO public.token_ledger (user_id, amount, transaction_type, reference_id, description)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        params.userId,
        params.amount,
        params.transactionType,
        params.referenceId,
        params.description,
      ]
    );

    await client.query(
      'UPDATE public.users SET token_balance = $1 WHERE id = $2',
      [nextBalance, params.userId]
    );

    return nextBalance;
  }

  public async applyTokenMutation(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): Promise<number> {
    return withPgTransaction(this.pool, (client) =>
      this.applyTokenMutationInTx(client, params)
    );
  }

  // ---------------------------------------------------------------------------
  // CANVAS, CELLS, OVERWRITE & HISTORY
  // ---------------------------------------------------------------------------

  public async getCanvasItemById(itemId: number): Promise<PgCanvasItemRow | null> {
    const res = await this.pool.query(
      `SELECT ci.id, ci.component_id, c.name AS component_name, c.token_cost,
              ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
              ci.color, ci.badge, ci.created_at, ci.updated_at
       FROM public.canvas_items ci
       JOIN public.users u ON u.id = ci.user_id
       JOIN public.components c ON c.id = ci.component_id
       WHERE ci.id = $1`,
      [itemId]
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: Number(r.id),
      component_id: String(r.component_id) as ApprovedComponentId,
      component_name: String(r.component_name),
      token_cost: Number(r.token_cost),
      user_id: Number(r.user_id),
      username: String(r.username),
      x: Number(r.x),
      y: Number(r.y),
      width: Number(r.width),
      height: Number(r.height),
      color: r.color === null ? null : (String(r.color) as AllowedColorId),
      badge: r.badge === null ? null : (String(r.badge) as AllowedBadgeId),
      created_at: toIsoString(r.created_at),
      updated_at: toIsoString(r.updated_at),
    };
  }

  public async findOverlappingItems(cells: PgCellCoord[]): Promise<PgCanvasItemRow[]> {
    const client = await this.pool.connect();
    try {
      return await this.findOverlappingItemsInTx(client, cells);
    } finally {
      client.release();
    }
  }

  public async getCanvasItems(): Promise<PgCanvasItemRow[]> {
    const res = await this.pool.query(
      `SELECT ci.id, ci.component_id, c.name AS component_name, c.token_cost,
              ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
              ci.color, ci.badge, ci.created_at, ci.updated_at
       FROM public.canvas_items ci
       JOIN public.users u ON u.id = ci.user_id
       JOIN public.components c ON c.id = ci.component_id
       ORDER BY ci.id ASC`
    );

    return res.rows.map((r) => ({
      id: Number(r.id),
      component_id: String(r.component_id) as ApprovedComponentId,
      component_name: String(r.component_name),
      token_cost: Number(r.token_cost),
      user_id: Number(r.user_id),
      username: String(r.username),
      x: Number(r.x),
      y: Number(r.y),
      width: Number(r.width),
      height: Number(r.height),
      color: r.color === null ? null : (String(r.color) as AllowedColorId),
      badge: r.badge === null ? null : (String(r.badge) as AllowedBadgeId),
      created_at: toIsoString(r.created_at),
      updated_at: toIsoString(r.updated_at),
    }));
  }

  public async findOverlappingItemsInTx(
    client: PoolClient,
    cells: PgCellCoord[]
  ): Promise<PgCanvasItemRow[]> {
    if (cells.length === 0) return [];

    const xs = cells.map((c) => c.x);
    const ys = cells.map((c) => c.y);

    const res = await client.query(
      `SELECT DISTINCT ci.id, ci.component_id, c.name AS component_name, c.token_cost,
              ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
              ci.color, ci.badge, ci.created_at, ci.updated_at
       FROM public.canvas_cells cc
       JOIN UNNEST($1::int[], $2::int[]) AS target(x, y)
         ON cc.x = target.x AND cc.y = target.y
       JOIN public.canvas_items ci ON ci.id = cc.canvas_item_id
       JOIN public.users u ON u.id = ci.user_id
       JOIN public.components c ON c.id = ci.component_id
       ORDER BY ci.id ASC`,
      [xs, ys]
    );

    return res.rows.map((r) => ({
      id: Number(r.id),
      component_id: String(r.component_id) as ApprovedComponentId,
      component_name: String(r.component_name),
      token_cost: Number(r.token_cost),
      user_id: Number(r.user_id),
      username: String(r.username),
      x: Number(r.x),
      y: Number(r.y),
      width: Number(r.width),
      height: Number(r.height),
      color: r.color === null ? null : (String(r.color) as AllowedColorId),
      badge: r.badge === null ? null : (String(r.badge) as AllowedBadgeId),
      created_at: toIsoString(r.created_at),
      updated_at: toIsoString(r.updated_at),
    }));
  }

  public async placeCanvasItem(params: {
    userId: number;
    componentId: ApprovedComponentId;
    componentName: string;
    x: number;
    y: number;
    width: number;
    height: number;
    tokenCost: number;
    color: AllowedColorId | null;
    badge: AllowedBadgeId | null;
    cells: PgCellCoord[];
  }): Promise<{ itemId: number; newBalance: number }> {
    return withPgTransaction(this.pool, async (client) => {
      await acquireCanvasWriteLockInTx(client);

      const overlapping = await this.findOverlappingItemsInTx(client, params.cells);
      if (overlapping.length > 0) {
        throw new AppError(409, 'CANVAS_CELLS_OCCUPIED', MESSAGES.CANVAS_CELLS_OCCUPIED);
      }

      const insertRes = await client.query<{ id: number }>(
        `INSERT INTO public.canvas_items (component_id, user_id, x, y, width, height, color, badge)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          params.componentId,
          params.userId,
          params.x,
          params.y,
          params.width,
          params.height,
          params.color,
          params.badge,
        ]
      );
      const newItemId = Number(insertRes.rows[0].id);

      const xs = params.cells.map((c) => c.x);
      const ys = params.cells.map((c) => c.y);
      await client.query(
        `INSERT INTO public.canvas_cells (x, y, canvas_item_id)
         SELECT t.x, t.y, $3
         FROM UNNEST($1::int[], $2::int[]) AS t(x, y)`,
        [xs, ys, newItemId]
      );

      const newBalance = await this.applyTokenMutationInTx(client, {
        userId: params.userId,
        amount: -params.tokenCost,
        transactionType: 'placement',
        referenceId: `canvas_item:${newItemId}`,
        description: `Tuval yerleştirme: ${params.componentName} (${params.x}, ${params.y})`,
      });

      await client.query(
        `INSERT INTO public.canvas_history
           (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
         VALUES ($1, NULL, $2, $3, 'place', $4)`,
        [newItemId, params.componentId, params.userId, params.tokenCost]
      );

      return { itemId: newItemId, newBalance };
    });
  }

  public async overwriteCanvasItems(params: {
    userId: number;
    componentId: ApprovedComponentId;
    componentName: string;
    x: number;
    y: number;
    width: number;
    height: number;
    tokenCost: number;
    color: AllowedColorId | null;
    badge: AllowedBadgeId | null;
    cells: PgCellCoord[];
  }): Promise<{
    itemId: number;
    removedItems: PgCanvasItemRow[];
    removedTotalCost: number;
    netTokenCost: number;
    newBalance: number;
  }> {
    return withPgTransaction(this.pool, async (client) => {
      await acquireCanvasWriteLockInTx(client);

      const overlapping = await this.findOverlappingItemsInTx(client, params.cells);
      if (overlapping.length === 0) {
        throw new AppError(
          400,
          'CANVAS_NO_OVERLAP_TO_OVERWRITE',
          MESSAGES.CANVAS_NO_OVERLAP_TO_OVERWRITE
        );
      }

      const removedTotalCost = overlapping.reduce((sum, item) => sum + item.token_cost, 0);
      const netTokenCost = params.tokenCost - removedTotalCost;
      if (netTokenCost <= 0) {
        throw new AppError(
          400,
          'CANVAS_OVERWRITE_COST_TOO_LOW',
          MESSAGES.CANVAS_OVERWRITE_COST_TOO_LOW
        );
      }

      const idsToDelete = overlapping.map((o) => o.id);
      await client.query(
        'DELETE FROM public.canvas_items WHERE id = ANY($1::int[])',
        [idsToDelete]
      );

      const insertRes = await client.query<{ id: number }>(
        `INSERT INTO public.canvas_items (component_id, user_id, x, y, width, height, color, badge)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          params.componentId,
          params.userId,
          params.x,
          params.y,
          params.width,
          params.height,
          params.color,
          params.badge,
        ]
      );
      const newItemId = Number(insertRes.rows[0].id);

      const xs = params.cells.map((c) => c.x);
      const ys = params.cells.map((c) => c.y);
      await client.query(
        `INSERT INTO public.canvas_cells (x, y, canvas_item_id)
         SELECT t.x, t.y, $3
         FROM UNNEST($1::int[], $2::int[]) AS t(x, y)`,
        [xs, ys, newItemId]
      );

      const removedNames = overlapping.map((o) => o.component_name).join(', ');
      const newBalance = await this.applyTokenMutationInTx(client, {
        userId: params.userId,
        amount: -netTokenCost,
        transactionType: 'overwrite',
        referenceId: `canvas_item:${newItemId}`,
        description: `Üzerine yazma: ${params.componentName} (${params.x}, ${params.y}) — Kaldırılan: ${removedNames}`,
      });

      for (const oldItem of overlapping) {
        await client.query(
          `INSERT INTO public.canvas_history
             (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
           VALUES ($1, $2, $3, $4, 'overwrite', $5)`,
          [newItemId, oldItem.component_id, params.componentId, params.userId, netTokenCost]
        );
      }

      return {
        itemId: newItemId,
        removedItems: overlapping,
        removedTotalCost,
        netTokenCost,
        newBalance,
      };
    });
  }

  public async getCanvasHistoryPaginated(
    page: number,
    limit: number
  ): Promise<{ items: PgCanvasHistoryRow[]; total: number }> {
    const offset = (page - 1) * limit;

    const [countRes, rowsRes] = await Promise.all([
      this.pool.query('SELECT COUNT(*) AS total FROM public.canvas_history'),
      this.pool.query(
        `SELECT ch.id, ch.canvas_item_id, ch.previous_component_id,
                pc.name AS previous_component_name,
                ch.new_component_id, nc.name AS new_component_name,
                ch.user_id, u.username, ch.operation_type, ch.token_amount, ch.created_at
         FROM public.canvas_history ch
         JOIN public.users u ON u.id = ch.user_id
         JOIN public.components nc ON nc.id = ch.new_component_id
         LEFT JOIN public.components pc ON pc.id = ch.previous_component_id
         ORDER BY ch.id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset]
      ),
    ]);

    return {
      total: Number(countRes.rows[0].total),
      items: rowsRes.rows.map((r) => ({
        id: Number(r.id),
        canvas_item_id: r.canvas_item_id === null ? null : Number(r.canvas_item_id),
        previous_component_id:
          r.previous_component_id === null ? null : String(r.previous_component_id),
        previous_component_name:
          r.previous_component_name === null ? null : String(r.previous_component_name),
        new_component_id: String(r.new_component_id),
        new_component_name: String(r.new_component_name),
        user_id: Number(r.user_id),
        username: String(r.username),
        operation_type: String(r.operation_type) as 'place' | 'overwrite',
        token_amount: Number(r.token_amount),
        created_at: toIsoString(r.created_at),
      })),
    };
  }

  public async getCanvasStats(): Promise<{
    occupied_cells: number;
    total_placed_components: number;
    total_donors: number;
    total_active_canvas_value: number;
    total_tokens_used: number;
  }> {
    const [occupiedRes, placedRes, spentRes] = await Promise.all([
      this.pool.query('SELECT COUNT(*) AS count FROM public.canvas_cells'),
      this.pool.query(
        `SELECT COUNT(*) AS total_components,
                COUNT(DISTINCT ci.user_id) AS total_donors,
                COALESCE(SUM(c.token_cost), 0) AS active_value
         FROM public.canvas_items ci
         JOIN public.components c ON c.id = ci.component_id`
      ),
      this.pool.query(
        `SELECT COALESCE(SUM(ABS(amount)), 0) AS total_spent
         FROM public.token_ledger
         WHERE transaction_type IN ('placement', 'overwrite')`
      ),
    ]);

    return {
      occupied_cells: Number(occupiedRes.rows[0].count),
      total_placed_components: Number(placedRes.rows[0].total_components),
      total_donors: Number(placedRes.rows[0].total_donors),
      total_active_canvas_value: Number(placedRes.rows[0].active_value),
      total_tokens_used: Number(spentRes.rows[0].total_spent),
    };
  }

  // ---------------------------------------------------------------------------
  // PAYMENTS & AUDIT LOGS
  // ---------------------------------------------------------------------------

  public async writePaymentAuditLog(params: RepoAuditLogParams): Promise<void> {
    await this.pool.query(
      `INSERT INTO public.payment_audit_logs
         (event_type, order_ref, shopier_order_id, user_id, status, details)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        params.eventType,
        params.orderRef ?? null,
        params.shopierOrderId ?? null,
        params.userId ?? null,
        params.status,
        JSON.stringify(params.details),
      ]
    );
  }

  public async processShopierWebhookAtomic(
    input: RepoWebhookAtomicInput
  ): Promise<RepoWebhookAtomicResult> {
    return withPgTransaction(this.pool, async (client) => {
      // Idempotency check A: same shopier_order_id already processed
      const existingByShopier = await client.query(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, status
         FROM public.payments
         WHERE shopier_order_id = $1`,
        [input.shopierOrderId]
      );

      if (existingByShopier.rows[0]) {
        const existing = existingByShopier.rows[0];
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_idempotent_duplicate',
          orderRef: String(existing.order_ref),
          shopierOrderId: input.shopierOrderId,
          userId: Number(existing.user_id),
          status: 'ignored_duplicate',
          details: { existing_status: String(existing.status) },
        });
        return {
          status: 'idempotent_duplicate',
          order_ref: String(existing.order_ref),
          shopier_order_id: input.shopierOrderId,
          tokens_credited: 0,
        };
      }

      // Lock payment row by order_ref (FOR UPDATE prevents concurrent double-credit)
      const paymentRes = await client.query(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM public.payments
         WHERE order_ref = $1
         FOR UPDATE`,
        [input.orderRef]
      );

      if (!paymentRes.rows[0]) {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_order_not_found',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          status: 'rejected',
          details: { reason: 'unknown_order_ref' },
        });
        throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
      }

      const payment = mapPaymentRow(paymentRes.rows[0]);

      // Idempotency check B: same order_ref already paid under a DIFFERENT shopier_order_id
      if (payment.status === 'paid') {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_order_ref_conflict',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: { existing_shopier_order_id: payment.shopier_order_id },
        });
        throw new AppError(409, 'PAYMENT_ALREADY_PROCESSED', MESSAGES.PAYMENT_ALREADY_PROCESSED);
      }

      // Verify owning user & buyer email match
      const userRes = await client.query(
        'SELECT id, email FROM public.users WHERE id = $1',
        [payment.user_id]
      );
      const user = userRes.rows[0];
      if (!user || (input.buyerEmail && input.buyerEmail !== String(user.email).toLowerCase())) {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_user_mismatch',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: { reason: 'buyer_email_mismatch_or_missing_user' },
        });
        throw new AppError(
          403,
          'PAYMENT_WEBHOOK_USER_MISMATCH',
          MESSAGES.PAYMENT_WEBHOOK_USER_MISMATCH
        );
      }

      // Explicit failed status -> mark failed without crediting tokens
      if (input.payloadStatus !== undefined && !input.isPaymentSuccess) {
        await client.query(
          `UPDATE public.payments
           SET status = 'failed', amount = $1::numeric(12, 2), processed_at = NOW()
           WHERE id = $2 AND status = 'pending'`,
          [input.paidPrice ?? 0, payment.id]
        );
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_payment_failed',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'failed',
          details: { payload_status: input.payloadStatus ?? null, price: input.paidPrice },
        });
        return {
          status: 'failed_payment',
          order_ref: input.orderRef,
          shopier_order_id: input.shopierOrderId,
          tokens_credited: 0,
        };
      }

      const pkg = input.resolvePackage(payment.package_size);
      if (!pkg) {
        throw new AppError(500, 'PAYMENT_INVALID_PACKAGE', MESSAGES.INTERNAL_ERROR);
      }

      if (!Number.isFinite(pkg.expectedPrice) || pkg.expectedPrice <= 0) {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_price_not_configured',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: { package_size: payment.package_size },
        });
        throw new AppError(
          503,
          'PAYMENT_PRICE_NOT_CONFIGURED',
          MESSAGES.PAYMENT_PRICE_NOT_CONFIGURED
        );
      }

      if (
        input.paidPrice === null ||
        !pricesMatchInMinorUnits(input.paidPrice, pkg.expectedPrice)
      ) {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_price_mismatch',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: { received_price: input.paidPrice, expected_price: pkg.expectedPrice },
        });
        throw new AppError(400, 'PAYMENT_PRICE_MISMATCH', MESSAGES.PAYMENT_PRICE_MISMATCH);
      }

      const receivedCurrency = normalizeShopierCurrency(input.currency);
      if (!receivedCurrency || receivedCurrency !== input.expectedCurrency) {
        await this.writePaymentAuditLogInTx(client, {
          eventType: 'webhook_currency_mismatch',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: {
            received_currency: input.currency ?? null,
            expected_currency: input.expectedCurrency,
          },
        });
        throw new AppError(
          400,
          'PAYMENT_CURRENCY_MISMATCH',
          MESSAGES.PAYMENT_CURRENCY_MISMATCH
        );
      }

      await client.query(
        `UPDATE public.payments
         SET shopier_order_id = $1,
             amount = $2::numeric(12, 2),
             status = 'paid',
             processed_at = NOW()
         WHERE id = $3 AND status = 'pending'`,
        [input.shopierOrderId, input.paidPrice, payment.id]
      );

      const newBalance = await this.applyTokenMutationInTx(client, {
        userId: payment.user_id,
        amount: pkg.tokens,
        transactionType: 'purchase',
        referenceId: `payment:${input.orderRef}:${input.shopierOrderId}`,
        description: `Shopier token yükleme (+${pkg.tokens} Token) — Sipariş: ${input.shopierOrderId}`,
      });

      await this.writePaymentAuditLogInTx(client, {
        eventType: 'webhook_payment_paid',
        orderRef: input.orderRef,
        shopierOrderId: input.shopierOrderId,
        userId: payment.user_id,
        status: 'paid',
        details: {
          tokens_credited: pkg.tokens,
          amount: input.paidPrice,
          new_balance: newBalance,
          istest: input.isTest,
        },
      });

      return {
        status: 'processed',
        order_ref: input.orderRef,
        shopier_order_id: input.shopierOrderId,
        tokens_credited: pkg.tokens,
      };
    });
  }

  public async writePaymentAuditLogInTx(
    client: PoolClient,
    params: {
      eventType: string;
      orderRef?: string | null;
      shopierOrderId?: string | null;
      userId?: number | null;
      status: string;
      details: Record<string, unknown>;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.payment_audit_logs
         (event_type, order_ref, shopier_order_id, user_id, status, details)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        params.eventType,
        params.orderRef ?? null,
        params.shopierOrderId ?? null,
        params.userId ?? null,
        params.status,
        JSON.stringify(params.details),
      ]
    );
  }

  public async createPendingOrder(params: {
    userId: number;
    orderRef: string;
    packageSize: PackageSize;
  }): Promise<PaymentOrderRecord> {
    return withPgTransaction(this.pool, async (client) => {
      const insertRes = await client.query(
        `INSERT INTO public.payments (user_id, order_ref, package_size, amount, status)
         VALUES ($1, $2, $3, 0, 'pending')
         RETURNING id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at`,
        [params.userId, params.orderRef, params.packageSize]
      );

      await this.writePaymentAuditLogInTx(client, {
        eventType: 'order_created',
        orderRef: params.orderRef,
        userId: params.userId,
        status: 'pending',
        details: { package_size: params.packageSize },
      });

      return mapPaymentRow(insertRes.rows[0]);
    });
  }

  public async getUserOrders(userId: number): Promise<PaymentOrderRecord[]> {
    const res = await this.pool.query(
      `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
       FROM public.payments
       WHERE user_id = $1
       ORDER BY id DESC`,
      [userId]
    );
    return res.rows.map((r) => mapPaymentRow(r));
  }

  public async getOrderById(orderId: number): Promise<PaymentOrderRecord | null> {
    const res = await this.pool.query(
      `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
       FROM public.payments
       WHERE id = $1`,
      [orderId]
    );
    return res.rows[0] ? mapPaymentRow(res.rows[0]) : null;
  }

  public async markPaymentPaidAndCreditTokens(params: {
    orderRef: string;
    shopierOrderId: string;
    paidAmount: number;
    tokensToCredit: number;
    isTest: boolean;
  }): Promise<{ newBalance: number; payment: PaymentOrderRecord }> {
    return withPgTransaction(this.pool, async (client) => {
      const lockedOrderRes = await client.query(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM public.payments
         WHERE order_ref = $1
         FOR UPDATE`,
        [params.orderRef]
      );

      if (!lockedOrderRes.rows[0]) {
        throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
      }

      const existing = mapPaymentRow(lockedOrderRes.rows[0]);
      if (existing.status === 'paid') {
        throw new AppError(409, 'PAYMENT_ALREADY_PROCESSED', MESSAGES.PAYMENT_ALREADY_PROCESSED);
      }

      const updatedRes = await client.query(
        `UPDATE public.payments
         SET shopier_order_id = $1,
             amount = $2::numeric(12, 2),
             status = 'paid',
             processed_at = NOW()
         WHERE id = $3 AND status = 'pending'
         RETURNING id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at`,
        [params.shopierOrderId, params.paidAmount, existing.id]
      );

      const newBalance = await this.applyTokenMutationInTx(client, {
        userId: existing.user_id,
        amount: params.tokensToCredit,
        transactionType: 'purchase',
        referenceId: `payment:${params.orderRef}:${params.shopierOrderId}`,
        description: `Shopier token yükleme (+${params.tokensToCredit} Token) — Sipariş: ${params.shopierOrderId}`,
      });

      await this.writePaymentAuditLogInTx(client, {
        eventType: 'webhook_payment_paid',
        orderRef: params.orderRef,
        shopierOrderId: params.shopierOrderId,
        userId: existing.user_id,
        status: 'paid',
        details: {
          tokens_credited: params.tokensToCredit,
          amount: params.paidAmount,
          new_balance: newBalance,
          istest: params.isTest,
        },
      });

      return {
        newBalance,
        payment: mapPaymentRow(updatedRes.rows[0]),
      };
    });
  }
}
