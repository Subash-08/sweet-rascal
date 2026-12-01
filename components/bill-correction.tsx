'use client';

import { useRef, useState } from 'react';
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { type Bill, type Line, type Method, discountAmount, methods, payable, parseMoney, rupees, sumPayments, totals } from '../lib/demo';
import { Dialog, Field } from './ui';

export type BillCorrection = { id: string; billId: string; version: number; alreadyReturned: number; guest: string; guestPhone: string;
  items: Line[]; adjustment?: { kind: 'percent' | 'amount'; value: number } | null; reason: string; method: Method; confirmedDifference: number };

export function BillCorrectionDialog({ bill, returned, close, save }: {
  bill: Bill; returned: number; close: () => void; save: (input: BillCorrection) => Promise<void>;
}) {
  const [guest, setGuest] = useState(bill.order.guest);
  const [phone, setPhone] = useState(bill.order.guestPhone ?? '');
  const [lines, setLines] = useState(bill.order.items.map(line => ({ ...line, priceInput: (line.price / 100).toFixed(2) })));
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<Method>('UPI');
  const [mealGroup, setMealGroup] = useState(bill.roomFood?.groups[0]?.id ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState(Boolean(bill.order.discount));
  const [adjustmentKind, setAdjustmentKind] = useState<'percent' | 'amount'>(bill.order.discount?.kind ?? 'amount');
  const [adjustmentInput, setAdjustmentInput] = useState(bill.order.discount
    ? String(bill.order.discount.value / (bill.order.discount.kind === 'amount' ? 100 : 1)) : '');
  const attempt = useRef<{ key: string; id: string }>(null);
  const items = lines.map(({ priceInput, ...line }) => ({ ...line, price: parseMoney(priceInput), servedQuantity: Math.min(line.quantity, line.servedQuantity ?? 0) }));
  const dishesValid = items.length > 0 && items.every(line => line.name.trim() && Number.isSafeInteger(line.price) && line.price >= 0 && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 99);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const adjustment = adjusting ? { kind: adjustmentKind, value: parseMoney(adjustmentInput) / (adjustmentKind === 'percent' ? 100 : 1) } : null;
  const saving = adjustment ? discountAmount(adjustment, subtotal) : 0;
  const adjustmentValid = !adjustment || Number.isFinite(adjustment.value) && adjustment.value > 0 && saving > 0 && saving < subtotal && (adjustment.kind !== 'percent' || adjustment.value <= 100);
  const valid = dishesValid && adjustmentValid;
  const order = { ...bill.order, items, discount: adjustment && adjustmentValid
    ? { ...adjustment, subtotal, pending: false, reason: reason.trim() } : undefined };
  const corrected = valid ? totals(items, bill.taxRate, order.discount) : undefined;
  const target = valid ? payable(order, bill.taxRate) : NaN;
  const netPaid = (bill.order.advance?.amount ?? 0) + sumPayments(bill.payments) - returned;
  const difference = target === payable(bill.order, bill.taxRate) ? 0 : target - netPaid;
  return <Dialog title="Correct bill" description={bill.id + ' · Owner access'} large close={() => { if (!busy) close(); }}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      if (!valid || !(target > 0) || !reason.trim() || difference !== 0 && !confirmed) { setError('Check the dishes, reason and payment confirmation.'); return; }
      const payload = { billId: bill.id, version: bill.correctionVersion ?? 0, alreadyReturned: returned, guest, guestPhone: phone,
        items, adjustment, reason: reason.trim(), method, confirmedDifference: difference };
      const key = JSON.stringify(payload);
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      setBusy(true); setError('');
      try { await save({ ...payload, id: attempt.current.id }); }
      catch (error) { setError(error instanceof Error ? error.message : 'Could not save the correction.'); }
      finally { setBusy(false); }
    }}>
      <fieldset disabled={busy} className="form-fields">
        <div className="form-grid"><Field label="Name on bill"><input value={guest} maxLength={120} onChange={event => setGuest(event.target.value)} /></Field>
          <Field label="Phone on bill"><input type="tel" value={phone} onChange={event => setPhone(event.target.value)} /></Field></div>
        <p className="hint">These details apply to this bill. The saved customer profile has its own contact details.</p>
        <div className="correction-items">{lines.map((line, index) => <div className="correction-line" key={line.id}>
          <Field label={bill.roomFood ? 'Dish · ' + (bill.roomFood.groups.find(group => group.items.some(item => item.id === line.id) || line.id.startsWith('room-add:' + group.id + ':'))?.session ?? 'Meal') : 'Dish'}><input required value={line.name} maxLength={120} onChange={event => setLines(current => current.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} /></Field>
          <Field label="Quantity"><input type="number" min={1} max={99} value={line.quantity} onChange={event => { setConfirmed(false); setLines(current => current.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item)); }} /></Field>
          <Field label="Unit price (₹)"><input inputMode="decimal" value={line.priceInput} onChange={event => { setConfirmed(false); setLines(current => current.map((item, i) => i === index ? { ...item, priceInput: event.target.value } : item)); }} /></Field>
          <button type="button" className="icon-button" aria-label={'Remove ' + line.name} onClick={() => { setConfirmed(false); setLines(current => current.filter((_, i) => i !== index)); }}><Trash2 size={17} /></button>
        </div>)}</div>
        {bill.roomFood && <Field label="Meal for new dish"><select value={mealGroup} onChange={event => setMealGroup(event.target.value)}>{bill.roomFood.groups.map(group => <option key={group.id} value={group.id}>{group.date} · {group.session}</option>)}</select></Field>}
        <button type="button" className="btn secondary" onClick={() => { setConfirmed(false); setLines(current => [...current, { id: (mealGroup ? 'room-add:' + mealGroup + ':' : 'special-') + crypto.randomUUID(), name: '', price: 0, priceInput: '', quantity: 1 }]); }}><Plus size={16} /> Add dish</button>
        <div className="correction-adjustment">
          <button type="button" className="btn secondary" aria-expanded={adjusting} aria-controls="bill-correction-adjustment" onClick={() => { setAdjusting(!adjusting); setConfirmed(false); }}><SlidersHorizontal size={16} />{adjusting ? 'Remove adjustment' : 'Price adjustment'}</button>
          {adjusting && <div id="bill-correction-adjustment" className="correction-adjustment-fields">
            <div className="form-grid">
              <Field label="Adjustment type"><select value={adjustmentKind} onChange={event => { setAdjustmentKind(event.target.value as 'percent' | 'amount'); setAdjustmentInput(''); setConfirmed(false); }}><option value="amount">Amount off (₹)</option><option value="percent">Percentage off (%)</option></select></Field>
              <Field label={adjustmentKind === 'amount' ? 'Amount off (₹)' : 'Percentage off (%)'}><input inputMode="decimal" value={adjustmentInput} aria-invalid={!adjustmentValid} onChange={event => { setAdjustmentInput(event.target.value); setConfirmed(false); }} /></Field>
            </div>
            <p className="hint">Applied to the dish subtotal before GST. Add the reason below.</p>
            {!adjustmentValid && <p className="error" role="alert">Enter a reduction greater than zero and below the dish subtotal. Use the refund flow for a full refund.</p>}
          </div>}
        </div>
        <dl className="totals"><div><dt>Net paid so far</dt><dd>{rupees(netPaid, true)}</dd></div>
          {adjusting && corrected && <><div><dt>Dish subtotal</dt><dd>{rupees(corrected.subtotal, true)}</dd></div><div><dt>Reduction{adjustment?.kind === 'percent' ? ` (${adjustment.value}%)` : ''}</dt><dd>−{rupees(corrected.saving, true)}</dd></div><div><dt>CGST ({bill.taxRate}%)</dt><dd>{rupees(corrected.tax, true)}</dd></div><div><dt>SGST ({bill.taxRate}%)</dt><dd>{rupees(corrected.tax, true)}</dd></div></>}
          <div className="total-line"><dt>Corrected total</dt><dd>{valid ? rupees(target, true) : dishesValid ? 'Check adjustment' : 'Check dishes'}</dd></div></dl>
        {valid && difference !== 0 && <><p><strong>{difference < 0 ? 'Return to customer ' : 'Collect extra payment '}{rupees(Math.abs(difference), true)}</strong></p>
          <Field label={difference < 0 ? 'Refund method' : 'Extra payment method'}><select value={method} onChange={event => { setConfirmed(false); setMethod(event.target.value as Method); }}>{methods.map(value => <option key={value}>{value}</option>)}</select></Field>
          <label className="check-field"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{difference < 0 ? 'I have returned this amount to the customer' : 'I have collected this extra amount'}</label></>}
        <Field label="Correction reason"><textarea required maxLength={240} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="btn secondary" disabled={busy} onClick={close}>Go back</button>
        <button className="btn primary" disabled={busy || !valid || difference !== 0 && !confirmed}>{busy ? 'Saving…' : 'Confirm correction'}</button></div>
    </form>
  </Dialog>;
}
