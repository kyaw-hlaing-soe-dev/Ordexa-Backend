import { describe, expect, it } from 'vitest';
import { defaultShopSettings, shopSettingsSchema } from './profile.dto.js';

describe('shop settings contract', () => {
  it('provides Myanmar shop defaults', () => {
    expect(defaultShopSettings).toMatchObject({
      paymentMethods: ['KPay', 'WavePay', 'Bank Transfer', 'Cash on Delivery'],
      deliveryEnabled: true,
      defaultDeliveryFee: 0,
      defaultWarehouseId: null,
      orderPrefix: 'ORD',
    });
  });

  it('rejects negative fees, duplicate methods and malformed prefixes', () => {
    expect(
      shopSettingsSchema.safeParse({
        ...defaultShopSettings,
        defaultDeliveryFee: -1,
      }).success,
    ).toBe(false);
    expect(
      shopSettingsSchema.safeParse({
        ...defaultShopSettings,
        paymentMethods: ['KPay', 'KPay'],
      }).success,
    ).toBe(false);
    expect(
      shopSettingsSchema.safeParse({
        ...defaultShopSettings,
        orderPrefix: 'SHOP-1',
      }).success,
    ).toBe(false);
  });
});
