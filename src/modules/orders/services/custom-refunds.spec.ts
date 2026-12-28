import { expect, it } from 'vitest';
import { completeRefund, quote, type State } from './refunds.js';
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

it('applies each approved refund once and closes the final unconfirmed line', () => {
  const order = {
    status: 'NEW',
    total: 200n,
    items: [{ id: 'custom', variantId: null, quantity: 2, unitPrice: 100n }],
  };
  const pending = { amount: 100, fee: 0, discount: 0, units: { custom: 1 } };
  const state: State = { payment: 'paid', pending };
  expect(() => completeRefund(order, state, 99)).toThrow();
  expect(completeRefund(order, state, 100)).toMatchObject({
    full: false,
    cancel: false,
  });
  expect(state.excluded).toEqual({ custom: 1 });
  expect(() => completeRefund(order, state, 100)).toThrow();
  state.pending = pending;
  expect(completeRefund(order, state, 100)).toMatchObject({
    full: true,
    cancel: true,
  });
  expect(state.refunded).toBe(200);
});
