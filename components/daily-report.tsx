'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { rupees, serviceDay, timeZone } from '../lib/demo';
import { dailyHeadline, type DailyReportResponse, type HistoryResponse, type HistoryRow } from '../lib/history';
import { downloadWorkspaceFile, workspaceRequest } from '../lib/workspace-client';
import { Badge, DataTable, Field, Title, type Column } from './ui';
import { TicketCard } from './ticket-card';
import { WorkspaceSkeleton } from './workspace-skeleton';
import { ReportTabs } from './report-tabs';
import { ReportServiceOptions, reportServiceSelection } from './report-service-options';
import { ReportDatePresets } from './report-date-presets';
import { ReportFilterButton, ReportFilterDrawer } from './report-filter-drawer';

type Filters = { from: string; to: string; service: string };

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
  const today = serviceDay();
  const requested = params.get('day') ?? today;
  const filters = { from: params.get('from') ?? requested, to: params.get('to') ?? requested, service: reportServiceSelection(params.get('service')) };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const defaults = { from: today, to: today, service: 'all' };
  const invalid = !validDay(filters.from) || !validDay(filters.to) || filters.from > filters.to || filters.to > today ||
    (Date.parse(filters.to) - Date.parse(filters.from)) / 86_400_000 >= 366;
  function apply(next: Filters) {
    window.history.pushState(null, '', '/reports?' + new URLSearchParams({tab: 'daily', ...next}));
  }
  return <div className="connected-history">
    <Title title="Sales Dashboard" subtitle={(filters.from === filters.to ? filters.from : filters.from + ' to ' + filters.to) + ' · IST'} />
    <section className="panel ch-filters" aria-label="Day-wise report filters">
      <ReportTabs active="daily" from={filters.from} to={filters.to} />
      <div className="ch-range-bar ch-report-controls">
        <ReportDatePresets today={today} from={filters.from} to={filters.to} onChange={range => apply({...filters, ...range})} onCustom={() => setFiltersOpen(true)} />
        <Field label="Service"><select value={filters.service} onChange={event => apply({...filters, service: event.target.value})}>
          <ReportServiceOptions />
        </select></Field>
        <ReportFilterButton chips={[]} open={filtersOpen} onClick={() => setFiltersOpen(true)} />
      </div>
      {filtersOpen && <ReportFilterDrawer initial={filters} defaults={defaults} close={() => setFiltersOpen(false)}
        apply={form => apply({...filters, from: String(form.get('from')), to: String(form.get('to')), service: String(form.get('service'))})}>{values =>
        <div className="report-filter-dates">
          <input type="hidden" name="service" value={values.service} />
          <Field label="From (IST)"><input type="date" name="from" required max={today} defaultValue={values.from} /></Field>
          <Field label="To (IST)"><input type="date" name="to" required max={today} defaultValue={values.to} /></Field>
        </div>
      }</ReportFilterDrawer>}
    </section>
    {invalid ? <p role="alert">Choose a date range of up to 366 days ending today or earlier.</p>
      : <DailyResults key={JSON.stringify([filters, refresh])} filters={filters} {...links} />}
  </div>;
}

function DailyResults({ filters, ...links }: Links & { filters: Filters }) {
  const query = new URLSearchParams(filters).toString();
  const [data, setData] = useState<DailyReportResponse>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [detail, setDetail] = useState<Detail>(filters.service === 'Room booking' ? 'bills' : 'dishes');
  const [format, setFormat] = useState<Format>('xlsx');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const lifetime = useRef({ active: false, preparing: false });
  useEffect(() => {
    const session = lifetime.current;
    session.active = true;
    let current = true;
    workspaceRequest('daily-report?' + query).then((result: DailyReportResponse) => {
      if (current) setData(result);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'Could not load the day-wise report.');
    });
    return () => { current = false; session.active = false; };
  }, [query, retry]);

  async function download() {
    const session = lifetime.current;
    if (session.preparing) return;
    session.preparing = true;
    setExportBusy(true);
    setExportError('');
    try {
      await downloadWorkspaceFile('daily-report-export?' + new URLSearchParams({ ...filters, format }),
        `Sweet-Rascal-Day-wise-${filters.from}-${filters.to}.${format}`, () => session.active);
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
        </li>)}</ol> : <p className="ch-hint">No dishes sold in this period.</p>}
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
      {detail === 'dishes' ? <DataTable rows={dishes} search={row => row.name} placeholder="Find a dish…" empty="No dishes sold in this period" columns={[
        { label: 'Dish', render: row => row.name }, { label: 'Quantity sold', numeric: true, render: row => row.quantity },
        { label: 'Dish sales', numeric: true, render: row => money(row.subtotal) },
      ]} /> : <DailyHistory key={detail} filters={filters} resource={detail} firstPage={data[detail]} {...links} />}
    </section>
    <section className="panel daily-services" aria-label="Sales and service breakdown">
      <p><strong>GST included</strong><span>{money(bills.summary.gst)}</span></p>
      <p><strong>Refunds returned</strong><span>{money(refunds.summary.amount)}</span></p>
      <p><strong>Net sales after refunds</strong><span>{money(bills.summary.sales - refunds.summary.salesAmount)}</span></p>
      {services.map(service => <p key={service.kind}><strong>{service.kind}</strong><span>{money(service.sales)} · GST {money(service.gst)} · {service.bills} {service.bills === 1 ? 'bill' : 'bills'}{['Parcel', 'Room booking'].includes(service.kind) ? '' : ` · ${service.guests} ${service.guests === 1 ? 'guest' : 'guests'}`}</span></p>)}
    </section>
  </>;
}

function DailyHistory({ filters, resource, firstPage, onBill, onOrder }: Links & {
  filters: Filters; resource: Exclude<Detail, 'dishes'>; firstPage: HistoryResponse;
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
      const next: HistoryResponse = await workspaceRequest('history?' + new URLSearchParams({ resource, ...filters, [direction]: cursor }));
      if (next.items.length) setCurrent({ page: page + (direction === 'after' ? 1 : -1), data: next });
      else setError('These records changed. Refresh the report to update the list.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this page.');
    } finally { lock.current = false; setBusy(false); }
  }
  const columns: Column<HistoryRow>[] = [
    { label: billRows ? 'Bill' : 'Reference', render: row => { const link = reference(row); return link ? <button type="button" className="text-button" onClick={link.open} aria-label={link.label + ' ' + link.id}>{link.id}</button> : '—'; } },
    { label: 'Date & time (IST)', render: row => dateFormat.format(new Date(row.date + 'T12:00:00Z')) + ' · ' + displayTime(row) }, { label: 'Guest', render: row => row.guest || 'Walk-in guest' },
    { label: 'Service', render: row => row.kind },
    activityRows ? { label: 'Action', render: row => <>{row.action || '—'}{row.detail && <div>{row.detail}</div>}</> }
      : { label: billRows ? 'Bill total' : 'Amount', numeric: true, render: row => money(billRows ? row.total : row.amount) },
    activityRows ? { label: 'Staff member', render: row => row.actor || '—' }
      : billRows ? { label: 'Status', render: row => <Badge>{row.status}</Badge> }
      : { label: 'Method', render: row => [row.method, row.paymentType].filter(Boolean).join(' · ') || '—' },
  ];
  return <div className="daily-records" aria-busy={busy}>
    {error && <p className="error" role="alert">{error}</p>}
    <DataTable columns={columns} rows={data.items} pageSize={data.pageSize} openRow={row => reference(row)?.open} empty={`No ${resource} recorded in this period`} mobileCard={row => {
      const link = reference(row);
      return <TicketCard reference={link?.id || row.id} guest={row.guest || 'Walk-in guest'}
        context={[row.date, displayTime(row), row.kind, row.paymentType, row.reason, row.actor, row.detail].filter(Boolean).join(' · ')}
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
