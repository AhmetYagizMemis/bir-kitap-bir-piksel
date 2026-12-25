import type { AppRepository } from '../database/repositories/repository.interface.ts';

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
  private readonly repo: AppRepository;

  constructor(repo: AppRepository) {
    this.repo = repo;
  }

  public async getBalance(userId: number): Promise<TokenBalanceResult> {
    return this.repo.getUserBalanceAndLedgerSum(userId);
  }

  public async getLedger(
    userId: number,
    page: number,
    limit: number
  ): Promise<PaginatedLedgerResult> {
    const { items, total } = await this.repo.getUserLedgerPaginated(userId, page, limit);
    return {
      items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  public async applyMutation(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): Promise<number> {
    return this.repo.applyTokenMutation(params);
  }
}
