import type { Prisma } from '../../generated/prisma/client.js';
export async function lowStock(
  tx: Prisma.TransactionClient,
  businessId: string,
) {
  const rows = await tx.inventory.findMany({
    where: { businessId },
    select: {
      variantId: true,
      available: true,
      reorder: true,
      variant: {
        select: {
          shopAlert: true,
          label: true,
          product: { select: { name: true } },
        },
      },
    },
  });
  const grouped = new Map<
    string,
    { product: string; variant?: string; remaining: number; reorder: number }
  >();
  for (const row of rows) {
    const value = grouped.get(row.variantId) ?? {
      product: row.variant.product.name,
      variant: row.variant.label ?? undefined,
      remaining: 0,
      reorder: 0,
    };
    value.remaining += row.available;
    value.reorder = row.variant.shopAlert ?? value.reorder + row.reorder;
    grouped.set(row.variantId, value);
  }
  return [...grouped.values()]
    .filter((row) => row.remaining <= row.reorder)
    .sort(
      (left, right) =>
        left.remaining - right.remaining ||
        left.product.localeCompare(right.product) ||
        (left.variant ?? '').localeCompare(right.variant ?? ''),
    )
    .slice(0, 5)
    .map(({ product, variant, remaining }) => ({
      product,
      variant,
      remaining,
    }));
}
