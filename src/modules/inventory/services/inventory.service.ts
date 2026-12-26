import { createHash } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { withIdempotency } from '../../../common/idempotency.js';
import type { SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import { defaultWarehouse, move } from '../balances.js';
import type {
  AdjustInventoryInput,
  CreateWarehouseInput,
  InventoryFilter,
} from '../dto/inventory.dto.js';

@Injectable()
export class InventoryService {
  constructor(@Inject(ShopService) private readonly shop: ShopService) {}

  receipt(req: SessionRequest, businessId: string, key: string) {
    return this.shop.run(req, businessId, 'checkout', async (tx, m) => {
      const keyHash = createHash('sha256').update(key).digest('hex');
      const saved = await tx.idempotencyCommand.findFirst({
        where: { businessId, memberId: m.id, keyHash },
        select: { operation: true },
      });
      if (saved && m.role !== 'STAFF') return { committed: true };
      const order = await tx.order.findUnique({
        where: {
          businessId_commandKey: { businessId, commandKey: m.id + ':' + key },
        },
        select: { id: true },
      });
      return { committed: !!order, orderId: order?.id };
    });
  }
  list(req: SessionRequest, businessId: string, filter: InventoryFilter) {
    return this.shop.run(req, businessId, 'checkout', async (tx) => {
      const rows = await tx.inventory.findMany({
        where: {
          businessId,
          ...(filter.variantId ? { variantId: filter.variantId } : {}),
          ...(filter.warehouseId ? { warehouseId: filter.warehouseId } : {}),
        },
        include: {
          variant: { include: { product: { include: { category: true } } } },
          warehouse: true,
        },
        orderBy: [{ variantId: 'asc' }, { warehouseId: 'asc' }],
      });
      return rows.map((row) => ({
        variantId: row.variantId,
        productId: row.variant.productId,
        sku: row.variant.sku,
        name: [row.variant.product.name, row.variant.label]
          .filter(Boolean)
          .join(' · '),
        category: row.variant.product.category?.name ?? null,
        price: row.variant.price.toString(),
        warehouse: {
          id: row.warehouse.id,
          code: row.warehouse.code,
          name: row.warehouse.name,
          isDefault: row.warehouse.isDefault,
        },
        available: row.available,
        reorder: row.reorder,
      }));
    });
  }

  movements(req: SessionRequest, businessId: string, filter: InventoryFilter) {
    return this.shop.run(req, businessId, 'checkout', async (tx) => {
      const rows = await tx.stockMovement.findMany({
        where: {
          businessId,
          ...(filter.variantId ? { variantId: filter.variantId } : {}),
          ...(filter.warehouseId ? { warehouseId: filter.warehouseId } : {}),
        },
        include: {
          inventory: {
            include: {
              warehouse: true,
              variant: { include: { product: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      return rows.map((row) => ({
        id: row.id,
        variantId: row.variantId,
        sku: row.inventory.variant.sku,
        productName: row.inventory.variant.product.name,
        warehouseId: row.warehouseId,
        warehouseName: row.inventory.warehouse.name,
        orderId: row.orderId,
        reversalOfId: row.reversalOfId,
        delta: row.delta,
        reason: row.reason,
        createdAt: row.createdAt,
      }));
    });
  }

  warehouses(req: SessionRequest, businessId: string) {
    return this.shop.run(req, businessId, 'checkout', async (tx) => {
      await defaultWarehouse(tx, businessId);
      return tx.warehouse.findMany({
        where: { businessId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          isDefault: true,
          createdAt: true,
        },
      });
    });
  }

  createWarehouse(
    req: SessionRequest,
    businessId: string,
    commandKey: string,
    input: CreateWarehouseInput,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx, member) =>
      withIdempotency(
        tx,
        member,
        'warehouse.create',
        commandKey,
        input,
        async () => {
          const code = input.code.toUpperCase();
          const existing = await tx.warehouse.findFirst({
            where: { businessId, code: { equals: code, mode: 'insensitive' } },
          });
          if (existing) {
            throw new ConflictException('Warehouse code already exists');
          }
          const hasDefault = await tx.warehouse.findFirst({
            where: { businessId, isDefault: true },
            select: { id: true },
          });
          const warehouse = await tx.warehouse.create({
            data: {
              businessId,
              code,
              name: input.name,
              isDefault: !hasDefault,
            },
            select: { id: true, code: true, name: true, isDefault: true },
          });
          const variants = await tx.productVariant.findMany({
            where: { businessId },
            select: { id: true },
          });
          if (variants.length) {
            await tx.inventory.createMany({
              data: variants.map((variant) => ({
                businessId,
                variantId: variant.id,
                warehouseId: warehouse.id,
              })),
            });
          }
          return warehouse;
        },
      ),
    );
  }

  adjust(
    req: SessionRequest,
    businessId: string,
    commandKey: string,
    input: AdjustInventoryInput,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx, member) =>
      withIdempotency(
        tx,
        member,
        'inventory.adjust',
        commandKey,
        input,
        async () => {
          const warehouse = input.warehouseId
            ? await tx.warehouse.findFirst({
                where: { businessId, id: input.warehouseId },
                select: { id: true },
              })
            : await defaultWarehouse(tx, businessId);
          if (!warehouse) throw new NotFoundException('Warehouse not found');
          await move(
            tx,
            businessId,
            member.id,
            input.variantId,
            input.delta,
            input.reason,
            undefined,
            warehouse.id,
          );
          return {
            variantId: input.variantId,
            warehouseId: warehouse.id,
            delta: input.delta,
          };
        },
      ),
    );
  }
}
