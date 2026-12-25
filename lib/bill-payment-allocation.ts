import type { Method, Payment, Refund } from './demo';

export type BillPaymentAllocation = { cash: number; upi: number };

/** Amounts are integer paise. Allocation describes money retained, not a new receipt. */
export function validBillPaymentAllocation(value: BillPaymentAllocation, net: number) {
  return [value.cash, value.upi, net].every(amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= 999_999_999)
    && value.cash + value.upi === net;
}

export function allocatedBillPayments(value: BillPaymentAllocation, refunds: Pick<Refund, 'amount' | 'method'>[], date: string, at: string): Payment[] {
  const amounts = new Map<Method, number>([['Cash', value.cash], ['UPI', value.upi]]);
  // Preserve gross receipts backing actual refunds; refunds remain separate ledger entries.
  for (const refund of refunds) amounts.set(refund.method, (amounts.get(refund.method) ?? 0) + refund.amount);
  return [...amounts].filter(([, amount]) => amount > 0).map(([method, amount]) => ({ method, amount, date, at }));
}
