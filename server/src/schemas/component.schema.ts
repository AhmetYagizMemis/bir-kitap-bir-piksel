import { z } from 'zod';

export const ALLOWED_FEATURES = ['color', 'badge'] as const;
export type SupportedFeature = (typeof ALLOWED_FEATURES)[number];

export const ALLOWED_COLOR_IDS = [
  'green',
  'navy',
  'terracotta',
  'ochre',
  'blue',
  'red',
] as const;
export type AllowedColorId = (typeof ALLOWED_COLOR_IDS)[number];

export const ALLOWED_BADGE_IDS = [
  'classic',
  'science',
  'fable',
  'poetry',
] as const;
export type AllowedBadgeId = (typeof ALLOWED_BADGE_IDS)[number];

export const APPROVED_COMPONENT_IDS = [
  // Küçük — 1x1 — 2 Token (9)
  'pencil_set',
  'notebook',
  'crayon_box',
  'backpack',
  'water_bottle',
  'eraser_sharpener',
  'story_book',
  'dictionary',
  'comic_atlas',
  // Orta — 2x2 — 5 veya 7 Token (11)
  'book_stack',
  'encyclopedia',
  'microscope',
  'globe',
  'math_kit',
  'chemistry_flask',
  'solar_system',
  'robot_kit',
  'paint_palette',
  'recorder_flute',
  'sports_ball',
  // Büyük — 3x3 — 15 veya 20 Token (4)
  'study_desk',
  'smart_board',
  'bookshelf',
  'reading_corner',
] as const;

export type ApprovedComponentId = (typeof APPROVED_COMPONENT_IDS)[number];

export const ComponentIdSchema = z.enum(APPROVED_COMPONENT_IDS);
export const ColorIdSchema = z.enum(ALLOWED_COLOR_IDS);
export const BadgeIdSchema = z.enum(ALLOWED_BADGE_IDS);
export const SupportedFeatureSchema = z.enum(ALLOWED_FEATURES);

export const ColorDefinitionSchema = z.object({
  id: ColorIdSchema,
  label: z.string().min(1),
  hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});

export const BadgeDefinitionSchema = z.object({
  id: BadgeIdSchema,
  label: z.string().min(1),
});

export const ComponentDefinitionSchema = z
  .object({
    id: ComponentIdSchema,
    name: z.string().min(1),
    category: z.enum(['small', 'medium', 'large']),
    width: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    height: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    token_cost: z.number().int().positive(),
    supported_features: z.array(SupportedFeatureSchema),
    default_color: ColorIdSchema.nullable(),
    donation_item: z.string().min(1),
  })
  .superRefine((comp, ctx) => {
    const supportsColor = comp.supported_features.includes('color');
    if (supportsColor && comp.default_color === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Component '${comp.id}' supports color and must define a default_color.`,
        path: ['default_color'],
      });
    }
    if (!supportsColor && comp.default_color !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Component '${comp.id}' does not support color and must have default_color = null.`,
        path: ['default_color'],
      });
    }
    if (comp.width !== comp.height) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Component '${comp.id}' must be square (1x1, 2x2, or 3x3).`,
        path: ['width'],
      });
    }
  });

export const ComponentCatalogSchema = z
  .object({
    version: z.string().min(1),
    frozen: z.literal(true),
    canvas: z.object({
      default_columns: z.number().int().min(10).max(200),
      default_rows: z.number().int().min(10).max(200),
    }),
    allowed_colors: z.array(ColorDefinitionSchema).min(1),
    allowed_badges: z.array(BadgeDefinitionSchema).min(1),
    components: z.array(ComponentDefinitionSchema).length(24),
  })
  .superRefine((catalog, ctx) => {
    const seen = new Set<string>();
    for (const comp of catalog.components) {
      if (seen.has(comp.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate component id: ${comp.id}`,
          path: ['components'],
        });
      }
      seen.add(comp.id);
    }
    for (const requiredId of APPROVED_COMPONENT_IDS) {
      if (!seen.has(requiredId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Missing required approved component id: ${requiredId}`,
          path: ['components'],
        });
      }
    }
  });

export type ComponentDefinition = z.infer<typeof ComponentDefinitionSchema>;
export type ComponentCatalog = z.infer<typeof ComponentCatalogSchema>;
