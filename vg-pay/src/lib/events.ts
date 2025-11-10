import { EventEmitter } from 'events';

// Central event bus for server-side events
export const eventBus = new EventEmitter();
eventBus.setMaxListeners(100);

export type OrderEventName = 'order.created' | 'order.updated' | 'order.deleted';

export type OrderEventPayload = {
  id: string;
  orderCode: string;
  amount: any;
  description?: string | null;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
  channel?: any;
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AppEvent = {
  type: OrderEventName;
  data: OrderEventPayload;
};

