import { prisma } from '../src/lib/prisma';
import { listOrders } from './services/orderService';
import { listTransactionsForOrder } from './services/transactionService';

async function main() {

  console.log('orders:', await listTransactionsForOrder('VG1762594027565'));
}
main().finally(() => prisma.$disconnect());
