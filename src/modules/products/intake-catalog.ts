import type { Prisma } from '../../generated/prisma/client.js';

/** Exact, shop-scoped checkout lookup. Ambiguous names require a SKU. */
export async function matchIntakeProduct(
  tx: Prisma.TransactionClient,
  businessId: string,
  reference: string,
) {
  const select = {
    id: true,
    sku: true,
    price: true,
    label: true,
    product: { select: { name: true } },
  } as const;
  const bySku = await tx.productVariant.findMany({
    where: { businessId, sku: { equals: reference, mode: 'insensitive' } },
    select,
    take: 2,
  });
  const candidates = bySku.length
    ? bySku
    : await tx.productVariant.findMany({
        where: {
          businessId,
          product: { name: { equals: reference, mode: 'insensitive' } },
        },
        select,
        take: 2,
      });
  if (candidates.length !== 1) return null;
  const variant = candidates[0];
  return {
    variantId: variant.id,
    sku: variant.sku,
    unitPriceMmk: variant.price.toString(),
    description: [variant.product.name, variant.label]
      .filter(Boolean)
      .join(' / '),
  };
}
