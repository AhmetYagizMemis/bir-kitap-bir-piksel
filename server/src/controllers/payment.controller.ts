import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { CreatePaymentOrderSchema } from '../schemas/payment.schema.ts';
import type { PaymentService } from '../services/payment.service.ts';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

const OrderIdParamSchema = z.coerce.number().int().positive();

export class PaymentController {
  private readonly paymentService: PaymentService;

  constructor(paymentService: PaymentService) {
    this.paymentService = paymentService;
  }

  public getPackages = (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const packages = this.paymentService.getPackages();
      res.status(200).json({ packages });
    } catch (err) {
      next(err);
    }
  };

  public createOrder = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }

      const input = CreatePaymentOrderSchema.parse(req.body);
      const result = await this.paymentService.createOrder(req.user.id, input.package_size);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };

  public getOrders = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }

      const orders = await this.paymentService.getUserOrders(req.user.id);
      res.status(200).json({ orders });
    } catch (err) {
      next(err);
    }
  };

  public getOrderById = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'AUTH_UNAUTHORIZED', MESSAGES.AUTH_UNAUTHORIZED);
      }

      const orderId = OrderIdParamSchema.parse(req.params.id);
      const order = await this.paymentService.getOrderByIdForUser(req.user.id, orderId);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  };

  public shopierWebhook = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const resBase64 = typeof body.res === 'string' ? body.res : undefined;
      const hash = typeof body.hash === 'string' ? body.hash : undefined;
      const isMockHeader =
        req.headers['x-mock-webhook'] === 'true' || req.headers['x-mock-webhook'] === '1';

      await this.paymentService.processShopierWebhook({
        resBase64,
        hash,
        isMockHeader,
      });

      // Official Shopier OSB protocol expects exact plain-text "success" response
      res.status(200).type('text/plain').send('success');
    } catch (err) {
      next(err);
    }
  };
}
