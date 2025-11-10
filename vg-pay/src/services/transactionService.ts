import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';

export async function upsertTransaction(params: {
  provider: 'CASSO' | 'BANK' | 'OTHER' | string;
  bankRefCode?: string | null;
  amount: number | string;
  status: string;
  currency?: string;
  content?: string;
  counterAccountName?: string | null;
  counterAccountNumber?: string | null;
  counterBankName?: string | null;
  occurredAt?: Date | null;
  raw?: any;
  orderId?: string | null;
  orderCodeSnapshot?: string | null;
}) {
  // Try to link with Order by code if orderId is not provided
  let linkOrderId: string | null = params.orderId || null;
  if (!linkOrderId && params.orderCodeSnapshot) {
    const code = String(params.orderCodeSnapshot).trim();
    if (code) {
      const found = await prisma.order.findFirst({
        where: { orderCode: { equals: code, mode: 'insensitive' as any } },
      });
      if (found) linkOrderId = found.id;
    }
  }

  const where = {
    provider_bankRefCode: {
      provider: params.provider as any,
      bankRefCode: params.bankRefCode || null,
    },
  } as any;

  return prisma.transaction.upsert({
    where,
    create: {
      provider: params.provider as any,
      bankRefCode: params.bankRefCode || null,
      amount: new Prisma.Decimal(params.amount),
      status: params.status,
      currency: params.currency || 'VND',
      content: params.content || null,
      counterAccountName: params.counterAccountName || null,
      counterAccountNumber: params.counterAccountNumber || null,
      counterBankName: params.counterBankName || null,
      occurredAt: params.occurredAt || null,
      raw: params.raw || null,
      orderId: linkOrderId,
      orderCodeSnapshot: params.orderCodeSnapshot || null,
    },
    update: {
      amount: new Prisma.Decimal(params.amount),
      status: params.status,
      content: params.content || null,
      counterAccountName: params.counterAccountName || null,
      counterAccountNumber: params.counterAccountNumber || null,
      counterBankName: params.counterBankName || null,
      occurredAt: params.occurredAt || null,
      raw: params.raw || null,
      orderId: linkOrderId,
      orderCodeSnapshot: params.orderCodeSnapshot || null,
    },
  });
}

export async function listTransactionsForOrder(orderCode: string) {
  const order = await prisma.order.findUnique({ where: { orderCode } });
  if (!order) return [];

  return prisma.transaction.findMany({
    where: {
      OR: [
        { orderId: order.id },
        { orderCodeSnapshot: { equals: order.orderCode, mode: 'insensitive' as any } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
}
