'use client';

import { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { type Bill, type Method, type Refund, methods, parseMoney, refundableBalance, refundTotal, rupees, sumPayments } from '../lib/demo';
import { hasPendingRefund, type RefundCommand } from '../lib/payment-retry';
import { Dialog, Field } from './ui';

export function RefundDialog({ bill, refunds, close, save, connected }: {
  bill: Bill; refunds: Refund[]; close: () => void;
  connected: boolean;
  save: (input?: RefundCommand) => string | void | Promise<string | void>;
}) {
  const paid = (bill.order.advance?.amount ?? 0) + sumPayments(bill.payments);
  const alreadyReturned = refundTotal(refunds, bill.id);
  const remaining = refundableBalance(bill, alreadyReturned);
  const [mode, setMode] = useState('Partial refund');
  const [method, setMethod] = useState<Method>('UPI');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [recovery, setRecovery] = useState(() => connected && hasPendingRefund(bill.id));
  const partialAmount = parseMoney(amount);
  async function submit(input?: RefundCommand) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true); setError('');
    try {
      const failure = await save(input);
      if (failure) setError(failure);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not record the refund. Please retry.');
    } finally {
      inFlight.current = false;
      setRecovery(connected && hasPendingRefund(bill.id));
      setSaving(false);
    }
  }
  return <Dialog title="Record refund" description={bill.id + ' · ' + (bill.order.guest || 'Guest')} close={() => { if (!saving) close(); }}>
    {recovery ? <>
      <p className="hint">Check the previous refund before returning any more money to the customer.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn secondary" disabled={saving} onClick={close}>Go back</button>
        <button type="button" className="btn primary" disabled={saving} onClick={() => void submit()}>Check or retry refund</button>
      </div>
    </> : <form onSubmit={event => {
      event.preventDefault();
      if (saving) return;
      const value = mode === 'Full refund' ? remaining : partialAmount;
      if (!Number.isSafeInteger(value) || value <= 0 || value > remaining) { setError('Enter an amount up to ' + rupees(remaining, true) + '.'); return; }
      if (!reason.trim()) { setError('Add a short reason.'); return; }
      void submit({ billId: bill.id, amount: value, method, reason: reason.trim(), cancelled: cancelled && value === remaining, alreadyReturned });
    }}>
      <p className="refund-balance">Available to refund <strong>{rupees(remaining, true)}</strong></p>
      <fieldset className="form-grid form-fields" disabled={saving}>
        <Field label="Refund"><select value={mode} onChange={event => { setMode(event.target.value); setCancelled(false); }}><option>Full refund</option><option>Partial refund</option></select></Field>
        <Field label="Refund method"><select value={method} onChange={event => setMethod(event.target.value as Method)}>{methods.map(value => <option key={value}>{value}</option>)}</select></Field>
        {mode === 'Partial refund' && <Field label="Refund amount (₹)"><input inputMode="decimal" required value={amount} onChange={event => setAmount(event.target.value)} /></Field>}
        <Field label="Reason" wide><textarea required rows={2} maxLength={240} value={reason} onChange={event => setReason(event.target.value)} placeholder="e.g. Customer returned a dish…" /></Field>
      </fieldset>
      {mode === 'Full refund' && <label className="check-field"><input type="checkbox" disabled={saving} checked={cancelled} onChange={event => setCancelled(event.target.checked)} /> Cancel the entire bill after refund</label>}
      <p className="hint">To lower the final amount paid, return the difference to the customer, then record it here. The original invoice remains available.</p>
      {mode === 'Partial refund' && partialAmount > 0 && partialAmount <= remaining &&
        <p className="hint">Net paid after this refund <strong>{rupees(paid - alreadyReturned - partialAmount, true)}</strong></p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="btn secondary" disabled={saving} onClick={close}>Go back</button>
        <button className="btn primary" disabled={saving || remaining === 0}><RotateCcw size={17} aria-hidden="true" /> Confirm refund{cancelled ? ' and cancellation' : ''}</button></div>
    </form>}
  </Dialog>;
}
