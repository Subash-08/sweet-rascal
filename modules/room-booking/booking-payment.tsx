'use client';

import { useContext, useState } from 'react';
import { Banknote, Smartphone } from 'lucide-react';
import { amountInput, money } from './booking-calculations';
import { BookingDrawer, BookingSaveContext, Field } from './booking-drawer';
import styles from './room-booking.module.css';

export type PaymentTarget = 'advance' | 'room' | 'refund';
export type SavePayment = (amount: number, method: 'Cash' | 'UPI', reason: string) => void;

export function BookingPaymentFields({ target, due, save, close, method: controlledMethod, onMethodChange }: {
  target: PaymentTarget;
  due: number;
  save: SavePayment;
  close?: () => void;
  method?: 'Cash' | 'UPI';
  onMethodChange?: (method: 'Cash' | 'UPI') => void;
}) {
  const { busy, retry } = useContext(BookingSaveContext);
  const [amount, setAmount] = useState('');
  const [localMethod, setLocalMethod] = useState<'Cash' | 'UPI'>('UPI');
  const method = controlledMethod ?? localMethod;
  function setMethod(value: 'Cash' | 'UPI') {
    setLocalMethod(value);
    onMethodChange?.(value);
  }
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const entered = amount ? amountInput(amount) : due;
  const cashChange = target !== 'refund' && method === 'Cash' && entered > due;
  const value = cashChange ? due : entered;
  const disabled = busy || Boolean(retry);

  return <form className={close ? undefined : styles.inlinePayment} onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    if (!Number.isSafeInteger(value) || value <= 0 || value > due || (target === 'refund' && !reason.trim())) {
      setError('Enter a valid amount within the balance and a reason for a refund.');
      return;
    }
    setError('');
    save(value, method, reason.trim());
  }}>
    <div className={close ? styles.drawerContent : styles.inlinePaymentFields}>
      {close && <div className={styles.amountHero}><span>{target === 'refund' ? 'Available to return' : 'Balance Due'}</span><strong>{money(due)}</strong></div>}
      <div className={styles.paymentMethods} role="group" aria-label="Payment Method">
        {(['Cash', 'UPI'] as const).map(option => <button type="button" key={option} disabled={disabled} aria-pressed={method === option} className={method === option ? styles.selectedMethod : ''} onClick={() => setMethod(option)}>
          {option === 'Cash' ? <Banknote size={19}/> : <Smartphone size={19}/>} {option}
        </button>)}
      </div>
      <Field label="Payment Amount (₹)"><input inputMode="decimal" placeholder="Enter amount" disabled={disabled} value={amount} onChange={event => setAmount(event.target.value)}/></Field>
      {cashChange && <p className={styles.warning}>Return {money(entered - due)} in cash change.</p>}
      {target === 'refund' && <Field label="Reason"><input value={reason} disabled={disabled} onChange={event => setReason(event.target.value)} required maxLength={240}/></Field>}
      {target !== 'refund' && close && <Field label="Note (optional)"><input value={reason} disabled={disabled} onChange={event => setReason(event.target.value)} maxLength={240}/></Field>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
    <div className={close ? styles.drawerFooter : styles.inlinePaymentActions}>
      {close && <button type="button" className={styles.secondary} disabled={disabled} onClick={close}>Cancel</button>}
      <button type="button" className={styles.secondary} disabled={disabled} onClick={() => setAmount(String(due / 100))}>Fill balance</button>
      <button className={styles.primary} disabled={disabled || (entered > due && !cashChange)}>{busy ? 'Saving…' : target === 'refund' ? 'Record Refund' : cashChange ? 'Record After Change' : amount ? 'Record Payment' : 'Record Full Payment'}</button>
    </div>
  </form>;
}

export default function BookingPayment({ target, due, close, save }: {
  target: PaymentTarget;
  due: number;
  close: () => void;
  save: SavePayment;
}) {
  return <BookingDrawer title={target === 'refund' ? 'Record Refund' : target === 'advance' ? 'Record Advance' : 'Record Payment'} close={close}>
    <BookingPaymentFields target={target} due={due} save={save} close={close}/>
  </BookingDrawer>;
}
