import type { Request, Response } from 'express';
import { upsertTransaction } from '../services/transactionService';
import { markOrderPaidIfMatch, markLatestPendingByAmount } from '../services/orderService';

/**
 * POST /webhooks/casso
 * Content-Type: application/json
 * Header: X-Casso-Token: <secret>  (khuyến nghị)
 */
export async function cassoWebhook(req: Request, res: Response) {
  try {
        console.log('--- CASSO HIT ---');
    console.log('Headers:', req.headers);
    console.log('Body:', JSON.stringify(req.body));


    const body = req.body as any;
    console.log('body:', body);

    const rawData = body?.data;
    const events: any[] = Array.isArray(rawData) ? rawData : rawData ? [rawData] : [];
    console.log('data:', events);

    if (!events.length) return res.json({ ok: true, processed: 0 });

    let processed = 0;
    const errors: Array<{ index: number; message: string }> = [];

    let matched = 0;
    for (let i = 0; i < events.length; i++) {
      const item = events[i];
      try {
        const candidateRefs = [
          item?.reference,
          item?.ref,
          item?.transaction_id,
          item?.trans_id,
          item?.tid,
          item?.id,
        ];
        const bankRefCode = candidateRefs
          .map((v: any) => (v === undefined || v === null ? undefined : String(v)))
          .find((v: string | undefined) => v !== undefined && v.trim() !== '' && v !== '0');
        if (!bankRefCode) {
          errors.push({ index: i, message: 'missing bankRefCode' });
          continue;
        }

        const occurredAt = (() => {
          const w = item?.transactionDateTime ?? item?.when ?? item?.time;
          if (!w) return null;
          if (typeof w === 'number') {
            const n = Number(w);
            const ms = n > 1e12 ? n : n > 1e9 ? n * 1000 : n;
            const d = new Date(ms);
            return isNaN(d.getTime()) ? null : d;
          }
          if (typeof w === 'string') {
            const s = w.includes('T') ? w : w.replace(' ', 'T');
            const d1 = new Date(s);
            if (!isNaN(d1.getTime())) return d1;
            const d2 = new Date(w);
            return isNaN(d2.getTime()) ? null : d2;
          }
          const d = new Date(w);
          return isNaN(d.getTime()) ? null : d;
        })();

        const description: string | undefined = item?.description ?? item?.content ?? item?.memo ?? undefined;
        const prefix = (process.env.VIETQR_ADDINFO_PREFIX || '').trim();
        let orderCode: string | null = null;
        if (description && prefix) {
          const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          // Tìm mã đơn xuất hiện ở bất kỳ vị trí nào trong mô tả, VD: "Thanh toan VG169..., ..."
          const re = new RegExp(`\\b${esc(prefix)}[A-Za-z0-9._:\\-]*`, 'i');
          const m = description.match(re);
          if (m && m[0]) {
            orderCode = m[0].toUpperCase();
          }
        }

        // Fallback: đôi khi mã đơn ở reference/ref thay vì description
        if (!orderCode && prefix) {
          const refFields = [item?.reference, item?.ref];
          for (const ref of refFields) {
            if (!ref || typeof ref !== 'string') continue;
            const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(`\\b${esc(prefix)}[A-Za-z0-9._:\\-]*`, 'i');
            const m = ref.match(re);
            if (m && m[0]) {
              orderCode = m[0].toUpperCase();
              break;
            }
          }
        }

        await upsertTransaction({
          provider: 'CASSO',
          bankRefCode,
          amount: item?.amount,
          status: 'SUCCESS',
          content: description,
          counterAccountName: item?.counterAccountName ?? item?.corresponsive_name ?? item?.counter_account_name ?? null,
          counterAccountNumber: item?.counterAccountNumber ?? item?.corresponsive_account ?? item?.counter_account_number ?? null,
          counterBankName: item?.counterAccountBankName ?? item?.corresponsive_bank ?? item?.counter_bank_name ?? item?.bankName ?? null,
          occurredAt: occurredAt ?? new Date(),
          raw: item,
          orderCodeSnapshot: orderCode,
        });

        if (orderCode) {
          const res = await markOrderPaidIfMatch(orderCode, item?.amount);
          console.log('[CASSO] extracted orderCode:', orderCode, 'match:', res);
          if (res?.updated) matched += 1;
        } else if (String(process.env.ALLOW_AMOUNT_ONLY_MATCH || '').toLowerCase() === 'true') {
          const minutesWindow = Number(process.env.AMOUNT_MATCH_WINDOW_MIN || 30);
          const res = await markLatestPendingByAmount(item?.amount, { minutesWindow });
          console.log('[CASSO] no orderCode; amount-match result:', res);
          if (res?.updated) matched += 1;
        } else {
          console.log('[CASSO] No orderCode found in payload description/reference. Skipped amount-only match.');
        }
        processed += 1;
      } catch (e: any) {
        errors.push({ index: i, message: e?.message || 'process error' });
      }
    }

    return res.json({ ok: true, processed, matched, errors });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'server error' });
  }
}
