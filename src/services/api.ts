import type {
  AllowedBadgeId,
  AllowedColorId,
  ApiErrorPayload,
  AuthResponse,
  CanvasStateResponse,
  CanvasStatsResponse,
  CreateOrderResponse,
  DecisionResponse,
  OverwritePreviewResponse,
  OverwriteResponse,
  PackageSize,
  PaginatedResponse,
  PaymentOrderRecord,
  PlaceResponse,
  PublicUser,
  TokenBalanceResponse,
  TokenLedgerEntry,
  TokenPackage,
} from '../types/api';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly issues?: Array<{ path: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    issues?: Array<{ path: string; message: string }>
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

// Strict in-memory token storage (never persisted in localStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (options.auth && inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Sunucuya bağlanılamadı. Lütfen bağlantınızı kontrol edin.');
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errPayload = (payload ?? {}) as ApiErrorPayload;
    const code = errPayload.error?.code ?? 'REQUEST_FAILED';
    const message =
      errPayload.error?.message ?? 'İşlem sırasında beklenmeyen bir hata oluştu.';
    const issues = errPayload.error?.details?.issues;
    throw new ApiClientError(response.status, code, message, issues);
  }

  return payload as T;
}

export const authApi = {
  register(body: { username: string; email: string; password: string }): Promise<AuthResponse> {
    return request<AuthResponse>('/api/auth/register', { method: 'POST', body });
  },
  login(body: { email: string; password: string }): Promise<AuthResponse> {
    return request<AuthResponse>('/api/auth/login', { method: 'POST', body });
  },
  logout(): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },
  me(): Promise<{ user: PublicUser }> {
    return request<{ user: PublicUser }>('/api/auth/me', { auth: true });
  },
};

export const decisionApi = {
  decide(intent: string): Promise<DecisionResponse> {
    return request<DecisionResponse>('/api/decide', {
      method: 'POST',
      body: { intent },
      auth: true,
    });
  },
};

export const canvasApi = {
  getCanvas(): Promise<CanvasStateResponse> {
    return request<CanvasStateResponse>('/api/canvas');
  },
  getStats(): Promise<CanvasStatsResponse> {
    return request<CanvasStatsResponse>('/api/stats');
  },
  place(body: {
    component_id: string;
    x: number;
    y: number;
    color?: AllowedColorId | null;
    badge?: AllowedBadgeId | null;
    confirmed: true;
  }): Promise<PlaceResponse> {
    return request<PlaceResponse>('/api/canvas/place', {
      method: 'POST',
      body,
      auth: true,
    });
  },
  previewOverwrite(body: {
    component_id: string;
    x: number;
    y: number;
    color?: AllowedColorId | null;
    badge?: AllowedBadgeId | null;
  }): Promise<OverwritePreviewResponse> {
    return request<OverwritePreviewResponse>('/api/canvas/overwrite/preview', {
      method: 'POST',
      body,
      auth: true,
    });
  },
  overwrite(body: {
    component_id: string;
    x: number;
    y: number;
    color?: AllowedColorId | null;
    badge?: AllowedBadgeId | null;
    confirmed: true;
  }): Promise<OverwriteResponse> {
    return request<OverwriteResponse>('/api/canvas/overwrite', {
      method: 'POST',
      body,
      auth: true,
    });
  },
};

export const tokenApi = {
  getBalance(): Promise<TokenBalanceResponse> {
    return request<TokenBalanceResponse>('/api/tokens/balance', { auth: true });
  },
  getLedger(page = 1, limit = 20): Promise<PaginatedResponse<TokenLedgerEntry>> {
    return request<PaginatedResponse<TokenLedgerEntry>>(
      `/api/tokens/ledger?page=${page}&limit=${limit}`,
      { auth: true }
    );
  },
};

export const paymentApi = {
  getPackages(): Promise<{ packages: TokenPackage[] }> {
    return request<{ packages: TokenPackage[] }>('/api/payment/packages');
  },
  createOrder(package_size: PackageSize): Promise<CreateOrderResponse> {
    return request<CreateOrderResponse>('/api/payment/create-order', {
      method: 'POST',
      body: { package_size },
      auth: true,
    });
  },
  getOrders(): Promise<{ orders: PaymentOrderRecord[] }> {
    return request<{ orders: PaymentOrderRecord[] }>('/api/payment/orders', { auth: true });
  },
  getOrderById(id: number): Promise<{ order: PaymentOrderRecord }> {
    return request<{ order: PaymentOrderRecord }>(`/api/payment/orders/${id}`, { auth: true });
  },
};
