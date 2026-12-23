import { z } from 'zod';
export const reason = z.strictObject({
  reason: z.string().trim().min(1).max(200),
});
export const grant = z.strictObject({ userId: z.uuid() });
export const revoke = z.strictObject({ action: z.literal('revoke') });
