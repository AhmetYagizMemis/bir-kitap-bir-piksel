import { Router, type RequestHandler } from 'express';
import { CanvasController } from '../controllers/canvas.controller.ts';
import type { CanvasService } from '../services/canvas.service.ts';

export function createCanvasRouter(
  canvasService: CanvasService,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  const controller = new CanvasController(canvasService);

  router.get('/', controller.getCanvas);
  router.get('/history', controller.getHistory);
  router.post('/place', requireAuth, controller.place);
  router.post('/overwrite/preview', requireAuth, controller.previewOverwrite);
  router.post('/overwrite', requireAuth, controller.overwrite);

  return router;
}
