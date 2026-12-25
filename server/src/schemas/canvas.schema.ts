import { z } from 'zod';
import {
  BadgeIdSchema,
  ColorIdSchema,
  ComponentIdSchema,
} from './component.schema.ts';

const BaseCanvasMutationSchema = z.object({
  component_id: ComponentIdSchema,
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  color: ColorIdSchema.nullable().optional(),
  badge: BadgeIdSchema.nullable().optional(),
});

export const CanvasPlaceSchema = BaseCanvasMutationSchema.extend({
  confirmed: z.boolean().optional(),
}).strict();

export const CanvasOverwriteSchema = BaseCanvasMutationSchema.extend({
  confirmed: z.literal(true, {
    errorMap: () => ({
      message: 'Üzerine yazma işlemi için açık onay gereklidir.',
    }),
  }),
}).strict();

export const CanvasOverwritePreviewSchema = BaseCanvasMutationSchema.strict();

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CanvasPlaceInput = z.infer<typeof CanvasPlaceSchema>;
export type CanvasOverwriteInput = z.infer<typeof CanvasOverwriteSchema>;
export type CanvasOverwritePreviewInput = z.infer<typeof CanvasOverwritePreviewSchema>;
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
