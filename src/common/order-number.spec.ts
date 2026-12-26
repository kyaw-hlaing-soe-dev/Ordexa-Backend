import { describe, expect, it } from 'vitest';
import { configuredOrderPrefix, orderNumber } from './order-number.js';

describe('shop order number settings', () => {
  it('uses the configured prefix with an eight character unique suffix', () => {
    expect(orderNumber('SHOP')).toMatch(/^SHOP-[A-F0-9]{12}$/);
  });

  it('falls back safely for missing or malformed stored profile details', () => {
    expect(configuredOrderPrefix(null)).toBe('ORD');
    expect(
      configuredOrderPrefix({ settings: { orderPrefix: 'custom prefix' } }),
    ).toBe('ORD');
    expect(configuredOrderPrefix({ settings: { orderPrefix: 'MM24' } })).toBe(
      'MM24',
    );
  });
});
