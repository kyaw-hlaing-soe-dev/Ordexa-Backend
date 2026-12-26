import { ConflictException } from '@nestjs/common';
type Units = Record<string, number>;
export type Quote = {
  discount: number;
  units: Units;
  amount: number;
  fee: number;
};
export type State = {
  payment: 'due' | 'review' | 'rejected' | 'paid' | 'courier' | 'settled';
  shipping?:
    'sent' | 'failed' | 'returning' | 'received' | 'inspected' | 'delivered';
  courier?: string;
  courierKey?: string;
  discountShares?: Units;
  activeReference?: string;
  tracking?: string;
  waiting?: boolean;
  pending?: Quote;
  refunded?: number;
  feeReturned?: boolean;
  units?: Units;
  excluded?: Units;
};
type Line = { variantId: string; unitPrice: bigint; quantity: number };
export function quote(
  order: {
    items: Line[];
    discount: bigint;
    deliveryFee: bigint;
    total: bigint;
  },
  state: State,
  units: Units,
  fee?: boolean,
  reason?: string,
): Quote {
  const discounts = state.discountShares ?? allocateDiscount(order);
  let gross = 0n;
  let amount = 0n,
    full = true;
  if (
    Object.keys(units).some(
      (id) => !order.items.some((l) => l.variantId === id),
    )
  )
    throw new ConflictException();
  for (const l of order.items) {
    const net =
      l.unitPrice * BigInt(l.quantity) - BigInt(discounts[l.variantId]);
    gross += l.unitPrice * BigInt(units[l.variantId] ?? 0);
    const before = state.units?.[l.variantId] ?? 0;
    const after = before + (units[l.variantId] ?? 0);
    if (after > l.quantity) throw new ConflictException();
    if (after !== l.quantity) full = false;
    amount +=
      (net * BigInt(after)) / BigInt(l.quantity) -
      (net * BigInt(before)) / BigInt(l.quantity);
  }
  const automatic = full && !state.shipping && !state.feeReturned;
  if (fee !== undefined && fee !== automatic && !reason)
    throw new ConflictException('Give an override reason');
  const delivery = (fee ?? automatic) ? order.deliveryFee : 0n;
  if (delivery && state.feeReturned) throw new ConflictException();
  amount += delivery;
  if (amount <= 0n || amount + BigInt(state.refunded ?? 0) > order.total)
    throw new ConflictException();
  return {
    discount: Number(gross + delivery - amount),
    units,
    fee: Number(delivery),
    amount: Number(amount),
  };
}

export function allocateDiscount(order: {
  items: Line[];
  discount: bigint;
}): Units {
  const lines = order.items.map((i) => ({
    ...i,
    gross: i.unitPrice * BigInt(i.quantity),
  }));
  const sum = lines.reduce((s, l) => s + l.gross, 0n) || 1n;
  const shares = lines.map((l) => ({
    ...l,
    share: (l.gross * order.discount) / sum,
    remainder: (l.gross * order.discount) % sum,
  }));
  shares.sort((a, b) =>
    a.remainder === b.remainder
      ? a.variantId.localeCompare(b.variantId)
      : a.remainder > b.remainder
        ? -1
        : 1,
  );
  let extra = order.discount - shares.reduce((s, l) => s + l.share, 0n);
  return Object.fromEntries(
    shares.map((l) => [
      l.variantId,
      Number(l.share + (extra-- > 0n ? 1n : 0n)),
    ]),
  );
}
