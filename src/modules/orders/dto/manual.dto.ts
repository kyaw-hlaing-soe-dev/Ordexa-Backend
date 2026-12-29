import { z } from 'zod';
const money = z.int().min(0).max(1e12);
export const manual = z.object({
  telegramImageIds: z.array(z.uuid()).max(6).optional(),
  telegramDraftId: z.uuid().optional(),
  customerId: z.uuid().nullable(),
  customerVersion: z.int().nonnegative().optional(),
  addressIndex: z.int().nonnegative().optional(),
  customerName: z.string().trim().min(1).max(180),
  phone: z.string().trim().min(5).max(32),
  deliveryAddress: z.string().max(500),
  discount: money,
  deliveryFee: money,
  notes: z.string().max(1000).optional(),
  paymentMethod: z.enum([
    'KPay',
    'WavePay',
    'CB Pay',
    'AYA Pay',
    'Cash on Delivery',
    'Bank Transfer',
  ]),
  paymentStatus: z.enum(['COD', 'Prepaid']),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        reviewedPrice: z.string().regex(/^\d+$/).max(20).optional(),
        quantity: z.int().positive().max(100000),
      }),
    )
    .min(1)
    .max(100),
});
