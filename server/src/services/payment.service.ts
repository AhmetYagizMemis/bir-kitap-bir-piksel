import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AppEnv } from '../config/env.ts';
import { withTransaction } from '../database/db.ts';
import type { PackageSize } from '../schemas/payment.schema.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';
import {
  decodeShopierOsbPayload,
  extractOrderRef,
  isShopierPaymentSuccessful,
  isShopierTestNotification,
  normalizeShopierCurrency,
  pricesMatchInMinorUnits,
  verifyShopierOsbSignature,
} from '../utils/shopier.ts';
import type { TokenService } from './token.service.ts';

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
  private readonly db: DatabaseSync;
  private readonly tokenService: TokenService;
  private readonly env: Readonly<AppEnv>;

  constructor(db: DatabaseSync, tokenService: TokenService, env: Readonly<AppEnv>) {
    this.db = db;
    this.tokenService = tokenService;
    this.env = env;
  }

  private getPackageLink(pkg: TokenPackageDefinition): string | null {
    const raw = this.env[pkg.envLinkKey];
    if (!isValidHttpsUrl(raw)) {
      return null;
    }
    return raw.trim();
  }

  private writeAuditLog(params: {
    eventType: string;
    orderRef?: string | null;
    shopierOrderId?: string | null;
    userId?: number | null;
    status: string;
    details: Record<string, unknown>;
  }): void {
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

  public createOrder(userId: number, packageSize: PackageSize): CreateOrderResult {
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

    const order = withTransaction(this.db, () => {
      const insertRes = this.db
        .prepare(
          `INSERT INTO payments (user_id, order_ref, package_size, amount, status)
           VALUES (?, ?, ?, 0, 'pending')`
        )
        .run(userId, orderRef, pkg.tokens);

      const orderId = Number(insertRes.lastInsertRowid);

      this.writeAuditLog({
        eventType: 'order_created',
        orderRef,
        userId,
        status: 'pending',
        details: { package_size: pkg.tokens },
      });

      return this.db
        .prepare(
          `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
           FROM payments WHERE id = ?`
        )
        .get(orderId) as unknown as PaymentOrderRecord;
    });

    return {
      order,
      payment_url: paymentUrl,
      order_ref: order.order_ref,
      instructions: `${MESSAGES.PAYMENT_NOTE_INSTRUCTION} ${order.order_ref}`,
    };
  }

  public getUserOrders(userId: number): PaymentOrderRecord[] {
    return this.db
      .prepare(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM payments
         WHERE user_id = ?
         ORDER BY id DESC`
      )
      .all(userId) as unknown as PaymentOrderRecord[];
  }

  public getOrderByIdForUser(userId: number, orderId: number): PaymentOrderRecord {
    const row = this.db
      .prepare(
        `SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status, processed_at, created_at
         FROM payments
         WHERE id = ?`
      )
      .get(orderId) as unknown as PaymentOrderRecord | undefined;

    if (!row) {
      throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
    }

    if (row.user_id !== userId) {
      throw new AppError(403, 'PAYMENT_ORDER_FORBIDDEN', MESSAGES.PAYMENT_ORDER_FORBIDDEN);
    }

    return row;
  }

  public processShopierWebhook(params: {
    resBase64?: string;
    hash?: string;
    isMockHeader?: boolean;
  }): WebhookProcessResult {
    const { resBase64, hash, isMockHeader } = params;

    // 1. Block mock/test headers in production immediately
    if (this.env.NODE_ENV === 'production' && isMockHeader) {
      this.writeAuditLog({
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

    // 2. Verify OSB credentials are configured
    if (!this.env.SHOPIER_OSB_USERNAME || !this.env.SHOPIER_OSB_KEY) {
      throw new AppError(
        503,
        'PAYMENT_WEBHOOK_MISCONFIGURED',
        MESSAGES.PAYMENT_WEBHOOK_MISCONFIGURED
      );
    }

    // 3. Validate required POST parameters
    if (!resBase64 || !hash) {
      this.writeAuditLog({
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

    // 4. Constant-time HMAC-SHA256 verification per official Shopier OSB protocol
    const signatureValid = verifyShopierOsbSignature(
      resBase64,
      hash,
      this.env.SHOPIER_OSB_USERNAME,
      this.env.SHOPIER_OSB_KEY
    );

    if (!signatureValid) {
      this.writeAuditLog({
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

    // 5. Decode and validate Base64 JSON payload
    const payload = decodeShopierOsbPayload(resBase64);
    if (!payload) {
      this.writeAuditLog({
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

    // 6. Block Shopier test/mock notifications in production
    if (this.env.NODE_ENV === 'production' && isShopierTestNotification(payload)) {
      this.writeAuditLog({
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
      this.writeAuditLog({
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

    // 7. Atomic transaction for idempotency check, user/order verification, payment update, and token credit
    return withTransaction(this.db, () => {
      // Idempotency check A: same shopier_order_id already processed
      const existingByShopierId = this.db
        .prepare(
          'SELECT id, user_id, order_ref, shopier_order_id, package_size, status FROM payments WHERE shopier_order_id = ?'
        )
        .get(payload.orderid) as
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
        this.writeAuditLog({
          eventType: 'webhook_idempotent_duplicate',
          orderRef: existingByShopierId.order_ref,
          shopierOrderId: payload.orderid,
          userId: existingByShopierId.user_id,
          status: 'ignored_duplicate',
          details: { existing_status: existingByShopierId.status },
        });
        return {
          status: 'idempotent_duplicate',
          order_ref: existingByShopierId.order_ref,
          shopier_order_id: payload.orderid,
          tokens_credited: 0,
        };
      }

      // Lookup pending order by order_ref
      const payment = this.db
        .prepare(
          'SELECT id, user_id, order_ref, shopier_order_id, package_size, amount, status FROM payments WHERE order_ref = ?'
        )
        .get(orderRef) as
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
        this.writeAuditLog({
          eventType: 'webhook_order_not_found',
          orderRef,
          shopierOrderId: payload.orderid,
          status: 'rejected',
          details: { reason: 'unknown_order_ref' },
        });
        throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', MESSAGES.PAYMENT_ORDER_NOT_FOUND);
      }

      // Idempotency check B: same order_ref already paid under a DIFFERENT shopier_order_id
      if (payment.status === 'paid') {
        this.writeAuditLog({
          eventType: 'webhook_order_ref_conflict',
          orderRef,
          shopierOrderId: payload.orderid,
          userId: payment.user_id,
          status: 'rejected',
          details: { existing_shopier_order_id: payment.shopier_order_id },
        });
        throw new AppError(409, 'PAYMENT_ALREADY_PROCESSED', MESSAGES.PAYMENT_ALREADY_PROCESSED);
      }

      // Verify owning user exists and matches buyer email (when email is supplied by Shopier)
      const user = this.db
        .prepare('SELECT id, email FROM users WHERE id = ?')
        .get(payment.user_id) as { id: number; email: string } | undefined;

      if (!user || (payload.email && payload.email !== user.email.toLowerCase())) {
        this.writeAuditLog({
          eventType: 'webhook_user_mismatch',
          orderRef,
          shopierOrderId: payload.orderid,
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

      // Check payment success status (explicit failed status or non-positive/missing price)
      if (payload.status !== undefined && !isShopierPaymentSuccessful(payload)) {
        this.db
          .prepare(
            `UPDATE payments
             SET status = 'failed', amount = ?, processed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE id = ? AND status = 'pending'`
          )
          .run(payload.price ?? 0, payment.id);

        this.writeAuditLog({
          eventType: 'webhook_payment_failed',
          orderRef,
          shopierOrderId: payload.orderid,
          userId: payment.user_id,
          status: 'failed',
          details: { payload_status: payload.status ?? null, price: payload.price },
        });

        return {
          status: 'failed_payment',
          order_ref: orderRef,
          shopier_order_id: payload.orderid,
          tokens_credited: 0,
        };
      }

      // Authoritative token package lookup from server DB (never trust payload token amount)
      const pkg = TOKEN_PACKAGES[payment.package_size];
      if (!pkg) {
        throw new AppError(500, 'PAYMENT_INVALID_PACKAGE', MESSAGES.INTERNAL_ERROR);
      }

      // Verify server-configured expected price for this package
      const expectedPrice = this.env[pkg.envPriceKey];
      if (!Number.isFinite(expectedPrice) || expectedPrice <= 0) {
        this.writeAuditLog({
          eventType: 'webhook_price_not_configured',
          orderRef,
          shopierOrderId: payload.orderid,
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

      // Verify paid price is present and matches expected package price exactly (minor units)
      if (payload.price === null || !pricesMatchInMinorUnits(payload.price, expectedPrice)) {
        this.writeAuditLog({
          eventType: 'webhook_price_mismatch',
          orderRef,
          shopierOrderId: payload.orderid,
          userId: payment.user_id,
          status: 'rejected',
          details: { received_price: payload.price, expected_price: expectedPrice },
        });
        throw new AppError(400, 'PAYMENT_PRICE_MISMATCH', MESSAGES.PAYMENT_PRICE_MISMATCH);
      }

      // Verify currency matches server-configured Shopier OSB currency (default 0 = TL/TRY)
      const expectedCurrency = normalizeShopierCurrency(this.env.SHOPIER_CURRENCY) ?? '0';
      const receivedCurrency = normalizeShopierCurrency(payload.currency);
      if (!receivedCurrency || receivedCurrency !== expectedCurrency) {
        this.writeAuditLog({
          eventType: 'webhook_currency_mismatch',
          orderRef,
          shopierOrderId: payload.orderid,
          userId: payment.user_id,
          status: 'rejected',
          details: { received_currency: payload.currency ?? null, expected_currency: expectedCurrency },
        });
        throw new AppError(
          400,
          'PAYMENT_CURRENCY_MISMATCH',
          MESSAGES.PAYMENT_CURRENCY_MISMATCH
        );
      }

      // Update payment record to paid
      this.db
        .prepare(
          `UPDATE payments
           SET shopier_order_id = ?, amount = ?, status = 'paid',
               processed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ? AND status = 'pending'`
        )
        .run(payload.orderid, payload.price, payment.id);

      // Atomically credit tokens and append immutable purchase ledger row
      const newBalance = this.tokenService.applyMutationInTx({
        userId: payment.user_id,
        amount: pkg.tokens,
        transactionType: 'purchase',
        referenceId: `payment:${orderRef}:${payload.orderid}`,
        description: `Shopier token yükleme (+${pkg.tokens} Token) — Sipariş: ${payload.orderid}`,
      });

      this.writeAuditLog({
        eventType: 'webhook_payment_paid',
        orderRef,
        shopierOrderId: payload.orderid,
        userId: payment.user_id,
        status: 'paid',
        details: {
          tokens_credited: pkg.tokens,
          amount: payload.price,
          new_balance: newBalance,
          istest: isShopierTestNotification(payload),
        },
      });

      return {
        status: 'processed',
        order_ref: orderRef,
        shopier_order_id: payload.orderid,
        tokens_credited: pkg.tokens,
      };
    });
  }
}
