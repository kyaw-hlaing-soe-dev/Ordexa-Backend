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
it('exposes read-only reports only for staging orders', () => {
  const id = randomUUID(),
    path = '/api/v1/businesses/' + id + '/sales-overview';
  expect(pilotPolicy(id)('GET', path)).toBe(false);
  expect(pilotPolicy(id, true)('GET', path + '/export')).toBe(true);
  expect(pilotPolicy(id, true)('POST', path)).toBe(false);
  expect(pilotPolicy(randomUUID(), true)('GET', path)).toBe(false);
});
it('restricts customer routes to the designated staging shop', () => {
  const id = randomUUID(),
    path = '/api/v1/businesses/' + id + '/customers';
  expect(pilotPolicy(id)('GET', path)).toBe(false);
  expect(pilotPolicy(id, true)('GET', path)).toBe(true);
  expect(
    pilotPolicy(id, true)('POST', path + '/' + randomUUID() + '/correct'),
  ).toBe(true);
  expect(pilotPolicy(id, true)('GET', path + '-other')).toBe(false);
  expect(pilotPolicy(randomUUID(), true)('GET', path)).toBe(false);
});
