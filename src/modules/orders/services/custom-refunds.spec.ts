import { expect, it } from 'vitest';
import { quote } from './refunds.js';
it('keeps separate custom lines distinct when quoting partial refunds', () => {
  const order = {
    items: [
      { id: 'custom-1', variantId: null, unitPrice: 100n, quantity: 2 },
      { id: 'custom-2', variantId: null, unitPrice: 500n, quantity: 1 },
    ],
    discount: 0n,
    deliveryFee: 0n,
    total: 700n,
  };
  expect(quote(order, { payment: 'paid' }, { 'custom-1': 1 }).amount).toBe(100);
  expect(
    quote(
      order,
      { payment: 'paid', units: { 'custom-1': 1 } },
      { 'custom-2': 1 },
    ).amount,
  ).toBe(500);
});
