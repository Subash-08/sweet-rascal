'use client';

import { useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { HeartMark } from '../../components/heart-mark';
import { BookingDrawer } from './booking-drawer';
import { bookingTotals, dateTimeLabel, money } from './booking-calculations';
import type { Booking, InvoiceBusiness } from './booking-types';
import { roomBookingInvoiceBusiness } from './invoice-business';
import styles from './room-booking.module.css';

const sampleBusiness: InvoiceBusiness = { gstin: '33AAACP1935C1Z0', phone: '+91 94437 00000', name: 'Sweet Rascal', address: '# 5, Lover’s Lane, Yercaud - 636 601\nShevaroyan Hills, Madras Presidency', footer: 'Always welcome to your second home. Gramercy!' };
const relationships = ['Solo', 'Family', 'Friends', 'Girl Friend / ’s', 'Companion'];
const ratings = ['Super Friendly', 'Friendly', 'Unfriendly', 'Reserved', 'Arrogant', 'Pain in the Neck'];

function GuestChoices({ choices, label }: { choices: string[]; label: string }) {
  return <div className={styles.invoiceChoices} aria-label={label}>
    {choices.map(choice => <span key={choice}>{choice}<span className={styles.invoiceBox} aria-hidden="true" />
      {choice === 'Girl Friend / ’s' && <span className={styles.invoiceBox} aria-hidden="true" />}
    </span>)}
    {label === 'Guest Relationship' && <span className={styles.invoiceBox} aria-hidden="true" />}
  </div>;
}

export default function BookingInvoice({ booking, close, business = sampleBusiness }: {
  booking: Booking;
  close: () => void;
  business?: InvoiceBusiness;
}) {
  const sheet = useRef<HTMLElement>(null);
  const downloadLock = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const snapshot = booking.invoice;
  const issuedBusiness = snapshot?.business ?? roomBookingInvoiceBusiness(business);
  const b = snapshot?.booking ?? booking;
  const t = bookingTotals(b);
  const items = b.extraItems ?? (b.extraCharge > 0 ? [{ id: 'extra', name: 'Extra Charge', amount: b.extraCharge, note: '' }] : []);
  const rows = [
    ['Taxable Amount', t.base],
    ['CGST 2.5%', t.cgst],
    ['SGST 2.5%', t.sgst],
    ['Grand Total', t.total],
    ['Advance Received', t.advance],
    ['Room Payment', t.roomPayment],
    ['Amount Paid', t.paid],
    [t.balance < 0 ? 'Amount to Return' : 'Balance Due', Math.abs(t.balance)],
  ] as const;

  async function download() {
    if (!sheet.current || downloadLock.current) return;
    downloadLock.current = true;
    setDownloading(true);
    setDownloadError('');
    try {
      const { downloadInvoicePdf } = await import('../../lib/invoice-pdf');
      await downloadInvoicePdf(sheet.current, snapshot?.id ?? b.id);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Could not download the PDF. Try again.');
    } finally {
      downloadLock.current = false;
      setDownloading(false);
    }
  }

  return <BookingDrawer title="Room Bill Preview" subtitle={snapshot?.id.startsWith("ROOM-DEMO")?"Sample document for layout review":"Room Booking Invoice"} close={close} wide>
    <div className={styles.drawerContent}>
      <div className={styles.invoiceToolbar}>
        <span>{snapshot ? 'Issued Bill' : 'Draft Bill'}</span>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={downloading} onClick={() => void download()}><Download size={16}/>{downloading ? 'Preparing PDF…' : 'Download PDF'}</button>
          <button type="button" className={styles.secondary} disabled={downloading} onClick={() => window.print()}><Printer size={16}/> Print A4</button>
        </div>
      </div>
      {downloadError && <p role="alert" className={styles.error}>{downloadError}</p>}
      <article ref={sheet} className={styles.invoice} data-invoice-kind="room-booking" data-invoice-brand={issuedBusiness.name} aria-label="Room booking invoice">
        <header className={styles.roomInvoiceHeader}>
          <div className={styles.invoiceStamp}>
            <strong>GSTIN: {issuedBusiness.gstin}</strong>
            <span className={styles.invoiceNumber}>Itemized Bill No. <b>{snapshot?.id ?? b.id}</b></span>
            <span className={styles.invoiceVersion}>Room Booking Bill</span>
          </div>
          <div className={styles.invoiceBrand}>
            <h2>{issuedBusiness.name === 'Sweet Rascal' ? <>Sweet <HeartMark/> Rascal</> : issuedBusiness.name}</h2>
            <p style={{ whiteSpace: 'pre-line' }}>{issuedBusiness.address}</p>
          </div>
          <strong className={styles.invoiceBusinessPhone}>{issuedBusiness.phone}</strong>
        </header>
        <div className={styles.invoiceMeta} data-invoice-meta>
          <dl>
            <div><dt>Dated</dt><dd>{dateTimeLabel(snapshot?.issuedAt ?? b.checkOut)}</dd></div>
            <div><dt>Guest Name</dt><dd>{b.guest.name}</dd></div>
            <div><dt>Phone Number</dt><dd>{b.guest.phone || '—'}</dd></div>
            {b.guestCount !== undefined && <div><dt>Number of Guests</dt><dd>{b.guestCount}</dd></div>}
            <div><dt>Chargeable Days</dt><dd>{t.count}</dd></div>
          </dl>
          <dl>
            <div><dt>Room</dt><dd>{b.roomName}</dd></div>
            <div><dt>Check-In</dt><dd>{dateTimeLabel(b.checkIn)}</dd></div>
            <div><dt>Check-Out</dt><dd>{dateTimeLabel(b.checkOut)}</dd></div>
          </dl>
          {b.guestAddress && <dl className={styles.invoiceGuestAddress}><div><dt>Customer Address</dt><dd>{b.guestAddress}</dd></div></dl>}
        </div>
        <table className={styles.invoiceRooms}>
          <colgroup><col style={{ width: '8%' }}/><col style={{ width: '36%' }}/><col style={{ width: '12%' }}/><col style={{ width: '22%' }}/><col style={{ width: '22%' }}/></colgroup>
          <thead><tr><th>No.</th><th>Room / Description</th><th>Days</th><th>Rate per Day</th><th>Amount</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>{b.roomName}</td><td>{t.count}</td><td>{money(b.rate)}</td><td>{money(t.count * b.rate)}</td></tr>
            {items.map((item, index) => <tr key={item.id}><td>{index + 2}</td><td>{item.name}{item.note && <small className={styles.invoiceItemNote}>{item.note}</small>}</td><td>—</td><td>—</td><td>{money(item.amount)}</td></tr>)}
            {t.discount > 0 && <tr><td>—</td><td>Discount</td><td>—</td><td>—</td><td>−{money(t.discount)}</td></tr>}
            <tr className={styles.invoiceWritingSpace} data-invoice-writing-space aria-hidden="true"><td/><td/><td/><td/><td/></tr>
          </tbody>
          <tfoot><tr><td colSpan={2}>Total (incl. GST)</td><td>{t.count}</td><td/><td>{money(t.total)}</td></tr></tfoot>
        </table>
        <section className={styles.roomInvoiceClosing} data-invoice-closing>
          <div className={styles.invoiceSettlement}>
            <div className={styles.invoiceWelcome}><p style={{ whiteSpace: 'pre-line' }}>{issuedBusiness.footer.replace(/\s+(Gramercy!)$/i, '\n$1')}</p><small>Com. Dr. Vishu Kaliappan · Signature Chef &amp; Recipe Creator</small></div>
            <dl className={styles.invoiceTotals}>
              {rows.filter(([label, value]) => label !== 'Balance Due' || value !== 0).map(([label, value]) => <div key={label} data-emphasis={label === 'Grand Total' || undefined}><dt>{label === 'Amount Paid' ? <><span>Amount Paid</span><span className={styles.invoicePaymentChoices}>{['Cash', 'UPI'].map(method => <span key={method}>{method}<span className={styles.invoiceBox}>{b.payments.some(payment => payment.method === method && !payment.reversed && payment.amount > 0) ? '✓' : ''}</span></span>)}</span></> : label}</dt><dd>{money(value)}</dd></div>)}
            </dl>
          </div>
          <footer>
            <GuestChoices label="Guest Relationship" choices={relationships}/>
            <GuestChoices label="Guest Rating" choices={ratings}/>
          </footer>
        </section>
      </article>
    </div>
  </BookingDrawer>;
}
