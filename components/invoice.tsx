'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Download, ExternalLink, MessageCircle, Pencil, Printer } from 'lucide-react';
import { methods, type Bill, type Payment, type Refund, refundTotal, rupees, sessions, shortDate, sumPayments, totals, visitTotals } from '../lib/demo';
import { Dialog, Field, Title } from './ui';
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
  refundPending?: boolean;
  onVoid: () => void;
  onShare?: (event: InvoiceShareEvent) => void;
  onDeparture?: () => void;
  onCorrect?: (input: BillCorrection) => Promise<void>;
  linkedCustomer?: { id: string; name: string; phone: string };
};

const money = (amount: number) => rupees(amount);
const relationshipOptions = ['Solo', 'Family', 'Friends', 'Girl Friend / ’s', 'Companion'];
const ratingOptions = ['Super friendly', 'Friendly', 'Unfriendly', 'Reserved', 'Arrogant', 'Pain in the neck'];
const paperAddress = ['# 5, Lover’s Lane, Yercaud - 636 601', 'Shevaroyan Hills, Madras Presidency'];
const defaultAddress = /^#?\s*5,?\s+lover['’]s lane,\s*yercaud,\s*tamil nadu\s+636\s*601\.?$/i;
const chefName = 'Com. Dr. Vishu Kaliappan';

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

function Tick({ label, checked, extraBox }: { label: ReactNode; checked: boolean; extraBox?: boolean }) {
  return <li className="sr-invoice-tick"><span>{label}</span><span className="sr-invoice-box" aria-label={checked ? 'Selected' : 'Unselected'}>{checked ? '✓' : ''}</span>{extraBox && <span className="sr-invoice-box" aria-hidden="true" />}</li>;
}

function PaymentTicks({ label, payments }: { label: string; payments: Payment[] }) {
  return <ul className="sr-invoice-payment-methods" aria-label={label}>
    {[...methods, ...(payments.some(payment => payment.method === 'Card' && payment.amount > 0) ? ['Card'] : [])]
      .map(method => <Tick key={method} label={method} checked={payments.some(payment => payment.method === method && payment.amount > 0)} />)}
  </ul>;
}

function Choices({ options, value, label, relationship }: { options: string[]; value?: string; label: string; relationship?: boolean }) {
  const selected = value?.trim();
  const normalized = selected?.toLowerCase();
  const labels = selected && !options.some(option => option.toLowerCase() === normalized) ? [...options, selected] : options;
  const choices = <ul className="sr-invoice-choices" aria-label={label}>
    {labels.map(option => <Tick key={option} label={option} checked={option.toLowerCase() === normalized} extraBox={relationship && option === 'Girl Friend / ’s'} />)}
  </ul>;
  return relationship ? <div className="sr-invoice-relationship">{choices}<span className="sr-invoice-box sr-invoice-end-box" aria-hidden="true" /></div> : choices;
}

function InvoiceReverse() {
  return <section className="sr-invoice-reverse" aria-label="Reverse side of invoice">
    <p><strong>Respected guest,</strong></p>
    <div className="sr-invoice-letter">
      <p>If you have any dissatisfaction with regards to our ambience, comfort, food or services please feel free to either call me at 94437 00000 or e-mail me at <a href="mailto:vishukaliappa@gmail.com">vishukaliappa@gmail.com</a>.</p>
      <p>You can be rest assured that it will be taken in the right spirit and I will personally do the needful at the earliest because we fully attribute our growth to this extent based only on the guidance of fine people as yourself.</p>
      <p>You should express your grievance directly to us and have me attend to it personally as opposed to publicly berating us on the internet and dampening our spirits.</p>
      <p>I further humbly request you to spend a few minutes of your precious time for my sake and write a small review of &quot;Sweet Rascal&quot; on <a href="https://www.google.com">www.google.com</a>. Please attach photographs if you have any.</p>
      <p>Nothing gives me (an absolute teetotaller) a bigger high, than seeing a 5 star rating followed by a lovely review. Your review would make me remember you forever; not that I wouldn&apos;t otherwise!</p>
    </div>
    <p className="sr-invoice-signoff"><strong>With warm regards,</strong></p>
    <p className="sr-invoice-signoff">{chefName}<br />+91 94437 00000</p>
  </section>;
}

export function InvoiceBackPrint() {
  const [copies, setCopies] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sheet = useRef<HTMLElement>(null);
  const printing = useRef(false);
  return <section className="panel settings-panel section-spacing">
    <h2>A4 printing</h2>
    <p className="hint">Print the guest letter on blank sheets. In the print dialog, choose All pages, one copy and single-sided printing. Use Print front only in Bills when you reuse those sheets.</p>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!sheet.current || printing.current) return;
      printing.current = true;
      setBusy(true);
      setError('');
      try {
        const { downloadInvoicePdf } = await import('../lib/invoice-pdf');
        await downloadInvoicePdf(sheet.current, '', { backCopies: Number(copies) });
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not prepare the back-side letter.'); }
      finally { printing.current = false; setBusy(false); }
    }}>
      <Field label="Number of copies"><input type="number" min={1} max={100} step={1} required value={copies}
        onChange={event => setCopies(event.target.value)} disabled={busy} /></Field>
      <div className="row section-spacing">
        <button type="submit" className="btn primary" disabled={busy}><Printer size={16} />{busy ? 'Preparing print…' : 'Print back side only'}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
    <div hidden><article className="sr-invoice-sheet" data-ink="mono" ref={sheet}><InvoiceReverse /></article></div>
  </section>;
}

function InvoiceSheet({ bill, table, mono }: { bill: Bill; table: string; mono: boolean }) {
  const { business, order } = bill;
  const tableName = bill.tableName ?? table;
  const { subtotal, saving, tax, total } = visitTotals(order, bill.taxRate);
  const advance = order.advance?.amount ?? 0;
  const tip = order.tip ?? 0;
  const payable = total + tip;
  const checkoutPaid = sumPayments(bill.payments);
  const returned = bill.returnedAtCorrection ?? 0;
  const paid = checkoutPaid - returned;
  const due = Math.max(0, payable - advance - paid);
  const mealOptions = order.session && !sessions.includes(order.session) ? [...sessions, order.session] : sessions;
  const amountRows: { label: string; amount: number; paymentMethods?: ReactNode; emphasis?: boolean }[] = [
    { label: 'Total', amount: subtotal },
    ...(saving ? [{ label: 'Discount', amount: -saving }] : []),
    { label: `CGST ${bill.taxRate}%`, amount: tax },
    { label: `SGST ${bill.taxRate}%`, amount: tax },
    { label: 'Grand total', amount: payable, emphasis: true },
  ];
  if (order.advance && advance > 0) amountRows.push({
    label: 'Advance', amount: advance, paymentMethods: <PaymentTicks label="Advance payment methods" payments={[order.advance]} />,
  });
  amountRows.push({
    label: advance ? 'Balance paid' : bill.roomFood && returned ? 'Amount collected' : 'Amount paid', amount: checkoutPaid,
    paymentMethods: <PaymentTicks label="Checkout payment methods" payments={bill.payments} />,
  });
  if (returned) amountRows.push(
    { label: 'Returned to customer', amount: -returned },
    { label: bill.roomFood ? 'Net paid after refund' : 'Net amount paid', amount: paid + advance },
  );
  if (due) amountRows.push({ label: 'Balance due', amount: due, emphasis: true });
  const usedRows = Math.max(1, order.items.length) + (bill.roomFood?.groups.length ?? 0) * 2;
  const blankRows = Math.max(0, 12 - usedRows);
  const invoiceDateTime = [formatDate(bill.date), bill.time].filter(Boolean).join(' @ ');
  const footer = business.footer.trim();
  const closingWord = footer.match(/\s+(Gramercy!)$/i);
  let dishNumber = 0;
  const dishRow = (item: Bill['order']['items'][number], key: string) => <tr className="sr-invoice-dish-row" key={key}>
    <td>{++dishNumber}</td><td>{item.name}{item.note && <small>{item.note}</small>}</td><td data-label="Qty">{item.quantity}</td>
    <td data-label="Unit price">{money(item.price)}</td><td data-label="Amount">{money(item.price * item.quantity)}</td>
  </tr>;

  return (
    <article className="sr-invoice-sheet" data-ink={mono ? 'mono' : 'colour'} aria-label={`Invoice ${bill.id}`}>
      <header className="sr-invoice-head">
        <div className="sr-invoice-stamp">
          <strong>GSTIN: {business.gstin}</strong>
          <span className="sr-invoice-number">Itemized bill No. <b>{bill.id}</b></span>
          {bill.roomFood && <span className="sr-invoice-version">Room guest food bill</span>}
          <ul aria-label="Guest record">
            <Tick label={<strong className="sr-invoice-blacklist">Blacklist</strong>} checked={order.blacklist === true} />
            <Tick label="No need to blacklist" checked={order.blacklist !== true} />
          </ul>
        </div>
        <div className="sr-invoice-brand">
          <p className="sr-invoice-brand-top">bon appétit!</p>
          <Mark name={business.name} />
          <address>{defaultAddress.test(business.address.trim()) ? <>{paperAddress[0]}<br />{paperAddress[1]}</> : business.address}</address>
        </div>
        <div className="sr-invoice-business-phone">{business.phone}</div>
      </header>

      <div className="sr-invoice-visit">
        <dl className="sr-invoice-fields">
          {bill.roomFood && <><RuledField label="Room">{bill.roomFood.room}</RuledField><RuledField label="Meals from / to">{formatDate(bill.roomFood.from)}{bill.roomFood.from !== bill.roomFood.to ? ' – ' + formatDate(bill.roomFood.to) : ''}</RuledField></>}
          <RuledField label="Dated">{invoiceDateTime}</RuledField>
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
          <RuledField label="Date & time of appointment">{invoiceDateTime}</RuledField>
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
        {blankRows > 0 && <tbody className="sr-invoice-blank-rows" aria-hidden="true">
          {Array.from({ length: blankRows }, (_, index) => <tr key={index}><td /><td /><td /><td /><td /></tr>)}
        </tbody>}
      </table>

      <section className="sr-invoice-closing">
        <div className="sr-invoice-settlement">
          <div className="sr-invoice-welcome">
            {(bill.voided || due > 0) && <strong className="sr-invoice-status">{bill.voided ? 'Voided' : 'Payment pending'}</strong>}
            <p className="sr-invoice-script">{closingWord ? <>{footer.slice(0, closingWord.index)}<br />{closingWord[1]}</> : footer}</p>
            <p>{chefName} · Signature Chef &amp; Recipe Creator</p>
          </div>
          <div className="sr-invoice-totals">
            {amountRows.map(({ label, amount, paymentMethods, emphasis }) => (
              <div key={label} className="sr-invoice-total-row">
                <div className="sr-invoice-payment-cell">{paymentMethods}</div>
                <dl data-emphasis={emphasis ? 'true' : undefined}><dt>{label}</dt><dd>{money(amount)}</dd></dl>
              </div>
            ))}
          </div>
        </div>
        <footer className="sr-invoice-footer">
          <Choices label="Party relationship" options={relationshipOptions} value={order.relationship} relationship />
          <Choices label="Guest rating" options={ratingOptions} value={order.rating} />
        </footer>
        <p className="sr-invoice-turn-over">Please turn over</p>
      </section>
      <InvoiceReverse />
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

export function BillPreview({ bill, table, close, backLabel = 'Bills', canVoid, refundPending, onVoid, onShare, onDeparture, refunds = [], onCorrect, linkedCustomer }: BillPreviewProps) {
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
  async function download(output: 'download' | 'print-both' | 'print-front' = 'download') {
    if (downloadLock.current) return;
    const sheet = preview.current?.querySelector<HTMLElement>('.sr-invoice-sheet');
    if (!sheet) return;
    downloadLock.current = true;
    setDownloading(true);
    setDownloadError('');
    try {
      const { downloadInvoicePdf } = await import('../lib/invoice-pdf');
      await downloadInvoicePdf(sheet, bill.id, output);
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
          <button className="btn secondary" type="button" disabled={downloading} onClick={() => void download('print-both')}><Printer size={16} /> Print A4</button>
          <button className="btn primary" type="button" disabled={downloading} onClick={() => void download('print-front')}><Printer size={16} /> Print front only</button>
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
      {canVoid && (refundPending || !bill.voided && !billRefunds.some(refund => refund.cancelled) && returned < paid) &&
        <div className="sr-invoice-controls sr-invoice-admin"><button className="btn secondary" type="button" onClick={onVoid}>{refundPending ? 'Check or retry refund' : 'Record refund'}</button></div>}
      {onCorrect && !refundPending && !bill.voided && !billRefunds.some(refund => refund.cancelled) && <div className="sr-invoice-controls sr-invoice-admin">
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
      {correcting && onCorrect && <BillCorrectionDialog bill={bill} linkedCustomer={linkedCustomer} returned={returned} close={() => setCorrecting(false)} save={async input => {
        await onCorrect(input); setCorrecting(false); setHistory(undefined);
      }} />}
      {shareOpen && !bill.voided && <ShareInvoice bill={bill} close={() => setShareOpen(false)} onShare={onShare} download={() => void download()} downloading={downloading} />}
    </div>
  );
}
