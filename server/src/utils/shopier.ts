import crypto from 'node:crypto';

export interface ShopierOsbOrderPayload {
  orderid: string;
  email?: string;
  price: number | null;
  currency?: string | number;
  buyername?: string;
  buyersurname?: string;
  productid?: string;
  productcount?: number;
  customernote?: string;
  status?: string | number | boolean;
  istest?: string | number | boolean;
}

/**
 * Official Shopier OSB (Otomatik Sipariş Bildirimi) HMAC-SHA256 signature calculation:
 *   hash = HMAC-SHA256(res + osb_username, osb_key) as lowercase hex.
 */
export function computeShopierOsbHash(
  resBase64: string,
  osbUsername: string,
  osbKey: string
): string {
  return crypto
    .createHmac('sha256', osbKey)
    .update(`${resBase64}${osbUsername}`, 'utf8')
    .digest('hex');
}

/**
 * Constant-time (timing-safe) verification of Shopier OSB HMAC-SHA256 signature.
 */
export function verifyShopierOsbSignature(
  resBase64: string,
  receivedHash: string,
  osbUsername: string,
  osbKey: string
): boolean {
  if (!resBase64 || !receivedHash || !osbUsername || !osbKey) {
    return false;
  }

  const normalizedReceived = receivedHash.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedReceived)) {
    return false;
  }

  const expectedHex = computeShopierOsbHash(resBase64, osbUsername, osbKey);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(normalizedReceived, 'hex');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Decodes Shopier OSB base64 `res` string into a validated payload object.
 */
export function decodeShopierOsbPayload(resBase64: string): ShopierOsbOrderPayload | null {
  try {
    const decodedJson = Buffer.from(resBase64, 'base64').toString('utf8');
    const parsed: unknown = JSON.parse(decodedJson);

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const obj = parsed as Record<string, unknown>;
    const rawOrderId = obj.orderid;
    if (
      (typeof rawOrderId !== 'string' && typeof rawOrderId !== 'number') ||
      String(rawOrderId).trim().length === 0
    ) {
      return null;
    }

    let parsedPrice: number | null = null;
    if (obj.price !== undefined && obj.price !== null && String(obj.price).trim() !== '') {
      const normalizedPrice = String(obj.price).trim().replace(',', '.');
      const num = Number(normalizedPrice);
      if (!Number.isFinite(num) || num < 0) {
        return null;
      }
      parsedPrice = num;
    }

    return {
      orderid: String(rawOrderId).trim(),
      email: typeof obj.email === 'string' ? obj.email.trim().toLowerCase() : undefined,
      price: parsedPrice,
      currency:
        typeof obj.currency === 'string' || typeof obj.currency === 'number'
          ? obj.currency
          : undefined,
      buyername: typeof obj.buyername === 'string' ? obj.buyername : undefined,
      buyersurname: typeof obj.buyersurname === 'string' ? obj.buyersurname : undefined,
      productid:
        typeof obj.productid === 'string' || typeof obj.productid === 'number'
          ? String(obj.productid)
          : undefined,
      productcount:
        obj.productcount !== undefined && Number.isFinite(Number(obj.productcount))
          ? Number(obj.productcount)
          : undefined,
      customernote: typeof obj.customernote === 'string' ? obj.customernote : undefined,
      status:
        typeof obj.status === 'string' ||
        typeof obj.status === 'number' ||
        typeof obj.status === 'boolean'
          ? obj.status
          : undefined,
      istest:
        typeof obj.istest === 'string' ||
        typeof obj.istest === 'number' ||
        typeof obj.istest === 'boolean'
          ? obj.istest
          : undefined,
    };
  } catch {
    return null;
  }
}

export function isShopierTestNotification(payload: ShopierOsbOrderPayload): boolean {
  return payload.istest === 1 || payload.istest === '1' || payload.istest === true;
}

export function normalizeShopierCurrency(currency?: string | number): string | null {
  if (currency === undefined || currency === null) {
    return null;
  }
  const raw = String(currency).trim().toUpperCase();
  if (raw === '0' || raw === 'TRY' || raw === 'TL') return '0';
  if (raw === '1' || raw === 'USD') return '1';
  if (raw === '2' || raw === 'EUR') return '2';
  return raw.length > 0 ? raw : null;
}

export function pricesMatchInMinorUnits(paid: number, expected: number): boolean {
  if (!Number.isFinite(paid) || !Number.isFinite(expected) || paid <= 0 || expected <= 0) {
    return false;
  }
  return Math.round(paid * 100) === Math.round(expected * 100);
}

export function isShopierPaymentSuccessful(payload: ShopierOsbOrderPayload): boolean {
  if (payload.price === null || payload.price <= 0) {
    return false;
  }
  if (payload.status === undefined) {
    // Standard Shopier OSB notifications are only dispatched for completed orders when status is omitted
    return true;
  }
  if (typeof payload.status === 'boolean') {
    return payload.status === true;
  }
  if (typeof payload.status === 'number') {
    return payload.status === 1;
  }
  const normalized = payload.status.trim().toLowerCase();
  return normalized === 'success' || normalized === 'paid' || normalized === 'completed' || normalized === '1';
}

export function extractOrderRef(customerNote?: string): string | null {
  if (!customerNote) {
    return null;
  }
  const match = customerNote.match(/BKBP-[A-F0-9]{16}/i);
  return match ? match[0].toUpperCase() : null;
}
