import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import { createVietQR } from './routes/public';
import { cassoWebhook } from './routes/webhooks';
import { getOrderStatus, getOrders, deleteOrder, ordersStream, getOrderTransactions } from './routes/orders';

const app = express();

// CORS
app.use(cors({ origin: process.env.CORS_ORIGIN }));

// JSON for normal routes
app.use('/api', bodyParser.json());

// Routes
app.post('/api/create-vietqr', createVietQR);
app.get('/api/order-status', getOrderStatus);
app.get('/api/orders', getOrders);
app.delete('/api/orders/:orderCode', deleteOrder);
app.get('/api/orders/stream', ordersStream);
app.get('/api/orders/:orderCode/transactions', getOrderTransactions);

// Webhooks
// Keep raw body for signature verification (e.g., Casso x-casso-signature)
app.post(
  '/webhooks/casso',
  bodyParser.json(),
  cassoWebhook,
);

// Healthcheck
app.get('/', (_req, res) => res.send('VG Payments Backend (Casso-only) is running'));

app.listen(process.env.PORT, () => {
  console.log(`BE listening on :${process.env.PORT}`);
});
