import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { withIdempotency } from '../../../common/idempotency.js';
import type { SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import type {
  CreateCustomerInput,
  CustomerListQuery,
  UpdateCustomerInput,
} from '../dto/customer.dto.js';

@Injectable()
export class CustomersService {
  constructor(@Inject(ShopService) private readonly shop: ShopService) {}

  list(req: SessionRequest, businessId: string, filter: CustomerListQuery) {
    const where = {
      businessId,
      ...(filter.q
        ? {
            OR: [
              { name: { contains: filter.q, mode: 'insensitive' as const } },
              { phone: { contains: filter.q, mode: 'insensitive' as const } },
              { address: { contains: filter.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const items = await tx.customer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      });
      const total = await tx.customer.count({ where });
      return { items, page: filter.page, pageSize: filter.pageSize, total };
    });
  }

  exportRows(req: SessionRequest, businessId: string) {
    return this.shop.run(req, businessId, 'manage', (tx) =>
      tx.customer.findMany({
        where: { businessId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          createdAt: true,
        },
      }),
    );
  }

  get(req: SessionRequest, businessId: string, customerId: string) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { businessId, id: customerId },
      });
      if (!customer) throw new NotFoundException();
      return customer;
    });
  }

  create(
    req: SessionRequest,
    businessId: string,
    commandKey: string,
    input: CreateCustomerInput,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx, member) => {
      const result = await withIdempotency(
        tx,
        member,
        'customer.create',
        commandKey,
        input,
        async () => {
          if (input.phone) {
            const existing = await tx.customer.findFirst({
              where: { businessId, phone: input.phone },
              select: { id: true },
            });
            if (existing) {
              throw new ConflictException('Customer phone already exists');
            }
          }
          const customer = await tx.customer.create({
            data: {
              businessId,
              name: input.name,
              phone: input.phone,
              address: input.address,
            },
            select: { id: true },
          });
          return { id: customer.id };
        },
      );
      const customer = await tx.customer.findFirst({
        where: { businessId, id: result.id },
      });
      if (!customer) throw new NotFoundException();
      return customer;
    });
  }

  update(
    req: SessionRequest,
    businessId: string,
    customerId: string,
    commandKey: string,
    input: UpdateCustomerInput,
  ) {
    return this.shop.run(req, businessId, 'manage', async (tx, member) => {
      const result = await withIdempotency(
        tx,
        member,
        'customer.update',
        commandKey,
        { customerId, ...input },
        async () => {
          const existing = await tx.customer.findFirst({
            where: { businessId, id: customerId },
            select: { id: true },
          });
          if (!existing) throw new NotFoundException();
          if (input.phone) {
            const duplicate = await tx.customer.findFirst({
              where: {
                businessId,
                phone: input.phone,
                id: { not: customerId },
              },
              select: { id: true },
            });
            if (duplicate) {
              throw new ConflictException('Customer phone already exists');
            }
          }
          await tx.customer.update({
            where: { businessId_id: { businessId, id: customerId } },
            data: input,
            select: { id: true },
          });
          return { id: customerId };
        },
      );
      const customer = await tx.customer.findFirst({
        where: { businessId, id: result.id },
      });
      if (!customer) throw new NotFoundException();
      return customer;
    });
  }

  remove(req: SessionRequest, businessId: string, customerId: string) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { businessId, id: customerId },
        select: { id: true, _count: { select: { orders: true } } },
      });
      if (!customer) throw new NotFoundException();
      if (customer._count.orders) {
        throw new ConflictException('Customer has order history');
      }
      await tx.customer.delete({
        where: { businessId_id: { businessId, id: customerId } },
      });
      return { id: customerId };
    });
  }
}
