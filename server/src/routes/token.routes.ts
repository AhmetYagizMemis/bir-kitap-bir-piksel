import { Router, type RequestHandler } from 'express';
import { TokenController } from '../controllers/token.controller.ts';
import type { TokenService } from '../services/token.service.ts';

export function createTokenRouter(
  tokenService: TokenService,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  const controller = new TokenController(tokenService);

  router.get('/balance', requireAuth, controller.getBalance);
  router.get('/ledger', requireAuth, controller.getLedger);

  return router;
}
