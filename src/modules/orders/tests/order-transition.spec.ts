import { describe, expect, it } from 'vitest';
import {
  canTransition,
  permitsOrderAction,
} from '../policies/order-transition.policy.js';

describe('order transition policy', () => {
  it('allows the forward workflow and cancellation before delivery', () => {
    expect(canTransition('NEW', 'CONFIRMED')).toBe(true);
    expect(canTransition('CONFIRMED', 'PACKED')).toBe(true);
    expect(canTransition('PACKED', 'DELIVERED')).toBe(true);
    expect(canTransition('NEW', 'CANCELLED')).toBe(true);
    expect(canTransition('CONFIRMED', 'CANCELLED')).toBe(true);
    expect(canTransition('PACKED', 'CANCELLED')).toBe(true);
  });

  it('rejects skipped, reversed, and terminal transitions', () => {
    expect(canTransition('NEW', 'PACKED')).toBe(false);
    expect(canTransition('PACKED', 'CONFIRMED')).toBe(false);
    expect(canTransition('DELIVERED', 'CANCELLED')).toBe(false);
    expect(canTransition('CANCELLED', 'NEW')).toBe(false);
  });
});

it('gates confirmation by payment and blocks pending refunds', () => {
  expect(
    permitsOrderAction('CONFIRMED', 'Cash on Delivery', { payment: 'due' }),
  ).toBe(true);
  expect(permitsOrderAction('CONFIRMED', 'KBZPay', { payment: 'review' })).toBe(
    false,
  );
  expect(permitsOrderAction('CONFIRMED', 'KBZPay', { payment: 'paid' })).toBe(
    true,
  );
  expect(
    permitsOrderAction('CONFIRMED', 'KBZPay', { payment: 'paid', pending: {} }),
  ).toBe(false);
});
