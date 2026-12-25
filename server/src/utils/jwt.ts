import jwt, { type SignOptions } from 'jsonwebtoken';
import { AppError } from './errors.ts';
import { MESSAGES } from './messages.ts';

export interface AuthTokenPayload {
  sub: number;
  username: string;
}

export function signAuthToken(
  payload: AuthTokenPayload,
  secret: string,
  expiresIn: string
): string {
  if (!secret || secret.trim().length < 16) {
    throw new Error('JWT_SECRET must be configured and at least 16 characters long.');
  }

  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };

  return jwt.sign({ sub: payload.sub, username: payload.username }, secret, options);
}

export function verifyAuthToken(token: string, secret: string): AuthTokenPayload {
  if (!secret || secret.trim().length < 16) {
    throw new AppError(500, 'AUTH_MISCONFIGURED', MESSAGES.INTERNAL_ERROR);
  }

  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'number' ||
      typeof (decoded as Record<string, unknown>).username !== 'string'
    ) {
      throw new AppError(401, 'AUTH_INVALID_TOKEN', MESSAGES.AUTH_INVALID_TOKEN);
    }

    return {
      sub: decoded.sub,
      username: (decoded as Record<string, unknown>).username as string,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(401, 'AUTH_INVALID_TOKEN', MESSAGES.AUTH_INVALID_TOKEN);
  }
}
