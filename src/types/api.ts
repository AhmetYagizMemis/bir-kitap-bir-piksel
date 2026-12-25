export type SupportedFeature = 'color' | 'badge';
export type AllowedColorId = 'green' | 'navy' | 'terracotta' | 'ochre' | 'blue' | 'red';
export type AllowedBadgeId = 'classic' | 'science' | 'fable' | 'poetry';

export interface ColorDefinition {
  id: AllowedColorId;
  label: string;
  hex: string;
}

export interface BadgeDefinition {
  id: AllowedBadgeId;
  label: string;
}

export interface ComponentDefinition {
  id: string;
  name: string;
  category: 'small' | 'medium' | 'large';
  width: 1 | 2 | 3;
  height: 1 | 2 | 3;
  token_cost: number;
  supported_features: SupportedFeature[];
  default_color: AllowedColorId | null;
  donation_item: string;
}

export interface ComponentCatalog {
  version: string;
  frozen: boolean;
  canvas: {
    default_columns: number;
    default_rows: number;
  };
  allowed_colors: ColorDefinition[];
  allowed_badges: BadgeDefinition[];
  components: ComponentDefinition[];
}

export interface PublicUser {
  id: number;
  username: string;
  email: string;
  token_balance: number;
  created_at: string;
}

export interface AuthResponse {
  user: PublicUser;
  token: string;
}

export interface DecisionResponse {
  matched: boolean;
  unsupported_request: boolean;
  confidence: number;
  color: AllowedColorId | null;
  component: ComponentDefinition | null;
  message: string;
}

export interface CanvasItemRecord {
  id: number;
  component_id: string;
  component_name: string;
  donation_item: string;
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

export interface CanvasStateResponse {
  canvas: {
    columns: number;
    rows: number;
  };
  items: CanvasItemRecord[];
}

export interface PlaceResponse {
  item: CanvasItemRecord;
  token_cost: number;
  new_balance: number;
}

export interface OverwritePreviewResponse {
  can_overwrite: boolean;
  reason: string | null;
  new_component: ComponentDefinition;
  overlapping_items: CanvasItemRecord[];
  removed_total_cost: number;
  net_token_cost: number;
  user_balance: number;
  sufficient_balance: boolean;
}

export interface OverwriteResponse {
  item: CanvasItemRecord;
  removed_items: CanvasItemRecord[];
  removed_total_cost: number;
  net_token_cost: number;
  new_balance: number;
}

export interface CanvasStatsResponse {
  canvas_columns: number;
  canvas_rows: number;
  total_cells: number;
  occupied_cells: number;
  occupancy_rate: number;
  occupancy_percentage: number;
  total_placed_components: number;
  total_tokens_used: number;
  total_active_canvas_value: number;
  total_donors: number;
}

export interface TokenBalanceResponse {
  balance: number;
  ledger_sum: number;
}

export interface TokenLedgerEntry {
  id: number;
  user_id: number;
  amount: number;
  transaction_type: 'signup_bonus' | 'placement' | 'overwrite' | 'purchase';
  reference_id: string | null;
  description: string;
  created_at: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export type PackageSize = 10 | 25 | 50;

export interface TokenPackage {
  id: PackageSize;
  tokens: PackageSize;
  label: string;
  available: boolean;
}

export interface PaymentOrderRecord {
  id: number;
  user_id: number;
  order_ref: string;
  shopier_order_id: string | null;
  package_size: PackageSize;
  amount: number;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  processed_at: string | null;
  created_at: string;
}

export interface CreateOrderResponse {
  order: PaymentOrderRecord;
  payment_url: string;
  order_ref: string;
  instructions: string;
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: {
      issues?: Array<{ path: string; message: string }>;
    };
  };
}
