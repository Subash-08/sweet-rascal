'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { methods, rupees, serviceDay, shortDate } from '../lib/demo';
import { gstPageSize, type GstBill, type GstSummary } from '../lib/gst-report';
import { downloadWorkspaceFile, workspaceRequest } from '../lib/workspace-client';
import { Badge, DataTable, Field, Title } from './ui';
import { TicketCard } from './ticket-card';
import { WorkspaceSkeleton } from './workspace-skeleton';

const reviewViews = [
  ['marked', 'Marked for review'],
  ['unmarked', 'Unmarked cash'],
  ['all', 'All taxable bills'],
] as const;

export function GstReport({ onBill, refresh }: { onBill: (id: string) => void; refresh?: number }) {
  const url = useSearchParams();
  const today = serviceDay();
  const month = today.slice(0, 8) + '01';
  const filters = {
    from: url.get('from') ?? month, to: url.get('to') ?? today, q: url.get('q') ?? '', rate: url.get('rate') ?? '', series: url.get('series') ?? '',
    service: url.get('service') ?? 'all', method: url.get('method') ?? 'all', status: url.get('status') ?? 'all', review: url.get('review') ?? 'marked',
  };
  const page = Math.min(100_000, Math.max(1, Math.trunc(Number(url.get('page'))) || 1));
  const query = new URLSearchParams(filters).toString();
  const requestKey = JSON.stringify([query, page, refresh]);
  const [result, setResult] = useState<{ key: string; data?: { items: GstBill[]; summary: GstSummary }; error?: string }>();
  const [exporting, setExporting] = useState(false);
  const exportPending = useRef(false);
  const [exportError, setExportError] = useState('');
  useEffect(() => {
    let active = true;
    workspaceRequest('gst-report?' + query + '&page=' + page)
      .then(data => { if (active) setResult({ key: requestKey, data }); })
      .catch(error => { if (active) setResult({ key: requestKey, error: error.message }); });
    return () => { active = false; };
  }, [query, page, requestKey]);

  function go(next: URLSearchParams, page = 1) {
    next.set('tab', 'gst');
    if (page > 1) next.set('page', String(page));
    window.history.pushState(null, '', '/reports?' + next);
    setExportError('');
  }
  async function download(view: 'detail' | 'daily') {
    if (exportPending.current) return;
    exportPending.current = true;
    setExporting(true);
    setExportError('');
    try {
      const params = view === 'detail' ? new URLSearchParams(query) : new URLSearchParams({ from: filters.from, to: filters.to, series: filters.series });
      params.set('view', view);
      const name = view === 'daily' ? 'Daily-Reconciliation' : filters.review === 'all' ? 'Filtered-Taxable-Bills' : `Review-Sample-${filters.review}`;
      await downloadWorkspaceFile('gst-export?' + params, `Sweet-Rascal-GST-${name}-${filters.from}-${filters.to}.xlsx`);
    } catch (error) { setExportError(error instanceof Error ? error.message : 'Could not download the GST workbook.'); }
    finally { exportPending.current = false; setExporting(false); }
  }
  const current = result?.key === requestKey ? result : undefined;
  const summary = current?.data?.summary;
  const pageCount = Math.max(1, Math.ceil((summary?.total ?? 0) / gstPageSize));
  const money = (value: number) => rupees(value, true);
  const mark = (row: GstBill) => row.reviewIncluded ? <Badge tone="amber">{row.review ? 'Review marked' : 'UPI default'}</Badge> : null;
  const options = (list: string[]) => list.map(value => <option key={value}>{value}</option>);
  const dateQuery = new URLSearchParams({ from: filters.from, to: filters.to });
  return <div className="connected-history">
    <Title title="GST report" subtitle="Opens to bills included for review. Select All taxable bills for the complete GST view."
      action={<><button type="button" className="btn primary" disabled={exporting || !summary?.total} onClick={() => void download('detail')}><Download size={16} aria-hidden="true" /> {filters.review === 'all' ? 'Excel · Filtered taxable bills' : 'Excel · Review sample'}</button>
        <button type="button" className="btn secondary" disabled={exporting || !summary} onClick={() => void download('daily')}><Download size={16} aria-hidden="true" /> Excel · Daily reconciliation</button></>} />
    <section className="panel ch-filters" aria-label="GST filters">
      <nav className="row" aria-label="Report views">
        <Link className="btn secondary compact" href={'/reports?' + dateQuery}>Sales</Link>
        <Link className="btn secondary compact" href={'/reports?' + dateQuery + '&tab=refunds'}>Refunds</Link>
        <Link className="btn secondary compact" href={'/reports?' + dateQuery + '&tab=activity'}>Activity</Link>
        <Link className="btn secondary compact" href={'/reports?' + query + '&tab=gst'} aria-current="page">GST</Link>
      </nav>
      <div className="row" role="group" aria-label="GST review status">
        {reviewViews.map(([value, label]) => <button key={value} type="button"
          className={'btn compact ' + (filters.review === value ? 'primary' : 'secondary')}
          aria-pressed={filters.review === value} onClick={() => {
            const next = new URLSearchParams(query);
            next.set('review', value);
            go(next);
          }}>{label}</button>)}
      </div>
      <p className="hint">{filters.review === 'unmarked' ? 'This view shows taxable bills paid only in cash with the review checkbox off.' :
        filters.review === 'marked' ? 'Includes taxable bills marked at checkout and older UPI bills with no saved review choice.' :
        'This view includes taxable bills across all payment methods, subject to the applied filters.'}</p>
      <form key={query} className="form-grid" onSubmit={event => {
        event.preventDefault();
        const next = new URLSearchParams({ review: filters.review });
        new FormData(event.currentTarget).forEach((value, key) => next.set(key, String(value)));
        go(next);
      }}>
        <Field label="From (IST)"><input type="date" name="from" required defaultValue={filters.from} /></Field>
        <Field label="To (IST)"><input type="date" name="to" required defaultValue={filters.to} /></Field>
        <Field label="Invoice number"><input name="q" type="search" maxLength={80} defaultValue={filters.q} /></Field>
        <Field label="Invoice series"><input name="series" maxLength={12} pattern="[A-Za-z0-9]*" placeholder="All series · e.g. SR2627" defaultValue={filters.series} /></Field>
        <Field label="Combined GST rate (%)"><input name="rate" type="number" min="0.01" max="100" step="0.01" placeholder="All GST rates" defaultValue={filters.rate} /></Field>
        <Field label="Service"><select name="service" defaultValue={filters.service}><option value="all">All services</option>{options(['Dine-in', 'Room guest food', 'Parcel'])}</select></Field>
        <Field label="Payment method"><select name="method" defaultValue={filters.method}><option value="all">All methods</option>{options([...methods])}</select></Field>
        <Field label="Invoice status"><select name="status" defaultValue={filters.status}><option value="all">All statuses</option>{options(['Paid', 'Part refunded', 'Refunded', 'Cancelled', 'Voided'])}</select></Field>
        <div className="row wide"><button className="btn secondary" type="button" onClick={() => go(new URLSearchParams())}>Reset filters</button><button className="btn primary" type="submit">Apply filters</button></div>
      </form>
      <p className="hint">Daily reconciliation uses the date and invoice series filters and includes all review statuses, zero-GST invoices and cancellations.</p>
    </section>
    {exporting && <p role="status">Preparing Excel download…</p>}
    {exportError && <p className="error" role="alert">{exportError}</p>}
    {!current ? <WorkspaceSkeleton label="Loading GST invoices…" /> : current.error ? <p className="error" role="alert">{current.error}</p> : summary && <>
      <section className="panel ch-summary" aria-label="GST totals">
        <div><span>Bills in this view</span><strong>{summary.total}</strong></div>
        <div><span>Sales excl. GST</span><strong>{money(summary.taxable)}</strong></div>
        <div><span>CGST</span><strong>{money(summary.cgst)}</strong></div>
        <div><span>SGST</span><strong>{money(summary.sgst)}</strong></div>
        <div><span>Total GST</span><strong>{money(summary.cgst + summary.sgst)}</strong></div>
        <div><span>Sales incl. GST</span><strong>{money(summary.inclusive)}</strong></div>
        <div><span>Total charged</span><strong>{money(summary.charged)}</strong></div>
        <div><span>Marked for review</span><strong>{summary.marked}</strong></div>
        <p>Total charged adds up each bill’s final amount after any round-off. Sales incl. GST adds up the amounts before round-off.</p>
        <p>GST totals and workbooks show amounts at issue. See Refunds for amounts returned by refund date. Voided invoices are excluded from the totals shown here.</p>
      </section>
      <DataTable key={requestKey} rows={current.data!.items} pageSize={gstPageSize} empty="No GST invoices match these filters"
        columns={[
          { label: 'Bill', render: row => <button type="button" className="text-button" onClick={() => onBill(row.id)}>{row.id}</button> },
          { label: 'Date (IST)', render: row => shortDate(row.date) },
          { label: 'Guest / service', render: row => <>{row.guest || 'Walk-in guest'} · {row.service}</> },
          { label: 'Payment', render: row => row.methods.join(' + ') || '—' },
          { label: 'Sales excl. GST', numeric: true, render: row => money(row.taxable) },
          { label: 'GST', numeric: true, render: row => money(row.cgst + row.sgst) },
          { label: 'Charged at issue', numeric: true, render: row => money(row.charged) },
          { label: 'Status', render: row => <>{row.status} {mark(row)}</> },
        ]}
        mobileCard={row => <TicketCard reference={row.id} guest={row.guest || 'Walk-in guest'} context={[shortDate(row.date), row.service, row.methods.join(' + ')].filter(Boolean).join(' · ')}
          status={<>{row.status} {mark(row)}</>} amount={<><b>{money(row.charged)}</b><small>GST {money(row.cgst + row.sgst)}</small></>}
          action="View bill" onOpen={() => onBill(row.id)} />} />
      {(pageCount > 1 || page > 1) && <nav className="ch-pagination" aria-label="GST invoice pages"><span>Page {page} of {pageCount}</span><div>
        <button type="button" className="btn secondary" disabled={page <= 1} onClick={() => go(new URLSearchParams(query), Math.min(page - 1, pageCount))}>Previous</button>
        <button type="button" className="btn secondary" disabled={page >= pageCount} onClick={() => go(new URLSearchParams(query), page + 1)}>Next</button>
      </div></nav>}
    </>}
  </div>;
}
