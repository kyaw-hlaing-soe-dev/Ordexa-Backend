import type { OrderStatus } from '../../../generated/prisma/client.js';

const transitions: Record<OrderStatus, readonly OrderStatus[]> = {
  NEW: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKED', 'CANCELLED'],
  PACKED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return transitions[from].includes(to);
}

export function permitsOrderAction(
  next: OrderStatus,
  paymentMethod: string,
  state: { payment: string; shipping?: string; pending?: unknown },
) {
  if (state.pending) return false;
  switch (next) {
    case 'CONFIRMED':
      return paymentMethod === 'Cash on Delivery' || state.payment === 'paid';
    case 'DELIVERED':
      return state.shipping === 'sent';
    case 'CANCELLED':
      return !state.shipping && state.payment !== 'review';
    default:
      return true;
  }
}
