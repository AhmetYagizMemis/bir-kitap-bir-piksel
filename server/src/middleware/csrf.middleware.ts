import type { NextFunction, Request, Response } from 'express';
import { parseCookies, SESSION_COOKIE_NAME } from '../utils/cookies.ts';
import { AppError } from '../utils/errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractOrigin(value?: string): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Defense-in-depth Origin/Referer check for cookie-authenticated state-changing requests.
 * Complements SameSite=Lax without breaking Bearer API clients or HMAC-signed Shopier webhooks.
 */
export function createCsrfOriginMiddleware(allowedOriginsRaw: string) {
  const allowedOrigins = new Set(
    allowedOriginsRaw
      .split(',')
      .map((o) => extractOrigin(o.trim()))
      .filter((o): o is string => Boolean(o))
  );

  return function verifyCsrfOrigin(req: Request, _res: Response, next: NextFunction): void {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    // Shopier webhook uses HMAC-SHA256 signature verification, never browser cookies
    if (req.path === '/payment/shopier-webhook') {
      next();
      return;
    }

    // Bearer-authenticated API requests are not vulnerable to ambient cookie CSRF
    if (req.headers.authorization?.startsWith('Bearer ')) {
      next();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    if (!cookies[SESSION_COOKIE_NAME]) {
      next();
      return;
    }

    const requestOrigin =
      extractOrigin(req.headers.origin) ?? extractOrigin(req.headers.referer);

    const host = req.headers.host;
    const sameHostHttp = host ? `http://${host}` : null;
    const sameHostHttps = host ? `https://${host}` : null;

    if (
      !requestOrigin ||
      (!allowedOrigins.has(requestOrigin) &&
        requestOrigin !== sameHostHttp &&
        requestOrigin !== sameHostHttps)
    ) {
      next(
        new AppError(
          403,
          'CSRF_ORIGIN_MISMATCH',
          'Geçersiz istek kaynağı nedeniyle işlem reddedildi.'
        )
      );
      return;
    }

    next();
  };
}
