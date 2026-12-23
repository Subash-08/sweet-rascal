import type { Method, Visit } from './demo';

export type HistoryResource = 'bills' | 'sales' | 'refunds' | 'activity' | 'payments';
export type HistorySort = 'newest' | 'oldest' | 'amount-desc' | 'amount-asc' | 'guest';
export type BillStatus = 'Paid' | 'Part refunded' | 'Refunded' | 'Cancelled' | 'Voided';
export type HistoryRow = {
  id: string; date: string; guest: string; kind: NonNullable<Visit['kind']>;
  time?: string; billId?: string; orderId?: string; at?: string; actor?: string; action?: string; detail?: string;
  total?: number; sales?: number; gst?: number; tip?: number; status?: BillStatus;
  amount?: number; salesAmount?: number; taxAmount?: number; tipAmount?: number;
  method?: Method; reason?: string; cancelled?: boolean; paymentType?: string;
};
export type HistoryResponse = {
  items: HistoryRow[]; next: string | null; previous: string | null; total: number; pageSize: number;
  summary: { sales: number; gst: number; tips: number; amount: number; salesAmount: number; taxAmount: number; tipAmount: number };
  generatedAt: string;
  paymentMethods?: PaymentCollection[];
};
type PaymentCollection = { method: string; amount: number };
export type DailyReportResponse = {
  bills: HistoryResponse; payments: HistoryResponse; refunds: HistoryResponse; activity: HistoryResponse;
  averageBill: number; paymentCollection: PaymentCollection[];
  dishes: { id: string; name: string; quantity: number; subtotal: number }[];
  services: { kind: HistoryRow['kind']; bills: number; guests: number; sales: number; gst: number }[];
};

export function dailyHeadline(data: DailyReportResponse) {
  return [
    { label: 'Sales incl. GST', value: data.bills.summary.sales, currency: true, detail: 'By invoice date' },
    { label: 'Total bills', value: data.bills.total, currency: false, detail: 'All issued bills' },
    { label: 'Items sold', value: data.dishes.reduce((total, dish) => total + dish.quantity, 0), currency: false, detail: 'Total dish quantity' },
    { label: 'Average bill', value: data.averageBill, currency: true, detail: 'Excludes cancelled and voided bills' },
  ];
}
export type OverviewResponse = {
  today: string; activeCount: number; upcomingCount: number; billsToday: number; billsIssued: number; guests: number;
  sales?: number; returnedSales?: number; netSales?: number; tips?: number; averageBill?: number; dineIn?: number; parcel?: number; roomFood?: number; roomBooking?: number;
  trend: { day: string; amount: number }[]; topDishes: { name: string; quantity: number }[]; recent: HistoryRow[];
};

export function dayOffset(day: string, count: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
