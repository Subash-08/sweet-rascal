'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Coffee, Download, ExternalLink, MessageCircle, Pencil, Printer } from 'lucide-react';
import { type Bill, type Refund, refundTotal, rupees, sessions, shortDate, sumPayments, totals } from '../lib/demo';
import { Dialog, Title } from './ui';
import { HeartMark } from './heart-mark';
import { BillCorrectionDialog, type BillCorrection } from './bill-correction';
import { workspaceRequest } from '../lib/workspace-client';
import '../app/invoice.css';

export type InvoiceShareEvent = {
  billId: string;
  channel: 'WhatsApp';
  action: 'opened';
  at: string;
};

export type BillPreviewProps = {
  refunds?: Refund[];
  bill: Bill;
  table: string;
  close: () => void;
  backLabel?: string;
  canVoid: boolean;
  onVoid: () => void;
  onShare?: (event: InvoiceShareEvent) => void;
  onDeparture?: () => void;
  onCorrect?: (input: BillCorrection) => Promise<void>;
};

const money = (amount: number) => rupees(amount, true);
const relationshipOptions = ['Solo', 'Family', 'Friends', 'Girl Friend / ’s', 'Companion'];
const ratingOptions = ['Super friendly', 'Friendly', 'Unfriendly', 'Reserved', 'Arrogant', 'Pain in the neck'];

function formatDate(date: string) {
  return date ? shortDate(date) + ' ' + date.slice(0, 4) : '';
}

function Mark({ name }: { name: string }) {
  return (
    <div className="sr-invoice-mark" aria-label={name}>
      <span>Sweet</span><HeartMark width={76} /><span>Rascal</span>
    </div>
  );
}

function RuledField({ label, children }: { label: string; children?: ReactNode }) {
  return <div className="sr-invoice-field"><dt>{label}</dt><dd>{children || '—'}</dd></div>;
}

function Tick({ label, checked }: { label: string; checked: boolean }) {
  return <li className="sr-invoice-tick"><span>{label}</span><span className="sr-invoice-box" aria-label={checked ? 'Selected' : 'Unselected'}>{checked ? '✓' : ''}</span></li>;
}

function Choices({ options, value, label }: { options: string[]; value?: string; label: string }) {
  const selected = value?.trim();
  const normalized = selected?.toLowerCase();
  const labels = selected && !options.some(option => option.toLowerCase() === normalized) ? [...options, selected] : options;
  return <ul className="sr-invoice-choices" aria-label={label}>{labels.map(option => <Tick key={option} label={option} checked={option.toLowerCase() === normalized} />)}</ul>;
}

function InvoiceSheet({ bill, table, mono }: { bill: Bill; table: string; mono: boolean }) {
  const { business, order } = bill;
  const tableName = bill.tableName ?? table;
  const { subtotal, saving, tax, total } = totals(order.items, bill.taxRate, order.discount);
  const advance = order.advance?.amount ?? 0;
  const tip = order.tip ?? 0;
  const payable = total + tip;
  const paid = sumPayments(bill.payments) - (bill.returnedAtCorrection ?? 0);
  const due = Math.max(0, payable - advance - paid);
  const received = [...(order.advance ? [order.advance] : []), ...bill.payments].reduce((groups, payment) => {
    groups.set(payment.method, (groups.get(payment.method) ?? 0) + payment.amount);
    return groups;
  }, new Map<string, number>());
  const mealOptions = order.session && !sessions.includes(order.session) ? [...sessions, order.session] : sessions;
  const amountRows = [
    ['Subtotal', subtotal],
    ...(saving ? [['Discount', -saving]] as const : []),
    [`CGST ${bill.taxRate}%`, tax],
    [`SGST ${bill.taxRate}%`, tax],
    ['Grand total', payable],
    [bill.returnedAtCorrection ? 'Net amount paid' : 'Amount paid', paid + advance],
    ...(due ? [['Amount due', due]] as const : []),
  ] as const;
  let dishNumber = 0;
  const dishRow = (item: Bill['order']['items'][number], key: string) => <tr key={key}>
    <td>{++dishNumber}</td><td>{item.name}{item.note && <small>{item.note}</small>}</td><td data-label="Qty">{item.quantity}</td>
    <td data-label="Unit price">{money(item.price)}</td><td data-label="Amount">{money(item.price * item.quantity)}</td>
  </tr>;

  return (
    <article className="sr-invoice-sheet" data-ink={mono ? 'mono' : 'colour'} aria-label={`Invoice ${bill.id}`}>
      <header className="sr-invoice-head">
        <div className="sr-invoice-stamp">
          <span><b>GSTIN</b> {business.gstin}</span>
          <span className="sr-invoice-number">Bill no.<b>{bill.id}</b></span>
          {bill.roomFood && <span className="sr-invoice-version">Room guest food bill</span>}
          {!!bill.correctionVersion && <span className="sr-invoice-version">Corrected copy · Version {bill.correctionVersion}</span>}
          <ul aria-label="Guest record">
            <Tick label="Blacklist" checked={order.blacklist === true} />
            <Tick label="No need to blacklist" checked={order.blacklist === false} />
          </ul>
        </div>
        <div className="sr-invoice-brand">
          <Mark name={business.name} />
          <p className="sr-invoice-script">Love in every bite…</p>
          <address>{business.address}</address>
        </div>
        <div className="sr-invoice-greeting">
          <span>{business.phone}</span>
          <Coffee size={31} strokeWidth={1.6} aria-hidden="true" />
          <span className="sr-invoice-script">bon appétit!</span>
        </div>
        <svg className="sr-invoice-flourish" viewBox="0 0 600 16" preserveAspectRatio="none" aria-hidden="true">
          <path fill="currentColor" d="M0 3c98 0 106 12 209 12h154C472 15 482 1 600 1v5C483 6 473 16 363 16H209C107 16 94 8 0 8Z" />
        </svg>
      </header>

      <div className="sr-invoice-visit">
        <dl className="sr-invoice-fields">
          {bill.roomFood && <><RuledField label="Room">{bill.roomFood.room}</RuledField><RuledField label="Meals from / to">{formatDate(bill.roomFood.from)}{bill.roomFood.from !== bill.roomFood.to ? ' – ' + formatDate(bill.roomFood.to) : ''}</RuledField></>}
          <RuledField label="Dated">{[formatDate(bill.date), bill.time].filter(Boolean).join(' · ')}</RuledField>
          <RuledField label="Guest name">{order.guest}</RuledField>
          <RuledField label="Phone number">{order.guestPhone}</RuledField>
          {!bill.roomFood && <><RuledField label="Name of host">{order.host}</RuledField>
          <RuledField label="Referred by">{order.referral}</RuledField>
          <div className="sr-invoice-field-pair">
            <RuledField label="Pet name">{order.pet}</RuledField>
            <RuledField label="Breed">{order.breed}</RuledField>
          </div></>}
          <div className="sr-invoice-field-pair">
            <RuledField label="Guests">{order.extraCovers ? `${order.covers} + ${order.extraCovers}` : order.covers}</RuledField>
            <RuledField label="Name of table">{tableName || (bill.roomFood ? '—' : 'Unassigned')}</RuledField>
          </div>
          {!bill.roomFood && <><RuledField label="Place of origin">{order.nativity}</RuledField>
          <RuledField label="Date & time of appointment">{[formatDate(order.date), order.time || order.seatedAt].filter(Boolean).join(' · ')}</RuledField>
          <RuledField label="Happy time started at">{order.seatedAt}</RuledField>
          <div className="sr-invoice-field-pair">
            <RuledField label="From">{order.hometown}</RuledField>
            <RuledField label="Place of stay at Yercaud">{order.stay}</RuledField>
          </div></>}
        </dl>
        {!bill.roomFood ? <ul className="sr-invoice-meals" aria-label="Meal session">
          {mealOptions.map(session => <Tick key={session} label={session} checked={session === order.session} />)}
        </ul> : <div className="sr-invoice-room-note"><strong>Meals included</strong>{Array.from(new Set(bill.roomFood.groups.map(group => group.session))).map(session => <span key={session}>{session}</span>)}</div>}
      </div>

      <table className="sr-invoice-items" aria-label="Itemized dishes">
        <colgroup><col /><col /><col /><col /><col /></colgroup>
        <thead><tr className="sr-invoice-print-ref"><th colSpan={5}>Sweet Rascal · Bill {bill.id}{bill.voided ? ' · Voided' : ''}</th></tr><tr>
          <th scope="col">No.</th><th scope="col">Dish savoured</th><th scope="col">Qty</th><th scope="col">Cost per dish</th><th scope="col">Amount</th>
        </tr></thead>
        <tbody>
          {bill.roomFood ? bill.roomFood.groups.flatMap(group => [
            <tr className="sr-invoice-meal-heading" key={group.id + '-heading'}><td colSpan={5}>{formatDate(group.date)} · {group.session}</td></tr>,
            ...group.items.map((item, index) => dishRow(item, group.id + '-' + index)),
            <tr className="sr-invoice-meal-subtotal" key={group.id + '-subtotal'}><td colSpan={4}>{group.session} subtotal</td><td>{money(totals(group.items, 0).subtotal)}</td></tr>,
          ]) : order.items.map((item, index) => dishRow(item, `${item.id}-${index}`))}
          {order.items.length === 0 && <tr><td colSpan={5}>No dishes recorded</td></tr>}
        </tbody>
      </table>

      <section className="sr-invoice-closing">
      <div className="sr-invoice-settlement">
        <div className="sr-invoice-welcome">
          <p className="sr-invoice-script">{business.footer}</p>
          <p>Com. Dr. Vishoo Kaliapa · Signature Chef &amp; Recipe Creator</p>
          <ul aria-label="Recorded payments">
            {Array.from(received, ([method, amount]) => <li key={method}><span>{method} received</span><span>{money(amount)}</span></li>)}
            {!!bill.returnedAtCorrection && <li className="sr-invoice-returned"><span>Returned to customer</span><span>−{money(bill.returnedAtCorrection)}</span></li>}
          </ul>
          <strong className="sr-invoice-status">{bill.voided ? 'Voided' : due === 0 ? 'Paid' : 'Payment pending'}</strong>
        </div>
        <dl className="sr-invoice-totals">
          {amountRows.map(([label, amount]) => (
            <div key={label} data-emphasis={label === 'Grand total' || label === 'Amount due' ? 'true' : undefined}>
              <dt>{label}</dt><dd>{money(amount)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <footer className="sr-invoice-footer">
        <Choices label="Party relationship" options={relationshipOptions} value={order.relationship} />
        <Choices label="Guest rating" options={ratingOptions} value={order.rating} />
      </footer>
      </section>
    </article>
  );
}

function whatsappNumber(value: string) {
  const trimmed = value.trim();
  if (!/^(?:\+|00)?[\d\s().-]+$/.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  if (trimmed.startsWith('00')) return whatsappNumber('+' + digits.slice(2));
  if (/^0?[6-9]\d{9}$/.test(digits)) return '91' + digits.slice(-10);
  return /^91[6-9]\d{9}$/.test(digits) ? digits : '';
}

function ShareInvoice({ bill, close, onShare, download, downloading }: Pick<BillPreviewProps, 'bill' | 'close' | 'onShare'> & { download: () => void; downloading: boolean }) {
  const [phone, setPhone] = useState(bill.order.guestPhone ?? '');
  const [opened, setOpened] = useState(false);
  const fieldId = useId();
  const number = whatsappNumber(phone);
  const message = `Hello, here is your bill ${bill.id} from ${bill.business.name}. Thank you for your order!`;
  const url = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;

  return (
    <Dialog title="Share bill on WhatsApp" close={close}>
      <ol className="sr-invoice-share-steps">
        <li>Download the bill PDF below.</li>
        <li>Open WhatsApp below. Attach the saved PDF to the prefilled message and send it.</li>
      </ol>
      <button type="button" className="btn secondary sr-invoice-print-pdf" disabled={downloading} onClick={download}><Download size={16} /> {downloading ? 'Preparing PDF…' : 'Download PDF'}</button>
      <p className="sr-invoice-share-note">Review the PDF before sharing. It includes the guest information and legacy fields shown in the preview.</p>
      <div className="field">
        <label htmlFor={fieldId}>Customer WhatsApp number</label>
        <input id={fieldId} type="tel" autoComplete="tel" value={phone} placeholder="+91 98765 43210"
          aria-invalid={Boolean(phone.trim() && !number)} aria-describedby={fieldId + '-hint'}
          onChange={event => { setPhone(event.target.value); setOpened(false); }} />
        <small id={fieldId + '-hint'}>{phone.trim() && !number ? 'Enter a valid Indian mobile number or include the country code with +.' : 'Indian mobile numbers can be entered without +91.'}</small>
      </div>
      <p className="sr-invoice-message">{message}</p>
      <div className="dialog-actions">
        {number
          ? <a className="btn primary" href={url} target="_blank" rel="noopener noreferrer" onClick={() => {
            setOpened(true);
            onShare?.({ billId: bill.id, channel: 'WhatsApp', action: 'opened', at: new Date().toISOString() });
          }}>Open WhatsApp <ExternalLink size={16} /></a>
          : <button className="btn primary" type="button" disabled>Open WhatsApp <ExternalLink size={16} /></button>}
      </div>
      <p className="sr-invoice-share-note" role="status">{opened ? 'WhatsApp link opened. Attach the saved PDF in the chat, then send it.' : ''}</p>
    </Dialog>
  );
}

export function BillPreview({ bill, table, close, backLabel = 'Bills', canVoid, onVoid, onShare, onDeparture, refunds = [], onCorrect }: BillPreviewProps) {
  const [mono, setMono] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const preview = useRef<HTMLDivElement>(null);
  const downloadLock = useRef(false);
  const [correcting, setCorrecting] = useState(false);
  const [original, setOriginal] = useState<Bill>();
  const [history, setHistory] = useState<{ id: string; reason: string; at: string; actor: string; after: Bill }[]>();
  const billRefunds = refunds.filter(refund => refund.billId === bill.id);
  const returned = refundTotal(billRefunds, bill.id);
  const paid = (bill.order.advance?.amount ?? 0) + sumPayments(bill.payments);
  const number = whatsappNumber(bill.order.guestPhone ?? '');
  const message = `Hello, here is your bill ${bill.id} from ${bill.business.name}. Thank you for your order!`;
  if (original) return <BillPreview bill={original} table={table} close={() => setOriginal(undefined)} backLabel="Back to current bill" canVoid={false} onVoid={() => {}} />;
  async function download(print = false) {
    if (downloadLock.current) return;
    const sheet = preview.current?.querySelector<HTMLElement>('.sr-invoice-sheet');
    if (!sheet) return;
    downloadLock.current = true;
    setDownloading(true);
    setDownloadError('');
    try {
      const { downloadInvoicePdf } = await import('../lib/invoice-pdf');
      await downloadInvoicePdf(sheet, bill.id, print);
    } catch (error) { setDownloadError(error instanceof Error ? error.message : 'PDF could not be prepared. Try Print A4.'); }
    finally { downloadLock.current = false; setDownloading(false); }
  }

  return (
    <div className="sr-invoice-preview" ref={preview}>
      <div className="sr-invoice-controls">
        <Title title={`Bill ${bill.id}`} subtitle="Print or save as PDF in A4 portrait. Check that paper size is A4 in the print dialog." action={<>
          <button className="btn secondary" type="button" onClick={close}><ArrowLeft size={16} /> {backLabel}</button>
          <div className="sr-invoice-modes" role="group" aria-label="Print colour">
            <button className="btn" type="button" aria-pressed={!mono} onClick={() => setMono(false)}>Colour</button>
            <button className="btn" type="button" aria-pressed={mono} onClick={() => setMono(true)}>Black &amp; white</button>
          </div>
          {!bill.voided && (number ? <div className="sr-whatsapp-actions">
            <a className="btn secondary" href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"
              onClick={() => onShare?.({ billId: bill.id, channel: 'WhatsApp', action: 'opened', at: new Date().toISOString() })}><MessageCircle size={16} /> WhatsApp</a>
            <button className="icon-button" type="button" aria-label="Change WhatsApp number" onClick={() => setShareOpen(true)}><Pencil size={16} /></button>
          </div> : <button className="btn secondary" type="button" onClick={() => setShareOpen(true)}><MessageCircle size={16} /> WhatsApp</button>)}
          <button className="btn secondary" type="button" disabled={downloading} onClick={() => void download()}><Download size={16} /> {downloading ? 'Preparing PDF…' : 'Download PDF'}</button>
          <button className="btn primary" type="button" disabled={downloading} onClick={() => void download(true)}><Printer size={16} /> Print A4</button>
        </>} />
      </div>
      {downloadError && <p className="sr-invoice-controls error" role="alert">{downloadError}</p>}
      {number && !bill.voided && <p className="sr-invoice-controls hint sr-invoice-share-hint">WhatsApp opens the chat for +{number}. Download the PDF and attach it in the chat.</p>}
      {onDeparture && <div className="sr-invoice-controls panel bill-departure">
        <div><strong>{bill.order.kind === 'Parcel' ? 'Confirm pickup when collected' : 'Free the table when guests leave'}</strong><p>{bill.order.kind === 'Parcel' ? 'You can do this later from the Billing Desk.' : 'The table stays occupied until you confirm departure.'}</p></div>
        <button type="button" className="btn secondary" onClick={onDeparture}>{bill.order.kind === 'Parcel' ? 'Mark collected' : 'Confirm departure'}</button>
      </div>}
      <InvoiceSheet bill={bill} table={table} mono={mono} />
      {billRefunds.length > 0 && <section className="panel sr-invoice-controls bill-adjustments section-spacing">
        <h2>Refund history</h2>
        <p>Payments received {rupees(paid, true)} · Returned {rupees(returned, true)} · Net paid {rupees(Math.max(0, paid - returned), true)}</p>
        <ul>{billRefunds.map(refund => <li key={refund.id}>
          <strong>{rupees(refund.amount, true)} · {refund.method}</strong>
          <span>{refund.reason}{refund.cancelled ? ' · Bill cancelled' : ''}</span>
        </li>)}</ul>
      </section>}
      {canVoid && !bill.voided && !billRefunds.some(refund => refund.cancelled) && returned < paid &&
        <div className="sr-invoice-controls sr-invoice-admin"><button className="btn secondary" type="button" onClick={onVoid}>Adjust issued bill</button></div>}
      {onCorrect && !bill.voided && !billRefunds.some(refund => refund.cancelled) && <div className="sr-invoice-controls sr-invoice-admin">
        <button type="button" className="btn primary" onClick={() => setCorrecting(true)}>Correct bill</button>
      </div>}
      {!!bill.correctionVersion && <section className="panel sr-invoice-controls bill-adjustments">
        <h2>Correction history</h2><p>Current version {bill.correctionVersion}. Original invoice retained.</p>
        <button className="btn secondary" onClick={async () => {
          try { const result = await workspaceRequest('invoice?' + new URLSearchParams({ id: bill.id })); setHistory(result.corrections); }
          catch (error) { setDownloadError(error instanceof Error ? error.message : 'Could not load corrections.'); }
        }}>Show corrections</button>
        {history?.map(entry => <p key={entry.id}>{entry.at} · {entry.actor} · {entry.reason}</p>)}
        <button className="btn secondary" onClick={async () => {
          try { setOriginal((await workspaceRequest('invoice?' + new URLSearchParams({ id: bill.id }))).originalBill); }
          catch (error) { setDownloadError(error instanceof Error ? error.message : 'Could not load original bill.'); }
        }}>View original invoice</button>
      </section>}
      {correcting && onCorrect && <BillCorrectionDialog bill={bill} returned={returned} close={() => setCorrecting(false)} save={async input => {
        await onCorrect(input); setCorrecting(false); setHistory(undefined);
      }} />}
      {shareOpen && !bill.voided && <ShareInvoice bill={bill} close={() => setShareOpen(false)} onShare={onShare} download={() => void download()} downloading={downloading} />}
    </div>
  );
}
