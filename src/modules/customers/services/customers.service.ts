import { phoneKey } from '../checkout.js';
import { customerHistory } from '../repositories/customer-history.js';
import { correct } from './corrections.js';
import type { changeSchema, confirmSchema } from '../dto/customer.dto.js';
import type { z } from 'zod';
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
      mergedInto: null,
      ...(filter.q
        ? {
            OR: [
              { phoneKey: phoneKey(filter.q) },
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
        where: { businessId, mergedInto: null },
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

  get(req: SessionRequest, businessId: string, customerId: string, page = 1) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { businessId, id: customerId, mergedInto: null },
      });
      if (!customer) throw new NotFoundException();
      const history = await customerHistory(tx, businessId, customerId, page);
      const audit = await tx.businessAuditLog.findMany({
        where: {
          businessId,
          resourceType: 'customer',
          OR: [
            { resourceId: customerId },
            { previousValues: { path: ['sourceId'], equals: customerId } },
          ],
        },
        select: {
          action: true,
          reason: true,
          actorId: true,
          createdAt: true,
          actor: { select: { user: { select: { displayName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      return { ...customer, history, audit };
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
          const customer = await tx.customer.create({
            data: {
              businessId,
              name: input.name,
              phone: input.phone,
              address: input.address,
              addresses: input.addresses,
            },
            select: { id: true },
          });
          return { id: customer.id };
        },
      );
      const customer = await tx.customer.findFirst({
        where: { businessId, id: result.id, mergedInto: null },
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
          const { version, ...data } = input;
          const updated = await tx.customer.updateMany({
            where: { businessId, id: customerId, version, mergedInto: null },
            data,
          });
          if (!updated.count)
            throw new ConflictException('Reload the customer');
          return { id: customerId };
        },
      );
      const customer = await tx.customer.findFirst({
        where: { businessId, id: result.id, mergedInto: null },
      });
      if (!customer) throw new NotFoundException();
      return customer;
    });
  }

  preview(
    req: SessionRequest,
    businessId: string,
    id: string,
    input: z.infer<typeof changeSchema>,
  ) {
    return this.shop.run(req, businessId, 'manage', (tx, m) =>
      correct(tx, m, id, input),
    );
  }
  apply(
    req: SessionRequest,
    businessId: string,
    id: string,
    key: string,
    input: z.infer<typeof confirmSchema>,
  ) {
    const { preview, ...change } = input;
    return this.shop.run(
      req,
      businessId,
      'manage',
      (tx, m) =>
        withIdempotency(tx, m, 'customer.correct', key, { id, ...input }, () =>
          correct(tx, m, id, change, { key, preview }),
        ),
      15000,
    );
  }

  remove(req: SessionRequest, businessId: string, customerId: string) {
    return this.shop.run(req, businessId, 'manage', async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE business_id=${businessId}::uuid AND id=${customerId}::uuid FOR UPDATE`;
      const customer = await tx.customer.findFirst({
        where: { businessId, id: customerId, mergedInto: null },
        select: {
          id: true,
          _count: { select: { orders: true, sources: true } },
        },
      });
      if (!customer) throw new NotFoundException();
      if (
        customer._count.orders ||
        customer._count.sources ||
        (await tx.businessAuditLog.findFirst({
          where: {
            businessId,
            resourceType: 'customer',
            OR: [
              { resourceId: customerId },
              { previousValues: { path: ['sourceId'], equals: customerId } },
            ],
          },
          select: { id: true },
        }))
      ) {
        throw new ConflictException('Customer has order history');
      }
      await tx.customer.delete({
        where: {
          businessId_id: { businessId, id: customerId },
          mergedInto: null,
        },
      });
      return { id: customerId };
    });
  }
}
