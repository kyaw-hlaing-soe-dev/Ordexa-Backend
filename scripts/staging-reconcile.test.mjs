import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from './staging-reconcile.mjs';
const dashboard = { summary: { sales: '40000' } };
const totals = {
  sales: '40000',
  orders: 1,
  count: 4,
  digital: '0',
  cod: '50000',
  refunds: '10000',
  customerDue: '0',
  courierDue: '0',
};
const rows = [
  { kind: 'sale', amount: '40000' },
  { kind: 'collect', amount: '50000' },
  { kind: 'settle', amount: '50000' },
  { kind: 'refund', amount: '10000' },
];
test('checks a delivery, collection, settlement and refund exactly once', () => {
  reconcile(dashboard, totals, { ...totals, rows });
  assert.throws(() =>
    reconcile(dashboard, totals, { ...totals, rows: rows.slice(1) }),
  );
  assert.throws(() =>
    reconcile(dashboard, totals, {
      ...totals,
      rows: rows.map((r) => ({ ...r, amount: '0' })),
    }),
  );
  assert.throws(() =>
    reconcile({ summary: { sales: '50000' } }, totals, { ...totals, rows }),
  );
});
