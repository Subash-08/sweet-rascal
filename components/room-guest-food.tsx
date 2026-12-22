'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Banknote, BedDouble, Check, Clock3, Coffee, Download, Edit3, Plus, ReceiptText, RotateCcw, Search, Smartphone, SlidersHorizontal, Trash2, Users, Utensils } from 'lucide-react';
import { type Business, type Dish, type Guest, type Line, type Method, type Role, type Table, mealSessionAt, methods, parseMoney, rupees, serviceDay, sessions, shortDate, sumPayments, totals } from '../lib/demo';
import { type RoomAdjustment, type RoomFoodAccount, type RoomFoodPreview, type RoomMeal, roomAdjustmentNeedsReview, roomEvent, roomInvoice, roomItems, roomPriceAdjustment, roomSampleMenu, roomTime, roomTotals } from '../lib/room-food-preview';
import { readRoomFoodPreview, roomFoodPreviewKey, seedRoomFood } from '../lib/room-food-preview';
import { parseContactPhone } from '../lib/phone';
import { Badge, DataTable, Dialog, Empty, Field, Form, SearchInput, Title } from './ui';
import { GuestEditor } from './operations';
import { GstReviewField } from './gst-review';
import { DiscountEditor } from './billing';
import { BillPreview } from './invoice';
import { CustomerSearch } from './customer-search';
import { WorkspaceSkeleton } from './workspace-skeleton';
import { hasPendingPayment, submitPayment } from '../lib/payment-retry';
import { workspaceRequest } from '../lib/workspace-client';
import type { RoomAction } from '../lib/server/room-food';
import Link from 'next/link';
import '../app/room-food.css';
import '../app/order-workspace.css';

const money = (amount: number) => rupees(amount);
type View = 'Open bills' | 'Issued bills' | 'Payments' | 'Customers' | 'Activity' | 'Sales';

export function RoomGuestFood({ role, manageBilling = role === 'Owner', business, dishes, tables, storageScope, connected, focusId, occupied, onSaved, openInvoice, saveCustomer }: { role: Role; manageBilling?: boolean; business: Business; dishes: Dish[]; tables: Table[]; storageScope: string; connected?: boolean; focusId?: string; occupied: string[]; onSaved: () => void; openInvoice: (id: string) => void; saveCustomer: (guest: Guest) => Promise<Guest> }) {
  const [preview, setPreview] = useState<RoomFoodPreview>(() => connected ? { version: 1, accounts: [], customers: [] } : seedRoomFood(business));
  const current = useRef(preview);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>('Open bills');
  const [selected, setSelected] = useState<string | undefined>(focusId);
  const [invoice, setInvoice] = useState<string>();
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('All');
  const [message, setMessage] = useState('');
  const [newBill, setNewBill] = useState<{ account?: RoomFoodAccount; repeat?: RoomFoodAccount }>();
  const [customerEditor, setCustomerEditor] = useState(false);
  const [mealEditor, setMealEditor] = useState<{ accountId: string; meal?: RoomMeal }>();
  const [payment, setPayment] = useState<{ id: string; settle: boolean }>();
  const [confirm, setConfirm] = useState<{ title: string; detail: string; run: (reason: string) => string | void | Promise<string | void> }>();
  const storageKey = roomFoodPreviewKey(storageScope);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const pending = useRef(false);
  const mutation = useRef(0);
  const attempts = useRef(new Map<string, string>());
  useEffect(() => {
    if (connected) {
      let stopped = false, reading = false;
      async function read() {
        if (reading || pending.current || document.hidden || document.querySelector('dialog[open]')) return;
        reading = true;
        try {
          const version = mutation.current;
          const result = await workspaceRequest('room-food');
          const focused = focusId && !result.accounts.some((row: RoomFoodAccount) => row.id === focusId) ? await workspaceRequest('room-food/' + encodeURIComponent(focusId)) : undefined;
          if (!stopped && version === mutation.current && !pending.current && !document.querySelector('dialog[open]')) {
            const next: RoomFoodPreview = { version: 1, accounts: [...result.accounts, ...(focused?.accounts ?? [])], customers: [] };
            current.current = next; setPreview(next); setReady(true); setLoadError('');
          }
        } catch (error) { if (!stopped) setLoadError(error instanceof Error ? error.message : 'Could not load food bills.'); }
        finally { reading = false; }
      }
      void read();
      const timer = setInterval(read, 10000);
      return () => { stopped = true; clearInterval(timer); };
    }
    try {
      const data = readRoomFoodPreview(storageScope);
      if (data) {
        current.current = data; setPreview(data);
      }
    } catch { setMessage('Saved preview could not be opened. Sample data has been loaded.'); }
    setReady(true);
  }, [storageScope, connected, focusId, retry]);
  useEffect(() => {
    if (!ready || connected) return;
    try { localStorage.setItem(storageKey, JSON.stringify(preview)); }
    catch { setMessage('Browser storage is unavailable. This preview will last until you leave the page.'); }
  }, [preview, ready, storageKey, connected]);
  function change(next: RoomFoodPreview) { current.current = next; setPreview(next); }
  async function submit(data: RoomAction | undefined, account?: RoomFoodAccount) {
    if (pending.current) throw new Error('A save is already in progress.');
    const payload = { id: account?.id, revision: account?.revision, data };
    const key = JSON.stringify(payload);
    const requestId = attempts.current.get(key) ?? crypto.randomUUID();
    attempts.current.set(key, requestId);
    pending.current = true;
    mutation.current++;
    try {
      const paymentAction = data?.type === 'payment' || data?.type === 'reverse-payment' ? data : undefined;
      const isPayment = !data || Boolean(paymentAction);
      if (!isPayment && account && hasPendingPayment(account.id)) throw new Error('Check or retry the previous payment first.');
      const result = isPayment && account
        ? await submitPayment('room-food', account.id, paymentAction ? { id: account.id, revision: account.revision, data: paymentAction } : undefined)
        : await workspaceRequest('room-food', { method: 'POST', body: JSON.stringify({ ...payload, requestId }) });
      attempts.current.delete(key);
      const saved = result.account as RoomFoodAccount;
      const accounts = current.current.accounts.filter(row => row.id !== saved.id);
      change({ ...current.current, accounts: result.removed ? accounts : [...accounts, saved] });
      setMessage('Food bill updated.');
      onSaved();
      return saved;
    } finally { pending.current = false; }
  }
  function run(data: RoomAction | undefined, account: RoomFoodAccount) {
    return submit(data, account).catch(error => { setMessage(error.message); });
  }
  function updateAccount(id: string, transform: (account: RoomFoodAccount) => RoomFoodAccount, action: string, detail = '') {
    const next = current.current;
    const account = next.accounts.find(row => row.id === id);
    if (!account || account.bill) return false;
    change({ ...next, accounts: next.accounts.map(row => row.id === id ? { ...transform(row), events: [...row.events, roomEvent(role, action, detail)] } : row) });
    setMessage(action + '.'); return true;
  }
  const active = preview.accounts.find(account => account.id === selected);
  const invoiceAccount = preview.accounts.find(account => account.id === invoice);
  const menu = connected || dishes.length ? dishes : roomSampleMenu;
  const open = preview.accounts.filter(account => !account.bill);
  const issued = preview.accounts.filter(account => account.bill);
  const query = search.trim().toLowerCase();
  const filtered = preview.accounts.filter(account => [account.room, account.guest, account.phone, account.id, account.bill?.id].join(' ').toLowerCase().includes(query))
    .sort((a, b) => ((b.bill?.date ?? b.date) + (b.bill?.time ?? '')).localeCompare((a.bill?.date ?? a.date) + (a.bill?.time ?? '')) || b.id.localeCompare(a.id));
  const sales = filtered.filter(account => account.bill && (!from || account.bill.date >= from) && (!to || account.bill.date <= to));
  const views: View[] = connected ? ['Open bills', 'Issued bills'] : role === 'Owner' ? ['Open bills', 'Issued bills', 'Payments', 'Customers', 'Activity', 'Sales'] : ['Open bills', 'Issued bills', 'Payments', 'Customers', 'Activity'];
  const safeView = views.includes(view) ? view : 'Open bills';
  function showInvoice(account: RoomFoodAccount) { if (connected && account.bill) { openInvoice(account.bill.id); return; } setInvoice(account.id); setSelected(undefined); }
  function finishDining(accountId: string, mealId: string) {
    const account = current.current.accounts.find(row => row.id === accountId);
    if (connected && account) { void run({ type: 'release', mealId }, account); return; }
    change({ ...current.current, accounts: current.current.accounts.map(account => account.id === accountId ? { ...account,
      meals: account.meals.map(meal => meal.id === mealId ? { ...meal, tableReleased: true } : meal),
      events: [...account.events, roomEvent(role, 'Dining finished · table released')] } : account) });
    setMessage('Dining finished. The preview table is free; the food bill is unchanged.');
  }
  const payments = safeView === 'Payments' ? filtered.flatMap(account => account.payments.filter(row => paymentMethod === 'All' || row.method === paymentMethod).map(row => ({ ...row, account })))
    .sort((a, b) => b.at.localeCompare(a.at)) : [];
  const events = safeView === 'Activity' ? filtered.flatMap(account => account.events.map(row => ({ ...row, account }))).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50) : [];
  function exportSales() {
    const rows = sales.map(account => [account.bill!.id, account.bill!.date, account.room, account.guest, (roomTotals(account).total / 100).toFixed(2)]);
    const quote = (cell: string) => '"' + (/^[=+@\-\t\r]/.test(cell) ? "'" : '') + cell.replaceAll('"', '""') + '"';
    const blob = new Blob(['\uFEFF' + [['Preview bill', 'Date', 'Room', 'Guest', 'Total including GST'], ...rows].map(row => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'Room-food-PREVIEW-sales.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (connected && !ready) return <>
    <Title title="Room guest food" subtitle="Manage meals and food bills for room guests." />
    {loadError ? <div className="panel"><p className="error" role="alert">{loadError}</p>
      <button type="button" className="btn secondary" onClick={() => { setLoadError(''); setRetry(value => value + 1); }}>Try again</button>
    </div> : <WorkspaceSkeleton label="Loading room food bills…" layout="cards" />}
  </>;
  return <div className={'rf-workspace' + (active && !active.bill && !invoiceAccount ? ' rf-detail-open' : '')}>
    {!connected && <div className="rf-preview-notice"><BedDouble size={20} /><div><strong>Room guest food · UI preview</strong><p>Sample data stays in this browser. This preview does not create real bills, payments or Google contacts.</p></div><button className="text-button" onClick={() => setConfirm({ title: 'Reset preview?', detail: 'This removes only the room-food sample changes in this browser.', run: () => { change(seedRoomFood(business)); setInvoice(undefined); setSelected(undefined); setMessage('Preview reset.'); } })}><RotateCcw size={15} />Reset</button></div>}
    {loadError && <p className="error" role="alert">{loadError} <button className="text-button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
    {message && <div className="rf-feedback" role="status">{message}<button className="text-button" onClick={() => setMessage('')}>Dismiss</button></div>}
    {!ready ? <p role="status">Opening room food preview…</p> : invoiceAccount?.bill ? <>
      <p className="hint">Preview invoice · One food bill, grouped by meal. Room charges are not included.</p>
      <BillPreview key={invoiceAccount.bill.id} bill={invoiceAccount.bill} table="" close={() => { setInvoice(undefined); setSelected(invoiceAccount.id); }} backLabel="Room food bill" canVoid={false} onVoid={() => {}} />
    </> : active ? <>
      <Title title={'Room ' + active.room} subtitle={active.guest + ' · ' + active.guests + ' guests · ' + active.id} action={<><button className="btn secondary" onClick={() => setSelected(undefined)}><ArrowLeft size={16} />All food bills</button>{!active.bill && <button className="btn secondary" onClick={() => setNewBill({ account: active })}><Edit3 size={16} />Guest / room</button>}</>} />
      {active.bill && <div className="rf-issued-banner"><Check size={20} /><div><strong>Bill issued · {active.bill.id}</strong><p>Open the invoice for the current bill and any corrections. New meals go on a new food bill.</p></div><button className="btn primary" onClick={() => setNewBill({ repeat: active })}><Plus size={16} />New food bill</button></div>}
      <div className="rf-account-layout"><div>
        <div className="section-head"><h2>{active.bill ? 'Meal orders' : 'Meals'}</h2>{!active.bill && <button className="btn primary" onClick={() => setMealEditor({ accountId: active.id })}><Plus size={16} />Add meal</button>}</div>
        {!active.meals.length && <Empty title="No meals yet" detail="Add breakfast, lunch, dinner or another meal to start this food bill." />}
        {active.meals.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(meal => <section className="rf-meal" key={meal.id}>
          <div className="rf-meal-heading"><div className="rf-meal-symbol">{meal.session === 'Breakfast' ? <Coffee size={21} /> : <Utensils size={21} />}</div><div><h3>{meal.session}</h3><p>{shortDate(meal.date)} · {meal.time}{meal.table ? ' · ' + (tables.find(table => table.id === meal.table)?.name ?? meal.table) : ''}</p></div><Badge tone={meal.status === 'Draft' ? 'amber' : meal.status === 'Food served' ? 'green' : 'blue'}>{meal.status}</Badge></div>
          <ul className="rf-dish-list">{meal.items.map(line => <li key={line.id}><div><strong>{line.quantity} × {line.name}</strong>{line.note && <small>{line.note}</small>}</div><b>{money(line.price * line.quantity)}</b></li>)}</ul>
          <div className="rf-meal-footer"><span>{meal.status === 'Draft' ? 'Draft · not included in total' : 'Meal subtotal'} <b>{money(totals(meal.items, 0).subtotal)}</b>{meal.tableReleased && <small> · Dining finished</small>}</span>{meal.table && !meal.tableReleased && meal.status === 'Food served' && <button className="text-button" onClick={() => finishDining(active.id, meal.id)}>Finish dining</button>}{!active.bill && <div className="row"><button className="text-button" onClick={() => setMealEditor({ accountId: active.id, meal })}><Edit3 size={15} />Edit</button>{meal.status === 'Order taken' && <button className="text-button" onClick={() => connected ? void run({ type: 'served', mealId: meal.id }, active) : updateAccount(active.id, row => ({ ...row, meals: row.meals.map(item => item.id === meal.id ? { ...item, status: 'Food served' } : item) }), 'Food marked served', meal.session)}><Check size={15} />Food served</button>}<button className="icon-button" aria-label={'Remove ' + meal.session} onClick={() => setConfirm({ title: 'Remove meal?', detail: 'The meal will be removed from this open food bill. Already recorded payments cannot exceed the revised total.', run: async reason => {
            const row = current.current.accounts.find(account => account.id === active.id)!;
            if (connected) { await submit({ type: 'remove-meal', mealId: meal.id, reason }, active); return; }
            const next = { ...row, meals: row.meals.filter(item => item.id !== meal.id) };
            if (roomTotals(next).balance < 0) return 'This would leave an overpayment. Keep the meal and settle or refund through billing after backend approval.';
            updateAccount(active.id, () => next, 'Meal removed', meal.session + ' · ' + reason);
          } })}><Trash2 size={16} /></button></div>}</div>
        </section>)}
        {active.bill ? <section className="panel rf-payment-history"><h2>Payments</h2>
          {active.paymentReversals?.map(row => <div className="rf-ledger-row" key={row.id}><span>Payment reversed · {row.payment.method}<small>{row.reason}</small></span><b>−{money(row.payment.amount)}</b></div>)}
          {active.bill.payments.map((row, index) => <div className="rf-ledger-row" key={index}><span>{row.method}<small>{shortDate(row.date)}</small></span><b>{money(row.amount)}</b></div>)}
          <p className="hint">Open the invoice to see any refunds and the net paid amount.</p>
        </section> : <section className="panel rf-payment-history"><h2>Payments</h2>
          {connected && hasPendingPayment(active.id) && !active.bill && <button className="btn secondary" onClick={() => void run(undefined, active)}>Check or retry payment</button>}
          {active.paymentReversals?.map(row => <div className="rf-ledger-row" key={row.id}><span>Payment reversed · {row.payment.method}<small>{row.reason}</small></span><b>−{money(row.payment.amount)}</b></div>)}{active.payments.length ? active.payments.map((row, index) => <div className="rf-ledger-row" key={row.id}><span>{row.method}<small>{shortDate(row.date)} · {new Date(row.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}</small></span><b>{money(row.amount)}</b>{connected && manageBilling && !active.bill && <button className="text-button" onClick={() => setConfirm({
          title: 'Reverse payment?', detail: 'Return the money if collected. The original payment stays in Payments and the balance is restored.',
          run: async reason => { await submit({ type: 'reverse-payment', index, reason }, active); },
        })}>Reverse</button>}</div>) : <p className="hint">No payment recorded. You can record a partial payment after saving a meal.</p>}</section>}
        <details className="panel rf-activity"><summary>Food bill activity</summary>{active.events.length ? active.events.slice().reverse().map(event => <p key={event.id}><strong>{event.action}</strong><small>{new Date(event.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · {event.actor}{event.detail ? ' · ' + event.detail : ''}</small></p>) : <p className="hint">New actions will appear here.</p>}</details>
      </div><aside className="rf-summary panel"><h2>Food bill summary</h2><p>Room {active.room} · {active.guest}</p><dl className="totals"><div><dt>Food subtotal</dt><dd>{money(roomTotals(active).subtotal)}</dd></div>{roomTotals(active).saving > 0 && <div><dt>Price adjustment</dt><dd>−{money(roomTotals(active).saving)}</dd></div>}<div><dt>CGST ({active.taxRate}%)</dt><dd>{money(roomTotals(active).tax)}</dd></div><div><dt>SGST ({active.taxRate}%)</dt><dd>{money(roomTotals(active).tax)}</dd></div><div className="total-line"><dt>Grand total</dt><dd>{money(roomTotals(active).total)}</dd></div><div><dt>Payments received</dt><dd>{money(active.bill ? sumPayments(active.bill.payments) : roomTotals(active).paid)}</dd></div>{!active.bill && <div className="total-line"><dt>Balance</dt><dd>{money(roomTotals(active).balance)}</dd></div>}</dl>
        {active.meals.some(meal => meal.status === 'Draft') && <p className="rf-warning">Draft meals are not charged. Save or remove them before issuing the bill.</p>}
        {active.bill ? <button className="btn primary" onClick={() => showInvoice(active)}><ReceiptText size={17} />Open invoice</button> : <>
          <button className="btn primary" disabled={!roomItems(active).length} onClick={() => setPayment({ id: active.id, settle: true })}><ReceiptText size={17} />Settle food bill</button>
          <button className="btn secondary" disabled={roomTotals(active).balance <= 0} onClick={() => setPayment({ id: active.id, settle: false })}>Record partial payment</button>
          <button className="text-button" onClick={() => setConfirm({ title: 'Remove food bill?', detail: 'Only a food bill with no recorded payments can be removed.', run: async reason => {
            const row = current.current.accounts.find(account => account.id === active.id)!;
            if (connected) { await submit({ type: 'remove', reason }, active); setSelected(undefined); return; }
            if (row.payments.length) return 'This bill has payments. It cannot be removed.';
            change({ ...current.current, accounts: current.current.accounts.filter(account => account.id !== active.id) }); setSelected(undefined); setMessage('Food bill removed.');
          } })}>Remove food bill</button>
        </>}
      </aside></div>
    </> : <>
      <Title title="Room guest food" subtitle="Keep breakfast, lunch and dinner together. Settle when the guest is ready." action={<button className="btn primary" onClick={() => setNewBill({})}><Plus size={17} />New food bill</button>} />
      <section className="rf-stats" aria-label="Room food summary"><div><BedDouble size={20} /><span>Open food bills<strong>{open.length}</strong></span></div><div><ReceiptText size={20} /><span>Outstanding<strong>{money(open.reduce((sum, row) => sum + roomTotals(row).balance, 0))}</strong></span></div><div><Check size={20} /><span>Issued bills<strong>{issued.length}</strong></span></div></section>
      <nav className="rf-tabs" aria-label="Room food views">{views.map(tab => <button key={tab} className={safeView === tab ? 'active' : ''} aria-current={safeView === tab ? 'page' : undefined} onClick={() => setView(tab)}>{tab}</button>)}</nav>
      <SearchInput value={search} onChange={setSearch} placeholder="Search room, guest or food bill…" />
      {connected && safeView === 'Issued bills' && <p className="hint">Recent room food invoices. <Link href="/bills?service=Room+guest+food" className="text-button">Search all available bills</Link></p>}
      {(safeView === 'Open bills' || safeView === 'Issued bills') && <div className="rf-account-grid">{filtered.filter(account => Boolean(account.bill) === (safeView === 'Issued bills')).map(account => <article className="rf-account-card" key={account.id}>
        <div className="rf-account-top"><span><BedDouble size={19} />Room {account.room}</span><Badge tone={account.bill ? 'green' : account.payments.length ? 'blue' : 'amber'}>{account.bill ? 'Bill issued' : roomTotals(account).balance === 0 && roomTotals(account).total > 0 ? 'Paid · bill pending' : account.payments.length ? 'Part paid' : 'Open'}</Badge></div>
        <h2>{account.guest}</h2><p>{account.guests} guests · {shortDate(account.date)} · {account.id}</p><div className="rf-meal-tags">{Array.from(new Set(account.meals.map(meal => meal.session))).map(session => <span key={session}>{session}</span>)}{!account.meals.length && <span>No meals yet</span>}</div>
        <div className="rf-account-amount"><span>{account.bill ? 'Bill total' : 'Balance due'}<strong>{money(account.bill ? roomTotals(account).total : roomTotals(account).balance)}</strong></span><small>{account.meals.length} meal {account.meals.length === 1 ? 'order' : 'orders'}{account.payments.length ? ' · ' + money(roomTotals(account).paid) + ' paid' : ''}</small></div>
        <button className="btn secondary" onClick={() => setSelected(account.id)}>Open food bill<ArrowRight size={16} /></button>
      </article>)}{!filtered.some(account => Boolean(account.bill) === (safeView === 'Issued bills')) && <Empty title="No food bills here" detail="Try another search or create a new food bill." />}</div>}
      {safeView === 'Payments' && <><Field label="Payment method"><select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}>{['All', ...methods].map(method => <option key={method}>{method}</option>)}</select></Field><DataTable rows={payments} columns={[{ label: 'Guest / room', render: row => <button className="text-button" onClick={() => setSelected(row.account.id)}>{row.account.guest} · {row.account.room}</button> }, { label: 'Date', render: row => shortDate(row.date), sort: row => row.at }, { label: 'Method', render: row => row.method }, { label: 'Amount', numeric: true, render: row => money(row.amount), sort: row => row.amount }]} empty="No preview payments" /></>}
      {safeView === 'Customers' && <section className="panel"><div className="section-head"><h2>Preview customers</h2><button className="btn secondary" onClick={() => setCustomerEditor(true)}><Plus size={16} />Add customer</button></div>{preview.customers.filter(guest => !query || (guest.name + ' ' + guest.phone).toLowerCase().includes(query)).map(guest => <details className="rf-customer" key={guest.id}><summary>{guest.name}<span>{guest.phone || 'No phone number'}</span></summary>{preview.accounts.filter(account => account.guestId === guest.id).map(account => <button className="rf-history-link" key={account.id} onClick={() => setSelected(account.id)}>{account.bill?.id ?? account.id} · Room {account.room}<span>{account.bill ? 'Issued' : 'Open'} · {money(roomTotals(account).total)}</span></button>)}</details>)}</section>}
      {safeView === 'Activity' && <section className="panel rf-activity"><h2>Recent activity</h2><p className="hint">Latest 50 preview actions.</p>{events.length ? events.map(event => <p key={event.id}><strong>{event.action} · Room {event.account.room}</strong><small>{new Date(event.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · {event.actor} · {event.detail}</small></p>) : <Empty title="No activity yet" detail="Add a meal or record a payment to see its time and details here." />}</section>}
      {safeView === 'Sales' && role === 'Owner' && <section className="panel"><div className="section-head"><div><h2>Room food sales preview</h2><p>Each issued food invoice counts once. Open meals are not sales.</p></div><button className="btn secondary" disabled={Boolean(from && to && from > to)} onClick={exportSales}><Download size={16} />Download CSV</button></div><div className="form-grid"><Field label="Issued from"><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></Field><Field label="Issued to"><input type="date" value={to} onChange={event => setTo(event.target.value)} /></Field></div>{from && to && from > to && <p className="error" role="alert">Choose an end date on or after the start date.</p>}<p className="rf-sales-total">{money(sales.reduce((sum, account) => sum + roomTotals(account).total, 0))}<small>{sales.length} issued bills · including GST</small></p><DataTable rows={sales} columns={[{ label: 'Bill', render: account => <button className="text-button" onClick={() => showInvoice(account)}>{account.bill!.id}</button> }, { label: 'Room', render: account => account.room }, { label: 'Guest', render: account => account.guest }, { label: 'Meals', render: account => account.meals.length }, { label: 'Total incl. GST', numeric: true, render: account => money(roomTotals(account).total) }]} empty="No issued preview bills" /></section>}
    </>}
    {active && !active.bill && !invoiceAccount && <div className="rf-mobile-actions"><span>Balance<strong>{money(roomTotals(active).balance)}</strong></span><button className="btn secondary" aria-label="Add meal to food bill" onClick={() => setMealEditor({ accountId: active.id })}><Plus size={15} />Add meal</button><button className="btn primary" disabled={!roomItems(active).length} onClick={() => setPayment({ id: active.id, settle: true })}>Settle</button></div>}
    {newBill && <RoomGuestForm connected={Boolean(connected)} initial={newBill.account ?? newBill.repeat} editing={Boolean(newBill.account)} customers={preview.customers} close={() => setNewBill(undefined)} addCustomer={() => setCustomerEditor(true)} save={async (values, reason) => {
      const previous = newBill.account;
      if (connected) {
        const saved = await submit(previous ? { type: 'details', details: values, reason } : { type: 'open', details: values }, previous);
        setSelected(saved.id); setNewBill(undefined); return;
      }
      const duplicate = current.current.accounts.find(account => !account.bill && account.id !== previous?.id && account.room.toLowerCase() === values.room.toLowerCase() && account.guest.toLowerCase() === values.guest.toLowerCase());
      if (duplicate) return 'This guest already has an open food bill for this room. Open that bill instead.';
      if (previous) updateAccount(previous.id, row => ({ ...row, ...values }), 'Guest / room updated', reason);
      else {
        const next: RoomFoodAccount = { ...values, id: 'RF-PREVIEW-' + crypto.randomUUID().slice(0, 8), date: serviceDay(), taxRate: business.taxRate, roundToRupee: true, business: structuredClone(business), meals: [], payments: [], events: [roomEvent(role, 'Food bill opened', values.room + ' · ' + values.guest)] };
        change({ ...current.current, accounts: [...current.current.accounts, next] }); setSelected(next.id); setInvoice(undefined);
      }
      setNewBill(undefined); setMessage(previous ? 'Guest details updated.' : 'Food bill opened. Add the first meal.');
    }} />}
    {customerEditor && <GuestEditor preview={!connected} guests={preview.customers} role={role} sync={business.contactSync} close={() => setCustomerEditor(false)} save={async guest => { if (connected) { await saveCustomer(guest); setCustomerEditor(false); setMessage('Customer saved. Select the customer by name.'); return; } change({ ...current.current, customers: [...current.current.customers, { ...guest, sync: 'No phone' }] }); setCustomerEditor(false); setMessage('Customer saved in the preview only. Select the customer by name.'); }} />}
    {mealEditor && <RoomMealEditor menu={menu} tables={tables} guests={preview.accounts.find(account => account.id === mealEditor.accountId)?.guests ?? 1} occupiedTables={[...occupied, ...preview.accounts.flatMap(account => account.meals.filter(meal => meal.table && !meal.tableReleased && meal.status !== 'Draft' && meal.id !== mealEditor.meal?.id).map(meal => meal.table))]} initial={mealEditor.meal} close={() => setMealEditor(undefined)} save={async (meal, payNow) => {
      const account = current.current.accounts.find(row => row.id === mealEditor.accountId);
      if (!account || account.bill) return 'This food bill has already been issued. Start a new bill.';
      if (connected) { await submit({ type: 'meal', meal }, account); setMealEditor(undefined); if (payNow) setPayment({ id: account.id, settle: true }); return; }
      if (meal.table && meal.status !== 'Draft' && current.current.accounts.some(row => row.meals.some(other => other.id !== meal.id && other.table === meal.table && other.status !== 'Draft' && !other.tableReleased))) return 'That table is still in use. Finish dining there or choose another table.';
      const next = { ...account, meals: [...account.meals.filter(row => row.id !== meal.id), meal] };
      if (!Number.isSafeInteger(roomTotals(next).total) || roomTotals(next).total > 999_999_999) return 'The total is too large. Check the dish prices and quantities.';
      if (roomTotals(next).balance < 0) return 'This edit would make payments exceed the food total. Keep the paid items or use a refund after backend approval.';
      updateAccount(account.id, () => next, mealEditor.meal ? 'Meal updated' : meal.status === 'Draft' ? 'Meal draft saved' : 'Meal saved', meal.date + ' · ' + meal.session + (meal.changeReason ? ' · ' + meal.changeReason : ''));
      setMealEditor(undefined); if (payNow) setPayment({ id: account.id, settle: true });
    }} />}
    {payment && preview.accounts.find(account => account.id === payment.id) && <RoomFoodPayment
      connected={Boolean(connected)} recover={async () => { await submit(undefined, current.current.accounts.find(row => row.id === payment.id)); }}
      account={preview.accounts.find(account => account.id === payment.id)!} settle={payment.settle} close={() => setPayment(undefined)}
      reviewDraft={meal => { setPayment(undefined); setMealEditor({ accountId: payment.id, meal }); }}
      reverse={connected && manageBilling ? async (index, reason) => {
        const account = current.current.accounts.find(row => row.id === payment.id);
        if (!account || account.bill) return 'This food bill is already issued.';
        await submit({ type: 'reverse-payment', index, reason }, account);
      } : undefined}
      adjust={manageBilling ? async discount => {
        const account = current.current.accounts.find(row => row.id === payment.id);
        if (!account || account.bill) return 'This food bill is already issued.';
        if (connected) { await submit({ type: 'adjustment', discount }, account); return; }
        const result = roomPriceAdjustment(account, discount, role);
        if (result.error) return result.error;
        updateAccount(account.id, row => ({ ...row, discount: result.discount }), result.discount ? 'Discount applied' : 'Discount removed', result.discount?.reason);
      } : undefined} record={async (amount, method) => {
      const account = current.current.accounts.find(row => row.id === payment.id);
      if (!account || account.bill) return 'This food bill is already issued.';
      if (connected) { await submit({ type: 'payment', amount, method }, account); return; }
      if (roomAdjustmentNeedsReview(account)) return 'Ask someone with billing access to review the price adjustment.';
      const amounts = roomTotals(account);
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > amounts.balance) return 'Enter an amount up to the remaining balance.';
      updateAccount(account.id, row => ({ ...row, roundToRupee: amounts.roundToRupee, payments: [...row.payments, { id: crypto.randomUUID(), amount, method, date: serviceDay(), at: new Date().toISOString() }] }), 'Payment recorded', method + ' · ' + money(amount));
    }} issue={async (confirmedServed, gstReviewReason) => {
      const account = current.current.accounts.find(row => row.id === payment.id);
      if (!account || account.bill) return 'This food bill is already issued.';
      if (connected) { const saved = await submit({ type: 'issue', confirmedServed, gstReviewReason }, account); setPayment(undefined); showInvoice(saved); return; }
      if (roomAdjustmentNeedsReview(account)) return 'Ask someone with billing access to review the price adjustment.';
      if (!roomItems(account).length || roomTotals(account).balance !== 0 || account.meals.some(meal => meal.status === 'Draft')) return 'Save all drafts and record the full remaining balance before issuing.';
      const id = 'PREVIEW-RF-' + String(current.current.accounts.filter(row => row.bill).length + 1).padStart(3, '0');
      updateAccount(account.id, row => ({ ...row, meals: row.meals.map(meal => ({ ...meal, status: 'Food served' })), bill: { ...roomInvoice(row, id), ...(gstReviewReason !== undefined && { gstReview: gstReviewReason === null ? null : { at: new Date().toISOString(), by: role, reason: gstReviewReason.trim() } }) } }), 'Food bill issued', id);
      setPayment(undefined); setInvoice(account.id); setSelected(undefined);
    }} />}
    {confirm && <Dialog title={confirm.title} description={confirm.detail} close={() => setConfirm(undefined)}><Form close={() => setConfirm(undefined)} label="Confirm" onSave={async form => { const error = await confirm.run(String(form.get('reason') ?? '').trim()); if (error) return error; setConfirm(undefined); }}>{confirm.title !== 'Reset preview?' && <Field label="Reason" wide><input name="reason" required maxLength={240} /></Field>}</Form></Dialog>}
  </div>;
}

function RoomGuestForm({ connected, initial, editing, customers, save, close, addCustomer }: { connected: boolean; initial?: RoomFoodAccount; editing: boolean; customers: Guest[]; save: (values: Pick<RoomFoodAccount, 'room' | 'guestId' | 'guest' | 'phone' | 'guests'>, reason: string) => string | void | Promise<string | void>; close: () => void; addCustomer: () => void }) {
  const [guest, setGuest] = useState(initial?.guest ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [guestId, setGuestId] = useState(initial?.guestId ?? '');
  return <Dialog title={editing ? 'Guest / room' : 'New food bill'} description="Only food billing details are needed." close={close}><Form close={close} label={editing ? 'Save details' : 'Open food bill'} onSave={form => {
    const room = String(form.get('room') ?? '').trim(), guests = Number(form.get('guests'));
    if (!room || !guest.trim()) return 'Enter the room and guest name.';
    if (!Number.isInteger(guests) || guests < 1 || guests > 99) return 'Enter 1 to 99 guests.';
    if (parseContactPhone(phone) === undefined) return 'Enter a valid phone number or leave it empty.';
    return save({ room, guestId, guest: guest.trim(), phone: phone.trim(), guests }, String(form.get('reason') ?? '').trim());
  }}>
    <Field label="Room name / number"><input name="room" defaultValue={initial?.room} required maxLength={50} autoFocus /></Field><Field label="Guests"><input name="guests" type="number" min={1} max={99} defaultValue={initial?.guests ?? 2} required /></Field>
    <div className="wide rf-guest-picker"><CustomerSearch guests={customers} connected={connected} selected={guestId ? { id: guestId, name: guest } : undefined} onSelect={customer => { setGuest(customer?.name ?? ''); setPhone(customer?.phone ?? ''); setGuestId(customer?.id ?? ''); }} /><button className="text-button" type="button" onClick={addCustomer}><Plus size={15} />Add customer</button></div>
    <Field label="Guest name"><input value={guest} onChange={event => { setGuest(event.target.value); setGuestId(''); }} required maxLength={120} /></Field><Field label="Phone number (optional)"><input type="tel" value={phone} maxLength={24} onChange={event => setPhone(event.target.value)} /></Field>
    {editing && initial?.meals.length ? <Field label="Reason for changing guest / room" wide><input name="reason" required maxLength={240} /></Field> : null}
  </Form></Dialog>;
}

function RoomMealEditor({ initial, menu, tables, guests, occupiedTables, save, close }: { initial?: RoomMeal; menu: Dish[]; tables: Table[]; guests: number; occupiedTables: string[]; save: (meal: RoomMeal, payNow: boolean) => string | void | Promise<string | void>; close: () => void }) {
  const [time, setTime] = useState(() => initial?.time ?? roomTime());
  const [session, setSession] = useState(() => initial?.session ?? mealSessionAt(time) ?? 'Lunch');
  const [date, setDate] = useState(() => initial?.date ?? serviceDay());
  const [table, setTable] = useState(initial?.table ?? '');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [lines, setLines] = useState((initial?.items ?? []).map(line => ({ ...line, priceInput: (line.price / 100).toFixed(2), originalPrice: line.price })));
  const [custom, setCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [discarding, setDiscarding] = useState(false);
  const categories = ['All', ...Array.from(new Set(menu.map(dish => dish.category)))];
  const visibleDishes = menu.filter(dish => (category === 'All' || dish.category === category) && dish.name.toLowerCase().includes(search.toLowerCase()));
  const items = lines.map(({ priceInput, originalPrice: _original, ...line }) => ({ ...line, price: parseMoney(priceInput) }));
  const selectedTable = tables.find(row => row.id === table);
  const releasedTable = initial?.tableReleased ? initial.table : undefined;
  function tableIssue(row: Table) {
    if (row.id === releasedTable) return '';
    if (row.seats < guests) return 'Too few seats';
    if (occupiedTables.includes(row.id)) return 'In use';
    return '';
  }
  const [saving, setSaving] = useState(false);
  const mealId = useRef(initial?.id);
  const mealSaving = useRef(false);
  async function persist(status: RoomMeal['status'], payNow = false) {
    if (mealSaving.current) return;
    if (!session || !date || !time || date > serviceDay()) { setError('Choose a meal, date and time up to today.'); return; }
    if (table && table !== releasedTable && (!selectedTable || tableIssue(selectedTable))) {
      setError('Choose an available table with enough seats or clear the selection.'); return;
    }
    if (!items.length || items.some(line => !Number.isSafeInteger(line.price) || line.price < 0 || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99)) { setError('Add at least one dish and check its price and quantity.'); return; }
    if (items.some(line => menu.some(dish => dish.id === line.id && !dish.available) && line.quantity > (initial?.items.find(item => item.id === line.id)?.quantity ?? 0))) { setError('A selected dish is sold out. Keep its saved quantity or reduce it.'); return; }
    if (lines.some(line => parseMoney(line.priceInput) !== line.originalPrice && !line.priceReason?.trim())) { setError('Enter a reason for each changed price.'); return; }
    if (initial && initial.status !== 'Draft' && !reason.trim()) { setError('Enter a reason for changing this saved meal.'); return; }
    mealId.current ??= crypto.randomUUID();
    mealSaving.current = true;
    setSaving(true);
    try { const result = await save({ id: mealId.current, session, date, time, table, tableReleased: table === initial?.table ? initial?.tableReleased : false, changeReason: reason.trim(), status, items }, payNow); if (result) setError(result); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save meal.'); } finally { mealSaving.current = false; setSaving(false); }
  }
  function requestClose() { if (saving) return; if (lines.length) setDiscarding(true); else close(); }
  return <Dialog title={initial ? 'Edit meal' : 'Add meal'} description="Choose dishes, save the meal and continue the food bill." large close={requestClose}>
    {discarding && <div className="rf-warning" role="alert" ref={node => { node?.scrollIntoView({ block: 'nearest' }); }}><strong>Leave this meal without saving?</strong><p>Your last saved meal stays unchanged.</p><div className="row"><button className="btn secondary" onClick={() => setDiscarding(false)}>Keep editing</button><button className="btn secondary" onClick={close}>Discard changes</button></div></div>}
    <div className="form-grid"><Field label="Meal"><select value={session} onChange={event => setSession(event.target.value)}>{sessions.map(value => <option key={value}>{value}</option>)}</select></Field><Field label="Meal date"><input type="date" value={date} max={serviceDay()} onChange={event => setDate(event.target.value)} /></Field><Field label="Meal time"><input type="time" value={time} onChange={event => {
      const nextTime = event.target.value;
      setTime(nextTime);
      const suggested = mealSessionAt(nextTime);
      if (suggested) setSession(suggested);
    }} /></Field>
      <Field label="Dining table (optional)"><select value={table} onChange={event => setTable(event.target.value)}>
        <option value="">No table selected</option>
        {table && !selectedTable && <option value={table}>{table === releasedTable ? 'Previous table · Released' : 'Previous table · Unavailable'}</option>}
        {tables.map(row => {
          const issue = tableIssue(row);
          return <option key={row.id} value={row.id} disabled={Boolean(issue)}>{row.name} · {row.seats} seats{row.id === releasedTable ? ' · Released' : issue ? ' · ' + issue : ''}</option>;
        })}
      </select></Field>
    </div>
    <div className="rf-meal-editor-layout">
      <section aria-label="Choose dishes">
        <div className="section-head rf-editor-head">
          <h3>Choose dishes</h3>
          <button type="button" className="text-button" aria-expanded={custom} onClick={() => setCustom(!custom)}><Plus size={15} aria-hidden="true" />Custom dish</button>
        </div>
        {custom && <div className="rf-custom-dish">
          <Field label="Custom dish name"><input maxLength={120} value={customName} onChange={event => setCustomName(event.target.value)} /></Field>
          <Field label="Custom dish price (₹)"><input inputMode="decimal" value={customPrice} onChange={event => setCustomPrice(event.target.value)} /></Field>
          <button className="btn secondary" onClick={() => {
            const price = parseMoney(customPrice);
            if (!customName.trim() || !Number.isSafeInteger(price) || price <= 0) { setError('Enter the custom dish name and a price greater than zero.'); return; }
            setLines(current => [...current, { id: 'special-' + crypto.randomUUID(), name: customName.trim(), quantity: 1, price, originalPrice: price, priceInput: customPrice, priceReason: 'Custom dish' }]);
            setCustom(false); setCustomName(''); setCustomPrice(''); setError('');
          }}>Add custom dish</button>
        </div>}
        <div className="rf-meal-filter">
          <Field label="Search dishes"><input type="search" placeholder="Search by dish name" value={search} onChange={event => setSearch(event.target.value)} /></Field>
          <div className="category-tabs rf-category-tabs" role="group" aria-label="Dish category">{categories.map(value => <button type="button" key={value} className={category === value ? 'active' : ''} aria-pressed={category === value} onClick={() => setCategory(value)}>{value === 'All' ? 'All dishes' : value}</button>)}</div>
        </div>
        <div className="rf-menu-results">
          {!visibleDishes.length && <Empty title="No dishes match" detail="Try another search or add a custom dish." />}
          {visibleDishes.map(dish => { const quantity = lines.find(line => line.id === dish.id)?.quantity ?? 0; return <button type="button" key={dish.id} className="rf-menu-dish" data-in-order={quantity > 0 ? '' : undefined} aria-label={dish.name + (quantity ? ', ' + quantity + ' in meal' : '')}
            disabled={!dish.available || lines.some(line => line.id === dish.id && line.quantity >= 99)}
            onClick={() => {
              setLines(current => current.some(line => line.id === dish.id)
                ? current.map(line => line.id === dish.id ? { ...line, quantity: Math.min(99, line.quantity + 1) } : line)
                : [...current, { id: dish.id, name: dish.name, price: dish.price, originalPrice: dish.price, priceInput: (dish.price / 100).toFixed(2), quantity: 1 }]);
              setError('');
            }}>
            <span><strong>{dish.name}</strong><small>{dish.available ? dish.description : 'Sold out'}</small></span>
            <span className="rf-dish-bottom"><b>{money(dish.price)}</b><span className="rf-dish-controls">{quantity > 0 && <span className="rf-dish-count">{quantity}x</span>}<span className="rf-menu-add" aria-hidden="true"><Plus size={17} /></span></span></span>
          </button>; })}
        </div>
      </section>
      <section aria-label="Selected dishes">
        <div className="section-head rf-editor-head"><h3>Selected dishes</h3><span className="count">{items.reduce((sum, line) => sum + line.quantity, 0)} items</span></div>
        {!lines.length && <Empty title="No dishes added" detail="Tap a dish to add it to this meal." />}
        <div className="rf-meal-lines">
          {lines.map(line => <div className="rf-selected-dish" key={line.id}>
            <div className="section-head"><strong>{line.name}</strong><button type="button" className="icon-button" aria-label={'Remove ' + line.name}
              onClick={() => setLines(current => current.filter(item => item.id !== line.id))}><Trash2 size={15} aria-hidden="true" /></button></div>
            <div className="rf-line-fields">
              <Field label="Quantity"><input aria-label={'Quantity · ' + line.name} type="number" min={1} max={99} value={line.quantity}
                onChange={event => setLines(current => current.map(item => item.id === line.id ? { ...item, quantity: Number(event.target.value) } : item))} /></Field>
              <Field label="Price (₹)"><input aria-label={'Price (₹) · ' + line.name} inputMode="decimal" value={line.priceInput}
                onChange={event => setLines(current => current.map(item => item.id === line.id ? { ...item, priceInput: event.target.value } : item))} /></Field>
            </div>
            {parseMoney(line.priceInput) !== line.originalPrice && <Field label="Price reason"><input aria-label={'Price reason · ' + line.name}
              value={line.priceReason ?? ''} maxLength={240} onChange={event => setLines(current => current.map(item => item.id === line.id ? { ...item, priceReason: event.target.value } : item))} /></Field>}
            <Field label="Dish note"><input aria-label={'Dish note · ' + line.name} value={line.note ?? ''} maxLength={500} placeholder="Example: less spicy"
              onChange={event => setLines(current => current.map(item => item.id === line.id ? { ...item, note: event.target.value } : item))} /></Field>
          </div>)}
        </div>
      </section>
    </div>
    {initial && initial.status !== 'Draft' && <Field label="Reason for meal changes"><input value={reason} maxLength={240} onChange={event => setReason(event.target.value)} /></Field>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="rf-meal-actions">
      <p className="rf-meal-subtotal">Meal subtotal <b>{items.every(line => Number.isSafeInteger(line.price)) ? money(totals(items, 0).subtotal) : 'Check prices'}</b></p>
      <div className="dialog-actions">
        <button className="btn secondary" disabled={saving} onClick={requestClose}>Cancel</button>
        {(!initial || initial.status === 'Draft') && <button className="btn secondary" disabled={saving} onClick={() => persist('Draft')}>Save draft</button>}
        <button className="btn secondary" disabled={saving} onClick={() => persist(initial?.status === 'Food served' ? 'Food served' : 'Order taken', true)}>Save &amp; settle</button>
        <button className="btn primary" disabled={saving} onClick={() => persist(initial?.status === 'Food served' ? 'Food served' : 'Order taken')}>{saving ? 'Saving meal…' : 'Save meal'}</button>
      </div>
    </div>
  </Dialog>;
}

function RoomFoodPayment({ account, settle, record, issue, close, connected, recover, adjust, reviewDraft, reverse }: {
  connected: boolean; recover: () => Promise<void>; account: RoomFoodAccount; settle: boolean;
  record: (amount: number, method: Method) => string | void | Promise<string | void>;
  issue: (confirmedServed: boolean, gstReviewReason?: string | null) => string | void | Promise<string | void>;
  adjust?: (discount?: RoomAdjustment) => Promise<string | void>;
  reviewDraft: (meal: RoomMeal) => void;
  reverse?: (index: number, reason: string) => Promise<string | void>;
  close: () => void;
}) {
  const amounts = roomTotals(account);
  const [method, setMethod] = useState<Method>(account.payments.at(-1)?.method === 'Cash' ? 'Cash' : 'UPI');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [served, setServed] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [reversal, setReversal] = useState<number>();
  const [reverseReason, setReverseReason] = useState('');
  const [gstReviewOverride, setGstReviewOverride] = useState<{ reason?: string }>();
  const defaultGstReview = account.payments.some(payment => payment.method === 'UPI' && payment.amount > 0) ||
    amounts.balance > 0 && method === 'UPI';
  const gstReviewReason = gstReviewOverride ? gstReviewOverride.reason : defaultGstReview ? '' : undefined;
  const [saving, setSaving] = useState(false);
  const paymentLock = useRef(false);
  const [operation, setOperation] = useState('');
  const entered = input.trim() ? parseMoney(input) : amounts.balance;
  const cashChange = method === 'Cash' && entered > amounts.balance;
  async function perform(action: () => string | void | Promise<string | void>, after?: () => void) {
    if (paymentLock.current) return;
    paymentLock.current = true;
    setSaving(true); setError('');
    try { const error = await action(); if (error) setError(error); else after?.(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save.'); }
    finally { paymentLock.current = false; setSaving(false); setOperation(''); }
  }
  const recovering = connected && hasPendingPayment(account.id);
  const adjustmentBlocked = roomAdjustmentNeedsReview(account, amounts.subtotal);
  const drafts = account.meals.filter(meal => meal.status === 'Draft');
  const unserved = account.meals.some(meal => meal.status === 'Order taken');
  return <><Dialog title={settle ? 'Settle food bill' : 'Record partial payment'} description={'Room ' + account.room + ' · ' + account.guest} large close={() => { if (!saving) close(); }}>
    <div className="ow-checkout rf-settlement" aria-busy={saving} inert={saving}>
    <section className="ow-checkout-summary" aria-label="Bill review">
    <details className="ow-checkout-review" open><summary>Review dishes <span>{roomItems(account).reduce((sum, line) => sum + line.quantity, 0)} items</span></summary>
      {account.meals.filter(meal => meal.status !== 'Draft').map(meal => <div key={meal.id}><div className="section-head"><h4>{meal.session} · {shortDate(meal.date)} · {meal.time}</h4><button className="text-button" disabled={saving || recovering} onClick={() => reviewDraft(meal)} aria-label={'Edit ' + meal.session + ' meal'}><Edit3 size={14} />Edit meal</button></div><ul>{meal.items.map(line => <li key={line.id}><span>{line.quantity} × {line.name}<small className="checkout-unit">{money(line.price)} each</small></span><b>{money(line.price * line.quantity)}</b></li>)}</ul></div>)}
    </details>
    <dl className="totals"><div><dt>Food subtotal</dt><dd>{money(amounts.subtotal)}</dd></div>{amounts.saving > 0 && <div><dt>Discount</dt><dd>−{money(amounts.saving)}</dd></div>}<div><dt>CGST ({account.taxRate}%)</dt><dd>{money(amounts.tax)}</dd></div><div><dt>SGST ({account.taxRate}%)</dt><dd>{money(amounts.tax)}</dd></div>
      {amounts.roundOff !== 0 && <div><dt>Round-off</dt><dd>{money(amounts.roundOff)}</dd></div>}<div><dt>Grand total</dt><dd>{money(amounts.total)}</dd></div><div><dt>Already paid</dt><dd>{money(amounts.paid)}</dd></div><div className="total-line"><dt>Balance</dt><dd>{money(amounts.balance)}</dd></div></dl>
    {adjust && <button type="button" className="btn secondary" disabled={saving || recovering} onClick={() => setAdjusting(true)}><SlidersHorizontal size={16} aria-hidden="true" />{adjustmentBlocked ? 'Review price adjustment' : 'Price adjustment'}</button>}
    {adjustmentBlocked && <p className="rf-warning">The meal subtotal changed. Billing access is required to review the price adjustment before payment or issuing.</p>}
    </section><section className="ow-checkout-payment" aria-label="Payment">
    {account.payments.length > 0 && <section aria-label="Recorded payments"><h3>Recorded payments</h3>{account.payments.map((row, index) => <div className="payment-row" key={row.id}><Check size={16} /><span>{row.method}</span><b>{money(row.amount)}</b>{reverse && !recovering && <button className="icon-button" aria-label={'Reverse ' + row.method + ' payment'} onClick={() => { setReversal(index); setReverseReason(''); }}><Trash2 size={15} /></button>}</div>)}</section>}
    {recovering && <div className="rf-warning"><p>Check the previous payment before entering another.</p><button className="btn secondary" disabled={saving} onClick={() => void perform(recover)}>Check or retry payment</button></div>}
    {amounts.balance > 0 && !recovering && !adjustmentBlocked && <form className="ow-payment-form" onSubmit={event => {
      event.preventDefault();
      if (!Number.isSafeInteger(entered) || entered <= 0 || entered > amounts.balance && !cashChange) { setError('Enter a payment amount up to the remaining balance.'); return; }
      setOperation('Recording payment…');
      void perform(() => record(cashChange ? amounts.balance : entered, method), () => setInput(''));
    }}><h3>Record payment</h3><div className="pay-methods" role="group" aria-label="Payment method">{methods.map(value => <button type="button" key={value} aria-pressed={method === value} className={method === value ? 'selected' : ''} onClick={() => {
      if (method !== value) setGstReviewOverride(undefined);
      setMethod(value); setError('');
    }}>{value === 'Cash' ? <Banknote size={19} /> : <Smartphone size={19} />}{value}</button>)}</div>
      <Field label="Payment amount (₹)"><input inputMode="decimal" placeholder="Enter amount" value={input} onChange={event => { setInput(event.target.value); setError(''); }} /></Field>
      <div className="ow-payment-actions"><button className="btn secondary" type="button" onClick={() => setInput(String(amounts.balance / 100))}>Fill balance</button><button className="btn primary" type="submit" disabled={saving || entered > amounts.balance && !cashChange}>{cashChange ? 'Record after change' : input.trim() ? 'Record payment' : 'Record full payment'}</button></div>
      {entered > amounts.balance && <p className="hint" role="status">{cashChange ? 'Give ' + money(entered - amounts.balance) + ' back in change. Only the balance due will be recorded.' : 'The amount exceeds the balance. Correct it before recording.'}</p>}
    </form>}
    {amounts.balance === 0 && <p className="rf-payment-complete"><Check size={18} />Full payment recorded</p>}
    {settle && drafts.length > 0 && <section className="rf-warning" aria-label="Draft meals to review">
      <strong>{drafts.length === 1 ? '1 draft meal needs review' : `${drafts.length} draft meals need review`}</strong>
      <p>Drafts are outside the current balance. Save any meals that were ordered, or return to the food bill to remove unused drafts.</p>
      <ul className="rf-draft-review">{drafts.map(meal => <li key={meal.id}>
        <span>{meal.session} · {shortDate(meal.date)} · {meal.time}</span>
        <button type="button" className="btn secondary compact" disabled={saving} onClick={() => reviewDraft(meal)} aria-label={`Review ${meal.session} draft on ${shortDate(meal.date)} at ${meal.time}`}>Review draft</button>
      </li>)}</ul>
    </section>}
    {settle && <GstReviewField reason={gstReviewReason} onChange={reason => setGstReviewOverride({ reason })} />}
    {settle && !drafts.length && unserved && <label className="check-field"><input type="checkbox" checked={served} onChange={event => setServed(event.target.checked)} />I checked that all listed dishes have been served</label>}
    {error && <p className="error" role="alert">{error}</p>}
    </section><div className="dialog-actions ow-checkout-actions"><button className="btn secondary" disabled={saving} onClick={close}>{settle ? 'Back to food bill' : 'Done · keep bill open'}</button>{settle && <button className="btn primary" disabled={saving || recovering || adjustmentBlocked || amounts.balance !== 0 || !roomItems(account).length || drafts.length > 0 || unserved && !served} onClick={() => { setOperation('Issuing food bill…'); void perform(() => issue(served, gstReviewOverride ? gstReviewReason ?? null : gstReviewReason)); }}>Issue food bill <ArrowRight size={16} /></button>}</div>
    </div>{saving && <p role="status" className="hint">{operation || 'Saving…'}</p>}
  </Dialog>
  {reverse && reversal !== undefined && <Dialog title="Reverse recorded payment?" close={() => { if (!saving) setReversal(undefined); }}>
    <p>Return the money if it was collected. The original entry stays in Payments and the balance becomes due again.</p>
    <Field label="Reason for reversal"><input maxLength={240} value={reverseReason} onChange={event => setReverseReason(event.target.value)} /></Field>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions"><button className="btn secondary" disabled={saving} onClick={() => setReversal(undefined)}>Go back</button><button className="btn primary" disabled={saving || !reverseReason.trim()} onClick={() => void perform(() => reverse(reversal, reverseReason.trim()), () => { setReversal(undefined); setInput(''); })}>{saving ? 'Reversing…' : 'Confirm reversal'}</button></div>
  </Dialog>}
  {adjust && adjusting && <DiscountEditor discount={account.discount} close={() => setAdjusting(false)} save={async input => {
    try {
      const problem = await adjust(input);
      if (problem) return problem;
      setAdjusting(false); setInput(''); setError('');
    } catch (cause) { return cause instanceof Error ? cause.message : 'Could not save the price adjustment.'; }
  }} />}</>;
}
