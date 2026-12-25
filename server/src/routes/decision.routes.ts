import { Router, type RequestHandler } from 'express';
import { DecisionController } from '../controllers/decision.controller.ts';
import type { DecisionService } from '../services/decision.service.ts';

export function createDecisionRouter(
  decisionService: DecisionService,
  requireAuth: RequestHandler,
  decideRateLimiter: RequestHandler
): Router {
  const router = Router();
  const controller = new DecisionController(decisionService);

  router.post('/', requireAuth, decideRateLimiter, controller.decide);

  return router;
}
