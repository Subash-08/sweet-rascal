import { workspaceRequest } from './workspace-client';
import type { Method } from './demo';

type PaymentCommand = {
  id: string;
  revision?: number;
  data: { type: 'payment'; amount: number; method: string } | { type: 'reverse-payment'; index: number; reason: string };
};
export type RefundCommand = {
  billId: string;
  amount: number;
  method: Method;
  reason: string;
  cancelled: boolean;
  alreadyReturned: number;
};
const paymentKey = (id: string) => 'sr-pending-payment-v1:' + id;
const refundKey = (id: string) => 'sr-pending-refund-v1:' + id;

function hasPending(key: string) {
  try { return Boolean(localStorage.getItem(key)); }
  catch { return false; }
}

export const hasPendingPayment = (id: string) => hasPending(paymentKey(id));
export const hasPendingRefund = (id: string) => hasPending(refundKey(id));

export function submitPayment(path: string, id: string, command?: PaymentCommand) {
  return submitStoredMutation(path, paymentKey(id), 'payment', command && (() => ({ ...command, requestId: crypto.randomUUID() })));
}

export function submitRefund(billId: string, command?: RefundCommand) {
  return submitStoredMutation('refunds', refundKey(billId), 'refund', command && (() => ({ ...command, id: crypto.randomUUID() })));
}

async function submitStoredMutation(path: string, key: string, kind: 'payment' | 'refund', create?: () => object) {
  const storageError = 'Enable site storage to check or retry this ' + kind + ' safely.';
  let pending: string | null;
  try { pending = localStorage.getItem(key); }
  catch { throw new Error(storageError); }
  if (pending && create) throw new Error('Check or retry the previous ' + kind + ' before entering another.');
  if (!pending && !create) throw new Error('There is no pending ' + kind + ' to check.');
  const body = pending ?? JSON.stringify(create!());
  if (!pending) {
    try { localStorage.setItem(key, body); }
    catch { throw new Error(storageError); }
  }
  try {
    const result = await workspaceRequest(path, { method: 'POST', body });
    localStorage.removeItem(key);
    return result;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      // A sign-in failure cannot tell us whether the earlier attempt saved.
      if (status !== 401 && status !== 403) {
        try { localStorage.removeItem(key); }
        catch { throw new Error(storageError); }
      }
      throw error;
    }
    throw new Error('The ' + kind + ' result is unknown. Use Check or retry ' + kind + ' before taking or returning money again.');
  }
}
