'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { rupees, serviceDay, timeZone } from '../lib/demo';
import { dailyHeadline, dayOffset, type DailyReportResponse, type HistoryResponse, type HistoryRow } from '../lib/history';
import { downloadWorkspaceFile, workspaceRequest } from '../lib/workspace-client';
import { Badge, DataTable, Field, Title, type Column } from './ui';
import { TicketCard } from './ticket-card';
import { WorkspaceSkeleton } from './workspace-skeleton';
import { ReportTabs } from './report-tabs';

type Detail = 'bills' | 'dishes' | 'payments' | 'refunds' | 'activity';
type Format = 'xlsx' | 'csv' | 'pdf';
type Links = { onBill: (id: string) => void; onOrder: (id: string) => void };
const details: { id: Detail; label: string }[] = [
  { id: 'bills', label: 'Bills' }, { id: 'dishes', label: 'Dishes sold' },
  { id: 'payments', label: 'Payments' }, { id: 'refunds', label: 'Refunds' },
  { id: 'activity', label: 'Activity' },
];
const money = (paise?: number) => rupees(paise ?? 0, true);
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateFormat = new Intl.DateTimeFormat('en-IN', { timeZone, dateStyle: 'long' });
const displayTime = (row: HistoryRow) => row.at && Number.isFinite(Date.parse(row.at)) ? timeFormat.format(new Date(row.at)) : row.time || '—';
function validDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

export function DailyReport({ refresh = 0, ...links }: Links & { refresh?: number }) {
  const params = useSearchParams();
  const today = serviceDay(), requested = params.get('day') ?? today;
  const day = validDay(requested) && requested <= today ? requested : today;
  function selectDay(next: string) {
    if (validDay(next) && next <= today) window.history.pushState(null, '', '/reports?' + new URLSearchParams({ tab: 'daily', day: next }));
  }
  return <div className="connected-history">
    <Title title="Daily Sales Dashboard" subtitle={dateFormat.format(new Date(day + 'T12:00:00Z')) + ' · IST'} />
    <section className="panel ch-filters" aria-label="Day-wise report filters">
      <ReportTabs active="daily" from={day} to={day} />
      <div className="daily-date">
        <button className="btn secondary" type="button" onClick={() => selectDay(dayOffset(day, -1))} aria-label="Previous day"><ChevronLeft size={17} /></button>
        <Field label="Report date"><input type="date" value={day} max={today} onChange={event => selectDay(event.target.value)} /></Field>
        <button className="btn secondary" type="button" disabled={day >= today} onClick={() => selectDay(dayOffset(day, 1))} aria-label="Next day"><ChevronRight size={17} /></button>
        <button className="text-button" type="button" disabled={day === today} onClick={() => selectDay(today)}>Today</button>
      </div>
    </section>
    <DailyResults key={day + ':' + refresh} day={day} {...links} />
  </div>;
}

function DailyResults({ day, ...links }: Links & { day: string }) {
  const [data, setData] = useState<DailyReportResponse>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [detail, setDetail] = useState<Detail>('dishes');
  const [format, setFormat] = useState<Format>('xlsx');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const lifetime = useRef({ active: false, preparing: false });
  useEffect(() => {
    const session = lifetime.current;
    session.active = true;
    let current = true;
    workspaceRequest('daily-report?' + new URLSearchParams({ day })).then((result: DailyReportResponse) => {
      if (current) setData(result);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'Could not load the day-wise report.');
    });
    return () => { current = false; session.active = false; };
  }, [day, retry]);

  async function download() {
    const session = lifetime.current;
    if (session.preparing) return;
    session.preparing = true;
    setExportBusy(true);
    setExportError('');
    try {
      await downloadWorkspaceFile('daily-report-export?' + new URLSearchParams({ day, format }),
        `Sweet-Rascal-Day-wise-${day}.${format}`, () => session.active);
    } catch (cause) {
      if (session.active) setExportError(cause instanceof Error ? cause.message : 'Could not download the report.');
    } finally {
      session.preparing = false;
      if (session.active) setExportBusy(false);
    }
  }

  if (error) return <div className="panel ch-state" role="alert"><p>{error}</p><button className="btn secondary" type="button" onClick={() => { setError(''); setRetry(value => value + 1); }}>Retry report</button></div>;
  if (!data) return <WorkspaceSkeleton label="Loading day-wise report…" />;
  const { bills, payments, refunds, dishes, services, paymentCollection } = data;
  const topDishes = dishes.slice(0, 5);
  const hasReversalBalance = paymentCollection.some(entry => entry.amount < 0);
  return <>
    <section className="daily-headline" aria-label="Day summary">
      {dailyHeadline(data).map(({ label, value, currency, detail: description }) => <div className="panel" key={label}>
        <span>{label}</span><strong>{currency ? money(value) : value.toLocaleString('en-IN')}</strong><small>{description}</small>
      </div>)}
    </section>
    <div className="daily-dashboard">
      <section className="panel daily-card" aria-label="Top selling menu items">
        <div className="daily-card-heading"><div><h2>Top selling menu items</h2><p>Ranked by quantity sold</p></div>
          {topDishes[0] && <span className="daily-best">Best seller · {topDishes[0].name}</span>}</div>
        {topDishes.length ? <ol className="daily-ranking">{topDishes.map((dish, index) => <li key={dish.id}>
          <strong>{index + 1}. {dish.name}</strong>
          <span className="daily-track" aria-hidden="true"><span style={{ width: `${100 * dish.quantity / topDishes[0].quantity}%` }} /></span>
          <span className="daily-rank-value">{dish.quantity} sold · {money(dish.subtotal)}</span>
        </li>)}</ol> : <p className="ch-hint">No dishes sold on this day.</p>}
      </section>
      <section className="panel daily-card" aria-label="Payment collection">
        <div className="daily-card-heading"><div><h2>Payment collection</h2><p>By payment date, after payment reversals</p></div></div>
        <div className="daily-collection-track" aria-hidden="true">
          {!hasReversalBalance && paymentCollection.filter(entry => entry.amount > 0).map(entry =>
            <span className="daily-payment-color" key={entry.method} data-method={entry.method} style={{ flexGrow: entry.amount }} />)}
        </div>
        <dl className="daily-collection">
          {paymentCollection.map(entry => <div key={entry.method}><dt><span className="daily-payment-color" data-method={entry.method} aria-hidden="true" />{entry.method}</dt><dd>{money(entry.amount)}</dd></div>)}
          <div className="daily-collection-total"><dt>Total collection</dt><dd>{money(payments.summary.amount)}</dd></div>
        </dl>
      </section>
    </div>
    <section className="daily-records" aria-label="Day records">
      <div className="daily-toolbar">
        <div><h2>Sales details</h2><p className="ch-hint">Dish amounts are before discounts and GST.</p></div>
        <div className="daily-download">
          <label><span className="ch-sr-only">Download format</span><select value={format} disabled={exportBusy} onChange={event => setFormat(event.target.value as Format)}><option value="xlsx">Excel</option><option value="csv">CSV</option><option value="pdf">PDF</option></select></label>
          <button className="btn secondary" type="button" disabled={exportBusy} onClick={() => void download()}><Download size={16} aria-hidden="true" />{exportBusy ? 'Preparing…' : 'Download report'}</button>
        </div>
      </div>
      <div className="chips daily-record-views" aria-label="Day record views">{details.map(view => <button className={view.id === detail ? 'active' : ''} aria-pressed={view.id === detail} type="button" key={view.id} onClick={() => setDetail(view.id)}>{view.label}</button>)}</div>
      {exportError && <p className="error" role="alert">{exportError}</p>}
      {detail === 'dishes' ? <DataTable rows={dishes} search={row => row.name} placeholder="Find a dish…" empty="No dishes sold on this day" columns={[
        { label: 'Date (IST)', render: () => dateFormat.format(new Date(day + 'T12:00:00Z')) },
        { label: 'Dish', render: row => row.name }, { label: 'Quantity sold', numeric: true, render: row => row.quantity },
        { label: 'Dish sales', numeric: true, render: row => money(row.subtotal) },
      ]} /> : <DailyHistory key={detail} day={day} resource={detail} firstPage={data[detail]} {...links} />}
    </section>
    <section className="panel daily-services" aria-label="Sales and service breakdown">
      <p><strong>GST included</strong><span>{money(bills.summary.gst)}</span></p>
      <p><strong>Refunds returned</strong><span>{money(refunds.summary.amount)}</span></p>
      <p><strong>Net sales after refunds</strong><span>{money(bills.summary.sales - refunds.summary.salesAmount)}</span></p>
      {services.map(service => <p key={service.kind}><strong>{service.kind}</strong><span>{service.bills} {service.bills === 1 ? 'bill' : 'bills'}{['Parcel', 'Room booking'].includes(service.kind) ? '' : ` · ${service.guests} ${service.guests === 1 ? 'guest' : 'guests'}`}</span></p>)}
    </section>
  </>;
}

function DailyHistory({ day, resource, firstPage, onBill, onOrder }: Links & {
  day: string; resource: Exclude<Detail, 'dishes'>; firstPage: HistoryResponse;
}) {
  const [current, setCurrent] = useState({ page: 1, data: firstPage });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const { data, page } = current;
  const billRows = resource === 'bills';
  const activityRows = resource === 'activity';
  function reference(row: HistoryRow) {
    const bill = row.billId || (billRows ? row.id : '');
    return bill ? { id: bill, open: () => onBill(bill), label: 'View bill' }
      : row.orderId ? { id: row.orderId, open: () => onOrder(row.orderId!), label: 'Open order' } : undefined;
  }
  async function move(direction: 'before' | 'after') {
    const cursor = direction === 'after' ? data.next : data.previous;
    if (lock.current || !cursor) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const next: HistoryResponse = await workspaceRequest('history?' + new URLSearchParams({ resource, from: day, to: day, [direction]: cursor }));
      if (next.items.length) setCurrent({ page: page + (direction === 'after' ? 1 : -1), data: next });
      else setError('These records changed. Refresh the report to update the list.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this page.');
    } finally { lock.current = false; setBusy(false); }
  }
  const columns: Column<HistoryRow>[] = [
    { label: billRows ? 'Bill' : 'Reference', render: row => { const link = reference(row); return link ? <button type="button" className="text-button" onClick={link.open} aria-label={link.label + ' ' + link.id}>{link.id}</button> : '—'; } },
    { label: 'Time (IST)', render: displayTime }, { label: 'Guest', render: row => row.guest || 'Walk-in guest' },
    { label: 'Service', render: row => row.kind },
    activityRows ? { label: 'Action', render: row => <>{row.action || '—'}{row.detail && <div>{row.detail}</div>}</> }
      : { label: billRows ? 'Bill total' : 'Amount', numeric: true, render: row => money(billRows ? row.total : row.amount) },
    activityRows ? { label: 'Staff member', render: row => row.actor || '—' }
      : billRows ? { label: 'Status', render: row => <Badge>{row.status}</Badge> }
      : { label: 'Method', render: row => [row.method, row.paymentType].filter(Boolean).join(' · ') || '—' },
  ];
  return <div className="daily-records" aria-busy={busy}>
    {error && <p className="error" role="alert">{error}</p>}
    <DataTable columns={columns} rows={data.items} pageSize={data.pageSize} openRow={row => reference(row)?.open} empty={`No ${resource} recorded on this day`} mobileCard={row => {
      const link = reference(row);
      return <TicketCard reference={link?.id || row.id} guest={row.guest || 'Walk-in guest'}
        context={[displayTime(row), row.kind, row.paymentType, row.reason, row.actor, row.detail].filter(Boolean).join(' · ')}
        status={<Badge>{row.status || row.method || row.action || 'Recorded'}</Badge>}
        amount={activityRows ? undefined : <strong>{money(billRows ? row.total : row.amount)}</strong>}
        action={link?.label} onOpen={link?.open} />;
    }} />
    {(data.next || data.previous) && <div className="ch-pagination">
      <span>Page {page} of {Math.max(1, Math.ceil(data.total / data.pageSize))} · {data.total} records</span>
      <div><button type="button" className="btn secondary" disabled={!data.previous || busy} onClick={() => void move('before')}>Previous page</button>
        <button type="button" className="btn secondary" disabled={!data.next || busy} onClick={() => void move('after')}>Next page</button></div>
    </div>}
  </div>;
}
