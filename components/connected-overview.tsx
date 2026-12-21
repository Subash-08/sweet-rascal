'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, CalendarDays, Clock3, IndianRupee, LayoutGrid, Plus, ReceiptText, RefreshCw, Users, Utensils, Wallet } from 'lucide-react';
import { rupees, serviceDay, shortDate, timeZone, type Database, type Role, type Visit } from '../lib/demo';
import { dayOffset } from '../lib/history';
import type { HistoryRow, OverviewResponse } from '../lib/history';
import { workspaceRequest } from '../lib/workspace-client';
import { guestLabel, Status, tableName } from './overview';
import { DataTable, Empty, type Column } from './ui';
import { TicketCard } from './ticket-card';
import { WorkspaceSkeleton } from './workspace-skeleton';

type OverviewPage = 'Dining tables' | 'Orders' | 'Bills' | 'Reports';
type ConnectedOverviewProps = {
  data: Database;
  role: Role;
  refresh?: number;
  onBill: (id: string) => void;
  openOrder: (order: Visit) => void;
  newOrder: () => void;
  go: (page: OverviewPage) => void;
};
const touchTarget = { minHeight: 44, touchAction: 'manipulation' } as const;
const money = (amount?: number) => amount === undefined ? '—' : rupees(amount, true);
type Range = { from: string; to: string };
type Period = 'today' | 'yesterday' | '7' | '14' | '30' | 'custom' | 'overview';
const periods = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['14', 'Last 14 days'],
  ['30', 'Last 30 days'], ['custom', 'Custom dates']] as const;
const overviewDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone });
const displayDate = (day: string) => overviewDate.format(new Date(day + 'T12:00:00+05:30'));
const rangeLabel = ({ from, to }: Range) => from === to ? displayDate(to) : displayDate(from) + ' – ' + displayDate(to);
const historyLink = (page: 'bills' | 'reports', range: Range) => '/' + page + '?' + new URLSearchParams(range);

function chooseRange(period: Period, today: string, custom: Range, overview = custom): Range {
  if (period === 'overview') return overview;
  if (period === 'custom') return custom;
  const to = period === 'yesterday' ? dayOffset(today, -1) : today;
  return { from: /^\d+$/.test(period) ? dayOffset(to, 1 - Number(period)) : to, to };
}

function OverviewPeriod({ label, today, period, onPeriod, custom, onApply, chart = false }: {
  label: string; today: string; period: Period; onPeriod: (value: Period) => void; custom: Range; onApply: (range: Range) => void; chart?: boolean;
}) {
  const [draft, setDraft] = useState(custom);
  const invalid = !draft.from || !draft.to || draft.from > draft.to || draft.to > today || Date.parse(draft.to) - Date.parse(draft.from) > 365 * 86_400_000;
  return <form className="overview-range" onSubmit={event => { event.preventDefault(); if (!invalid) onApply(draft); }}>
    <label><span>{label}</span><select aria-label={label} value={period} onChange={event => onPeriod(event.target.value as Period)}>
      {chart && <option value="overview">Same as overview</option>}
      {periods.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select></label>
    {period === 'custom' && <>
      <label><span>From</span><input aria-label={label + ' from'} type="date" required max={today} value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
      <label><span>To</span><input aria-label={label + ' to'} type="date" required max={today} value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
      <button className="btn secondary" disabled={invalid}>Apply dates</button>
      {invalid && <p className="error" role="alert">Choose up to 366 days ending on or before today.</p>}
    </>}
  </form>;
}

function OrderPreview({ orders, count, data, openOrder }: {
  orders: Visit[]; count: number; data: Database; openOrder: (order: Visit) => void;
}) {
  if (!orders.length) return <Empty title={count ? 'More orders in the order list' : 'No orders here'}
    detail={count ? 'Open All Orders to see the latest records.' : 'New orders will appear here.'} />;
  return <div className="order-rows">{orders.map(order => <button type="button" className="order-row" key={order.id}
    style={touchTarget} aria-label={'Open order ' + order.id + ' for ' + guestLabel(order)} onClick={() => openOrder(order)}>
    <span className="row-icon">{order.status === 'Upcoming' ? <Clock3 size={19} aria-hidden="true" /> : <Utensils size={18} aria-hidden="true" />}</span>
    <span className="order-row-main" style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong>{guestLabel(order)}</strong>
      <small>{order.status === 'Upcoming' ? shortDate(order.date) + ' · ' + order.time : order.kind === 'Parcel' ? 'Parcel' : tableName(data, order.table)} · {order.covers + (order.extraCovers ?? 0)} guests</small>
    </span><Status status={order.status} /><ArrowRight size={16} aria-hidden="true" />
  </button>)}</div>;
}

export function ConnectedOverview({ data, role, refresh = 0, onBill, openOrder, newOrder, go }: ConnectedOverviewProps) {
  const today = serviceDay();
  const owner = role === 'Owner';
  const [period, setPeriod] = useState<Period>('today');
  const [chartPeriod, setChartPeriod] = useState<Period>('overview');
  const [custom, setCustom] = useState<Range>({ from: today, to: today });
  const [chartCustom, setChartCustom] = useState<Range>({ from: today, to: today });
  const range = chooseRange(owner ? period : 'today', today, custom);
  const trendRange = chooseRange(chartPeriod, today, chartCustom, range);
  const requestQuery = new URLSearchParams(range).toString();
  const chartQuery = owner && (trendRange.from !== range.from || trendRange.to !== range.to)
    ? new URLSearchParams({ trendOnly: '1', trendFrom: trendRange.from, trendTo: trendRange.to }).toString() : '';
  const [retry, setRetry] = useState(0);
  const [chartRetry, setChartRetry] = useState(0);
  const chartKey = JSON.stringify([chartQuery, refresh, chartRetry]);
  const requestKey = JSON.stringify([role, refresh, requestQuery, retry]);
  const [result, setResult] = useState<{ key: string; value?: OverviewResponse; error?: string }>();
  const [chartResult, setChartResult] = useState<{ key: string; trend?: OverviewResponse['trend']; error?: string }>();
  const value = result?.key === requestKey && !result.error ? result.value : undefined;
  const error = result?.key === requestKey ? result.error : undefined;
  const loading = !value && !error;

  useEffect(() => {
    let active = true;
    // Ignore obsolete responses instead of aborting an instrumented dev fetch.
    // Deferring one microtask also skips Strict Mode's discarded first setup.
    queueMicrotask(() => {
      if (!active) return;
      workspaceRequest('overview?' + requestQuery)
        .then((response: OverviewResponse) => { if (active) setResult({ key: requestKey, value: response }); })
        .catch((cause: unknown) => {
          if (active) setResult({ key: requestKey, error: cause instanceof Error ? cause.message : 'Could not load the overview. Please retry.' });
        });
    });
    return () => { active = false; };
  }, [requestQuery, requestKey]);
  useEffect(() => {
    if (!chartQuery) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      workspaceRequest('overview?' + chartQuery)
        .then(({ trend }: Pick<OverviewResponse, 'trend'>) => { if (active) setChartResult({ key: chartKey, trend }); })
        .catch((cause: unknown) => { if (active) setChartResult({ key: chartKey, error: cause instanceof Error ? cause.message : 'Could not load the sales chart.' }); });
    });
    return () => { active = false; };
  }, [chartQuery, chartKey]);

  const active = data.orders.filter(order => order.kind !== 'Room booking' && order.status === 'Open' && !order.guestLeftAt).slice(0, 4);
  const upcoming = data.orders.filter(order => order.kind !== 'Room booking' && order.status === 'Upcoming')
    .sort((left, right) => (left.date + left.time).localeCompare(right.date + right.time)).slice(0, 4);
  const chartData = chartResult?.key === chartKey ? chartResult : undefined;
  const points = (chartQuery ? chartData?.trend : value?.trend) ?? [];
  const bucketSize = Math.max(1, Math.ceil(points.length / 15));
  const bars = Array.from({ length: Math.ceil(points.length / bucketSize) }, (_, index) => {
    const bucket = points.slice(index * bucketSize, (index + 1) * bucketSize);
    return { from: bucket[0].day, to: bucket.at(-1)!.day, amount: bucket.reduce((sum, point) => sum + point.amount, 0) };
  });
  const max = Math.max(1, ...bars.map(point => point.amount));
  const billReference = (row: HistoryRow) => row.billId || row.id;
  const columns: Column<HistoryRow>[] = [
    { label: 'Bill no.', render: row => <button type="button" className="text-button" style={touchTarget} aria-label={'View bill ' + billReference(row)} onClick={() => onBill(billReference(row))}>{billReference(row)}</button> },
    { label: 'Guest', render: row => <strong style={{ overflowWrap: 'anywhere' }}>{row.guest || 'Walk-in guest'}</strong> },
    { label: 'Date (IST)', render: row => <span>{shortDate(row.date)} <small>{row.time}</small></span> },
    { label: 'Service', render: row => row.kind },
    { label: 'Status', render: row => <Status status={row.status || 'Issued'} /> },
    ...(owner ? [{ label: 'Total charged', numeric: true, render: (row: HistoryRow) => <b>{money(row.total)}</b> }] : []),
  ];
  const cards = value ? [
    owner ? { label: 'Net sales', value: money(value.netSales), icon: IndianRupee, detail: 'Includes GST · refunds deducted' }
      : { label: 'Open orders', value: value.activeCount, icon: Utensils, detail: 'Ready to resume' },
    { label: owner ? 'Bills issued' : 'Bills today', value: value.billsIssued ?? value.billsToday, icon: ReceiptText, detail: 'In the selected period' },
    { label: 'Dining guests', value: value.guests, icon: Users, detail: range.to === today ? 'Includes open orders dated today' : 'From issued bills in this period' },
    owner ? { label: 'Average bill', value: money(value.averageBill), icon: Wallet, detail: 'Across issued bills in this period' }
      : { label: 'Upcoming orders', value: value.upcomingCount, icon: Clock3, detail: 'Phone and online orders' },
  ] : [];

  return <>
    <div className="overview-top service-hero">
      <div className="hero-copy"><span className="date-label"><CalendarDays size={15} aria-hidden="true" />{rangeLabel(range)} · IST</span>
        <h1>Restaurant overview</h1><p>{owner ? 'Live service and sales for the selected dates.' : 'Orders, guests and bills for today.'}</p>
      </div>
      <div className="hero-actions"><button type="button" className="btn hero-tables" style={touchTarget} onClick={() => go('Dining tables')}><LayoutGrid size={16} aria-hidden="true" />Dining Tables<ArrowUpRight size={15} aria-hidden="true" /></button>
        <button type="button" className="btn primary" style={touchTarget} onClick={newOrder}><Plus size={19} aria-hidden="true" />New Order</button></div>
    </div>
    {owner && <OverviewPeriod label="Overview period" today={today} period={period} onPeriod={setPeriod} custom={custom} onApply={setCustom} />}
    <div aria-busy={loading}>
      {loading ? <WorkspaceSkeleton label="Loading overview…" layout="overview" />
        : error ? <section className="panel dashboard-section" role="alert"><div className="section-head"><h2>Could not load the overview</h2></div><p style={{ overflowWrap: 'anywhere' }}>{error}</p><button type="button" className="btn secondary section-spacing" style={touchTarget} onClick={() => setRetry(previous => previous + 1)}><RefreshCw size={16} aria-hidden="true" />Retry Overview</button></section>
          : value && <>
            <div className="metrics service-metrics">{cards.map(({ label, value: cardValue, icon: Icon, detail }) => <section className="panel metric" key={label}><div className="metric-top"><span className="metric-icon"><Icon size={19} aria-hidden="true" /></span><span>{label}</span></div><strong>{cardValue}</strong><small>{detail}</small></section>)}</div>
            <div className={'dashboard-grid service-grid' + (owner ? '' : ' cashier-grid')}>
              {owner && <section className="panel sales-panel">
                <div className="section-head"><div><h2>Issued sales</h2><p>Includes GST, before refunds · {rangeLabel(trendRange)}</p></div></div>
                <OverviewPeriod label="Sales overview period" today={today} period={chartPeriod} onPeriod={setChartPeriod} custom={chartCustom} onApply={setChartCustom} chart />
                {chartQuery && !chartData ? <WorkspaceSkeleton label="Loading sales chart…" />
                  : chartQuery && chartData?.error ? <div role="alert"><p>{chartData.error}</p><button type="button" className="btn secondary" onClick={() => setChartRetry(value => value + 1)}>Retry chart</button></div>
                  : bars.some(point => point.amount > 0) ? <div className="overview-chart-scroll"><ul className="sales-chart" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))`, minWidth: bars.length > 7 ? bars.length * 40 : undefined }} aria-label="Issued sales trend">
                  {bars.map(point => <li key={point.from} title={rangeLabel(point) + ' · ' + money(point.amount)} aria-label={rangeLabel(point) + ', ' + money(point.amount)}>
                    <div className="sales-track" aria-hidden="true"><span className={point.to === value.today ? 'current' : ''} style={{ height: Math.max(0, point.amount / max * 100) + '%' }} /></div>
                    <span aria-hidden="true">{shortDate(point.from)}</span>
                  </li>)}
                </ul></div> : <Empty title="No sales in this period" detail="Issued sales will appear here." />}
                <Link className="text-button sales-report-link" style={touchTarget} href={historyLink('reports', trendRange)}>View Reports<ArrowRight size={15} aria-hidden="true" /></Link>
              </section>}
              <section className="panel dashboard-section"><div className="section-head"><div><h2>Open orders</h2><p>{value.activeCount} in service now</p></div><button type="button" className="text-button" style={touchTarget} onClick={() => go('Orders')}>All Orders<ArrowRight size={15} aria-hidden="true" /></button></div>
                <OrderPreview orders={active} count={value.activeCount} data={data} openOrder={openOrder} /></section>
              <section className="panel dashboard-section"><div className="section-head"><div><h2>Upcoming</h2><p>Phone and online orders</p></div><span className="count">{value.upcomingCount} scheduled</span></div>
                <OrderPreview orders={upcoming} count={value.upcomingCount} data={data} openOrder={openOrder} /></section>
            </div>
            {owner && <div className="overview-insights section-spacing">
              <section className="panel dashboard-section"><div className="section-head"><h2>Top dishes</h2><Utensils size={18} aria-hidden="true" /></div>
                {value.topDishes.length ? <ul className="overview-dish-list">{value.topDishes.map(dish => <li key={dish.name}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{dish.name}</span><b>{dish.quantity} ordered</b></li>)}</ul> : <Empty title="No dishes sold in this period" />}
              </section>
              <section className="panel dashboard-section"><div className="section-head"><h2>Sales details</h2><ReceiptText size={18} aria-hidden="true" /></div>
                <dl className="totals"><div><dt>Issued sales including GST</dt><dd>{money(value.sales)}</dd></div><div><dt>Refunds recorded in this period</dt><dd>{money(value.returnedSales)}</dd></div>
                  <div><dt>Dine-in / room food / room booking / parcel bills</dt><dd>{value.dineIn ?? '—'} / {value.roomFood ?? '—'} / {value.roomBooking ?? '—'} / {value.parcel ?? '—'}</dd></div></dl>
                <Link className="text-button" style={touchTarget} href={historyLink('reports', range)}>Filter & Download Records<ArrowRight size={15} aria-hidden="true" /></Link>
              </section>
            </div>}
            <div className="section-head section-spacing"><div><h2>Recent bills</h2><p>Latest bills in the selected period</p></div><Link className="text-button" style={touchTarget} href={historyLink('bills', range)}>View All Bills<ArrowRight size={15} aria-hidden="true" /></Link></div>
            <DataTable rows={value.recent} pageSize={20} columns={columns} empty="No recent bills"
              mobileCard={row => <TicketCard reference={billReference(row)} guest={row.guest || 'Walk-in guest'} context={[shortDate(row.date), row.time, row.kind].filter(Boolean).join(' · ')}
                status={<Status status={row.status || 'Issued'} />} amount={owner ? <b>{money(row.total)}</b> : undefined}
                action="View Bill" actionLabel={'View bill ' + billReference(row)} onOpen={() => onBill(billReference(row))} />} />
          </>}
    </div>
  </>;
}
