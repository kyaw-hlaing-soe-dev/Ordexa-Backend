import { z } from 'zod';
const text = z.string().trim().min(1).max(160);
const reference = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_.-]+$/);
const units = z.record(z.uuid(), z.int().nonnegative().max(10000000));
const money = z.int().positive();
export const workflow = z
  .discriminatedUnion('action', [
    z.object({
      action: z.literal('submit'),
      reference,
      amount: money,
      image: z
        .string()
        .min(1)
        .max(94000)
        .regex(/^[A-Za-z0-9+/]+=*$/),
    }),
    z.object({ action: z.literal('verify'), account: text, amount: money }),
    z.object({
      action: z.enum(['reject', 'fail', 'voidRefund']),
      reason: text,
    }),
    z.object({
      action: z.enum(['wait', 'return', 'collect', 'settle', 'receive']),
    }),
    z.object({ action: z.literal('dispatch'), courier: text, tracking: text }),
    z.object({
      action: z.literal('inspect'),
      warehouseId: z.uuid(),
      sellable: units,
      damaged: units,
      reason: text,
    }),
    z.object({
      action: z.enum(['quote', 'request']),
      units,
      fee: z.boolean().optional(),
      reason: text.optional(),
    }),
    z.object({ action: z.literal('refund'), amount: money, reference }),
  ])
  .and(z.object({ version: z.int().nonnegative() }));
export type Action = z.infer<typeof workflow>;
