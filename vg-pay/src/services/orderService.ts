import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { eventBus } from '../lib/events';

export async function createOrder(params: {
  orderCode: string;
  amount: number | string;
  description?: string;
  channel?: 'VietQR' | 'Other' | string;
}) {
  const created = await prisma.order.create({
    data: {
      orderCode: params.orderCode,
      amount: new Prisma.Decimal(params.amount),
      description: params.description,
      status: 'PENDING',
      channel: params.channel as any,
    },
  });
  try {
    eventBus.emit('order.created', created);
  } catch {}
  return created;
}

export async function markOrderPaidIfMatch(orderCode: string, amount: number | string) {
  const order = await prisma.order.findUnique({ where: { orderCode } });
  if (!order) return { updated: false, reason: 'ORDER_NOT_FOUND' };

  const ok = new Prisma.Decimal(order.amount).equals(new Prisma.Decimal(amount));
  if (!ok) return { updated: false, reason: 'AMOUNT_MISMATCH' };

  if (order.status === 'PAID') return { updated: false, reason: 'ALREADY_PAID' };

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { status: 'PAID', paidAt: new Date() },
  });
  try {
    eventBus.emit('order.updated', updated);
  } catch {}

  return { updated: true, order: updated };
}

export async function markLatestPendingByAmount(amount: number | string, opts?: { minutesWindow?: number }) {
  const windowMin = opts?.minutesWindow ?? 30;
  const since = new Date(Date.now() - windowMin * 60 * 1000);

  // Find the most recent PENDING order with exact amount within window
  const order = await prisma.order.findFirst({
    where: {
      status: 'PENDING',
      createdAt: { gte: since },
      amount: new Prisma.Decimal(amount),
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!order) return { updated: false, reason: 'NO_PENDING_AMOUNT_MATCH' };
  const updated = await prisma.order.update({ where: { id: order.id }, data: { status: 'PAID', paidAt: new Date() } });
  try {
    eventBus.emit('order.updated', updated);
  } catch {}
  return { updated: true, orderCode: order.orderCode, order: updated };
}

export async function listOrders(params?: {
  status?: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'ALL';
  limit?: number;
}) {
  const status = params?.status ?? 'ALL';
  const limit = Math.min(Math.max(params?.limit ?? 100, 1), 500);

  return prisma.order.findMany();
}

export async function deleteOrderByCode(orderCode: string) {
  const order = await prisma.order.findUnique({ where: { orderCode } });
  if (!order) {
    const err: any = new Error('ORDER_NOT_FOUND');
    err.code = 'P2025'; // align with prisma not-found handling
    throw err;
  }
  if (order.status === 'PAID') {
    const err: any = new Error('ORDER_PAID');
    err.code = 'ORDER_PAID';
    throw err;
  }

  const deleted = await prisma.order.delete({ where: { orderCode } });
  try {
    eventBus.emit('order.deleted', deleted);
  } catch {}
  return deleted;
}
