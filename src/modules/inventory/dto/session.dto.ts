import { z } from 'zod';
import { optionsSchema } from './catalog.dto.js';

export const uploadSchema = z.strictObject({
  format: z.enum(['csv', 'xlsx']),
  file: z.base64().min(4).max(90000),
});
export const importLine = z.strictObject({
  line: z.int(),
  group: z.string().trim().min(1).max(180),
  name: z.string().trim().min(1).max(180),
  sku: z.string().trim().min(1).max(180),
  warehouse: z.string().trim().max(24),
  price: z.string().regex(/^\d{1,12}$/),
  quantity: z.int().min(0).max(10000000),
  options: optionsSchema,
});
export type ImportLine = z.infer<typeof importLine>;
export const applySchema = z.strictObject({
  id: z.uuid(),
  choices: z
    .array(z.enum(['new', 'skip', 'details', 'replace']))
    .min(1)
    .max(100),
});
export const countSchema = z.strictObject({ warehouseId: z.uuid() });
export const reviewSchema = z.strictObject({
  id: z.uuid(),
  version: z.int().nonnegative(),
  quantities: z.record(z.uuid(), z.int().min(0).max(10000000).nullable()),
  confirm: z.boolean(),
});
export const workSchema = z.discriminatedUnion('action', [
  uploadSchema.extend({ action: z.literal('preview') }),
  applySchema.extend({ action: z.literal('apply') }),
  countSchema.extend({ action: z.literal('start') }),
  reviewSchema.extend({ action: z.literal('review') }),
]);
export type Work = z.infer<typeof workSchema>;
