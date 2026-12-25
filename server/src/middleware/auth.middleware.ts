import type { NextFunction, Request, Response } from 'express';
import type { AuthService, PublicUser } from '../services/auth.service.ts';
import { parseCookies, SESSION_COOKIE_NAME } from '../utils/cookies.ts';
import { AppError } from '../utils/errors.ts';
import { verifyAuthToken } from '../utils/jwt.ts';
import { MESSAGES } from '../utils/messages.ts';

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

export function createAuthMiddleware(authService: AuthService, jwtSecret: string) {
  return async function requireAuth(
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    let token: string | undefined;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      token = cookies[SESSION_COOKIE_NAME];
    }

    if (!token) {
      next(new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED));
      return;
    }

    try {
      const payload = verifyAuthToken(token, jwtSecret);
      const user = await authService.getUserById(payload.sub);
      if (!user) {
        next(new AppError(401, 'AUTH_INVALID_TOKEN', MESSAGES.AUTH_INVALID_TOKEN));
        return;
      }

      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
