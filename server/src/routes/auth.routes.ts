import { Router, type RequestHandler } from 'express';
import { AuthController } from '../controllers/auth.controller.ts';
import type { AuthService } from '../services/auth.service.ts';

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler,
  authRateLimiter: RequestHandler,
  cookieOptions: { isProduction: boolean; jwtExpiresIn: string }
): Router {
  const router = Router();
  const controller = new AuthController(
    authService,
    cookieOptions.isProduction,
    cookieOptions.jwtExpiresIn
  );

  router.post('/register', authRateLimiter, controller.register);
  router.post('/login', authRateLimiter, controller.login);
  router.post('/logout', controller.logout);
  router.get('/me', requireAuth, controller.me);

  return router;
}
