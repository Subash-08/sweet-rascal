'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { type Bill, type Database, type Refund, type Visit } from '../lib/demo';
import { workspaceRequest } from '../lib/workspace-client';
import { Orders } from './operations';
import { SearchInput } from './ui';

type OrderPage = { orders: Visit[]; bills: Bill[]; refunds: Refund[]; total: number; page: number; pageCount: number; pageSize: number };

export function ConnectedOrders({ data, refresh, open, start, bill, onLinkCustomer }: {
  data: Database; refresh: number; open: (order: Visit) => void; start: () => void; bill: (bill: Bill) => void; onLinkCustomer?: (order: Visit) => void;
}) {
  const params = useSearchParams();
  const query = params.get('q')?.slice(0, 80) ?? '';
  const status = params.get('orderStatus') || 'All orders';
  const sort = params.get('orderSort') || 'oldest';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = params.get('pageSize') === '50' ? 50 : 20;
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: OrderPage; error?: string }>();
  const request = 'order-list?' + new URLSearchParams({ q: query.trim(), status, sort, page: String(page), pageSize: String(pageSize) });
  const key = JSON.stringify([request, refresh, retry]);
  const loading = result?.key !== key;
  const records = !loading ? result?.data : undefined;
  const error = !loading ? result?.error : undefined;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      workspaceRequest(request, { signal: controller.signal }).then(data => { if (active) setResult({ key, data }); })
        .catch(error => { if (active && !controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Could not load orders.' }); });
    }, query.trim() ? 120 : 0);
    return () => { active = false; clearTimeout(timer); controller.abort('Order search superseded'); };
  }, [request, key, query]);
  function change(values: Record<string, string>, replace = false) {
    const url = new URL(window.location.href);
    url.searchParams.delete('page');
    for (const [name, value] of Object.entries(values)) {
      if (value) url.searchParams.set(name, value); else url.searchParams.delete(name);
    }
    if (replace) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
  }
  const currentPage = records?.page ?? page;
  const pages = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, records?.pageCount ?? 0])]
    .filter(number => number >= 1 && number <= (records?.pageCount ?? 0));
  return <Orders data={{ ...data, orders: records?.orders ?? [], bills: records?.bills ?? [], refunds: records?.refunds ?? [] }} open={open} start={start} bill={bill} onLinkCustomer={onLinkCustomer}
    remoteLoading={loading} historyLimited remoteControls={<>
      <SearchInput value={query} onChange={q => change({ q }, true)} placeholder="Search orders…" />
      <select aria-label="Order status" value={status} onChange={event => change({ orderStatus: event.target.value })}>{['All orders', 'Draft', 'Open', 'Upcoming', 'Waiting for bill', 'Billed', 'Cancelled'].map(value => <option key={value}>{value}</option>)}</select>
      <select aria-label="Order sort" value={sort} onChange={event => change({ orderSort: event.target.value })}><option value="oldest">Oldest first</option><option value="newest">Newest first</option><option value="reference">Order number A–Z</option><option value="reference-desc">Order number Z–A</option><option value="guest">Guest A–Z</option><option value="guest-desc">Guest Z–A</option></select>
      <select aria-label="Orders per page" value={pageSize} onChange={event => change({ pageSize: event.target.value })}><option value="20">20 per page</option><option value="50">50 per page</option></select>
    </>} remoteFooter={<>
      {error && <p role="alert" className="error">{error} <button className="btn secondary" onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
      {records && <nav className="customer-pagination" aria-label="Order pages">
        <span>{records.total ? `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, records.total)} of ${records.total} orders` : '0 orders'} · Page {currentPage} of {records.pageCount || 1}</span>
        {records.pageCount > 1 && <div className="customer-page-controls">
          <button className="btn secondary" disabled={currentPage <= 1} onClick={() => change({ page: String(currentPage - 1) })}>Previous</button>
          <ul aria-label="Order page numbers">{pages.map((number, index) => <li key={number}>{index > 0 && number - pages[index - 1] > 1 && <span>…</span>}<button className="btn secondary" aria-label={'Page ' + number} aria-current={number === currentPage ? 'page' : undefined} onClick={() => change({ page: String(number) })}>{number}</button></li>)}</ul>
          <button className="btn secondary" disabled={currentPage >= records.pageCount} onClick={() => change({ page: String(currentPage + 1) })}>Next</button>
        </div>}
      </nav>}
    </>} />;
}
