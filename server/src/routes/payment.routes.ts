import { Router, type RequestHandler } from 'express';
import { PaymentController } from '../controllers/payment.controller.ts';
import type { PaymentService } from '../services/payment.service.ts';

export function createPaymentRouter(
  paymentService: PaymentService,
  requireAuth: RequestHandler,
  paymentRateLimiter: RequestHandler
): Router {
  const router = Router();
  const controller = new PaymentController(paymentService);

  router.get('/packages', controller.getPackages);
  router.post('/create-order', requireAuth, paymentRateLimiter, controller.createOrder);
  router.get('/orders', requireAuth, controller.getOrders);
  router.get('/orders/:id', requireAuth, controller.getOrderById);
  router.post('/shopier-webhook', paymentRateLimiter, controller.shopierWebhook);

  return router;
}
