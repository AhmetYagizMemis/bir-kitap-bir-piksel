import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { DecideRequestSchema } from '../schemas/decision.schema.ts';
import type { DecisionService } from '../services/decision.service.ts';

export class DecisionController {
  private readonly decisionService: DecisionService;

  constructor(decisionService: DecisionService) {
    this.decisionService = decisionService;
  }

  public decide = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const input = DecideRequestSchema.parse(req.body);
      const result = await this.decisionService.decide(input.intent);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
