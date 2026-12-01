import { workspaceRequest } from './workspace-client';

type PaymentCommand = {
  id: string;
  revision?: number;
  data: { type: 'payment'; amount: number; method: string } | { type: 'reverse-payment'; index: number; reason: string };
};
const storageKey = (id: string) => 'sr-pending-payment-v1:' + id;

export function hasPendingPayment(id: string) {
  try { return Boolean(localStorage.getItem(storageKey(id))); }
  catch { return false; }
}

export async function submitPayment(path: string, id: string, command?: PaymentCommand) {
  const key = storageKey(id);
  const pending = localStorage.getItem(key);
  if (pending && command) throw new Error('Check or retry the previous payment before entering another.');
  if (!pending && !command) throw new Error('There is no pending payment to check.');
  if (!pending) localStorage.setItem(key, JSON.stringify({ ...command, requestId: crypto.randomUUID() }));
  try {
    const result = await workspaceRequest(path, { method: 'POST', body: pending ?? localStorage.getItem(key) });
    localStorage.removeItem(key);
    return result;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      // A sign-in failure cannot tell us whether the earlier attempt saved.
      if (status !== 401 && status !== 403) localStorage.removeItem(key);
      throw error;
    }
    throw new Error('The payment result is unknown. Use Check or retry payment before taking or returning money again.');
  }
}
