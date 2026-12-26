import { z } from 'zod';
import { paginationQuerySchema } from '../../../common/dto/pagination.dto.js';

export const addressBook = z
  .array(
    z.strictObject({
      label: z.string().trim().min(1).max(60),
      value: z.string().trim().min(1).max(500),
    }),
  )
  .max(40);
const customerName = z.string().trim().min(1).max(180);
const customerPhone = z.string().trim().min(5).max(32);

export const customerListQuerySchema = paginationQuerySchema;
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;

export const createCustomerSchema = z.strictObject({
  name: customerName,
  phone: customerPhone.optional(),
  addresses: addressBook.optional(),
  address: z.string().trim().max(500).optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z
  .strictObject({
    version: z.int().nonnegative(),
    name: customerName.optional(),
    phone: customerPhone.nullable().optional(),
    addresses: addressBook.optional(),
    address: z.string().trim().max(500).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 1);
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const contactQuery = z.strictObject({
  phone: customerPhone,
  customerId: z.uuid().optional(),
});
export const contactResult = z.object({
  matches: z.array(z.object({ id: z.uuid(), name: z.string() })),
  selected: z
    .object({
      id: z.uuid(),
      version: z.int(),
      name: z.string(),
      addresses: addressBook,
      recent: z.array(
        z.object({
          number: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    })
    .nullable(),
});
export const changeSchema = z.strictObject({
  targetId: z.uuid(),
  sourceVersion: z.int(),
  targetVersion: z.int(),
  orderId: z.uuid().optional(),
  orderVersion: z.int().optional(),
  name: customerName.optional(),
  phone: customerPhone.nullable().optional(),
  addresses: addressBook.optional(),
  reason: z.string().trim().min(1).max(300),
});
export const confirmSchema = changeSchema.extend({
  preview: z.string().length(64),
});
