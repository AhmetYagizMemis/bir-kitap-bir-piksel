import type {
  AllowedBadgeId,
  AllowedColorId,
  ApprovedComponentId,
} from '../../schemas/component.schema.ts';
import type { PackageSize } from '../../schemas/payment.schema.ts';
import type { LedgerTransactionType, TokenLedgerEntry } from '../../services/token.service.ts';
import type { PaymentOrderRecord } from '../../services/payment.service.ts';

export interface RepoUserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  token_balance: number;
  created_at: string;
}

export interface RepoPublicUser {
  id: number;
  username: string;
  email: string;
  token_balance: number;
  created_at: string;
}

export interface RepoComponentRow {
  id: ApprovedComponentId;
  name: string;
  width: 1 | 2 | 3;
  height: 1 | 2 | 3;
  token_cost: number;
  supported_features: string[];
}

export interface RepoCanvasItemRow {
  id: number;
  component_id: ApprovedComponentId;
  component_name: string;
  token_cost: number;
  user_id: number;
  username: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: AllowedColorId | null;
  badge: AllowedBadgeId | null;
  created_at: string;
  updated_at: string;
}

export interface RepoCanvasHistoryRow {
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

export interface RepoCellCoord {
  x: number;
  y: number;
}

export interface RepoAuditLogParams {
  eventType: string;
  orderRef?: string | null;
  shopierOrderId?: string | null;
  userId?: number | null;
  status: string;
  details: Record<string, unknown>;
}

export interface RepoWebhookAtomicInput {
  orderRef: string;
  shopierOrderId: string;
  buyerEmail?: string;
  paidPrice: number | null;
  currency?: string | number;
  payloadStatus?: string | number | boolean;
  isPaymentSuccess: boolean;
  isTest: boolean;
  expectedCurrency: string;
  resolvePackage: (packageSize: PackageSize) => {
    tokens: PackageSize;
    expectedPrice: number;
  } | null;
}

export interface RepoWebhookAtomicResult {
  status: 'processed' | 'idempotent_duplicate' | 'failed_payment';
  order_ref: string;
  shopier_order_id: string;
  tokens_credited: number;
}

export interface AppRepository {
  // Users & Auth
  findUserByEmail(email: string): Promise<RepoUserRow | null>;
  findUserByUsername(username: string): Promise<{ id: number } | null>;
  findUserById(userId: number): Promise<RepoPublicUser | null>;
  createUserWithSignupBonus(params: {
    username: string;
    email: string;
    passwordHash: string;
    bonusTokens: number;
    bonusDescription: string;
  }): Promise<RepoPublicUser>;

  // Components
  listComponents(): Promise<RepoComponentRow[]>;

  // Tokens & Ledger
  getUserBalanceAndLedgerSum(
    userId: number
  ): Promise<{ balance: number; ledger_sum: number }>;
  getUserLedgerPaginated(
    userId: number,
    page: number,
    limit: number
  ): Promise<{ items: TokenLedgerEntry[]; total: number }>;
  applyTokenMutation(params: {
    userId: number;
    amount: number;
    transactionType: LedgerTransactionType;
    referenceId: string | null;
    description: string;
  }): Promise<number>;

  // Canvas & Overwrite & Stats
  getCanvasItems(): Promise<RepoCanvasItemRow[]>;
  getCanvasItemById(itemId: number): Promise<RepoCanvasItemRow | null>;
  findOverlappingItems(cells: RepoCellCoord[]): Promise<RepoCanvasItemRow[]>;
  placeCanvasItem(params: {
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
  }): Promise<{ itemId: number; newBalance: number }>;
  overwriteCanvasItems(params: {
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
  }>;
  getCanvasHistoryPaginated(
    page: number,
    limit: number
  ): Promise<{ items: RepoCanvasHistoryRow[]; total: number }>;
  getCanvasStats(): Promise<{
    occupied_cells: number;
    total_placed_components: number;
    total_donors: number;
    total_active_canvas_value: number;
    total_tokens_used: number;
  }>;

  // Payments & Audit
  writePaymentAuditLog(params: RepoAuditLogParams): Promise<void>;
  createPendingOrder(params: {
    userId: number;
    orderRef: string;
    packageSize: PackageSize;
  }): Promise<PaymentOrderRecord>;
  getUserOrders(userId: number): Promise<PaymentOrderRecord[]>;
  getOrderById(orderId: number): Promise<PaymentOrderRecord | null>;
  processShopierWebhookAtomic(
    input: RepoWebhookAtomicInput
  ): Promise<RepoWebhookAtomicResult>;
}
