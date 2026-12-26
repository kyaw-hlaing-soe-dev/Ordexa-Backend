import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { z } from 'zod';
import { addressBook, contactQuery } from './dto/customer.dto.js';

type Tx = Prisma.TransactionClient;
// Keep in sync with customer_profile_fields in the expansion migration.
export function phoneKey(phone: string) {
  const digits = phone
    .replace(/[၀-၉]/g, (c) => String(c.charCodeAt(0) - 0x1040))
    .replace(/[ ()-]/g, '');
  return /^([+]959|09)[0-9]{7,9}$/.test(digits)
    ? digits.replace(/^([+]959|09)/, '09')
    : phone;
}
export async function lookupContact(
  tx: Tx,
  businessId: string,
  input: z.infer<typeof contactQuery>,
) {
  const where = {
    businessId,
    phoneKey: phoneKey(input.phone),
    mergedInto: null,
  };
  if (!input.customerId)
    return {
      matches: await tx.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true },
      }),
      selected: null,
    };
  const row = await tx.customer.findFirst({
    where: { ...where, id: input.customerId },
    select: {
      id: true,
      name: true,
      version: true,
      addresses: true,
      orders: {
        take: 3,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { number: true, status: true, createdAt: true },
      },
    },
  });
  if (!row) throw new NotFoundException();
  const { orders, ...contact } = row;
  return {
    matches: [],
    selected: {
      ...contact,
      addresses: addressBook.parse(row.addresses),
      recent: orders,
    },
  };
}

export async function orderCustomer(
  tx: Tx,
  businessId: string,
  input: {
    customerId: string | null;
    customerVersion?: number;
    customerName: string;
    phone: string;
    deliveryAddress: string;
    addressIndex?: number;
  },
) {
  const id = input.customerId;
  if (id === null) {
    if (input.customerVersion !== undefined || input.addressIndex !== undefined)
      throw new ConflictException();
    return tx.customer.create({
      data: {
        businessId,
        phone: input.phone,
        name: input.customerName,
        address: input.deliveryAddress,
      },
      select: { id: true },
    });
  }
  await tx.$queryRaw`SELECT id FROM customers WHERE business_id=${businessId}::uuid AND id=${id}::uuid FOR UPDATE`;
  const c = await tx.customer.findFirst({
    where: {
      businessId,
      id,
      mergedInto: null,
      phoneKey: phoneKey(input.phone),
    },
  });
  if (
    !c ||
    c.version !== input.customerVersion ||
    c.name !== input.customerName ||
    (input.addressIndex !== undefined &&
      addressBook.parse(c.addresses)[input.addressIndex]?.value !==
        input.deliveryAddress)
  )
    throw new ConflictException('Select the customer again');
  return { id };
}
