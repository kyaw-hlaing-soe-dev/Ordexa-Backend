import { z } from 'zod';

export const shopSettingsSchema = z.strictObject({
  paymentMethods: z
    .array(
      z.enum([
        'KPay',
        'WavePay',
        'CB Pay',
        'AYA Pay',
        'Cash on Delivery',
        'Bank Transfer',
      ]),
    )
    .min(1)
    .max(6)
    .refine((methods) => new Set(methods).size === methods.length),
  deliveryEnabled: z.boolean(),
  defaultDeliveryFee: z.number().int().min(0).max(1_000_000_000),
  defaultWarehouseId: z.string().uuid().nullable(),
  orderPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,8}$/),
});
export type ShopSettings = z.infer<typeof shopSettingsSchema>;
export const defaultShopSettings: ShopSettings = {
  paymentMethods: ['KPay', 'WavePay', 'Bank Transfer', 'Cash on Delivery'],
  deliveryEnabled: true,
  defaultDeliveryFee: 0,
  defaultWarehouseId: null,
  orderPrefix: 'ORD',
};
