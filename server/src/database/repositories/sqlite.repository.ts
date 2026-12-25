import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../db.ts';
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
  RepoCanvasHistoryRow,
  RepoCanvasItemRow,
  RepoCellCoord,
  RepoComponentRow,
  RepoPublicUser,
  RepoUserRow,
  RepoWebhookAtomicInput,
  RepoWebhookAtomicResult,
} from './repository.interface.ts';

/**
 * SQLite adapter implementing the async AppRepository contract.
 * Preserved for local fallback and Stage 1-7 SQLite regression tests.
 */
export class SqliteRepository implements AppRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  public async findUserByEmail(email: string): Promise<RepoUserRow | null> {
    const row = this.db
      .prepare(
        'SELECT id, username, email, password_hash, token_balance, created_at FROM users WHERE email = ?'
      )
      .get(email) as RepoUserRow | undefined;
    return row ?? null;
  }

  public async findUserByUsername(username: string): Promise<{ id: number } | null> {
    const row = this.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(username) as { id: number } | undefined;
    return row ?? null;
  }

  public async findUserById(userId: number): Promise<RepoPublicUser | null> {
    const row = this.db
      .prepare('SELECT id, username, email, token_balance, created_at FROM users WHERE id = ?')
      .get(userId) as RepoPublicUser | undefined;
    return row ?? null;
  }

  public async createUserWithSignupBonus(params: {
    username: string;
    email: string;
    passwordHash: string;
    bonusTokens: number;
    bonusDescription: string;
  }): Promise<RepoPublicUser> {
    return withTransaction(this.db, () => {
      const insertUser = this.db
        .prepare(
          'INSERT INTO users (username, email, password_hash, token_balance) VALUES (?, ?, ?, 0)'
        )
        .run(params.username, params.email, params.passwordHash);
      const userId = Number(insertUser.lastInsertRowid);

      this.db
        .prepare(
          `INSERT INTO token_ledger (user_id, amount, transaction_type, reference_id, description)
           VALUES (?, ?, 'signup_bonus', ?, ?)`
        )
        .run(userId, params.bonusTokens, `signup:${userId}`, params.bonusDescription);

      this.db
        .prepare('UPDATE users SET token_balance = token_balance + ? WHERE id = ?')
        .run(params.bonusTokens, userId);

      const row = this.db
        .prepare('SELECT id, username, email, token_balance, created_at FROM users WHERE id = ?')
        .get(userId) as RepoPublicUser | undefined;

      if (!row) {
        throw new AppError(500, 'USER_CREATION_FAILED', MESSAGES.INTERNAL_ERROR);
      }
      return row;
    });
  }

  public async listComponents(): Promise<RepoComponentRow[]> {
    const rows = this.db
      .prepare(
        'SELECT id, name, width, height, token_cost, supported_features FROM components ORDER BY width ASC, token_cost ASC, id ASC'
      )
      .all() as Array<{
      id: string;
      name: string;
      width: number;
      height: number;
      token_cost: number;
      supported_features: string;
    }>;

    return rows.map((r) => ({
      id: r.id as ApprovedComponentId,
      name: r.name,
      width: r.width as 1 | 2 | 3,
      height: r.height as 1 | 2 | 3,
      token_cost: r.token_cost,
      supported_features: JSON.parse(r.supported_features) as string[],
    }));
  }

  public async getUserBalanceAndLedgerSum(
    userId: number
  ): Promise<{ balance: number; ledger_sum: number }> {
    const userRow = this.db
      .prepare('SELECT token_balance FROM users WHERE id = ?')
      .get(userId) as { token_balance: number } | undefined;

    if (!userRow) {
      throw new AppError(404, 'USER_NOT_FOUND', MESSAGES.NOT_FOUND);
    }

    const ledgerRow = this.db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM token_ledger WHERE user_id = ?')
      .get(userId) as { total: number };

    return {
      balance: userRow.token_balance,
      ledger_sum: ledgerRow.total,
    };
  }

  public async getUserLedgerPaginated(
    userId: number,
    page: number,
    limit: number
  ): Promise<{ items: TokenLedgerEntry[]; total: number }> {
    const offset = (page - 1) * limit;
    const countRow = this.db
      .prepare('SELECT COUNT(*) as total FROM token_ledger WHERE user_id = ?')
      .get(userId) as { total: number };

    const items = this.db
      .prepare(
        `SELECT id, user_id, amount, transaction_type, reference_id, description, created_at
         FROM token_ledger
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT ? OFFSET ?`
      )
      .all(userId, limit, offset) as unknown as TokenLedgerEntry[];

    return { total: countRow.total, items };
  }

  private applyTokenMutationSync(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): number {
    if (!Number.isInteger(params.amount) || params.amount === 0) {
      throw new AppError(500, 'INVALID_TOKEN_AMOUNT', MESSAGES.INTERNAL_ERROR);
    }

    const userRow = this.db
      .prepare('SELECT token_balance FROM users WHERE id = ?')
      .get(params.userId) as { token_balance: number } | undefined;

    if (!userRow) {
      throw new AppError(404, 'USER_NOT_FOUND', MESSAGES.NOT_FOUND);
    }

    const nextBalance = userRow.token_balance + params.amount;
    if (nextBalance < 0) {
      throw new AppError(402, 'TOKEN_INSUFFICIENT_BALANCE', MESSAGES.TOKEN_INSUFFICIENT_BALANCE);
    }

    this.db
      .prepare(
        `INSERT INTO token_ledger (user_id, amount, transaction_type, reference_id, description)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        params.userId,
        params.amount,
        params.transactionType,
        params.referenceId,
        params.description
      );

    this.db
      .prepare('UPDATE users SET token_balance = ? WHERE id = ?')
      .run(nextBalance, params.userId);

    return nextBalance;
  }

  public async applyTokenMutation(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): Promise<number> {
    return withTransaction(this.db, () => this.applyTokenMutationSync(params));
  }

  public async getCanvasItems(): Promise<RepoCanvasItemRow[]> {
    const rows = this.db
      .prepare(
        `SELECT ci.id, ci.component_id, c.name as component_name, c.token_cost,
                ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
                ci.color, ci.badge, ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         JOIN components c ON c.id = ci.component_id
         ORDER BY ci.id ASC`
      )
      .all() as unknown as RepoCanvasItemRow[];
    return rows;
  }

  public async getCanvasItemById(itemId: number): Promise<RepoCanvasItemRow | null> {
    const row = this.db
      .prepare(
        `SELECT ci.id, ci.component_id, c.name as component_name, c.token_cost,
                ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
                ci.color, ci.badge, ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         JOIN components c ON c.id = ci.component_id
         WHERE ci.id = ?`
      )
      .get(itemId) as unknown as RepoCanvasItemRow | undefined;
    return row ?? null;
  }

  private findOverlappingItemsSync(cells: RepoCellCoord[]): RepoCanvasItemRow[] {
    if (cells.length === 0) return [];

    const itemIds = new Set<number>();
    const cellLookup = this.db.prepare(
      'SELECT canvas_item_id FROM canvas_cells WHERE x = ? AND y = ?'
    );
    for (const cell of cells) {
      const hit = cellLookup.get(cell.x, cell.y) as { canvas_item_id: number } | undefined;
      if (hit) itemIds.add(hit.canvas_item_id);
    }

    if (itemIds.size === 0) return [];
    const ids = Array.from(itemIds);
    const placeholders = ids.map(() => '?').join(', ');

    return this.db
      .prepare(
        `SELECT ci.id, ci.component_id, c.name as component_name, c.token_cost,
                ci.user_id, u.username, ci.x, ci.y, ci.width, ci.height,
                ci.color, ci.badge, ci.created_at, ci.updated_at
         FROM canvas_items ci
         JOIN users u ON u.id = ci.user_id
         JOIN components c ON c.id = ci.component_id
         WHERE ci.id IN (${placeholders})
         ORDER BY ci.id ASC`
      )
      .all(...ids) as unknown as RepoCanvasItemRow[];
  }

  public async findOverlappingItems(cells: RepoCellCoord[]): Promise<RepoCanvasItemRow[]> {
    return this.findOverlappingItemsSync(cells);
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
    cells: RepoCellCoord[];
  }): Promise<{ itemId: number; newBalance: number }> {
    return withTransaction(this.db, () => {
      const overlapping = this.findOverlappingItemsSync(params.cells);
      if (overlapping.length > 0) {
        throw new AppError(409, 'CANVAS_CELLS_OCCUPIED', MESSAGES.CANVAS_CELLS_OCCUPIED);
      }

      const insertRes = this.db
        .prepare(
          `INSERT INTO canvas_items (component_id, user_id, x, y, width, height, color, badge)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          params.componentId,
          params.userId,
          params.x,
          params.y,
          params.width,
          params.height,
          params.color,
          params.badge
        );
      const newItemId = Number(insertRes.lastInsertRowid);

      const insertCell = this.db.prepare(
        'INSERT INTO canvas_cells (x, y, canvas_item_id) VALUES (?, ?, ?)'
      );
      for (const cell of params.cells) {
        insertCell.run(cell.x, cell.y, newItemId);
      }

      const newBalance = this.applyTokenMutationSync({
        userId: params.userId,
        amount: -params.tokenCost,
        transactionType: 'placement',
        referenceId: `canvas_item:${newItemId}`,
        description: `Tuval yerleştirme: ${params.componentName} (${params.x}, ${params.y})`,
      });

      this.db
        .prepare(
          `INSERT INTO canvas_history
             (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
           VALUES (?, NULL, ?, ?, 'place', ?)`
        )
        .run(newItemId, params.componentId, params.userId, params.tokenCost);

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
    cells: RepoCellCoord[];
  }): Promise<{
    itemId: number;
    removedItems: RepoCanvasItemRow[];
    removedTotalCost: number;
    netTokenCost: number;
    newBalance: number;
  }> {
    return withTransaction(this.db, () => {
      const overlapping = this.findOverlappingItemsSync(params.cells);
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

      const deleteItem = this.db.prepare('DELETE FROM canvas_items WHERE id = ?');
      for (const oldItem of overlapping) {
        deleteItem.run(oldItem.id);
      }

      const insertRes = this.db
        .prepare(
          `INSERT INTO canvas_items (component_id, user_id, x, y, width, height, color, badge)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          params.componentId,
          params.userId,
          params.x,
          params.y,
          params.width,
          params.height,
          params.color,
          params.badge
        );
      const newItemId = Number(insertRes.lastInsertRowid);

      const insertCell = this.db.prepare(
        'INSERT INTO canvas_cells (x, y, canvas_item_id) VALUES (?, ?, ?)'
      );
      for (const cell of params.cells) {
        insertCell.run(cell.x, cell.y, newItemId);
      }

      const removedNames = overlapping.map((o) => o.component_name).join(', ');
      const newBalance = this.applyTokenMutationSync({
        userId: params.userId,
        amount: -netTokenCost,
        transactionType: 'overwrite',
        referenceId: `canvas_item:${newItemId}`,
        description: `Üzerine yazma: ${params.componentName} (${params.x}, ${params.y}) — Kaldırılan: ${removedNames}`,
      });

      const insertHistory = this.db.prepare(
        `INSERT INTO canvas_history
           (canvas_item_id, previous_component_id, new_component_id, user_id, operation_type, token_amount)
         VALUES (?, ?, ?, ?, 'overwrite', ?)`
      );
      for (const oldItem of overlapping) {
        insertHistory.run(newItemId, oldItem.component_id, params.componentId, params.userId, netTokenCost);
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
  ): Promise<{ items: RepoCanvasHistoryRow[]; total: number }> {
    const offset = (page - 1) * limit;
    const countRow = this.db
      .prepare('SELECT COUNT(*) as total FROM canvas_history')
      .get() as { total: number };

    const items = this.db
      .prepare(
        `SELECT ch.id, ch.canvas_item_id, ch.previous_component_id,
                pc.name as previous_component_name,
                ch.new_component_id, nc.name as new_component_name,
                ch.user_id, u.username, ch.operation_type, ch.token_amount, ch.created_at
         FROM canvas_history ch
         JOIN users u ON u.id = ch.user_id
         JOIN components nc ON nc.id = ch.new_component_id
         LEFT JOIN components pc ON pc.id = ch.previous_component_id
         ORDER BY ch.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(limit, offset) as unknown as RepoCanvasHistoryRow[];

    return { total: countRow.total, items };
  }

  public async getCanvasStats(): Promise<{
    occupied_cells: number;
    total_placed_components: number;
    total_donors: number;
    total_active_canvas_value: number;
    total_tokens_used: number;
  }> {
    const occupiedRow = this.db
      .prepare('SELECT COUNT(*) as count FROM canvas_cells')
      .get() as { count: number };

    const placedRow = this.db
      .prepare(
        `SELECT COUNT(*) as total_components,
                COUNT(DISTINCT ci.user_id) as total_donors,
                COALESCE(SUM(c.token_cost), 0) as active_value
         FROM canvas_items ci
         JOIN components c ON c.id = ci.component_id`
      )
      .get() as {
      total_components: number;
      total_donors: number;
      active_value: number;
    };

    const spentRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(ABS(amount)), 0) as total_spent
         FROM token_ledger
         WHERE transaction_type IN ('placement', 'overwrite')`
      )
      .get() as { total_spent: number };

    return {
      occupied_cells: occupiedRow.count,
      total_placed_components: placedRow.total_components,
      total_donors: placedRow.total_donors,
      total_active_canvas_value: placedRow.active_value,
      total_tokens_used: spentRow.total_spent,
    };
  }

  private writeAuditLogSync(params: RepoAuditLogParams): void {
    this.db
      .prepare(
        `INSERT INTO payment_audit_logs (event_type, order_ref, shopier_order_id, user_id, status, details)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.eventType,
        params.orderRef ?? null,
        params.shopierOrderId ?? null,
        params.userId ?? null,
        params.status,
        JSON.stringify(params.details)
      );
  }

  public async writePaymentAuditLog(params: RepoAuditLogParams): Promise<void> {
    this.writeAuditLogSync(params);
  }

  public async createPendingOrder(params: {
    userId: number;
    orderRef: string;
    packageSize: PackageSize;
  }): Promise<PaymentOrderRecord> {
    return withTransaction(this.db, () => {
      const insertRes = this.db
        .prepare(
          `INSERT INTO payments (user_id, order_ref, package_size, amount, status)
           VALUES (?, ?, ?, 0, 'pending')`
        )
        .run(params.userId, params.orderRef, params.packageSize);
      const orderId = Number(insertRes.lastInsertRowid);

      this.writeAuditLogSync({
        eventType: 'order_created',
        orderRef: params.orderRef,
        userId: params.userId,
        status: 'pending',
        details: { package_size: params.packageSize },
      });

      return this.db
        .prepare(
          `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
           FROM payments WHERE id = ?`
        )
        .get(orderId) as unknown as PaymentOrderRecord;
    });
  }

  public async getUserOrders(userId: number): Promise<PaymentOrderRecord[]> {
    return this.db
      .prepare(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM payments
         WHERE user_id = ?
         ORDER BY id DESC`
      )
      .all(userId) as unknown as PaymentOrderRecord[];
  }

  public async getOrderById(orderId: number): Promise<PaymentOrderRecord | null> {
    const row = this.db
      .prepare(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM payments
         WHERE id = ?`
      )
      .get(orderId) as unknown as PaymentOrderRecord | undefined;
    return row ?? null;
  }

  public async processShopierWebhookAtomic(
    input: RepoWebhookAtomicInput
  ): Promise<RepoWebhookAtomicResult> {
    return withTransaction(this.db, () => {
      const existingByShopierId = this.db
        .prepare(
          'SELECT id, user_id, order_ref, shopier_order_id, package_size, status FROM payments WHERE shopier_order_id = ?'
        )
        .get(input.shopierOrderId) as
        | {
            id: number;
            user_id: number;
            order_ref: string;
            shopier_order_id: string;
            package_size: PackageSize;
            status: string;
          }
        | undefined;

      if (existingByShopierId) {
        this.writeAuditLogSync({
          eventType: 'webhook_idempotent_duplicate',
          orderRef: existingByShopierId.order_ref,
          shopierOrderId: input.shopierOrderId,
          userId: existingByShopierId.user_id,
          status: 'ignored_duplicate',
          details: { existing_status: existingByShopierId.status },
        });
        return {
          status: 'idempotent_duplicate',
          order_ref: existingByShopierId.order_ref,
          shopier_order_id: input.shopierOrderId,
          tokens_credited: 0,
        };
      }

      const payment = this.db
        .prepare(
          'SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status FROM payments WHERE order_ref = ?'
        )
        .get(input.orderRef) as
        | {
            id: number;
            user_id: number;
            order_ref: string;
            shopier_order_id: string | null;
            package_size: PackageSize;
            amount: number;
            status: string;
          }
        | undefined;

      if (!payment) {
        this.writeAuditLogSync({
          eventType: 'webhook_order_not_found',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          status: 'rejected',
          details: { reason: 'unknown_order_ref' },
        });
        throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
      }

      if (payment.status === 'paid') {
        this.writeAuditLogSync({
          eventType: 'webhook_order_ref_conflict',
          orderRef: input.orderRef,
          shopierOrderId: input.shopierOrderId,
          userId: payment.user_id,
          status: 'rejected',
          details: { existing_shopier_order_id: payment.shopier_order_id },
        });
        throw new AppError(409, 'PAYMENT_ALREADY_PROCESSED', MESSAGES.PAYMENT_ALREADY_PROCESSED);
      }

      const user = this.db
        .prepare('SELECT id, email FROM users WHERE id = ?')
        .get(payment.user_id) as { id: number; email: string } | undefined;

      if (!user || (input.buyerEmail && input.buyerEmail !== user.email.toLowerCase())) {
        this.writeAuditLogSync({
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

      if (input.payloadStatus !== undefined && !input.isPaymentSuccess) {
        this.db
          .prepare(
            `UPDATE payments
             SET status = 'failed', amount = ?, processed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ? AND status = 'pending'`
          )
          .run(input.paidPrice ?? 0, payment.id);

        this.writeAuditLogSync({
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
        this.writeAuditLogSync({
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
        this.writeAuditLogSync({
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
        this.writeAuditLogSync({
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

      this.db
        .prepare(
          `UPDATE payments
           SET shopier_order_id = ?, amount = ?, status = 'paid',
               processed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ? AND status = 'pending'`
        )
        .run(input.shopierOrderId, input.paidPrice, payment.id);

      const newBalance = this.applyTokenMutationSync({
        userId: payment.user_id,
        amount: pkg.tokens,
        transactionType: 'purchase',
        referenceId: `payment:${input.orderRef}:${input.shopierOrderId}`,
        description: `Shopier token yükleme (+${pkg.tokens} Token) — Sipariş: ${input.shopierOrderId}`,
      });

      this.writeAuditLogSync({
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
}
