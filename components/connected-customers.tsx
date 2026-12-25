'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Plus, RefreshCw, Search } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { contactFullName, customerPageSizes, defaultCustomerPageSize, rupees, shortDate, type Guest } from '../lib/demo';
import { displayPhone } from '../lib/phone';
import type { HistoryRow } from '../lib/history';
import { downloadWorkspaceFile, workspaceRequest } from '../lib/workspace-client';
import { clickItem, DataTable, Empty, Title } from './ui';
import { Status } from './overview';
import { TicketCard } from './ticket-card';
import { PendingContactSync } from './pending-contact-sync';
import { WorkspaceSkeleton } from './workspace-skeleton';

export function ConnectedCustomerBills({ customerId, onBill }: { customerId: string; onBill: (id: string) => void }) {
  const [result, setResult] = useState<{ items: HistoryRow[] } | { error: string }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      workspaceRequest('customer-bills/' + encodeURIComponent(customerId))
        .then(({ items }) => { if (active) setResult({ items }); })
        .catch(error => { if (active) setResult({ error: customerRequestMessage(error, 'Could not load customer bills. Please try again.') }); });
    });
    return () => { active = false; };
  }, [customerId, retry]);

  if (!result) return <WorkspaceSkeleton label="Loading previous bills…" />;
  if ('error' in result) return <div className="panel customer-directory"><p className="error" role="alert">{result.error}</p>
    <button className="btn secondary" onClick={() => { setResult(undefined); setRetry(value => value + 1); }}><RefreshCw size={16} aria-hidden="true" /> Try again</button></div>;
  return <DataTable rows={result.items} empty="No bills found for this customer." columns={[
    { label: 'Bill', render: row => <button className="text-button" onClick={() => onBill(row.id)}>{row.id}</button> },
    { label: 'Date', render: row => shortDate(row.date) },
    { label: 'Service', render: row => row.kind },
    { label: 'Status', render: row => <Status status={row.status ?? 'Paid'} /> },
    { label: 'Amount', numeric: true, render: row => rupees(row.total ?? 0, true) },
  ]} mobileCard={row => <TicketCard reference={row.id} guest={row.kind} context={shortDate(row.date)}
    status={<Status status={row.status ?? 'Paid'} />} amount={<strong>{rupees(row.total ?? 0, true)}</strong>}
    action="View bill" actionLabel={'View bill ' + row.id} onOpen={() => onBill(row.id)} />} />;
}

type CustomerPage = { items: Guest[]; total: number; page: number; pageCount: number; pageSize: number; archivedMatches?: number };

function customerRequestMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name !== 'AbortError' ? error.message : fallback;
}

function CustomerPagination({ data, page, change }: { data: CustomerPage; page: number; change: (page: number) => void }) {
  const pages = [...new Set([1, page - 1, page, page + 1, data.pageCount])].filter(value => value >= 1 && value <= data.pageCount);
  return <nav className="customer-pagination" aria-label="Customer pages">
    <span>Page <strong>{page}</strong> of <strong>{data.pageCount}</strong></span>
    {data.pageCount > 1 && <div className="customer-page-controls">
      <button type="button" className="btn secondary customer-page-step" aria-label="Previous page" disabled={page <= 1} onClick={() => change(page - 1)}>
        <ChevronLeft size={17} aria-hidden="true" /><span>Previous</span>
      </button>
      <ul aria-label="Page numbers">{pages.map((number, index) => <li key={number}>
        {index > 0 && number - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
        <button type="button" className="btn secondary" aria-label={'Page ' + number} aria-current={number === page ? 'page' : undefined}
          onClick={() => { if (number !== page) change(number); }}>{number}</button>
      </li>)}</ul>
      <button type="button" className="btn secondary customer-page-step" aria-label="Next page" disabled={page >= data.pageCount} onClick={() => change(page + 1)}>
        <span>Next</span><ChevronRight size={17} aria-hidden="true" />
      </button>
    </div>}
  </nav>;
}

export function ConnectedCustomers({ refresh, add, select, canExport, archive, footer }: {
  refresh: number; add: () => void; select: (guest: Guest) => void; canExport: boolean; archive?: (guest: Guest) => void; footer?: ReactNode;
}) {
  const params = useSearchParams();
  const query = params.get('q')?.slice(0, 80) ?? '';
  const trimmed = query.trim();
  const archived = Boolean(archive && params.get('archived') === '1');
  const pageInput = params.get('page') ?? '1';
  const requested = /^\d+$/.test(pageInput) && Number.isSafeInteger(Number(pageInput)) && Number(pageInput) > 0 ? Number(pageInput) : 1;
  const wantedSize = Number(params.get('pageSize'));
  const pageSize = customerPageSizes.includes(wantedSize) ? wantedSize : defaultCustomerPageSize;
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; error?: string }>();
  const [last, setLast] = useState<{ filter: string; data: CustomerPage }>();
  const [openError, setOpenError] = useState('');
  const [opening, setOpening] = useState<string>();
  const openRequest = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const filter = new URLSearchParams({ q: trimmed, pageSize: String(pageSize), ...(archived && { archived: '1' }) }).toString();
  const request = 'customers?' + filter + '&page=' + requested;
  const delay = trimmed && requested === 1 ? 120 : 0;
  const key = JSON.stringify([request, refresh, retry]);
  const loading = result?.key !== key;
  const error = loading ? undefined : result.error;
  const data = last?.filter === filter ? last.data : undefined;
  const page = loading && data ? Math.min(requested, data.pageCount || 1) : data?.page ?? requested;
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      workspaceRequest(request)
        .then((data: CustomerPage) => { if (active) { setLast({ filter, data }); setResult({ key }); } })
        .catch(error => { if (active) setResult({ key, error: customerRequestMessage(error, 'Could not load customers. Please try again.') }); });
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [request, filter, delay, key]);
  useEffect(() => () => { openRequest.current += 1; }, []);
  function navigate(nextQuery: string, nextPage: number, replace = false, showArchived = archived, size = pageSize) {
    const url = new URL(window.location.href);
    if (nextQuery) url.searchParams.set('q', nextQuery); else url.searchParams.delete('q');
    if (nextPage > 1) url.searchParams.set('page', String(nextPage)); else url.searchParams.delete('page');
    if (showArchived) url.searchParams.set('archived', '1'); else url.searchParams.delete('archived');
    if (size !== defaultCustomerPageSize) url.searchParams.set('pageSize', String(size)); else url.searchParams.delete('pageSize');
    setOpenError('');
    if (replace) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
  }
  async function open(guest: Guest) {
    const request = ++openRequest.current;
    setOpening(guest.id); setOpenError('');
    try {
      const { customer } = await workspaceRequest('customers/' + encodeURIComponent(guest.id));
      if (openRequest.current === request) select(customer);
    } catch (error) {
      if (openRequest.current === request) setOpenError(customerRequestMessage(error, 'Could not open customer. Please try again.'));
    } finally {
      if (openRequest.current === request) setOpening(undefined);
    }
  }
  async function download(format: 'xlsx' | 'csv') {
    setExporting(true); setExportError('');
    try { await downloadWorkspaceFile('customer-export?' + new URLSearchParams({ q: trimmed, format, ...(archived && { archived: '1' }) }), 'Sweet-Rascal-' + (archived ? 'archived-' : '') + 'customers.' + format); }
    catch (error) { setExportError(error instanceof Error ? error.message : 'Could not export customers.'); }
    finally { setExporting(false); }
  }
  return <>
    <Title title="Customers" subtitle="Find guests by name or mobile number." action={<button className="btn primary" onClick={add}><Plus size={17} aria-hidden="true" /> Add customer</button>} />
    {!archived && <PendingContactSync onUpdated={() => setRetry(value => value + 1)} />}
    <section className="panel customer-directory">
      {archive && <div className="chips" role="group" aria-label="Customer status">
        <button type="button" className={!archived ? 'active' : ''} aria-pressed={!archived} onClick={() => navigate(query, 1, false, false)}>Active</button>
        <button type="button" className={archived ? 'active' : ''} aria-pressed={archived} onClick={() => navigate(query, 1, false, true)}>Archived</button>
      </div>}
      <div className="customer-directory-toolbar">
      <label className="search"><Search size={17} aria-hidden="true" /><input type="search" name="q" aria-label="Search customers by name or mobile"
        autoComplete="off" maxLength={80} placeholder="Search name or mobile…" value={query} onChange={event => navigate(event.target.value, 1, true)} /></label>
      <label className="customer-size-filter">Customers per page
        <select value={pageSize} onChange={event => navigate(query, 1, false, archived, Number(event.target.value))}>
          {customerPageSizes.map(size => <option key={size}>{size}</option>)}
        </select>
      </label>
      {canExport && <div className="title-actions">
        <button className="btn secondary" disabled={exporting} onClick={() => void download('xlsx')}>Download customers (Excel)</button>
        <button className="btn secondary" disabled={exporting} onClick={() => void download('csv')}>Download CSV</button>
        {exporting && <span role="status">Preparing download…</span>}
      </div>}</div>
      {exportError && <p className="error" role="alert">{exportError}</p>}
      {openError && <p className="error" role="alert">{openError}</p>}
      <p className="customer-result-count" role="status">{loading ? 'Loading customers…' : error ? '' : data?.items.length ?
        `Showing ${(data.page - 1) * data.pageSize + 1}–${(data.page - 1) * data.pageSize + data.items.length} of ${data.total} ${trimmed ? 'matching ' : ''}${data.total === 1 ? 'customer' : 'customers'}` : '0 customers found'}</p>
      <div aria-busy={loading}>
      {!loading && !error && !archived && Boolean(data?.archivedMatches) && <p className="hint">
        {data!.archivedMatches} matching archived {data!.archivedMatches === 1 ? 'customer' : 'customers'}.
        {archive ? <button type="button" className="text-button" onClick={() => navigate(query, 1, false, true)}>Show archived matches</button>
          : ' Ask the owner to restore the matching customer.'}
      </p>}
      {error ? <div><p className="error" role="alert">{error}</p><button className="btn secondary" onClick={() => setRetry(count => count + 1)}><RefreshCw size={16} aria-hidden="true" /> Try again</button></div> :
        loading ? <WorkspaceSkeleton label="Loading customers…" /> : data?.items.length ? <ul className="customer-directory-list" aria-label={archived ? 'Archived customers' : 'Active customers'}>{data.items.map(guest =>
          <li className="customer-list-row" key={guest.id} data-openable="" onClick={event => clickItem(event, opening ? undefined : () => void open(guest))}>
            <div className="customer-row-name"><h2>{contactFullName(guest)}</h2><p>{guest.phone ? displayPhone(guest.phone) : 'No mobile number'}</p></div>
            {guest.archivedAt ? <Status status="Archived" /> : guest.sync !== 'No phone' ? <Status status={guest.sync} /> : <span />}
            <div className="customer-row-actions">
            <button type="button" className="btn secondary compact" aria-label={'View customer ' + contactFullName(guest)}
              disabled={opening === guest.id} onClick={() => void open(guest)}>{opening === guest.id ? 'Opening…' : 'View customer'}<ArrowRight size={15} aria-hidden="true" /></button>
            {archive && <button type="button" className="text-button" onClick={() => archive(guest)} aria-label={(guest.archivedAt ? 'Restore ' : 'Archive ') + contactFullName(guest)}>{guest.archivedAt ? 'Restore' : 'Archive'}</button>}
            </div>
          </li>)}</ul> : <Empty title={trimmed ? 'No matching customers' : archived ? 'No archived customers' : 'No customers yet'}
            detail={trimmed ? 'Try a different name or mobile number. If the guest only appears on a bill, open that order and choose Link customer.' : !archived ? 'Add a customer to start your directory.' : undefined} />}
      </div>
      {data && data.pageCount > 0 && <CustomerPagination data={data} page={page} change={value => navigate(query, value)} />}
    </section>
    {result && footer}
  </>;
}
