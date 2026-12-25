import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { LoginSchema, RegisterSchema } from '../schemas/auth.schema.ts';
import type { AuthService } from '../services/auth.service.ts';
import { clearSessionCookie, setSessionCookie } from '../utils/cookies.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

export class AuthController {
  private readonly authService: AuthService;
  private readonly isProduction: boolean;
  private readonly jwtExpiresIn: string;

  constructor(authService: AuthService, isProduction: boolean, jwtExpiresIn: string) {
    this.authService = authService;
    this.isProduction = isProduction;
    this.jwtExpiresIn = jwtExpiresIn;
  }

  public register = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const input = RegisterSchema.parse(req.body);
      const result = await this.authService.register(input);
      setSessionCookie(res, result.token, {
        isProduction: this.isProduction,
        expiresIn: this.jwtExpiresIn,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };

  public login = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const input = LoginSchema.parse(req.body);
      const result = await this.authService.login(input);
      setSessionCookie(res, result.token, {
        isProduction: this.isProduction,
        expiresIn: this.jwtExpiresIn,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public logout = (_req: Request, res: Response): void => {
    clearSessionCookie(res, this.isProduction);
    res.status(200).json({ ok: true });
  };

  public me = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    if (!req.user) {
      next(new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED));
      return;
    }

    res.status(200).json({ user: req.user });
  };
}
