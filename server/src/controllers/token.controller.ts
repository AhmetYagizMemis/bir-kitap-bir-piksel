import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { PaginationQuerySchema } from '../schemas/canvas.schema.ts';
import type { TokenService } from '../services/token.service.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

export class TokenController {
  private readonly tokenService: TokenService;

  constructor(tokenService: TokenService) {
    this.tokenService = tokenService;
  }

  public getBalance = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }
      const result = await this.tokenService.getBalance(req.user.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public getLedger = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }
      const query = PaginationQuerySchema.parse(req.query);
      const result = await this.tokenService.getLedger(req.user.id, query.page, query.limit);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
