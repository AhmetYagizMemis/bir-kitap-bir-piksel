import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import {
  CanvasOverwritePreviewSchema,
  CanvasOverwriteSchema,
  CanvasPlaceSchema,
  PaginationQuerySchema,
} from '../schemas/canvas.schema.ts';
import type { CanvasService } from '../services/canvas.service.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

export class CanvasController {
  private readonly canvasService: CanvasService;

  constructor(canvasService: CanvasService) {
    this.canvasService = canvasService;
  }

  public getCanvas = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.canvasService.getCanvas();
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public place = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }
      const input = CanvasPlaceSchema.parse(req.body);
      const result = await this.canvasService.place(req.user.id, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };

  public previewOverwrite = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }
      const input = CanvasOverwritePreviewSchema.parse(req.body);
      const result = await this.canvasService.previewOverwrite(req.user.id, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public overwrite = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }
      const input = CanvasOverwriteSchema.parse(req.body);
      const result = await this.canvasService.overwrite(req.user.id, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public getHistory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = PaginationQuerySchema.parse(req.query);
      const result = await this.canvasService.getHistory(query.page, query.limit);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public getStats = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.canvasService.getStats();
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
