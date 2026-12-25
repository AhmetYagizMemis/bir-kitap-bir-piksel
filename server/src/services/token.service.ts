import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

export type LedgerTransactionType =
  | 'signup_bonus'
  | 'placement'
  | 'overwrite'
  | 'purchase';

export interface TokenLedgerEntry {
  id: number;
  user_id: number;
  amount: number;
  transaction_type: LedgerTransactionType;
  reference_id: string | null;
  description: string;
  created_at: string;
}

export interface TokenBalanceResult {
  balance: number;
  ledger_sum: number;
}

export interface PaginatedLedgerResult {
  items: TokenLedgerEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export class TokenService {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  public getBalance(userId: number): TokenBalanceResult {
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

  public getLedger(userId: number, page: number, limit: number): PaginatedLedgerResult {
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

    return {
      items,
      pagination: {
        page,
        limit,
        total: countRow.total,
        total_pages: Math.ceil(countRow.total / limit),
      },
    };
  }

  /**
   * Must be called inside an active BEGIN IMMEDIATE transaction.
   * Re-checks user's authoritative balance, appends an immutable ledger row,
   * and updates users.token_balance atomically.
   */
  public applyMutationInTx(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): number {
    const { userId, amount, transactionType, referenceId, description } = params;

    if (!Number.isInteger(amount) || amount === 0) {
      throw new AppError(500, 'INVALID_TOKEN_AMOUNT', MESSAGES.INTERNAL_ERROR);
    }

    const userRow = this.db
      .prepare('SELECT token_balance FROM users WHERE id = ?')
      .get(userId) as { token_balance: number } | undefined;

    if (!userRow) {
      throw new AppError(404, 'USER_NOT_FOUND', MESSAGES.NOT_FOUND);
    }

    const nextBalance = userRow.token_balance + amount;
    if (nextBalance < 0) {
      throw new AppError(402, 'TOKEN_INSUFFICIENT_BALANCE', MESSAGES.TOKEN_INSUFFICIENT_BALANCE);
    }

    this.db
      .prepare(
        `INSERT INTO token_ledger (user_id, amount, transaction_type, reference_id, description)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(userId, amount, transactionType, referenceId, description);

    this.db
      .prepare('UPDATE users SET token_balance = ? WHERE id = ?')
      .run(nextBalance, userId);

    return nextBalance;
  }
}
