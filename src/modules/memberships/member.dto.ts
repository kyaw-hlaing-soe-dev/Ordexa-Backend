import { z } from 'zod';
export const memberUpdate = z
  .strictObject({
    role: z.enum(['MANAGER', 'STAFF']).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined);

export const memberInvitation = z.strictObject({
  email: z.string().trim().email().max(254),
  role: z.enum(['MANAGER', 'STAFF']),
});
