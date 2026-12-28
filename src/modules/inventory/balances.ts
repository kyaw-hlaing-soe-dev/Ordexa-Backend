import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictException, NotFoundException } from '@nestjs/common';

export async function defaultWarehouse(
  tx: Prisma.TransactionClient,
  businessId: string,
) {
  const existing = await tx.warehouse.findFirst({
    where: { businessId, isDefault: true },
  });
  if (existing) return existing;
  return tx.warehouse.upsert({
    where: { businessId_code: { businessId, code: 'DEFAULT' } },
    create: {
      businessId,
      code: 'DEFAULT',
      name: 'Main warehouse',
      isDefault: true,
    },
    update: { isDefault: true },
  });
}

export async function move(
  tx: Prisma.TransactionClient,
  businessId: string,
  memberId: string,
  variantId: string,
  delta: number,
  reason: string,
  orderId?: string,
  warehouseId?: string,
  reversalOfId?: string,
) {
  if (!Number.isSafeInteger(delta) || delta === 0 || !reason.trim())
    throw new ConflictException();
  const warehouse = warehouseId
    ? await tx.warehouse.findFirst({ where: { businessId, id: warehouseId } })
    : await defaultWarehouse(tx, businessId);
  if (!warehouse) throw new NotFoundException('Warehouse not found');
  const variant = await tx.productVariant.findFirst({
    where: { businessId, id: variantId },
    select: { id: true },
  });
  if (!variant) throw new NotFoundException('Product variant not found');

  const balanceKey = {
    businessId_variantId_warehouseId: {
      businessId,
      variantId,
      warehouseId: warehouse.id,
    },
  };
  await tx.inventory.upsert({
    where: balanceKey,
    create: { businessId, variantId, warehouseId: warehouse.id },
    update: {},
  });
  const updated = await tx.inventory.updateMany({
    where: {
      businessId,
      variantId,
      warehouseId: warehouse.id,
      available: delta < 0 ? { gte: -delta } : { lte: 2_147_483_647 - delta },
    },
    data: { available: { increment: delta } },
  });
  if (updated.count !== 1) throw new ConflictException('Insufficient stock');
  await tx.stockMovement.create({
    data: {
      businessId,
      memberId,
      variantId,
      warehouseId: warehouse.id,
      delta,
      reason,
      orderId,
      reversalOfId,
    },
  });
}

export async function moveAcrossWarehouses(
  tx: Prisma.TransactionClient,
  businessId: string,
  memberId: string,
  variantId: string,
  quantity: number,
  reason: string,
  orderId: string,
) {
  const balances = await tx.inventory.findMany({
    where: { businessId, variantId, available: { gt: 0 } },
    include: { warehouse: true },
    orderBy: { warehouseId: 'asc' },
  });
  balances.sort(
    (left, right) =>
      Number(right.warehouse.isDefault) - Number(left.warehouse.isDefault) ||
      left.warehouseId.localeCompare(right.warehouseId),
  );
  if (balances.reduce((sum, balance) => sum + balance.available, 0) < quantity)
    throw new ConflictException('Insufficient stock');

  let remaining = quantity;
  for (const balance of balances) {
    const take = Math.min(balance.available, remaining);
    if (take > 0) {
      await move(
        tx,
        businessId,
        memberId,
        variantId,
        -take,
        reason,
        orderId,
        balance.warehouseId,
      );
      remaining -= take;
    }
    if (!remaining) break;
  }
}

/** Initialize a newly created variant, including a visible zero balance. */
export async function initializeStock(
  tx: Prisma.TransactionClient,
  businessId: string,
  memberId: string,
  variantId: string,
  quantity: number,
) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 1000000)
    throw new ConflictException();
  const warehouse = await defaultWarehouse(tx, businessId);
  await tx.inventory.upsert({
    where: {
      businessId_variantId_warehouseId: {
        businessId,
        variantId,
        warehouseId: warehouse.id,
      },
    },
    create: { businessId, variantId, warehouseId: warehouse.id },
    update: {},
  });
  if (quantity)
    await move(
      tx,
      businessId,
      memberId,
      variantId,
      quantity,
      'Telegram opening stock',
      undefined,
      warehouse.id,
    );
}
