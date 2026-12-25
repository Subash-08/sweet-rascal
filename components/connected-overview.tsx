'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { OverviewPeriodPicker, overviewRangeLabel as rangeLabel } from './overview-period';
import { readOverviewSelection, currentOverviewRange, type OverviewRange as Range, type OverviewSelection } from '../lib/overview-period';
import { ArrowRight, ArrowUpRight, CalendarDays, Clock3, IndianRupee, LayoutGrid, Plus, ReceiptText, RefreshCw, Users, Utensils, Wallet } from 'lucide-react';
import { rupees, serviceDay, shortDate, type Database, type Role, type Visit } from '../lib/demo';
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
const historyLink = (page: 'bills' | 'reports', range: Range) => '/' + page + '?' + new URLSearchParams(range);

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
  const [today, setToday] = useState(serviceDay);
  useEffect(() => { const timer = setInterval(() => setToday(serviceDay()), 60_000); return () => clearInterval(timer); }, []);
  const owner = role === 'Owner';
  const params = useSearchParams();
  const selection = owner ? readOverviewSelection(params, today) : { period: 'today' as const, range: currentOverviewRange('today', today) };
  const chartFollowing = !params.get('chartPeriod') || params.get('chartPeriod') === 'overview';
  const chartSelection = chartFollowing ? selection : readOverviewSelection(params, today, 'chart');
  const range = selection.range;
  const trendRange = chartSelection.range;
  function changeSelection(next: OverviewSelection, chart = false) {
    const url = new URL(window.location.href), prefix = chart ? 'chart' : 'overview';
    url.searchParams.set(prefix + 'Period', next.period);
    if (next.period !== 'custom' && JSON.stringify(next.range) === JSON.stringify(currentOverviewRange(next.period, today))) {
      url.searchParams.delete(prefix + 'From'); url.searchParams.delete(prefix + 'To');
    } else {
      url.searchParams.set(prefix + 'From', next.range.from); url.searchParams.set(prefix + 'To', next.range.to);
    }
    window.history.pushState(null, '', url);
  }
  function followOverview() {
    const url = new URL(window.location.href);
    for (const key of ['chartPeriod', 'chartFrom', 'chartTo']) url.searchParams.delete(key);
    window.history.pushState(null, '', url);
  }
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

  const cache = useRef(new Map<string, { value: OverviewResponse; at: number }>());
  const requestedOnce = useRef(false);
  useEffect(() => {
    let active = true;
    const cached = cache.current.get(requestKey);
    const timer = setTimeout(() => {
      if (cached && Date.now() - cached.at < 15_000) { setResult({ key: requestKey, value: cached.value }); return; }
      requestedOnce.current = true;
      workspaceRequest('overview?' + requestQuery)
        .then((response: OverviewResponse) => {
          if (!active) return;
          cache.current.set(requestKey, { value: response, at: Date.now() });
          if (cache.current.size > 6) cache.current.delete(cache.current.keys().next().value!);
          setResult({ key: requestKey, value: response });
        })
        .catch((cause: unknown) => {
          if (active) setResult({ key: requestKey, error: cause instanceof Error ? cause.message : 'Could not load the overview. Please retry.' });
        });
    }, cached || !requestedOnce.current ? 0 : 100);
    return () => { active = false; clearTimeout(timer); };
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
  const monthly = points.length > 60;
  const bucketSize = monthly ? 1 : Math.max(1, Math.ceil(points.length / 15));
  const buckets: typeof points[] = [];
  if (monthly) {
    for (const point of points) {
      const last = buckets.at(-1);
      if (last && last[0].day.slice(0, 7) === point.day.slice(0, 7)) last.push(point);
      else buckets.push([point]);
    }
  } else for (let index = 0; index < points.length; index += bucketSize) buckets.push(points.slice(index, index + bucketSize));
  const bars = buckets.map(bucket => ({ from: bucket[0].day, to: bucket.at(-1)!.day, amount: bucket.reduce((sum, point) => sum + point.amount, 0) }));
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
    {owner && <OverviewPeriodPicker label="Overview period" today={today} selection={selection} change={changeSelection} />}
    <div aria-busy={loading}>
      {loading ? <WorkspaceSkeleton label="Loading overview…" layout="overview" />
        : error ? <section className="panel dashboard-section" role="alert"><div className="section-head"><h2>Could not load the overview</h2></div><p style={{ overflowWrap: 'anywhere' }}>{error}</p><button type="button" className="btn secondary section-spacing" style={touchTarget} onClick={() => setRetry(previous => previous + 1)}><RefreshCw size={16} aria-hidden="true" />Retry Overview</button></section>
          : value && <>
            <div className="metrics service-metrics">{cards.map(({ label, value: cardValue, icon: Icon, detail }) => <section className="panel metric" key={label}><div className="metric-top"><span className="metric-icon"><Icon size={19} aria-hidden="true" /></span><span>{label}</span></div><strong>{cardValue}</strong><small>{detail}</small></section>)}</div>
            <div className={'dashboard-grid service-grid' + (owner ? '' : ' cashier-grid')}>
              {owner && <section className="panel sales-panel">
                <div className="section-head"><div><h2>Issued sales</h2><p>Includes GST, before refunds · {rangeLabel(trendRange)}</p></div></div>
                <OverviewPeriodPicker label="Sales overview period" today={today} selection={chartSelection} change={next => changeSelection(next, true)} chart following={chartFollowing} follow={followOverview} />
                {chartQuery && !chartData ? <WorkspaceSkeleton label="Loading sales chart…" />
                  : chartQuery && chartData?.error ? <div role="alert"><p>{chartData.error}</p><button type="button" className="btn secondary" onClick={() => setChartRetry(value => value + 1)}>Retry chart</button></div>
                  : bars.some(point => point.amount > 0) ? <div className="overview-chart-scroll"><ul className="sales-chart" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))`, minWidth: bars.length > 7 ? bars.length * 40 : undefined }} aria-label="Issued sales trend">
                  {bars.map(point => <li key={point.from} title={rangeLabel(point) + ' · ' + money(point.amount)} aria-label={rangeLabel(point) + ', ' + money(point.amount)}>
                    <div className="sales-track" aria-hidden="true"><span className={point.to === value.today ? 'current' : ''} style={{ height: Math.max(0, point.amount / max * 100) + '%' }} /></div>
                    <span aria-hidden="true">{monthly ? new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(point.from + 'T12:00:00+05:30')) : shortDate(point.from)}</span>
                  </li>)}
                </ul></div> : <Empty title="No sales in this period" detail="Issued sales will appear here." />}
                <Link className="text-button sales-report-link" style={touchTarget} href={historyLink('reports', trendRange)}>View Reports<ArrowRight size={15} aria-hidden="true" /></Link>
              </section>}
              <section className="panel dashboard-section"><div className="section-head"><div><h2>Open orders · Live now</h2><p>{value.activeCount} in service now</p></div><button type="button" className="text-button" style={touchTarget} onClick={() => go('Orders')}>All Orders<ArrowRight size={15} aria-hidden="true" /></button></div>
                <OrderPreview orders={active} count={value.activeCount} data={data} openOrder={openOrder} /></section>
              <section className="panel dashboard-section"><div className="section-head"><div><h2>Upcoming · Live now</h2><p>Phone and online orders</p></div><span className="count">{value.upcomingCount} scheduled</span></div>
                <OrderPreview orders={upcoming} count={value.upcomingCount} data={data} openOrder={openOrder} /></section>
            </div>
            {owner && <div className="overview-insights section-spacing">
              <section className="panel dashboard-section"><div className="section-head"><h2>Top dishes</h2><Utensils size={18} aria-hidden="true" /></div>
                {value.topDishes.length ? <ul className="overview-dish-list">{value.topDishes.map(dish => <li key={dish.name}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{dish.name}</span><b>{dish.quantity} ordered</b></li>)}</ul> : <Empty title="No dishes sold in this period" />}
              </section>
              <section className="panel dashboard-section"><div className="section-head"><h2>Sales details</h2><ReceiptText size={18} aria-hidden="true" /></div>
                <dl className="totals"><div><dt>Issued sales including GST</dt><dd>{money(value.sales)}</dd></div><div><dt>Refunds recorded in this period</dt><dd>{money(value.returnedSales)}</dd></div>
                  <div><dt>Dine-in / room food / room booking bills</dt><dd>{value.dineIn ?? '—'} / {value.roomFood ?? '—'} / {value.roomBooking ?? '—'}</dd></div></dl>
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
