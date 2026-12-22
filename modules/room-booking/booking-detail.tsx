'use client';
import { useContext, useState } from 'react';
import { CalendarDays, LogIn, LogOut, ReceiptText } from 'lucide-react';
import { BookingPaymentFields, type SavePayment } from './booking-payment';
import type { Booking, Payment } from './booking-types';
import { bookingTotals, checkInDateWarning, dateTimeLabel, money } from './booking-calculations';
import { BookingDrawer, BookingSaveContext } from './booking-drawer';
import styles from './room-booking.module.css';

export function Totals({booking}: {booking: Booking}) {
  const t = bookingTotals(booking);
  return <dl className={styles.totals}>
    <div><dt>{t.count} night(s) × {money(booking.rate)}</dt><dd>{money(t.count * booking.rate)}</dd></div>
    {booking.extraItems ? booking.extraItems.map(item => <div key={item.id}><dt>{item.name}</dt><dd>{money(item.amount)}</dd></div>) : booking.extraCharge > 0 && <div><dt>Extra charge</dt><dd>{money(booking.extraCharge)}</dd></div>}
    {t.discount > 0 && <div><dt>Discount</dt><dd>−{money(t.discount)}</dd></div>}
    <div><dt>Room charges before GST</dt><dd>{money(t.base)}</dd></div>
    <div><dt>CGST 2.5%</dt><dd>{money(t.cgst)}</dd></div>
    <div><dt>SGST 2.5%</dt><dd>{money(t.sgst)}</dd></div>
    <div className={styles.total}><dt>Grand total</dt><dd>{money(t.total)}</dd></div>
    <div><dt>Advance received</dt><dd>{money(t.advance)}</dd></div>
    <div><dt>Room payment</dt><dd>{money(t.roomPayment)}</dd></div>
    <div className={styles.balance}><dt>{t.balance < 0 ? 'Amount to return' : 'Balance due'}</dt><dd>{money(Math.abs(t.balance))}</dd></div>
  </dl>;
}

export function BookingDetail({booking,close,edit,checkIn,checkout,invoice,pay,price,cancel,reverse,correct,canManage=true,pastStay=false}: {
  booking:Booking; close:()=>void; edit:()=>void; checkIn:()=>void; checkout:()=>void; invoice:()=>void;
  pay:()=>void; price:()=>void; cancel:()=>void; reverse:(payment:Payment)=>void; correct:()=>void; canManage?:boolean; pastStay?:boolean;
}) {
  const [tab,setTab]=useState('Stay');
  const [arrivalWarning, setArrivalWarning] = useState<string>();
  const active = ['Confirmed','Checked in'].includes(booking.status);
  const dateWarning = booking.status === 'Confirmed' ? arrivalWarning ?? checkInDateWarning(booking) : undefined;
  const t=bookingTotals(booking);
  function startCheckIn() {
    const warning = checkInDateWarning(booking);
    if (warning) setArrivalWarning(warning);
    else checkIn();
  }
  return <BookingDrawer title={booking.roomName} subtitle={booking.id+' · '+booking.status} close={close} wide>
    <div className={styles.drawerContent}>
      <div className={styles.sectionHeader}><div><h2>{booking.guest.name}</h2><p>{booking.guest.phone || 'No phone'}</p>{booking.guestCount!==undefined&&<p>Number of Guests · {booking.guestCount}</p>}{booking.guestAddress&&<p className={styles.guestAddress}>{booking.guestAddress}</p>}</div>{active && <button className={styles.secondary} onClick={edit}>Edit booking / guest</button>}</div>
      <div className={styles.tabBar}>{['Stay','Payments','Activity'].map(item=><button key={item} className={item===tab?styles.activeTab:''} onClick={()=>setTab(item)}>{item}</button>)}</div>
      {tab==='Stay' && <><div className={styles.detailLayout}><section className={styles.detailPane}><h3>Stay details</h3><p>Check-in · {dateTimeLabel(booking.checkIn)}</p><p>Check-out · {dateTimeLabel(booking.checkOut)}</p>{booking.actualIn && <p>Arrived · {dateTimeLabel(booking.actualIn)}</p>}{booking.actualOut && <p>Departed · {dateTimeLabel(booking.actualOut)}</p>}<p>{booking.notes || 'No notes'}</p>{active && canManage && <button className={styles.secondary} onClick={price}>Extra Charges / Price Adjustment</button>}{t.needsReview && <p className={styles.warning}>Review late checkout charge.</p>}</section><section className={styles.detailPane}><h3>Payment summary</h3><Totals booking={booking}/></section></div></>}
      {tab==='Payments' && <><Totals booking={booking}/><div className={styles.ledger}>{booking.payments.map(p=><div key={p.id} className={styles.checkoutLine}><span>{p.kind==='advance'?'Advance':'Room payment'} · {p.method} · {dateTimeLabel(p.at)} {p.reversed?'· Reversed':''}</span><strong>{money(p.amount)}</strong>{active && canManage && !p.reversed && p.amount>0 && <button className={styles.secondary} onClick={()=>reverse(p)}>Reverse</button>}</div>)}</div></>}
      {tab==='Activity' && <div className={styles.ledger}>{booking.events.map(e=><p key={e.id}>{dateTimeLabel(e.at)} · {e.text}{e.reason?' · '+e.reason:''}</p>)}</div>}
      {dateWarning && <p className={styles.warning} role="status">{pastStay ? 'The scheduled check-out time has passed. If the guest completed this stay, you can issue the room bill using the saved dates.' : dateWarning}</p>}
    </div>
    <div className={styles.drawerFooter}>
      {active && <>
        <button className={styles.secondary} onClick={cancel}>Cancel booking</button>
        <button className={styles.secondary} disabled={t.balance===0||t.balance<0&&!canManage} onClick={pay}>{t.balance<0?'Return payment':'Record payment'}</button>
        {booking.status === 'Checked in' && <button className={styles.primary} onClick={checkout}><LogOut size={16} aria-hidden="true"/> Check Out Guest</button>}
        {pastStay && <button className={styles.primary} onClick={checkout}><ReceiptText size={16} aria-hidden="true"/> Bill Past Stay</button>}
        {booking.status === 'Confirmed' && !pastStay && (dateWarning
          ? <button className={styles.primary} onClick={edit}><CalendarDays size={16} aria-hidden="true"/> Update Stay Dates</button>
          : <button className={`${styles.primary} ${styles.checkInButton}`} onClick={startCheckIn}><LogIn size={16} aria-hidden="true"/> Check In Guest</button>)}
      </>}
      {booking.invoice && <>
        {canManage && <button className={styles.secondary} onClick={correct}>Correct bill</button>}
        <button className={styles.primary} onClick={invoice}>View invoice</button>
      </>}
    </div>
  </BookingDrawer>;
}

export function BookingCheckout({ booking, close, price, pay, issue, correcting, canManage = true, canMark = true, pastStay = false }: {
  booking: Booking;
  close: () => void;
  price: () => void;
  pay: SavePayment;
  issue: (marked: boolean) => void;
  correcting: boolean;
  canManage?: boolean;
  canMark?: boolean;
  pastStay?: boolean;
}) {
  const t = bookingTotals(booking);
  const { busy, retry } = useContext(BookingSaveContext);
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'UPI'>(() => booking.payments.findLast(payment => !payment.reversed && payment.amount > 0)?.method ?? 'UPI');
  const [markedChoice, setMarkedChoice] = useState<boolean>();
  const defaultMarked = booking.payments.some(payment => payment.method === 'UPI' && !payment.reversed && payment.amount > 0) || (t.balance > 0 && paymentMethod === 'UPI');
  const marked = markedChoice ?? booking.invoice?.markedForReview ?? defaultMarked;
  const [confirmed, setConfirmed] = useState(false);
  return <BookingDrawer title={pastStay ? 'Bill Past Stay' : correcting ? 'Correct Room Bill' : 'Checkout'} subtitle={booking.roomName + ' · ' + booking.guest.name} close={close} wide initialDirty={correcting} savedVersion={booking.payments.length}>
    <div className={styles.drawerContent}>
      <div className={styles.detailLayout}>
        <section className={styles.detailPane}>
          <h3>Room Charges</h3>
          <p>{dateTimeLabel(booking.checkIn)} – {dateTimeLabel(booking.checkOut)}</p>
          {pastStay && <p>The invoice will use today’s issue date and show the original stay dates.</p>}
          {canManage && <button type="button" className={styles.secondary} onClick={price}>Extra Charges / Price Adjustment</button>}
          <Totals booking={booking}/>
        </section>
        <section className={styles.detailPane}>
          <h3>{t.balance < 0 ? 'Record Refund' : 'Record Payment'}</h3>
          {t.balance === 0
            ? <p className={styles.success}>Full payment recorded</p>
            : t.balance < 0 && !canManage
              ? <p className={styles.warning}>Billing access is required to return the excess payment.</p>
              : <BookingPaymentFields key={booking.payments.length + ':' + t.balance} target={t.balance < 0 ? 'refund' : 'room'} due={Math.abs(t.balance)} save={pay} method={paymentMethod} onMethodChange={setPaymentMethod}/>}
          {t.needsReview && <p className={styles.warning}>Review the extra checkout charge under Extra Charges / Price Adjustment.</p>}
          {canMark && <p><label><input type="checkbox" checked={marked} onChange={event => setMarkedChoice(event.target.checked)}/> Bill</label></p>}
          <p><label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> {pastStay ? 'I confirm the guest completed this stay and I have checked the charges' : 'I have checked the stay and charges'}</label></p>
        </section>
      </div>
    </div>
    <div className={styles.drawerFooter}>
      <button className={styles.secondary} onClick={close}>Go back</button>
      <button className={styles.primary} disabled={busy || Boolean(retry) || !confirmed || t.balance !== 0 || t.needsReview} onClick={() => issue(marked)}>{correcting ? 'Issue Corrected Bill' : 'Issue Room Bill'}</button>
    </div>
  </BookingDrawer>;
}
