import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { pilotPolicy } from './pilot.js';
it('limits the private release to one shop and inventory', () => {
  const shop = randomUUID(),
    allowed = pilotPolicy(shop);
  const base = '/api/v1/businesses/' + shop;
  expect(allowed('POST', base + '/products')).toBe(true);
  for (const path of [
    base + '/orders',
    base + '/products-fake',
    '/api/v1/businesses',
    '/api/v1/businesses/' + randomUUID() + '/inventory',
    '/api/v1/telegram',
  ])
    expect(allowed('POST', path)).toBe(false);
  expect(() => pilotPolicy('')).toThrow();
});
it('keeps staging orders inside the assigned shop', () => {
  const id = randomUUID(),
    allowed = pilotPolicy(id, true);
  expect(allowed('POST', '/api/v1/businesses/' + id + '/orders')).toBe(true);
  expect(allowed('GET', '/api/v1/businesses/' + randomUUID() + '/orders')).toBe(
    false,
  );
  expect(allowed('GET', '/api/v1/businesses/' + id + '/orders-other')).toBe(
    false,
  );
});
