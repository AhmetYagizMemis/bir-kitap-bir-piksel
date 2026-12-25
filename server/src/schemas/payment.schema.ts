import { z } from 'zod';

export const ALLOWED_PACKAGE_SIZES = [10, 25, 50] as const;
export type PackageSize = (typeof ALLOWED_PACKAGE_SIZES)[number];

export const CreatePaymentOrderSchema = z
  .object({
    package_size: z.union([z.literal(10), z.literal(25), z.literal(50)]),
  })
  .strict();

export const ShopierWebhookSchema = z.object({
  res: z.string().min(1),
  hash: z.string().min(1),
});

export type CreatePaymentOrderInput = z.infer<typeof CreatePaymentOrderSchema>;
export type ShopierWebhookInput = z.infer<typeof ShopierWebhookSchema>;
