'use client';

import { useState } from 'react';
import type { Booking } from './booking-types';
import { amountInput, bookingTotals, money } from './booking-calculations';
import { BookingDrawer, Field } from './booking-drawer';
import styles from './room-booking.module.css';

export default function RoomPrice({ booking, close, save }: {
  booking: Booking;
  close: () => void;
  save: (booking: Booking, reason: string) => void;
}) {
  const [rate, setRate] = useState(String(booking.rate / 100));
  const [items, setItems] = useState(() => (booking.extraItems ?? (booking.extraCharge > 0 ? [{ id: 'existing-extra', name: 'Extra time charge', amount: booking.extraCharge, note: '' }] : [])).map(item => ({ ...item, amount: String(item.amount / 100) })));
  const [discount, setDiscount] = useState(String(booking.discount / 100));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const extraItems = items.map(item => ({ ...item, name: item.name.trim(), note: item.note?.trim(), amount: amountInput(item.amount) }));
  const next = { ...booking, rate: amountInput(rate), extraItems, extraCharge: extraItems.reduce((sum, item) => sum + item.amount, 0), discount: amountInput(discount), extraReviewed: true };

  return <BookingDrawer title="Extra Charges / Price Adjustment" subtitle={booking.roomName} close={close} wide>
    <form onSubmit={event => {
      event.preventDefault();
      if ([next.rate, next.extraCharge, next.discount].some(amount => !Number.isSafeInteger(amount) || amount < 0) || extraItems.some(item => !item.name || !Number.isSafeInteger(item.amount) || item.amount <= 0) || next.discount > bookingTotals(next).gross || !reason.trim()) {
        setError('Check the prices, extra charge names, discount and reason.');
        return;
      }
      save(next, reason.trim());
    }}>
      <div className={styles.drawerContent}>
        <Field label="Nightly price including GST (₹)"><input required inputMode="decimal" value={rate} onChange={event => setRate(event.target.value)} /></Field>
        <section className={styles.panel}>
          <h3>Extra charges</h3>
          <p className={styles.muted}>Enter the total price for each charge, including 5% GST.</p>
          {items.map(item => <section key={item.id} className={styles.panel}>
            <div className={styles.twoColumns}>
              <Field label="Item name"><input required maxLength={100} value={item.name} onChange={event => setItems(previous => previous.map(row => row.id === item.id ? { ...row, name: event.target.value } : row))} /></Field>
              <Field label="Amount including GST (₹)"><input required inputMode="decimal" value={item.amount} onChange={event => setItems(previous => previous.map(row => row.id === item.id ? { ...row, amount: event.target.value } : row))} /></Field>
            </div>
            <Field label="Details (optional)"><input maxLength={160} value={item.note ?? ''} onChange={event => setItems(previous => previous.map(row => row.id === item.id ? { ...row, note: event.target.value } : row))} /></Field>
            <button type="button" className={styles.secondary} onClick={() => setItems(previous => previous.filter(row => row.id !== item.id))}>Remove charge</button>
          </section>)}
          <button type="button" className={styles.secondary} onClick={() => setItems(previous => [...previous, { id: crypto.randomUUID(), name: '', amount: '', note: '' }])}>+ Add extra charge</button>
        </section>
        <Field label="Discount (₹)"><input required inputMode="decimal" value={discount} onChange={event => setDiscount(event.target.value)} /></Field>
        <Field label="Reason"><input required value={reason} onChange={event => setReason(event.target.value)} /></Field>
        <p className={styles.amountHero}>Revised total <strong>{money(bookingTotals(next).total)}</strong></p>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </div>
      <div className={styles.drawerFooter}><button type="button" className={styles.secondary} onClick={close}>Cancel</button><button className={styles.primary}>Apply adjustment</button></div>
    </form>
  </BookingDrawer>;
}

