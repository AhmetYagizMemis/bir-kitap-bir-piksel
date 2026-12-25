import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import cors from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { REPO_ROOT, type AppEnv } from './config/env.ts';
import { PgRepository } from './database/repositories/pg.repository.ts';
import type { AppRepository } from './database/repositories/repository.interface.ts';
import { SqliteRepository } from './database/repositories/sqlite.repository.ts';
import { createAuthMiddleware } from './middleware/auth.middleware.ts';
import { createCsrfOriginMiddleware } from './middleware/csrf.middleware.ts';
import { errorHandler } from './middleware/error.middleware.ts';
import { createAuthRouter } from './routes/auth.routes.ts';
import { createCanvasRouter } from './routes/canvas.routes.ts';
import { createDecisionRouter } from './routes/decision.routes.ts';
import { createPaymentRouter } from './routes/payment.routes.ts';
import { createStatsRouter } from './routes/stats.routes.ts';
import { createTokenRouter } from './routes/token.routes.ts';
import { AuthService } from './services/auth.service.ts';
import { CanvasService } from './services/canvas.service.ts';
import {
  DecisionService,
  GeminiDecisionProvider,
  type DecisionProvider,
} from './services/decision.service.ts';
import { PaymentService } from './services/payment.service.ts';
import { TokenService } from './services/token.service.ts';
import { AppError } from './utils/errors.ts';
import { MESSAGES } from './utils/messages.ts';

export interface CreateAppOptions {
  repo?: AppRepository;
  pool?: Pool;
  db?: DatabaseSync;
  env: Readonly<AppEnv>;
  decisionProvider?: DecisionProvider;
  disableRateLimit?: boolean;
}

const noopMiddleware: RequestHandler = (_req, _res, next) => next();

function makeRateLimiter(windowMs: number, limit: number, disabled?: boolean): RequestHandler {
  if (disabled) {
    return noopMiddleware;
  }
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: MESSAGES.RATE_LIMIT_EXCEEDED,
      },
    },
  });
}

export function createApp(options: CreateAppOptions): Express {
  const { env, disableRateLimit } = options;

  const repo: AppRepository =
    options.repo ??
    (options.pool
      ? new PgRepository(options.pool)
      : options.db
        ? new SqliteRepository(options.db)
        : (() => {
            throw new Error('createApp requires one of: pool (PostgreSQL), repo, or db (SQLite).');
          })());

  if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 16) {
    throw new Error('JWT_SECRET environment variable must be at least 16 characters.');
  }

  const app = express();

  if (env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '32kb' }));

  const globalLimiter = makeRateLimiter(15 * 60 * 1000, 300, disableRateLimit);
  const authLimiter = makeRateLimiter(15 * 60 * 1000, 30, disableRateLimit);
  const decideLimiter = makeRateLimiter(60 * 1000, 20, disableRateLimit);
  const paymentLimiter = makeRateLimiter(15 * 60 * 1000, 60, disableRateLimit);

  app.use('/api', globalLimiter);
  app.use('/api', createCsrfOriginMiddleware(env.CORS_ORIGIN));

  const authService = new AuthService(repo, env.JWT_SECRET, env.JWT_EXPIRES_IN);
  const requireAuth = createAuthMiddleware(authService, env.JWT_SECRET);

  const tokenService = new TokenService(repo);
  const canvasService = new CanvasService(
    repo,
    tokenService,
    env.CANVAS_COLUMNS,
    env.CANVAS_ROWS
  );
  const paymentService = new PaymentService(repo, env);

  const decisionProvider =
    options.decisionProvider ??
    new GeminiDecisionProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL, env.GEMINI_TIMEOUT_MS);
  const decisionService = new DecisionService(decisionProvider);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(
    '/api/auth',
    createAuthRouter(authService, requireAuth, authLimiter, {
      isProduction: env.NODE_ENV === 'production',
      jwtExpiresIn: env.JWT_EXPIRES_IN,
    })
  );
  app.use('/api/decide', createDecisionRouter(decisionService, requireAuth, decideLimiter));
  app.use('/api/canvas', createCanvasRouter(canvasService, requireAuth));
  app.use('/api/tokens', createTokenRouter(tokenService, requireAuth));
  app.use('/api/payment', createPaymentRouter(paymentService, requireAuth, paymentLimiter));
  app.use('/api/stats', createStatsRouter(canvasService));

  // Optional single-server static frontend serving in production
  const distDir = path.join(REPO_ROOT, 'dist');
  if (env.SERVE_FRONTEND_DIST && fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', MESSAGES.NOT_FOUND));
  });

  app.use(errorHandler);

  return app;
}
