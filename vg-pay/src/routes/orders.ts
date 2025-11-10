import type { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { eventBus } from '../lib/events';
import { deleteOrderByCode, listOrders } from '../services/orderService';
import { listTransactionsForOrder } from '../services/transactionService';

/**
 * GET /api/order-status
 * Query:
 *  - code=VG123...            (single)
 *  - codes=code1,code2,code3  (multiple)
 */
export async function getOrderStatus(req: Request, res: Response) {
  try {
    const { code, codes } = req.query as { code?: string; codes?: string };

    if (code) {
      const order = await prisma.order.findUnique({ where: { orderCode: code } });
      if (!order) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });
      return res.json({
        orderCode: order.orderCode,
        status: order.status,
        paidAt: order.paidAt,
      });
    }

    if (codes) {
      const list = codes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length === 0) return res.json({ items: [] });

      const orders = await prisma.order.findMany({ where: { orderCode: { in: list } } });
      const items = orders.map((o) => ({ orderCode: o.orderCode, status: o.status, paidAt: o.paidAt }));
      return res.json({ items });
    }

    return res.status(400).json({ error: 'Missing query: code or codes' });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'server error' });
  }
}

/**
 * GET /api/orders
 * Query:
 *  - status: PENDING|PAID|FAILED|CANCELLED|ALL (default: ALL)
 *  - sinceMinutes: number (default: 1440 = 24h)
 *  - limit: number (default: 100)
 */
export async function getOrders(req: Request, res: Response) {
  try {
    const q = req.query as any;
    const status = (q.status as string | undefined)?.toUpperCase() as any;
    const sinceMinutes = q.sinceMinutes ? Number(q.sinceMinutes) : undefined;
    const limit = q.limit ? Number(q.limit) : undefined;
    console.log('[GET /api/orders]', { status, sinceMinutes, limit });

    const items = await listOrders();
    // Normalize Decimal to string for JSON safety
    const normalized = items.map((o) => ({
      id: o.id,
      orderCode: o.orderCode,
      amount: (o as any).amount?.toString?.() ?? o.amount,
      description: o.description,
      status: o.status,
      channel: o.channel,
      paidAt: o.paidAt,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      qrUrl: buildQrUrlSafe(o.orderCode, (o as any).amount?.toString?.() ?? o.amount),
    }));
    return res.json({ items: normalized });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'server error' });
  }
}

/**
 * DELETE /api/orders/:orderCode
 */
export async function deleteOrder(req: Request, res: Response) {
  try {
    const { orderCode } = req.params as { orderCode: string };
    if (!orderCode) return res.status(400).json({ error: 'Missing orderCode' });
    const deleted = await deleteOrderByCode(orderCode);
    // Normalize Decimal
    const payload = {
      id: deleted.id,
      orderCode: deleted.orderCode,
      amount: (deleted as any).amount?.toString?.() ?? deleted.amount,
      description: deleted.description,
      status: deleted.status,
      channel: deleted.channel,
      paidAt: deleted.paidAt,
      createdAt: deleted.createdAt,
      updatedAt: deleted.updatedAt,
    };
    return res.json({ ok: true, deleted: payload });
  } catch (e: any) {
    if (e?.code === 'P2025') {
      // Prisma record not found
      return res.status(404).json({ error: 'ORDER_NOT_FOUND' });
    }
    if (e?.code === 'ORDER_PAID') {
      return res.status(409).json({ error: 'ORDER_PAID' });
    }
    return res.status(500).json({ error: e?.message || 'server error' });
  }
}

/**
 * GET /api/orders/stream
 * SSE stream for order events: order.created | order.updated | order.deleted
 */
export async function ordersStream(req: Request, res: Response) {
  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  // Helpful for some proxies/CDNs
  res.setHeader('X-Accel-Buffering', 'no');

  const send = (event: string, data: any) => {
    try {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };

  // Initial ping so client knows it's open
  send('hello', { now: Date.now() });

  const onCreated = (o: any) => send('order.created', normalizeOrder(o));
  const onUpdated = (o: any) => send('order.updated', normalizeOrder(o));
  const onDeleted = (o: any) => send('order.deleted', normalizeOrder(o));

  eventBus.on('order.created', onCreated);
  eventBus.on('order.updated', onUpdated);
  eventBus.on('order.deleted', onDeleted);

  // Heartbeat to keep connection alive
  const hb = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`); // comment line
    } catch {}
  }, 15000);

  // Cleanup when client disconnects
  req.on('close', () => {
    clearInterval(hb);
    eventBus.off('order.created', onCreated);
    eventBus.off('order.updated', onUpdated);
    eventBus.off('order.deleted', onDeleted);
  });
}

function normalizeOrder(o: any) {
  return {
    id: o.id,
    orderCode: o.orderCode,
    amount: (o as any).amount?.toString?.() ?? o.amount,
    description: o.description ?? null,
    status: o.status,
    channel: o.channel,
    paidAt: o.paidAt ?? null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    qrUrl: buildQrUrlSafe(o.orderCode, (o as any).amount?.toString?.() ?? o.amount),
  };
}

// Build VietQR image URL when bank info is available in BE env
function buildQrUrlSafe(orderCode: string, amount: string | number) {
  try {
    const { BANK_BIN, BANK_ACCOUNT_NO } = process.env as any;
    if (!BANK_BIN || !BANK_ACCOUNT_NO) return '';
    const amt = typeof amount === 'string' ? Number(amount) : amount;
    const safeAmt = isNaN(amt as number) ? 0 : (amt as number);
    return `https://img.vietqr.io/image/${BANK_BIN}-${BANK_ACCOUNT_NO}-qr_only.png?amount=${safeAmt}&addInfo=${encodeURIComponent(orderCode)}`;
  } catch {
    return '';
  }
}

/**
 * GET /api/orders/:orderCode/transactions
 */
export async function getOrderTransactions(req: Request, res: Response) {
  try {
    const { orderCode } = req.params as { orderCode: string };
    if (!orderCode) return res.status(400).json({ error: 'Missing orderCode' });

    const txs = await listTransactionsForOrder(orderCode);
    const normalized = txs.map((t: any) => ({
      id: t.id,
      provider: t.provider,
      amount: t.amount?.toString?.() ?? t.amount,
      currency: t.currency,
      status: t.status,
      bankRefCode: t.bankRefCode || null,
      content: t.content || null,
      counterAccountName: t.counterAccountName || null,
      counterAccountNumber: t.counterAccountNumber || null,
      counterBankName: t.counterBankName || null,
      occurredAt: t.occurredAt || null,
      createdAt: t.createdAt,
    }));
    return res.json({ items: normalized });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'server error' });
  }
}
