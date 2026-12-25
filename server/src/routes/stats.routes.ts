import { Router } from 'express';
import { CanvasController } from '../controllers/canvas.controller.ts';
import type { CanvasService } from '../services/canvas.service.ts';

export function createStatsRouter(canvasService: CanvasService): Router {
  const router = Router();
  const controller = new CanvasController(canvasService);

  router.get('/', controller.getStats);

  return router;
}
