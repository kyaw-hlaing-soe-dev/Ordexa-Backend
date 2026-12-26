import { expect, it } from 'vitest';
import { quote, type State } from './refunds.js';
const order = {
  discount: 5000n,
  deliveryFee: 3000n,
  total: 48000n,
  items: [
    { variantId: 'a', quantity: 1, unitPrice: 30000n },
    { variantId: 'b', quantity: 1, unitPrice: 20000n },
  ],
};
const state: State = { payment: 'paid' };
it('credits delivery only on a full pre-dispatch refund by default', () => {
  expect(quote(order, state, { b: 1 }).amount).toBe(18000);
  expect(quote(order, state, { a: 1, b: 1 }).amount).toBe(48000);
  expect(
    quote(order, { ...state, shipping: 'inspected' }, { a: 1, b: 1 }).amount,
  ).toBe(45000);
  expect(() => quote(order, state, { b: 1 }, true)).toThrow();
  expect(() => quote(order, { ...state, units: { b: 1 } }, { b: 1 })).toThrow();
});
it('allocates the odd kyat consistently across repeated partial credits', () => {
  const tiny = {
    ...order,
    discount: 1n,
    total: 5n,
    deliveryFee: 0n,
    items: order.items.map((i) => ({ ...i, quantity: 3, unitPrice: 1n })),
  };
  expect(quote(tiny, state, { a: 2 }).amount).toBe(1);
  expect(
    quote(tiny, { ...state, units: { a: 2 }, refunded: 1 }, { a: 1, b: 3 })
      .amount,
  ).toBe(4);
});
