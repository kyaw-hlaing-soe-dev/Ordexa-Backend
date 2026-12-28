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

/** Bounded substring search, including one-character Myanmar queries. */
export async function searchIntakeProducts(
  tx: Prisma.TransactionClient,
  businessId: string,
  query: string,
) {
  const rows = await tx.productVariant.findMany({
    where: {
      businessId,
      OR: [
        { sku: { contains: query, mode: 'insensitive' } },
        { label: { contains: query, mode: 'insensitive' } },
        { product: { name: { contains: query, mode: 'insensitive' } } },
      ],
    },
    orderBy: [{ sku: 'asc' }, { id: 'asc' }],
    take: 8,
    select: {
      id: true,
      sku: true,
      price: true,
      label: true,
      product: { select: { name: true } },
    },
  });
  return rows.map((v) => ({
    variantId: v.id,
    sku: v.sku,
    unitPriceMmk: v.price.toString(),
    description: [v.product.name, v.label].filter(Boolean).join(' / '),
  }));
}

export async function createTelegramProduct(
  tx: Prisma.TransactionClient,
  businessId: string,
  id: string,
  name: string,
  price: string,
) {
  const product = await tx.product.create({ data: { businessId, name } });
  return tx.productVariant.create({
    data: {
      businessId,
      productId: product.id,
      sku: 'TG-' + id,
      price: BigInt(price),
    },
    select: { id: true },
  });
}
