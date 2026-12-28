import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '../../../generated/prisma/client.js';

const moveAcrossWarehouses = vi.hoisted(() => vi.fn());
vi.mock('../../inventory/index.js', () => ({ moveAcrossWarehouses }));

import { OrderIntakeAdapter } from './order-intake.adapter.js';
import type { CreateConfirmedOrderIntakeInput } from '../contracts/order-intake.port.js';

const businessId = '00000000-0000-4000-8000-000000000099';
const receiptId = '00000000-0000-4000-8000-000000000088';
const variantId = '00000000-0000-4000-8000-000000000077';

const input: CreateConfirmedOrderIntakeInput = {
  businessId,
  idempotencyKey: `telegram:${receiptId}`,
  source: 'TELEGRAM',
  telegramUpdateId: '1001',
  senderExternalId: '12345',
  customer: {
    name: 'Test Buyer',
    phone: '0912345678',
    deliveryAddress: 'Yangon',
  },
  items: [
    {
      variantId,
      isCustom: false,
      description: '',
      quantity: 2,
    },
  ],
};

const createCustomer = vi.fn();
function makeTx(overrides: Record<string, unknown> = {}) {
  return {
    $queryRaw: vi.fn().mockResolvedValue([]),
    order: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'order-1' }),
    },
    businessMember: {
      findFirst: vi.fn().mockResolvedValue({ id: 'actor-1' }),
    },
    productVariant: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: variantId,
          sku: 'BOOK-BLUE',
          price: 1500n,
          label: 'Blue',
          product: { name: 'Book' },
        },
      ]),
    },
    customer: {
      create: createCustomer,
    },
    businessProfile: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    ...overrides,
  } as unknown as Prisma.TransactionClient;
}

describe('OrderIntakeAdapter', () => {
  beforeEach(() => {
    createCustomer.mockReset().mockResolvedValue({ id: 'customer-1' });
    moveAcrossWarehouses.mockReset().mockResolvedValue(undefined);
  });

  it('rejects changed quoted prices before creating customers or moving stock', async () => {
    const tx = makeTx();
    await expect(
      new OrderIntakeAdapter({} as never).createConfirmedOrder(
        {
          ...input,
          items: input.items.map((item) => ({ ...item, unitPriceMmk: '1000' })),
        },
        tx,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(createCustomer).not.toHaveBeenCalled();
    expect(moveAcrossWarehouses).not.toHaveBeenCalled();
  });

  it('allows an explicitly skipped optional address', async () => {
    const tx = makeTx();
    await new OrderIntakeAdapter({} as never).createConfirmedOrder(
      { ...input, customer: { ...input.customer, deliveryAddress: '' } },
      tx,
    );
    const created = (tx.order.create as ReturnType<typeof vi.fn>).mock
      .calls[0][0].data;
    expect(created).toMatchObject({ deliveryAddress: '', status: 'CONFIRMED' });
  });

  it('creates a CONFIRMED order with history/event and deducts stock in one tx', async () => {
    const tx = makeTx();
    const adapter = new OrderIntakeAdapter({} as never);

    const result = await adapter.createConfirmedOrder(input, tx);

    expect(result).toEqual({
      orderId: 'order-1',
      status: 'CONFIRMED',
      duplicate: false,
    });
    const created = (tx.order.create as ReturnType<typeof vi.fn>).mock
      .calls[0][0].data;
    expect(createCustomer).toHaveBeenCalledWith({
      data: {
        businessId,
        name: input.customer.name,
        phone: input.customer.phone,
        address: input.customer.deliveryAddress,
      },
      select: { id: true },
    });
    expect(created.customerId).toBe('customer-1');
    expect(created.commandKey).toBe(input.idempotencyKey);
    expect(created.status).toBe('CONFIRMED');
    expect(created.total).toBe(3000n);
    expect(created.workflow).toMatchObject({
      source: 'TELEGRAM',
      telegramUpdateId: '1001',
    });
    expect(created.history.create).toEqual({
      memberId: 'actor-1',
      status: 'CONFIRMED',
    });
    expect(created.events.create.kind).toBe('telegram_confirmed');
    expect(moveAcrossWarehouses).toHaveBeenCalledWith(
      tx,
      businessId,
      'actor-1',
      variantId,
      2,
      'Order confirmed',
      'order-1',
    );
  });

  it('resolves SKU-only lines to the variant and deducts its stock', async () => {
    const tx = makeTx();
    const adapter = new OrderIntakeAdapter({} as never);

    await expect(
      adapter.createConfirmedOrder(
        {
          ...input,
          items: [
            {
              variantId: null,
              sku: 'book-blue',
              isCustom: false,
              description: '',
              quantity: 3,
            },
          ],
        },
        tx,
      ),
    ).resolves.toEqual({
      orderId: 'order-1',
      status: 'CONFIRMED',
      duplicate: false,
    });
    expect(moveAcrossWarehouses).toHaveBeenCalledWith(
      tx,
      businessId,
      'actor-1',
      variantId,
      3,
      'Order confirmed',
      'order-1',
    );
  });

  it('returns the existing order without stock writes on duplicate receipt key', async () => {
    const create = vi.fn();
    const tx = makeTx({
      order: {
        findUnique: vi.fn().mockResolvedValue({ id: 'existing-order' }),
        create,
      },
    });
    const adapter = new OrderIntakeAdapter({} as never);

    await expect(adapter.createConfirmedOrder(input, tx)).resolves.toEqual({
      orderId: 'existing-order',
      status: 'CONFIRMED',
      duplicate: true,
    });
    expect(createCustomer).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(moveAcrossWarehouses).not.toHaveBeenCalled();
  });

  it('rejects custom items without touching stock', async () => {
    const create = vi.fn();
    const tx = makeTx({
      order: { findUnique: vi.fn().mockResolvedValue(null), create },
    });
    const adapter = new OrderIntakeAdapter({} as never);
    await expect(
      adapter.createConfirmedOrder(
        {
          ...input,
          items: [
            {
              variantId: null,
              isCustom: true,
              description: 'Gift',
              quantity: 1,
            },
          ],
        },
        tx,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(createCustomer).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(moveAcrossWarehouses).not.toHaveBeenCalled();
  });
});

it('confirms custom lines without creating catalog entries or deducting stock', async () => {
  moveAcrossWarehouses.mockClear();
  createCustomer.mockResolvedValue({ id: 'customer' });
  const tx = makeTx();
  await new OrderIntakeAdapter({} as never).createConfirmedOrder(
    {
      ...input,
      items: [
        {
          variantId: null,
          isCustom: true,
          description: 'Gift wrap',
          quantity: 2,
          unitPriceMmk: '500',
        },
      ],
    },
    tx,
  );
  expect(
    (tx.order.create as ReturnType<typeof vi.fn>).mock.calls[0][0],
  ).toEqual(
    expect.objectContaining({
      data: expect.objectContaining({
        total: 1000n,
        items: {
          create: [
            {
              variantId: null,
              description: 'Gift wrap',
              quantity: 2,
              unitPrice: 500n,
            },
          ],
        },
      }),
    }),
  );
  expect(moveAcrossWarehouses).not.toHaveBeenCalled();
});
