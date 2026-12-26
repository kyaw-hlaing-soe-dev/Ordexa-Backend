import { z } from 'zod';
export {
  defaultShopSettings,
  shopSettingsSchema,
  type ShopSettings,
} from '../../common/shop-settings.js';
const text = z.string().max(1000);
export const profileSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  category: z.enum([
    'fashion',
    'beauty',
    'food',
    'electronics',
    'home',
    'other',
  ]),
  products: z
    .array(z.strictObject({ name: z.string().trim().max(180) }))
    .max(200),
  description: text,
  logo: z
    .string()
    .max(2_800_000)
    .regex(/^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*)?$/),
  email: text,
  phone: text,
  city: text,
  address: text,
  facebook: text,
  tiktok: text,
  telegram: text,
});
