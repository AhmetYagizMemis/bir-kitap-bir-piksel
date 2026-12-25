import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.ts';
import { MESSAGES } from '../utils/messages.ts';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: MESSAGES.VALIDATION_ERROR,
        details: {
          issues: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
      },
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: MESSAGES.INVALID_JSON,
      },
    });
    return;
  }

  // Structured, secret-free server error log (never logs headers, cookies, tokens, or body)
  console.error(
    JSON.stringify({
      level: 'error',
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.path,
      status: 500,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    })
  );

  // Never expose internal error messages or stack traces to the client
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: MESSAGES.INTERNAL_ERROR,
    },
  });
}
