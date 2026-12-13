'use client';

import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Banknote, Check, ClipboardList, Minus, Pencil, Plus, SlidersHorizontal, Smartphone, Trash2 } from 'lucide-react';
import { hasPendingPayment } from '../lib/payment-retry';
import { GstReviewField } from './gst-review';
import { type Database, type Discount, type Line, type Method, type Payment, type Role, type Staff, type Visit, mealSessionAt, methods, occupiesTable, parseMoney, returningVisitFields, rupees, serviceDay, sessions, shortDate, sumPayments, timeZone, visitTotals } from '../lib/demo';
import { workspaceRequest } from '../lib/workspace-client';
import '../app/order-workspace.css';
import { Badge, Dialog, Empty, Field, SearchInput, Title } from './ui';
import { CustomerSearch } from './customer-search';

export function Totals({ order, taxRate, paid }: { order: Visit; taxRate: number; paid?: number }) {
  taxRate = order.taxRate ?? taxRate;
  const { subtotal, saving, tax, total } = visitTotals(order, taxRate);
  const advance = order.advance?.amount ?? 0;
  return <dl className="totals">
    <div><dt>Subtotal</dt><dd>{rupees(subtotal, true)}</dd></div>
    {saving > 0 && <div><dt>Discount</dt><dd>−{rupees(saving, true)}</dd></div>}
    <div><dt>CGST ({taxRate}%)</dt><dd>{rupees(tax, true)}</dd></div>
    <div><dt>SGST ({taxRate}%)</dt><dd>{rupees(tax, true)}</dd></div>
    <div className="total-line"><dt>Grand total</dt><dd>{rupees(total + (order.tip ?? 0))}</dd></div>
    {advance > 0 && <div><dt>Advance · {order.advance?.method}</dt><dd>{rupees(advance, true)}</dd></div>}
    {paid !== undefined && <div><dt>Payments at checkout</dt><dd>{rupees(paid, true)}</dd></div>}
    {(advance > 0 || paid !== undefined) && <div className="total-line"><dt>Balance due</dt><dd>{rupees(Math.max(0, total + (order.tip ?? 0) - advance - (paid ?? 0)))}</dd></div>}
  </dl>;
}

type SaveResult = string | void | Promise<string | void>;
type ProgressAction = 'taken' | 'served' | 'left' | 'ready' | 'draft';
type VisitPreferences = Partial<Pick<Visit, typeof returningVisitFields[number]>>;

type OrderEditorProps = {
  connected?: boolean;
  rememberCustomer?: (guest: import('../lib/demo').Guest) => void;
  order: Visit;
  update: (visit: Visit) => void;
  data: Database;
  cancel: () => void;
  save: (visit: Visit) => SaveResult;
  checkout: (visit: Visit) => SaveResult;
  addGuest: () => void;
  editGuest: () => void;
  staff?: Staff[];
  atBillingDesk?: boolean;
  onProgress?: (visit: Visit, action: ProgressAction) => SaveResult;
};

const localClock = (date: Date) => new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(date);

export function OrderEditor({
  order, update, data, cancel, save, checkout, addGuest, editGuest, staff, onProgress, atBillingDesk, connected = false, rememberCustomer,
}: OrderEditorProps) {
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<'dishes' | 'visit'>('dishes');
  const [mobilePane, setMobilePane] = useState<'menu' | 'order'>(atBillingDesk && order.items.length ? 'order' : 'menu');
  const workspacePane = useRef<HTMLDivElement>(null);
  const [dishEditor, setDishEditor] = useState<Line | 'special'>();
  const [confirmLeft, setConfirmLeft] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [prefillGuestId, setPrefillGuestId] = useState('');
  const autoFilled = useRef<VisitPreferences>({});
  const autoFilledGuest = useRef('');
  const visitHeading = useRef<HTMLHeadingElement>(null);

  const parcel = order.kind === 'Parcel';
  const preorder = order.source !== 'Walk-in';
  const upcoming = preorder && (order.status === 'Upcoming' || !order.takenAt && (!order.id || order.status === 'Draft'));
  const selectedTable = data.tables.find(table => table.id === order.table);
  const tableFirst = !parcel && !preorder && !selectedTable;
  const occupied = new Set(data.orders
    .filter(visit => visit.id !== order.id && occupiesTable(visit))
    .map(visit => visit.table));
  const registeredGuest = data.guests.find(guest => guest.id === order.guestId);
  const guestPhone = order.guestPhone ?? registeredGuest?.phone ?? '';
  const dishes = data.dishes.filter(dish => (!category || dish.category === category) &&
    dish.name.toLowerCase().includes(query.trim().toLowerCase()));
  const itemCount = order.items.reduce((count, line) => count + line.quantity, 0);
  const outstandingDishes = order.items.some(line => line.quantity > (line.servedQuantity ?? 0));
  const served = itemCount > 0 && !outstandingDishes;
  const advanceAmount = order.advance?.amount ?? 0;
  const preview: Visit = {
    ...order,
    kind: parcel ? 'Parcel' : 'Dine-in',
    table: order.table,
    guestPhone: guestPhone.trim(),
    pickupTime: parcel ? order.pickupTime ?? (order.time || undefined) : order.pickupTime,
    advance: order.advance,
  };
  const paid = sumPayments(order.payments ?? []);
  const { subtotal, total } = visitTotals(preview, data.business.taxRate);
  const due = total + (order.tip ?? 0) - (preview.advance?.amount ?? 0) - paid;
  const paymentStatus = due < 0 ? 'Overpaid' : due === 0 && itemCount ? 'Paid' : preview.advance || paid ? 'Part paid' : 'Unpaid';

  function patch(values: Partial<Visit>) {
    update({ ...order, ...values });
    setError('');
  }

  function changeVisitTime(field: 'time' | 'pickupTime' | 'seatedAt', time: string) {
    const fallbackTime = field === 'seatedAt' ? order.time : parcel ? '' : order.seatedAt;
    const suggestedSession = mealSessionAt(time || fallbackTime);
    patch({ [field]: time, ...(suggestedSession ? { session: suggestedSession } : {}) });
  }

  function openVisitDetails() {
    setStep('visit');
    requestAnimationFrame(() => visitHeading.current?.focus());
  }

  function clearPreviousPreferences(guestId: string) {
    const cleared: VisitPreferences = {};
    if (guestId !== autoFilledGuest.current) {
      for (const field of returningVisitFields) {
        if (autoFilled.current[field] && autoFilled.current[field] === order[field]) cleared[field] = '';
      }
      autoFilled.current = {};
    }
    return cleared;
  }

  function changeGuest(values: Partial<Visit>) {
    setPrefillGuestId(values.guestId ?? '');
    patch({ ...clearPreviousPreferences(values.guestId ?? ''), ...values });
  }

  const applyPreferences = useEffectEvent((guestId: string, preferences: VisitPreferences) => {
    if (order.guestId !== guestId || saveLock.current) return;
    const fields: VisitPreferences = {};
    for (const field of returningVisitFields) {
      if (!order[field]?.trim() && preferences[field]) fields[field] = preferences[field];
    }
    if (Object.keys(fields).length) {
      autoFilled.current = fields;
      autoFilledGuest.current = guestId;
      patch(fields);
    }
  });

  const clearAfterCustomerCreated = useEffectEvent((guestId: string) => {
    const cleared = clearPreviousPreferences(guestId);
    if (Object.keys(cleared).length) patch(cleared);
  });
  useEffect(() => { clearAfterCustomerCreated(order.guestId); }, [order.guestId]);

  const demoPreferences = useEffectEvent((guestId: string) =>
    data.bills.filter(bill => !bill.voided && bill.order.guestId === guestId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0]?.order ?? {});

  useEffect(() => {
    if (!prefillGuestId) return;
    let active = true;
    if (connected) {
      workspaceRequest('customer-prefill/' + encodeURIComponent(prefillGuestId))
        .then(({ preferences }) => { if (active) applyPreferences(prefillGuestId, preferences); })
        .catch(() => { /* Visit details can still be entered by hand. */ });
    } else {
      applyPreferences(prefillGuestId, demoPreferences(prefillGuestId));
    }
    return () => { active = false; };
  }, [connected, prefillGuestId]);

  function validate(action: ProgressAction | 'checkout', arrive: boolean) {
    if (!Number.isFinite(advanceAmount)) return 'Enter a valid advance amount with up to two decimal places.';
    if (action === 'draft' && (!order.id || order.status === 'Draft' || order.status === 'Upcoming')) return;
    if (!parcel) {
      const extra = order.extraCovers ?? 0;
      if (!Number.isInteger(order.covers) || order.covers < 1 || order.covers > 99 || !Number.isInteger(extra) || extra < 0 || extra > 99) {
        return 'Enter 1–99 guests and a whole number of extra guests (0–99).';
      }
      if (!selectedTable && !(upcoming && action === 'taken' && !arrive)) return 'Select a dining table to continue.';
      if (selectedTable && order.covers + extra > selectedTable.seats) return 'Choose a larger table or reduce the guest count.';
      if (selectedTable && !order.guestLeftAt && occupied.has(selectedTable.id) && !(upcoming && action === 'taken' && !arrive)) {
        return 'That table already has an open order. Choose another table.';
      }
    }
    if (upcoming && (!order.guest.trim() || !order.date || !((parcel ? order.pickupTime ?? order.time : order.time)))) {
      return 'Enter the guest name and the appointment or pickup date and time.';
    }
    if (!itemCount && action !== 'draft' && !(upcoming && action === 'taken' && !arrive)) return 'Add at least one dish.';
  }

  async function submit(action: ProgressAction | 'checkout', arrive = false) {
    if (saveLock.current) return;
    if (action === 'checkout' && step === 'dishes' && missingVisitDetails.length) {
      openVisitDetails();
      return;
    }
    const problem = validate(action, arrive);
    if (problem) {
      if (!parcel && !order.covers && action !== 'draft') openVisitDetails();
      setError(problem);
      return;
    }
    saveLock.current = true; setSaving(true);
    try {
    const now = new Date();
    const at = now.toISOString();
    const visit: Visit = { ...preview, updatedAt: at };
    switch (action) {
      case 'draft':
        if (!order.takenAt && (order.status === 'Draft' || !order.id)) visit.status = 'Draft';
        break;
      case 'taken':
        if (upcoming && !arrive) visit.status = 'Upcoming';
        else {
          visit.status = 'Open';
          visit.takenAt ??= at;
          if (!parcel && !visit.seatedAt) {
            visit.seatedAt = localClock(now);
            if (!order.session || order.session === mealSessionAt(order.time)) visit.session = mealSessionAt(visit.seatedAt) ?? visit.session;
          }
        }
        break;
      case 'served':
        visit.items = order.items.map(line => ({ ...line, servedQuantity: line.quantity }));
        visit.servedAt = at;
        break;
      case 'ready':
      case 'checkout':
        visit.status = 'Open';
        visit.readyForBilling = true;
        visit.takenAt ??= at;
        break;
    }
    if (action === 'checkout') {
      setError(await checkout(visit) ?? '');
      return;
    }
    // Saving a future reservation must not run the parent's "taken" transition.
    const persist = visit.status === 'Upcoming' || !onProgress ? save : onProgress;
    setError(await persist(visit, action) ?? '');
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save order.'); }
    finally { saveLock.current = false; setSaving(false); }
  }

  function changeQuantity(line: Line, delta: number) {
    const quantity = line.quantity + delta;
    if (quantity > 99 || quantity < (line.servedQuantity ?? 0)) return;
    if (delta > 0 && data.dishes.some(dish => dish.id === line.id && !dish.available)) return;
    patch({
      items: quantity ? order.items.map(item => item.id === line.id ? { ...item, quantity } : item)
        : order.items.filter(item => item.id !== line.id),
    });
  }

  function changeAssignee(id: string) {
    const next = staff?.find(member => member.id === id && member.active);
    if (!next || next.id === order.staffId) return;
    patch({ staffId: next.id, assigned: next.role });
  }

  function saveDish(line: Line) {
    const previous = order.items.find(item => item.id === line.id);
    patch({ items: previous ? order.items.map(item => item.id === line.id ? line : item) : [...order.items, line] });
    setDishEditor(undefined);
  }

  const missingVisitDetails = [
    ...(!parcel && !order.covers ? ['guest count'] : []),
    ...(!parcel && !upcoming && !order.seatedAt ? ['seating time'] : []),
    ...(order.guestDetails !== 'Skipped' && !order.guest.trim() ? ['guest name'] : []),
    ...(order.guestDetails !== 'Skipped' && !guestPhone.trim() ? ['phone number'] : []),
  ];
  const showVisitReminder = itemCount > 0 && !order.guestLeftAt && missingVisitDetails.length > 0;

  return <div className="order-workspace">
    <div className="ow-hero">
      <Title title={order.id ? 'Order ' + order.id : 'Take order'}
        subtitle={selectedTable && !parcel ? selectedTable.name + ' · ' + selectedTable.area : parcel ? 'Parcel' : 'Dine-in'}
        action={<button className="btn secondary" onClick={cancel}><ArrowLeft size={16} /> Orders</button>} />
      <div className="ow-statuses">
        <Badge tone={served ? 'green' : 'gray'}>{order.guestLeftAt ? parcel ? 'Parcel collected' : 'Guest left' :
          served ? parcel ? 'Packed' : 'Food served' : order.status === 'Draft' || !order.id ? 'Draft' :
          order.status === 'Upcoming' ? 'Upcoming' : order.servedAt ? 'Dishes pending' : 'Order taken'}</Badge>
        {order.readyForBilling && <Badge tone="blue">Ready for billing</Badge>}
        <Badge>{order.guestDetails ? 'Guest details ' + order.guestDetails.toLowerCase() : 'Guest details pending'}</Badge>
        <Badge tone={paymentStatus === 'Paid' ? 'green' : 'amber'}>{paymentStatus}</Badge>
      </div>
    </div>

    <section className="panel ow-context" aria-label="Order setup">
      {parcel ? <Field label="Reference table (optional)"><select value={order.table} onChange={event => patch({ table: event.target.value })}>
        <option value="">No table</option>
        {data.tables.map(table => <option key={table.id} value={table.id}>{table.name}</option>)}
      </select></Field> : <Field label={selectedTable ? 'Move to table' : 'Dining table'}><select value={order.table}
        aria-required={!preorder} onChange={event => patch({ table: event.target.value })}>
        <option value="" disabled={!preorder}>{preorder ? 'Assign later' : 'Select a table'}</option>
        {!selectedTable && order.table && <option value={order.table} disabled>Table unavailable</option>}
        {data.tables.map(table => <option key={table.id} value={table.id}
          disabled={occupied.has(table.id) && !upcoming && table.id !== order.table}>
          {table.name} · {table.seats} seats{occupied.has(table.id) ? ' · Occupied now' : ''}
        </option>)}
      </select></Field>}
      {staff?.some(member => member.active) && <Field label="Assign to waiter"><select value={order.staffId ?? ''}
        onChange={event => changeAssignee(event.target.value)}>
        <option value="" disabled>Choose staff member</option>
        {staff.filter(member => member.active || member.id === order.staffId).map(member =>
          <option key={member.id} value={member.id} disabled={!member.active}>{member.name}{member.active ? '' : ' · Inactive'}</option>)}
      </select></Field>}
    </section>

    <div className="ow-steps" aria-label="Order workspace sections">
      <button className="btn secondary" aria-pressed={step === 'dishes'} onClick={() => setStep('dishes')}>Dishes <span>{itemCount}</span></button>
      <button className="btn secondary" aria-pressed={step === 'visit'} onClick={() => setStep('visit')}>Guest &amp; visit</button>
    </div>

    <div className="ow-grid" ref={workspacePane} data-step={step} data-pane={mobilePane}>
      {step === 'dishes' ? <section className="panel ow-menu" aria-label="Dish menu">
        <div className="section-head"><h2>Dish menu</h2><button className="btn secondary"
          disabled={tableFirst} onClick={() => setDishEditor('special')}><Plus size={16} /> Special dish</button></div>
        {tableFirst ? <Empty title="Choose a dining table" detail="Select where the guests are seated to start adding dishes." /> : <>
          <SearchInput value={query} onChange={setQuery} placeholder="Search dishes…" />
          <div className="chips">
            <button aria-pressed={!category} className={!category ? 'active' : ''} onClick={() => setCategory('')}>All dishes</button>
            {data.categories.map(name => <button key={name} aria-pressed={category === name}
              className={category === name ? 'active' : ''} onClick={() => setCategory(name)}>{name}</button>)}
          </div>
          {dishes.length ? <div className="ow-menu-grid">{dishes.map(dish => {
            const line = order.items.find(item => item.id === dish.id);
            return <button key={dish.id} disabled={!dish.available || line?.quantity === 99} className="dish-card ow-dish"
              onClick={() => line ? changeQuantity(line, 1) : patch({
                items: [...order.items, { id: dish.id, name: dish.name, price: dish.price, quantity: 1 }],
              })}>
              <strong>{dish.name}</strong>
              {dish.description && <small>{dish.description}</small>}
              <span className="dish-bottom"><b>{rupees(line?.price ?? dish.price, true)}</b>
                {dish.available ? <span className="ow-add"><Plus size={17} aria-hidden="true" /></span> : <span className="ow-sold-out">Sold out</span>}
              </span>
            </button>;
          })}</div> : <Empty title="No dishes match" detail="Try a different search or add a special dish." />}
        </>}
      </section> : <section className="panel ow-visit" aria-label="Guest and visit details">
        <div className="section-head"><h2 ref={visitHeading} tabIndex={-1}>Guest details</h2><div className="row">
          {order.guestId && <button type="button" className="btn secondary" onClick={editGuest}><Pencil size={16} aria-hidden="true" /> Edit customer</button>}
          <button type="button" className="btn secondary" onClick={addGuest}><Plus size={16} aria-hidden="true" /> Add customer</button>
        </div></div>
        <div className="ow-fields">
          <CustomerSearch guests={data.guests} connected={connected} selected={{ id: order.guestId, name: order.guest }} onSelect={guest => {
            if (guest) rememberCustomer?.(guest);
            changeGuest({ guestId: guest?.id ?? '', guest: guest?.name ?? '', guestPhone: guest?.phone ?? '', guestDetails: 'Pending' });
          }} />
          <Field label="Guest name"><input value={order.guest} onChange={event => changeGuest({
            guest: event.target.value, guestId: '', guestPhone, guestDetails: 'Pending',
          })} /></Field>
          <Field label="Guest phone"><input type="tel" value={guestPhone} onChange={event => patch({
            guestPhone: event.target.value, guestDetails: 'Pending',
          })} /></Field>
          <Field label="Details status"><select value={order.guestDetails ?? 'Pending'}
            onChange={event => patch({ guestDetails: event.target.value as Visit['guestDetails'] })}>
            <option>Pending</option><option disabled={!order.guest.trim()}>Collected</option><option>Skipped</option>
          </select></Field>
        </div>
        {!order.guestId && <p className="hint">Name and phone entered here apply to this visit. Use Add customer to save them for future visits.</p>}
        <h2>Visit details</h2>
        <div className="ow-fields">
          {!parcel && <>
            <Field label="Guests"><input type="number" min={1} max={99} value={order.covers || ''}
              onChange={event => patch({ covers: Number(event.target.value) })} /></Field>
            <Field label="Extra guests (only if listed separately)"><input type="number" min={0} max={99} value={order.extraCovers ?? ''}
              onChange={event => patch({ extraCovers: event.target.value === '' ? undefined : Number(event.target.value) })} /></Field>
          </>}
          <Field label={parcel ? 'Pickup date' : 'Visit date'}><input type="date" value={order.date} onChange={event => patch({ date: event.target.value })} /></Field>
          {parcel ? <Field label="Pickup time"><input type="time" value={order.pickupTime ?? order.time} onChange={event => changeVisitTime('pickupTime', event.target.value)} /></Field> :
            <>
              <Field label="Appointment time"><input type="time" value={order.time} onChange={event => changeVisitTime('time', event.target.value)} /></Field>
              <Field label="Seated at"><input type="time" value={order.seatedAt} onChange={event => changeVisitTime('seatedAt', event.target.value)} /></Field>
            </>}
          <Field label="Meal session"><select value={order.session} onChange={event => patch({ session: event.target.value })}>
            {sessions.map(session => <option key={session}>{session}</option>)}
          </select></Field>
          {([['host', 'Host'], ['referral', 'Referred by'], ['pet', 'Pet name'], ['breed', 'Pet breed'],
            ['hometown', 'From / hometown'], ['stay', 'Place of stay in Yercaud'], ['nativity', 'Place of origin (optional, for the paper bill)'],
          ] as const).map(([key, label]) => <Field key={key} label={label}><input value={order[key] ?? ''}
            onChange={event => {
              if (key === 'hometown' || key === 'pet' || key === 'breed') delete autoFilled.current[key];
              patch({ [key]: event.target.value });
            }} /></Field>)}
          <Field label="Relationship"><select value={order.relationship ?? ''} onChange={event => patch({ relationship: event.target.value })}>
            {['', 'Solo', 'Family', 'Friends', 'Girl Friend / ’s', 'Companion'].map(value => <option key={value} value={value}>{value || 'Unspecified'}</option>)}
          </select></Field>
          <Field label="Guest rating"><select value={order.rating ?? ''} onChange={event => patch({ rating: event.target.value })}>
            {['', 'Super friendly', 'Friendly', 'Unfriendly', 'Reserved', 'Arrogant', 'Pain in the neck'].map(value => <option key={value} value={value}>{value || 'Unspecified'}</option>)}
          </select></Field>
          <label className="ow-check"><input type="checkbox" checked={order.blacklist ?? false}
            onChange={event => patch({ blacklist: event.target.checked })} /> Blacklist</label>
          <Field label="Visit notes" wide><textarea rows={3} value={order.notes} onChange={event => patch({ notes: event.target.value })} /></Field>
        </div>
      </section>}

      <section className="panel ow-basket" aria-label="Order summary">
        <div className="ow-basket-title"><h2>Order summary</h2><span className="count">{itemCount} {itemCount === 1 ? 'item' : 'items'}</span></div>
        {!itemCount && <Empty title="No dishes added" detail="Items you add from the menu appear here." />}
        <ul className="ow-lines">{order.items.map(line => {
          const soldOut = data.dishes.some(dish => dish.id === line.id && !dish.available);
          const servedCount = line.servedQuantity ?? 0;
          return <li className="ow-line" key={line.id}>
            <div className="ow-line-title"><strong>{line.name}</strong><b>{rupees(line.price * line.quantity, true)}</b></div>
            <div className="ow-line-controls">
              <small>{rupees(line.price, true)} each{soldOut && ' · Sold out'}{servedCount > 0 && ` · ${servedCount} ${parcel ? 'packed' : 'served'}`}</small>
              <div className="stepper">
                <button className="icon-button" aria-label={`${line.quantity === 1 ? 'Remove' : 'Decrease quantity of'} ${line.name}`}
                  disabled={line.quantity <= servedCount} onClick={() => changeQuantity(line, -1)}>
                  {line.quantity === 1 ? <Trash2 size={15} /> : <Minus size={15} />}
                </button>
                <span>{line.quantity}</span>
                <button className="icon-button" aria-label={'Increase quantity of ' + line.name} disabled={soldOut || line.quantity >= 99}
                  onClick={() => changeQuantity(line, 1)}><Plus size={15} /></button>
              </div>
            </div>
            {line.note && <p className="ow-line-note">{line.note}</p>}
            {line.priceReason && <small>{line.id.startsWith('special-') ? 'Reason' : 'Price change'} · {line.priceReason}</small>}
            <button className="ow-edit" aria-label={'Edit note or price for ' + line.name}
              onClick={() => setDishEditor(line)}><Pencil size={14} /> Note / price</button>
          </li>;
        })}</ul>
        <Totals order={preview} taxRate={data.business.taxRate} paid={paid || undefined} />
        {order.discount && order.discount.subtotal !== subtotal &&
          <p className="hint">Dish total changed. Review the discount in checkout before recording payment.</p>}
        {due < 0 && <p className="error">Recorded amount exceeds total by {rupees(-due, true)}.</p>}
        {error && <p className="error ow-error" role="alert">{error}</p>}
        {showVisitReminder && step !== 'visit' && <div className="ow-visit-reminder">
          <ClipboardList size={19} aria-hidden="true" />
          <div><strong>Visit details to check</strong><p>Missing {missingVisitDetails.join(', ')}.</p></div>
          <button type="button" className="btn secondary compact" onClick={openVisitDetails}>Review details</button>
        </div>}
        <div className="ow-actions" inert={saving} aria-busy={saving}>
          <button className="btn secondary" onClick={() => submit('draft')}>{order.status === 'Draft' || !order.id ? 'Save draft' : 'Save changes'}</button>
          {upcoming ? <button className="btn secondary" onClick={() => submit('taken')}>Save pre-order</button> :
            (order.status === 'Draft' || !order.id) && <button className="btn secondary" onClick={() => submit('taken')}>Mark order taken</button>}
          {order.status === 'Upcoming' && (parcel || selectedTable) && <button className="btn secondary" onClick={() => {
            if (occupied.has(order.table)) { setError('Choose an available table before marking arrival.'); return; }
            submit('taken', true);
          }}>{parcel ? 'Start preparing' : 'Mark arrived'}</button>}
          {order.status === 'Open' && order.id && !order.guestLeftAt && <>
            {outstandingDishes && <button className="btn secondary" onClick={() => submit('served')}>{parcel ? 'Mark packed' : 'Mark food served'}</button>}
          </>}
          <button className="btn primary" onClick={() => submit(onProgress && !order.readyForBilling && !atBillingDesk ? 'ready' : 'checkout')}>
            {onProgress && !order.readyForBilling && !atBillingDesk ? 'Send to billing desk' : 'Checkout'} <ArrowRight size={16} />
          </button>
        </div>
        {order.status === 'Open' && order.id && !order.guestLeftAt && due > 0 && <details className="ow-departure-exception">
          <summary>Unpaid departure</summary>
          <p className="hint">Use when a customer leaves with money still due. The amount stays outstanding for follow-up.</p>
          <button className="text-button" disabled={saving} onClick={() => setConfirmLeft(true)}>{parcel ? 'Record unpaid collection' : 'Record unpaid departure'}</button>
        </details>}
      </section>
    </div>
    {step === 'dishes' && <div className="ow-mobile-bar">
      <span><strong>{rupees(total, true)}</strong><small>{itemCount} {itemCount === 1 ? 'item' : 'items'}</small></span>
      <button className="btn primary" onClick={() => {
        setMobilePane(mobilePane === 'menu' ? 'order' : 'menu');
        requestAnimationFrame(() => workspacePane.current?.scrollIntoView({ block: 'start' }));
      }}>
        {mobilePane === 'menu' ? 'View order' : 'Back to menu'} <ArrowRight size={16} />
      </button>
    </div>}
    {dishEditor && <DishEditor line={dishEditor === 'special' ? undefined : dishEditor} close={() => setDishEditor(undefined)} save={saveDish} />}
    {confirmLeft && <Dialog title={parcel ? 'Record unpaid collection?' : 'Record unpaid departure?'} close={() => setConfirmLeft(false)}>
      <p className="ow-confirm">{due > 0 ? `This order still has ${rupees(due, true)} due. The balance stays on the order.` : 'The order and payment history stay available.'}</p>
      <p className="hint">This saves your order changes and records the departure together.</p>
      <div className="dialog-actions">
        <button className="btn secondary" onClick={() => setConfirmLeft(false)}>Go back</button>
        <button className="btn primary" onClick={() => { setConfirmLeft(false); submit('left'); }}>{parcel ? 'Mark collected' : 'Mark guest left'}</button>
      </div>
    </Dialog>}
  </div>;
}

function DishEditor({ line, close, save, priceOnly = false }: { line?: Line; close: () => void; save: (line: Line) => SaveResult; priceOnly?: boolean }) {
  const [name, setName] = useState(line?.name ?? '');
  const [price, setPrice] = useState(line ? (line.price / 100).toFixed(2) : '');
  const [note, setNote] = useState(line?.note ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const parsedPrice = parseMoney(price);
  const changed = !!line && parsedPrice !== line.price;
  const needsReason = !line || changed;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0 || (!line && parsedPrice === 0)) {
      setError('Enter a dish name and a valid price with up to two decimal places. A new dish must cost more than zero.');
      return;
    }
    if (needsReason && !reason.trim()) { setError('Enter a reason.'); return; }
    const failure = await save({
      id: line?.id ?? 'special-' + crypto.randomUUID(), name: name.trim(), price: parsedPrice,
      quantity: line?.quantity ?? 1, servedQuantity: line?.servedQuantity,
      note: note.trim() || undefined, priceReason: needsReason ? reason.trim() : line?.priceReason,
    });
    if (failure) setError(failure);
  }

  return <Dialog title={line ? (priceOnly ? 'Edit price · ' : '') + line.name : 'Add special dish'} close={close}>
    <form className="ow-dish-editor" onSubmit={submit}>
      {!line && <Field label="Dish name"><input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></Field>}
      <Field label="Unit price (₹)"><input required inputMode="decimal" value={price} onChange={event => setPrice(event.target.value)} /></Field>
      {priceOnly ? <p className="hint">This changes all {line?.quantity} units on this bill only. Enter ₹0 for a complimentary dish and add a reason.</p> :
        <Field label="Dish note"><textarea rows={2} maxLength={240} value={note} placeholder="e.g. Less spicy"
          onChange={event => setNote(event.target.value)} /></Field>}
      {needsReason && <Field label={line ? "Price change reason" : "Reason for adding dish"}><input required maxLength={240} value={reason} onChange={event => setReason(event.target.value)} /></Field>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="btn secondary" type="button" onClick={close}>Cancel</button>
        <button className="btn primary">{priceOnly ? 'Save price' : line ? 'Save dish' : 'Add dish'}</button></div>
    </form>
  </Dialog>;
}

const methodIcons = { Cash: Banknote, UPI: Smartphone };

export function DiscountEditor({ discount, close, save }: {
  discount?: Discount; close: () => void;
  save: (input?: Pick<Discount, 'kind' | 'value' | 'reason'>) => SaveResult;
}) {
  const [kind, setKind] = useState(discount?.kind ?? 'percent');
  const [entry, setEntry] = useState(discount ? String(discount.kind === 'amount' ? discount.value / 100 : discount.value) : '');
  const [reason, setReason] = useState(discount?.reason ?? '');
  const [error, setError] = useState('');
  const submit = async (input?: Pick<Discount, 'kind' | 'value' | 'reason'>) => {
    setError(await save(input) ?? '');
  };
  return <Dialog title="Bill discount" close={close}>
    <form className="ow-dish-editor" onSubmit={event => {
      event.preventDefault();
      const amount = parseMoney(entry);
      submit({ kind, value: kind === 'percent' ? amount / 100 : amount, reason });
    }}>
      <p className="hint">Discounts reduce the dish subtotal before tax.</p>
      <Field label="Discount type"><select value={kind} onChange={event => { setKind(event.target.value as Discount['kind']); setEntry(''); }}><option value="percent">Percentage</option><option value="amount">Fixed amount</option></select></Field>
      <Field label={kind === 'percent' ? 'Discount (%)' : 'Discount amount (₹)'}><input required inputMode="decimal" value={entry} onChange={event => setEntry(event.target.value)} /></Field>
      <Field label="Discount reason"><input required maxLength={240} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        {discount && <button type="button" className="btn secondary" onClick={() => submit()}>Remove discount</button>}
        <button className="btn primary" type="submit">Apply discount</button>
      </div>
    </form>
  </Dialog>;
}

export function Checkout({ order, taxRate, role, close, complete, onPayment, connected, onDiscountChange, onLineChange }: {
  order: Visit;
  taxRate: number;
  role: Role;
  close: () => void;
  complete: (payments: Payment[], gstReviewReason?: string | null) => SaveResult;
  connected?: boolean;
  onPayment: (action?: { type: 'payment'; amount: number; method: Method } | { type: 'reverse-payment'; index: number; reason: string }) => Promise<Payment[]>;
  onDiscountChange: (input?: Pick<Discount, 'kind' | 'value' | 'reason'>) => SaveResult;
  onLineChange: (line: Line) => SaveResult;
}) {
  const [method, setMethod] = useState<Method>(order.payments?.at(-1)?.method === 'Cash' ? 'Cash' : 'UPI');
  const [payments, setPayments] = useState<Payment[]>(order.payments ?? []);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [issued, setIssued] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [recovery, setRecovery] = useState(() => Boolean(connected && hasPendingPayment(order.id)));
  const [removeIndex, setRemoveIndex] = useState<number>();
  const [priceLine, setPriceLine] = useState<Line>();
  const [gstReviewOverride, setGstReviewOverride] = useState<{ reason?: string }>();
  const [discountEditor, setDiscountEditor] = useState(false);
  const issueLock = useRef(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  async function persist(action: () => SaveResult): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true; setSaving(true);
    try { const failure = await action(); if (failure) { setError(failure); return false; } setError(''); return true; }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save. Try again.'); return false; }
    finally { pending.current = false; setSaving(false); }
  }
  const paid = sumPayments(payments);
  const { subtotal, total: billTotal } = visitTotals(order, taxRate);
  const staleDiscount = Boolean(order.discount && order.discount.subtotal !== subtotal);
  const discountBlocked = Boolean(order.discount?.pending || staleDiscount);
  const remaining = billTotal + (order.tip ?? 0) - (order.advance?.amount ?? 0) - paid;
  const defaultGstReview = payments.some(payment => payment.method === 'UPI' && payment.amount > 0) ||
    order.advance?.method === 'UPI' && order.advance.amount > 0 || remaining > 0 && method === 'UPI';
  const gstReviewReason = gstReviewOverride ? gstReviewOverride.reason : defaultGstReview ? '' : undefined;
  const enteredAmount = amount.trim() ? parseMoney(amount) : 0;
  const overpayment = enteredAmount > remaining;
  const cashChange = method === 'Cash' && overpayment;
  const parcel = order.kind === 'Parcel';
  const invalidOrder = !order.items.length || (!parcel && !order.table);
  const canIssue = !recovery && remaining === 0 && !discountBlocked && !invalidOrder && !issued && order.status !== 'Billed' && order.status !== 'Cancelled';
  const guests = order.covers + (order.extraCovers ?? 0);
  const description = [order.guest || 'Guest', parcel ? 'Parcel' : `${guests} ${guests === 1 ? 'guest' : 'guests'}`].join(' · ');

  async function changePayment(action?: Parameters<typeof onPayment>[0]) {
    const success = await persist(async () => { setPayments(await onPayment(action)); });
    setRecovery(Boolean(connected && hasPendingPayment(order.id)));
    return success;
  }

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (discountBlocked) return;
    const paise = amount.trim() ? cashChange ? remaining : enteredAmount : remaining;
    if (!(paise > 0 && paise <= remaining)) { setError('Enter a payment amount up to the remaining balance.'); return; }
    if (await changePayment({ type: 'payment', amount: paise, method })) setAmount('');
  }

  async function issue() {
    if (!canIssue || issueLock.current) return;
    issueLock.current = true;
    const success = await persist(() => complete(payments, gstReviewOverride ? gstReviewReason ?? null : gstReviewReason));
    if (!success) {
      issueLock.current = false;
      return;
    }
    setIssued(true);
  }

  return <Dialog title="Checkout" description={description} close={close} large>
    <div className="ow-checkout" inert={saving} aria-busy={saving}>
      <section className="ow-checkout-summary" aria-label="Bill review">
      <details className="ow-checkout-review" open>
        <summary>Review dishes <span>{order.items.reduce((count, line) => count + line.quantity, 0)} items</span></summary>
        <ul>{order.items.map(line => <li key={line.id}><span>{line.quantity} × {line.name}<small className="checkout-unit">{rupees(line.price, true)} each</small></span><div className="checkout-line-actions"><b>{rupees(line.quantity * line.price, true)}</b><button className="text-button" aria-label={'Edit price for ' + line.name} onClick={() => setPriceLine(line)}><Pencil size={14} aria-hidden="true" /> Edit price</button></div></li>)}</ul>
      </details>
      <div className="checkout-discount">
        {role === 'Owner' && <button className="text-button" onClick={() => setDiscountEditor(true)}><SlidersHorizontal size={16} aria-hidden="true" /> {discountBlocked ? 'Review price adjustment' : 'Price adjustment'}</button>}
        {order.discount && <p className="hint">{discountBlocked ? 'The Owner needs to review this discount before payment.' : 'Discount applied' + (order.discount.approver ? ' · Applied by ' + order.discount.approver : '')}</p>}
        {role === 'Owner' && order.discount && <button type="button" className="text-button" disabled={recovery || saving} onClick={async () => {
          if (await persist(() => onDiscountChange())) setAmount('');
        }}>Remove adjustment</button>}
      </div>
      <Totals order={order} taxRate={taxRate} paid={paid} />
      </section>
      <section className="ow-checkout-payment" aria-label="Payment">
      {payments.length > 0 && <section aria-label="Recorded payments">
        <h3>Recorded payments</h3>
        {payments.map((payment, index) => <div className="payment-row" key={index}>
          <Check size={16} aria-hidden="true" /><span>{payment.method}</span><b>{rupees(payment.amount, true)}</b>
          {role === 'Owner' && !recovery && <button className="icon-button" aria-label={`Reverse ${payment.method} payment of ${rupees(payment.amount, true)}`}
            onClick={() => { setReverseReason(''); setRemoveIndex(index); }}><Trash2 size={15} /></button>}
        </div>)}
      </section>}
      {remaining === 0 && !invalidOrder && <p className="ow-paid" role="status"><Check size={16} /> Balance settled</p>}
      {recovery && <div className="ow-confirm"><p>Check the previous payment before recording another.</p><button type="button" className="btn primary" disabled={saving} onClick={() => void changePayment()}>Check or retry payment</button></div>}
      {remaining > 0 && !invalidOrder && !recovery && <form onSubmit={record} className="ow-payment-form">
        <h3>Record payment</h3>
        <div className="pay-methods" role="group" aria-label="Payment method">
          {methods.map(name => {
            const Icon = methodIcons[name];
            return <button key={name} type="button" aria-pressed={method === name}
              className={method === name ? 'selected' : ''} onClick={() => {
                if (method !== name) setGstReviewOverride(undefined);
                setMethod(name);
              }}><Icon size={19} />{name}</button>;
          })}
        </div>
        <Field label="Payment amount (₹)"><input inputMode="decimal" placeholder={(remaining / 100).toFixed(2)} value={amount} onChange={event => { setAmount(event.target.value); setError(''); }} /></Field>
        <div className="ow-payment-actions">
          <button type="button" className="btn secondary" onClick={() => setAmount((remaining / 100).toFixed(2))}>Use remaining balance</button>
          <button className="btn primary" disabled={discountBlocked || overpayment && !cashChange}>{cashChange ? 'Record balance after change' : amount.trim() ? 'Record payment' : 'Record full balance'}</button>
        </div>
        {overpayment && <p className="hint" role="status">{cashChange
          ? 'Give ' + rupees(enteredAmount - remaining, true) + ' back in change. Only the balance due will be recorded.'
          : 'The amount exceeds the balance by ' + rupees(enteredAmount - remaining, true) + '. Correct the amount before recording it.'}</p>}
      </form>}
      <GstReviewField reason={gstReviewReason} onChange={reason => setGstReviewOverride({ reason })} />
      {order.kind === 'Dine-in' && order.table && !order.guestLeftAt && <p className="hint">Issuing the paid bill automatically frees the dining table.</p>}
      {remaining < 0 && <p className="error" role="alert">Recorded amount exceeds the bill by {rupees(-remaining, true)}. Correct the payments or advance before issuing.</p>}
      {invalidOrder && <p className="error" role="alert">Add dishes and select a dining table for dine-in before issuing the bill.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      </section>
      <div className="dialog-actions ow-checkout-actions">
        <button className="btn secondary" onClick={close}>Back to order</button>
        <button className="btn primary" disabled={!canIssue} onClick={issue}>{issued ? 'Bill issued' : 'Issue bill'} <ArrowRight size={16} /></button>
      </div>
    </div>
    {priceLine && <DishEditor line={priceLine} priceOnly close={() => setPriceLine(undefined)} save={async line => {
      const problem = await onLineChange(line);
      if (problem) return problem;
      setPriceLine(undefined); setAmount(''); setError('');
    }} />}
    {discountEditor && role === 'Owner' && <DiscountEditor discount={order.discount}
      close={() => setDiscountEditor(false)} save={async input => {
        const problem = await onDiscountChange(input);
        if (problem) return problem;
        setDiscountEditor(false); setAmount(''); setError('');
      }} />}
    {removeIndex !== undefined && <Dialog title="Reverse recorded payment?" close={() => setRemoveIndex(undefined)}>
      <p className="ow-confirm">Return the money if it was collected. The original payment stays in Payments and the amount becomes due again.</p>
      <Field label="Reason for reversal"><input value={reverseReason} maxLength={240} onChange={event => setReverseReason(event.target.value)} /></Field>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="btn secondary" onClick={() => setRemoveIndex(undefined)}>Keep payment</button>
        <button className="btn danger" disabled={saving || recovery || !reverseReason.trim()} onClick={async () => {
          if (await changePayment({ type: 'reverse-payment', index: removeIndex, reason: reverseReason.trim() }) || hasPendingPayment(order.id)) setRemoveIndex(undefined);
        }}>Reverse payment</button>
      </div>
    </Dialog>}
  </Dialog>;
}

