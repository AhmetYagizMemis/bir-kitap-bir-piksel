import crypto from 'node:crypto';
import type { AppEnv } from '../config/env.ts';
import type { AppRepository } from '../database/repositories/repository.interface.ts';
import type { PackageSize } from '../schemas/payment.schema.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';
import {
  decodeShopierOsbPayload,
  extractOrderRef,
  isShopierPaymentSuccessful,
  isShopierTestNotification,
  normalizeShopierCurrency,
  verifyShopierOsbSignature,
} from '../utils/shopier.ts';

export interface TokenPackageDefinition {
  readonly id: PackageSize;
  readonly tokens: PackageSize;
  readonly label: string;
  readonly envLinkKey: 'SHOPIER_LINK_10' | 'SHOPIER_LINK_25' | 'SHOPIER_LINK_50';
  readonly envPriceKey: 'SHOPIER_PRICE_10' | 'SHOPIER_PRICE_25' | 'SHOPIER_PRICE_50';
}

export const TOKEN_PACKAGES: Readonly<Record<PackageSize, TokenPackageDefinition>> = Object.freeze({
  10: Object.freeze({
    id: 10,
    tokens: 10,
    label: '+10 Token',
    envLinkKey: 'SHOPIER_LINK_10',
    envPriceKey: 'SHOPIER_PRICE_10',
  }),
  25: Object.freeze({
    id: 25,
    tokens: 25,
    label: '+25 Token',
    envLinkKey: 'SHOPIER_LINK_25',
    envPriceKey: 'SHOPIER_PRICE_25',
  }),
  50: Object.freeze({
    id: 50,
    tokens: 50,
    label: '+50 Token',
    envLinkKey: 'SHOPIER_LINK_50',
    envPriceKey: 'SHOPIER_PRICE_50',
  }),
});

export interface PublicTokenPackage {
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

export interface CreateOrderResult {
  order: PaymentOrderRecord;
  payment_url: string;
  order_ref: string;
  instructions: string;
}

export interface WebhookProcessResult {
  status: 'processed' | 'idempotent_duplicate' | 'failed_payment';
  order_ref: string;
  shopier_order_id: string;
  tokens_credited: number;
}

function isValidHttpsUrl(urlStr: string): boolean {
  if (!urlStr || urlStr.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export class PaymentService {
  private readonly repo: AppRepository;
  private readonly env: Readonly<AppEnv>;

  constructor(repo: AppRepository, env: Readonly<AppEnv>) {
    this.repo = repo;
    this.env = env;
  }

  private getPackageLink(pkg: TokenPackageDefinition): string | null {
    const raw = this.env[pkg.envLinkKey];
    if (!isValidHttpsUrl(raw)) {
      return null;
    }
    return raw.trim();
  }

  public getPackages(): PublicTokenPackage[] {
    return ([10, 25, 50] as const).map((size) => {
      const pkg = TOKEN_PACKAGES[size];
      return {
        id: pkg.id,
        tokens: pkg.tokens,
        label: pkg.label,
        available: this.getPackageLink(pkg) !== null,
      };
    });
  }

  public async createOrder(
    userId: number,
    packageSize: PackageSize
  ): Promise<CreateOrderResult> {
    const pkg = TOKEN_PACKAGES[packageSize];
    if (!pkg) {
      throw new AppError(400, 'PAYMENT_INVALID_PACKAGE', MESSAGES.PAYMENT_INVALID_PACKAGE);
    }

    const paymentUrl = this.getPackageLink(pkg);
    if (!paymentUrl) {
      throw new AppError(
        503,
        'PAYMENT_LINK_NOT_CONFIGURED',
        MESSAGES.PAYMENT_LINK_NOT_CONFIGURED
      );
    }

    const orderRef = `BKBP-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const order = await this.repo.createPendingOrder({
      userId,
      orderRef,
      packageSize: pkg.tokens,
    });

    return {
      order,
      payment_url: paymentUrl,
      order_ref: order.order_ref,
      instructions: `${MESSAGES.PAYMENT_NOTE_INSTRUCTION} ${order.order_ref}`,
    };
  }

  public async getUserOrders(userId: number): Promise<PaymentOrderRecord[]> {
    return this.repo.getUserOrders(userId);
  }

  public async getOrderByIdForUser(
    userId: number,
    orderId: number
  ): Promise<PaymentOrderRecord> {
    const row = await this.repo.getOrderById(orderId);
    if (!row) {
      throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
    }

    if (row.user_id !== userId) {
      throw new AppError(403, 'PAYMENT_ORDER_FORBIDDEN', MESSAGES.PAYMENT_ORDER_FORBIDDEN);
    }

    return row;
  }

  public async processShopierWebhook(params: {
    resBase64?: string;
    hash?: string;
    isMockHeader?: boolean;
  }): Promise<WebhookProcessResult> {
    const { resBase64, hash, isMockHeader } = params;

    if (this.env.NODE_ENV === 'production' && isMockHeader) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_mock_blocked',
        status: 'rejected',
        details: { reason: 'mock_header_in_production' },
      });
      throw new AppError(
        403,
        'PAYMENT_WEBHOOK_TEST_BLOCKED',
        MESSAGES.PAYMENT_WEBHOOK_TEST_BLOCKED
      );
    }

    if (!this.env.SHOPIER_OSB_USERNAME || !this.env.SHOPIER_OSB_KEY) {
      throw new AppError(
        503,
        'PAYMENT_WEBHOOK_MISCONFIGURED',
        MESSAGES.PAYMENT_WEBHOOK_MISCONFIGURED
      );
    }

    if (!resBase64 || !hash) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_missing_params',
        status: 'rejected',
        details: { has_res: Boolean(resBase64), has_hash: Boolean(hash) },
      });
      throw new AppError(
        400,
        'PAYMENT_WEBHOOK_MISSING_PARAMS',
        MESSAGES.PAYMENT_WEBHOOK_MISSING_PARAMS
      );
    }

    const signatureValid = verifyShopierOsbSignature(
      resBase64,
      hash,
      this.env.SHOPIER_OSB_USERNAME,
      this.env.SHOPIER_OSB_KEY
    );

    if (!signatureValid) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_invalid_signature',
        status: 'rejected',
        details: { reason: 'hmac_mismatch' },
      });
      throw new AppError(
        401,
        'PAYMENT_WEBHOOK_INVALID_SIGNATURE',
        MESSAGES.PAYMENT_WEBHOOK_INVALID_SIGNATURE
      );
    }

    const payload = decodeShopierOsbPayload(resBase64);
    if (!payload) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_invalid_payload',
        status: 'rejected',
        details: { reason: 'base64_or_json_parse_failed' },
      });
      throw new AppError(
        400,
        'PAYMENT_WEBHOOK_INVALID_PAYLOAD',
        MESSAGES.PAYMENT_WEBHOOK_INVALID_PAYLOAD
      );
    }

    if (this.env.NODE_ENV === 'production' && isShopierTestNotification(payload)) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_test_mode_blocked',
        shopierOrderId: payload.orderid,
        status: 'rejected',
        details: { reason: 'istest_in_production' },
      });
      throw new AppError(
        403,
        'PAYMENT_WEBHOOK_TEST_BLOCKED',
        MESSAGES.PAYMENT_WEBHOOK_TEST_BLOCKED
      );
    }

    const orderRef = extractOrderRef(payload.customernote);
    if (!orderRef) {
      await this.repo.writePaymentAuditLog({
        eventType: 'webhook_missing_order_ref',
        shopierOrderId: payload.orderid,
        status: 'rejected',
        details: { reason: 'order_ref_not_found_in_customernote' },
      });
      throw new AppError(
        400,
        'PAYMENT_WEBHOOK_INVALID_PAYLOAD',
        MESSAGES.PAYMENT_WEBHOOK_INVALID_PAYLOAD
      );
    }

    const expectedCurrency = normalizeShopierCurrency(this.env.SHOPIER_CURRENCY) ?? '0';

    return this.repo.processShopierWebhookAtomic({
      orderRef,
      shopierOrderId: payload.orderid,
      buyerEmail: payload.email,
      paidPrice: payload.price,
      currency: payload.currency,
      payloadStatus: payload.status,
      isPaymentSuccess: isShopierPaymentSuccessful(payload),
      isTest: isShopierTestNotification(payload),
      expectedCurrency,
      resolvePackage: (packageSize) => {
        const pkg = TOKEN_PACKAGES[packageSize];
        if (!pkg) return null;
        return {
          tokens: pkg.tokens,
          expectedPrice: this.env[pkg.envPriceKey],
        };
      },
    });
  }
}
