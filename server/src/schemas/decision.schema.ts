import { z } from 'zod';
import {
  APPROVED_COMPONENT_IDS,
  ColorIdSchema,
} from './component.schema.ts';

export const DecideRequestSchema = z.object({
  intent: z
    .string()
    .trim()
    .min(2, 'Lütfen en az 2 karakterlik bir bağış isteği yazın.')
    .max(300, 'İstek metni en fazla 300 karakter olabilir.'),
});

export const DecisionModelOutputSchema = z
  .object({
    matched_component_id: z.enum([...APPROVED_COMPONENT_IDS, 'NONE']),
    confidence: z.number().min(0).max(1),
    unsupported_request: z.boolean(),
    color: ColorIdSchema.nullable(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.matched_component_id === 'NONE' && val.color !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'color must be null when matched_component_id is NONE',
        path: ['color'],
      });
    }
  });

export type DecideRequest = z.infer<typeof DecideRequestSchema>;
export type DecisionModelOutput = z.infer<typeof DecisionModelOutputSchema>;
