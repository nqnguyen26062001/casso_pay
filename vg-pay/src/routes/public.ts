import type { Request, Response } from 'express';
import { createOrder } from '../services/orderService';

const VIETQR_IMG = (bin: string, acc: string, amount: number, addInfo: string) =>
  `https://img.vietqr.io/image/${bin}-${acc}-qr_only.png?amount=${amount}&addInfo=${encodeURIComponent(addInfo)}`;

/**
 * POST /api/create-vietqr
 * body: { amount: number, description?: string }
 */
export async function createVietQR(req: Request, res: Response) {
  try {
    const { amount, description } = req.body as { amount: number; description?: string };
    if (!amount || amount <= 0) return res.status(400).json({ error: 'invalid amount' });

    const { BANK_BIN, BANK_ACCOUNT_NO, VIETQR_ADDINFO_PREFIX } = process.env;
    if (!BANK_BIN || !BANK_ACCOUNT_NO || !VIETQR_ADDINFO_PREFIX) {
      return res.status(500).json({
        error: 'Missing env BANK_BIN/BANK_ACCOUNT_NO/VIETQR_ADDINFO_PREFIX',
      });
    }

    const orderCode = `${VIETQR_ADDINFO_PREFIX}${Date.now()}`;

    // Tạo Order ở DB
    await createOrder({ orderCode, amount, description, channel: 'VietQR' });

    // Trả về ảnh QR (NV/FE hiển thị cho KH quét)
    const qrUrl = VIETQR_IMG(BANK_BIN, BANK_ACCOUNT_NO, amount, orderCode);
    console.log('qrUrl:', qrUrl);
    return res.json({ orderCode, amount, channel: 'VietQR', qrUrl });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'server error' });
  }
}
