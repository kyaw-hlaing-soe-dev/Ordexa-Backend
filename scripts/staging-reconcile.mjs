// Read-only, using a short-lived staging owner session. Never print response bodies.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function reconcile(dashboard, report, full) {
  assert.equal(
    String(dashboard.summary.sales),
    report.sales,
    'Dashboard differs from sales',
  );
  for (const key of [
    'sales',
    'orders',
    'count',
    'digital',
    'cod',
    'refunds',
    'customerDue',
    'courierDue',
  ]) {
    assert.equal(report[key], full[key], 'Report and export differ');
  }
  assert.equal(full.rows.length, report.count, 'Export row count differs');
  const sales = full.rows.filter((row) => row.kind === 'sale');
  assert.equal(sales.length, report.orders, 'Delivery count differs');
  for (const [kind, field] of [
    ['sale', 'sales'],
    ['verify', 'digital'],
    ['settle', 'cod'],
    ['refund', 'refunds'],
  ]) {
    const total = full.rows
      .filter((row) => row.kind === kind)
      .reduce((sum, row) => sum + BigInt(row.amount), 0n);
    assert.equal(total.toString(), report[field], 'Event amounts differ');
  }
}

async function check() {
  const {
    PUBLIC_ORIGIN: origin,
    PILOT_BUSINESS_ID: shop,
    SMOKE_HEADER_FILE: file,
  } = process.env;
  assert(
    new URL(origin).origin === origin &&
      origin.startsWith('https://') &&
      /^[a-f0-9-]{36}$/i.test(shop),
  );
  const header = readFileSync(file, 'utf8').trim();
  assert(/^Authorization:\s*Bearer [^\s]+$/i.test(header));
  const day = new Date(Date.now() + 23400000).toISOString().slice(0, 10);
  const range = '?from=' + day + '&to=' + day;
  async function get(path) {
    const response = await fetch(origin + '/api/v1/businesses/' + shop + path, {
      headers: { Authorization: header.slice(header.indexOf(':') + 1).trim() },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    assert(response.ok, 'Staging request failed');
    return (await response.json()).data;
  }
  const customers = await get('/customers?pageSize=1');
  assert(Array.isArray(customers.items));
  if (customers.items.length) {
    const profile = await get(
      '/customers/' + encodeURIComponent(customers.items[0].id),
    );
    assert(
      Array.isArray(profile.addresses) && Array.isArray(profile.history.rows),
    );
  }
  const result = await Promise.all([
    get('/dashboard?period=today'),
    get('/sales-overview' + range),
    get('/sales-overview/export' + range),
  ]);
  reconcile(...result);
  console.log('Staging customer and sales reads agree');
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  check().catch(() => {
    console.error(
      'Staging reconciliation failed. Check access and compare a quiet period.',
    );
    process.exitCode = 1;
  });
}
