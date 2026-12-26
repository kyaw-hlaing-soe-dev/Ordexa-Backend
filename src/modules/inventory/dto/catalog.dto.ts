import { z } from 'zod';

const text = z.string().trim().min(1).max(180);
const units = z.int().min(0).max(10_000_000);
const priceString = z.string().regex(/^\d{1,12}$/);

export const createCategorySchema = z.strictObject({ name: text });
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const createVariantSchema = z.strictObject({
  sku: text,
  label: z.string().max(160).optional(),
  price: priceString,
  stock: units,
  reorder: units,
  warehouseId: z.uuid().optional(),
});
export type CreateVariantInput = z.infer<typeof createVariantSchema>;

export const createProductSchema = createVariantSchema.extend({
  name: text,
  categoryId: z.uuid().optional(),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .strictObject({
    name: text.optional(),
    categoryId: z.uuid().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const updateVariantSchema = z
  .strictObject({
    sku: text.optional(),
    label: z.string().max(160).nullable().optional(),
    price: priceString.optional(),
    reorder: units.optional(),
    locationAlerts: z.record(z.uuid(), units.nullable()).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;

export const adjustVariantStockSchema = z.strictObject({
  delta: z
    .int()
    .min(-10_000_000)
    .max(10_000_000)
    .refine((value) => value !== 0),
  reason: text,
  warehouseId: z.uuid().optional(),
});
export type AdjustVariantStockInput = z.infer<typeof adjustVariantStockSchema>;

export const optionsSchema = z
  .array(z.strictObject({ name: text, value: text }))
  .max(12)
  .refine(
    (options) =>
      new Set(options.map((o) => o.name.toLowerCase())).size ===
        options.length && optionLabel(options).length <= 160,
  );
export function optionLabel(options: { name: string; value: string }[]) {
  return options.map((o) => o.name + ' ' + o.value).join(' · ');
}
export function combination(options: { name: string; value: string }[]) {
  return JSON.stringify(
    options
      .map((o) => [o.name.toLowerCase(), o.value.toLowerCase()])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
export const batchSchema = z
  .strictObject({
    name: text,
    parentId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    warehouseId: z.uuid().optional(),
    reorder: units,
    locationAlerts: z.record(z.uuid(), units).optional(),
    variants: z
      .array(
        z.strictObject({
          sku: text,
          price: priceString,
          stock: units,
          options: optionsSchema,
        }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    ({ variants }) =>
      new Set(variants.map((v) => v.sku.toLowerCase())).size ===
        variants.length &&
      new Set(variants.map((v) => combination(v.options))).size ===
        variants.length &&
      (variants.length === 1 || variants.every((v) => v.options.length)),
  );
export type Batch = z.infer<typeof batchSchema>;
