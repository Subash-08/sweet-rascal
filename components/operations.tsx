'use client';

import { useEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, CircleUserRound, Grid2X2, Package, Plus, ShieldCheck, Smartphone, Users } from 'lucide-react';
import { type Bill, type Business, type Database, type Dish, type Guest, type Role, type Staff, type Table, type Visit, catalogDishTypes, companionGoogleMode, contactFullName, isSampleGuest, methods, occupiesTable, parseMoney, payable, rolePages, roles, rupees, shortDate, sumPayments, timeZone } from '../lib/demo';
import { Badge, DataTable, Dialog, Empty, Field, Form, Title, clickItem, fieldValue } from './ui';
import { BillList, Status, guestLabel, tableName } from './overview';
import { TicketCard } from './ticket-card';
import { CustomerContactHistory } from './customer-contact-history';
import { ContactNote } from './contact-note';
import { displayPhone, parseContactPhone } from '../lib/phone';
import { roomBookingGstin } from '../modules/room-booking/invoice-business';

export type Update = (value: SetStateAction<Database>) => void | Promise<void>;
const recordId = (prefix: string) => prefix + '-' + crypto.randomUUID();

const reservesTable = (order: Visit) => order.kind !== 'Parcel' && order.kind !== 'Room booking' && !order.guestLeftAt && order.status === 'Upcoming';

export function Dining({ data, allOrders, role, canAddTable = true, update, open, start, startParcel, notify, depart }: { data: Database; allOrders: Visit[]; role: Role; canAddTable?: boolean; update: Update; open: (order: Visit) => void; start: (table: string) => void; startParcel?: () => void; notify: (message: string) => void; depart: (order: Visit) => void }) {
  const [area, setArea] = useState('All areas');
  const [filter, setFilter] = useState('All status');
  const [editing, setEditing] = useState<Table | 'new'>();
  const diningAreas = [...new Set(data.tables.map(table => table.area))];
  const areas = ['All areas', ...diningAreas];
  const tableStates = data.tables.map(table => {
    const occupied = allOrders.find(order => order.kind !== 'Room booking' && (order.roomTables?.includes(table.id) || order.table === table.id && occupiesTable(order)));
    const booked = allOrders.find(order => order.table === table.id && reservesTable(order));
    return { table, order: occupied ?? booked, status: occupied ? 'Occupied' : booked ? 'Reserved' : 'Available' };
  });
  const showAreas = diningAreas.length > 1;
  const activeArea = showAreas && diningAreas.includes(area) ? area : 'All areas';
  const visible = tableStates.filter(({ table, status }) => (activeArea === 'All areas' || table.area === activeArea) && (filter === 'All status' || status === filter));
  const edit = editing === 'new' ? undefined : editing;
  return <><Title title="Dining tables" subtitle="Select an available table to take a dine-in order." action={<>
    {startParcel && <button className="btn secondary" onClick={startParcel}><Package size={17} /> Parcel</button>}
    {canAddTable && <button className="btn secondary" onClick={() => setEditing('new')}><Plus size={17} /> Add table</button>}
  </>} />
    <div className="dining-tools">{showAreas && <div className="chips" aria-label="Dining areas">{areas.map(name => <button key={name} aria-pressed={activeArea === name} className={activeArea === name ? 'active' : ''} onClick={() => setArea(name)}>{name}</button>)}</div>}<select aria-label="Table status" value={filter} onChange={e => setFilter(e.target.value)}>{['All status', 'Available', 'Occupied', 'Reserved'].map(status => <option key={status}>{status}</option>)}</select></div>
    <div className="table-cards">{visible.map(({ table, order, status }) => {
      const visibleOrder = order && data.orders.some(item => item.id === order.id) ? order : undefined;
      const openTable = !order ? () => start(table.id) : order.kind === 'Room guest food' || order.status === 'Billed' || visibleOrder ? () => open(order) : undefined;
      return <section key={table.id} className="panel table-card" data-status={status} data-openable={openTable ? '' : undefined}
        onClick={openTable && (event => clickItem(event, openTable))}><div className="section-head"><span className="row-icon"><Grid2X2 size={20} /></span><Status status={status} /></div><h2>{table.name}</h2><p>{table.area} · {table.seats} seats</p>
        <div className="section-head">
          {order?.kind === 'Room guest food' ? <button className="text-button" onClick={() => open(order)}>Room food order <ArrowRight size={15} /></button> : order?.status === 'Billed' ? <div className="table-departure"><small>Bill issued · table occupied</small><button className="text-button" onClick={() => depart(order)}>Confirm departure <ArrowRight size={15} /></button><button className="text-button" onClick={() => open(order)}>View bill</button></div> : <button disabled={Boolean(order && !visibleOrder)} className="text-button" onClick={() => visibleOrder ? open(visibleOrder) : start(table.id)}>
            {visibleOrder?.status === 'Draft' ? 'Resume draft' : visibleOrder ? 'View order' : order ? 'Assigned to staff' : 'Start at table'} <ArrowRight size={15} />
          </button>}
          {role === 'Owner' && <button className="btn secondary compact" onClick={() => setEditing(table)}>Edit</button>}
        </div>
      </section>;
    })}</div>
    {!visible.length && <div className="panel"><Empty title={data.tables.length ? 'No tables match' : 'No dining tables yet'} detail={data.tables.length ? 'Try a different area or status.' : 'Add a table to start taking dine-in orders.'} /></div>}
    {editing && <Dialog title={edit ? 'Edit dining table' : 'Add dining table'} close={() => setEditing(undefined)}><Form close={() => setEditing(undefined)} onSave={async form => {
      const name = fieldValue(form, 'name'), areaName = fieldValue(form, 'area'), seats = Number(fieldValue(form, 'seats'));
      if (!name || !areaName || !Number.isInteger(seats) || seats < 1 || seats > 99) return 'Enter a table name, dining area and seat count from 1 to 99.';
      if (areaName.toLowerCase() === 'all areas') return 'Choose a different dining area name.';
      if (data.tables.some(table => table.id !== edit?.id && table.name.trim().toLowerCase() === name.toLowerCase())) return 'That table name is already in use.';
      const tableArea = diningAreas.find(name => name.toLowerCase() === areaName.toLowerCase()) ?? areaName;
      const table = { id: edit?.id ?? recordId('table'), name, area: tableArea, seats };
      try { await update(state => ({ ...state, tables: edit ? state.tables.map(item => item.id === edit.id ? table : item) : [...state.tables, table] })); } catch (error) { return error instanceof Error ? error.message : 'Could not save table.'; }
      if (!edit) {
        setFilter('All status');
        if (activeArea !== 'All areas') setArea(tableArea);
      }
      setEditing(undefined);
      notify('Table saved.');
    }}>
      <Field label="Table name"><input name="name" required defaultValue={edit?.name} /></Field>
      <Field label="Dining area"><input name="area" list="dining-area-options" required defaultValue={edit?.area} /></Field>
      <datalist id="dining-area-options">{diningAreas.map(name => <option key={name} value={name} />)}</datalist>
      <Field label="Seat capacity"><input name="seats" type="number" min={1} max={99} required defaultValue={edit?.seats ?? 4} /></Field>
    </Form></Dialog>}
  </>;
}

const orderTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone });

function eventTime(value: string) {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? value : orderTime.format(timestamp);
}

export function Orders({ data, open, start, bill, historyLimited = false, onLinkCustomer, remoteControls, remoteFooter, remoteLoading = false }: { data: Database; open: (order: Visit) => void; start: () => void; bill: (bill: Bill) => void; historyLimited?: boolean; onLinkCustomer?: (order: Visit) => void; remoteControls?: ReactNode; remoteFooter?: ReactNode; remoteLoading?: boolean }) {
  const [status, setStatus] = useState('All orders');
  const billingQueue = (order: Visit) => order.readyForBilling && order.status !== 'Billed' && order.status !== 'Cancelled' && payable(order, data.business.taxRate) > 0;
  const billsByOrder = new Map(data.bills.map(item => [item.order.id, item]));
  const cancelledBills = new Set(data.refunds?.filter(refund => refund.cancelled).map(refund => refund.billId));
  const canLink = (order: Visit, bill?: Bill) => onLinkCustomer && bill && !bill.voided && order.status === 'Billed' &&
    !order.guestId && !bill.order.guestId && !cancelledBills.has(bill.id);
  const linkAction = (order: Visit, bill?: Bill) => canLink(order, bill) && <button type="button" className="text-button" onClick={() => onLinkCustomer?.(order)}>Link customer</button>;
  const orders = data.orders.filter(order => order.kind !== 'Room booking');
  const rows = remoteControls ? orders : orders.filter(order => status === 'All orders' || order.status === status || (status === 'Waiting for bill' && billingQueue(order)))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.id.localeCompare(a.id));
  return <><Title title="Orders" subtitle={historyLimited ? 'Search orders and follow service and billing progress.' : 'Resume drafts and track dine-in, parcel and billing progress.'} action={<button className="btn primary" onClick={start}><Plus size={17} /> New order</button>} />
    <DataTable rows={rows} pageSize={remoteControls ? 50 : 20} disableSorting={Boolean(remoteControls)} empty={remoteLoading ? 'Loading orders…' : 'No orders match these filters.'} search={remoteControls ? undefined : order => [order.id, guestLabel(order), order.kind ?? 'Dine-in', order.source, tableName(data, order.table), billsByOrder.get(order.id)?.id].join(' ')} placeholder="Search orders…"
      openRow={order => { const linked = billsByOrder.get(order.id); return linked ? () => bill(linked) : order.status !== 'Cancelled' && order.status !== 'Billed' ? () => open(order) : undefined; }}
      mobileCard={order => {
        const linked = billsByOrder.get(order.id);
        const due = Math.max(0, payable(order, data.business.taxRate) - (order.advance?.amount ?? 0) - sumPayments(order.payments ?? []));
        const time = order.kind === 'Parcel' ? order.pickupTime || order.time : order.time;
        const count = order.items.reduce((total, item) => total + item.quantity, 0);
        return <TicketCard reference={linked ? order.id + ' · ' + linked.id : order.id} guest={guestLabel(order)}
          context={[order.kind === 'Parcel' ? 'Parcel' : tableName(data, order.table), order.date && shortDate(order.date), time, count + (count === 1 ? ' item' : ' items')].filter(Boolean).join(' · ')}
          status={<Status status={linked?.voided ? 'Voided' : order.guestLeftAt && linked ? 'Completed' : order.guestLeftAt ? 'Departed' : billingQueue(order) ? 'Waiting for bill' : order.servedAt ? order.kind === 'Parcel' ? 'Packed' : 'Food served' : order.status === 'Open' ? 'Order taken' : order.status} />}
          amount={linked ? <b>{rupees(payable(linked.order, linked.taxRate))}</b> : order.status !== 'Cancelled' && due > 0 ? <b>{rupees(due)} due</b> : undefined}
          action={linked ? 'View bill' : order.status === 'Draft' ? 'Resume' : 'View order'}
          secondaryAction={linkAction(order, linked)}
          onOpen={linked ? () => bill(linked) : order.status !== 'Cancelled' && order.status !== 'Billed' ? () => open(order) : undefined} />;
      }}
      filters={remoteControls ?? <select aria-label="Order status" value={status} onChange={e => setStatus(e.target.value)}>{['All orders', 'Draft', 'Open', 'Upcoming', 'Waiting for bill', 'Billed', 'Cancelled'].map(name => <option key={name}>{name}</option>)}</select>}
      columns={[
        { label: 'Order', render: order => {
          const linked = billsByOrder.get(order.id);
          return order.status === 'Cancelled' ? <strong>{order.id}</strong> : <button className="text-button" onClick={() => linked ? bill(linked) : open(order)}>{order.id}</button>;
        }, sort: order => order.id },
        { label: 'Guest', render: order => <strong>{guestLabel(order)}</strong>, sort: guestLabel },
        { label: 'Service', render: order => <div>
          <strong>{order.kind ?? 'Dine-in'}</strong><br />
          {order.table ? tableName(data, order.table) : order.kind === 'Parcel' ? 'Pickup' : 'Unassigned'} · {order.source}
        </div> },
        { label: 'Visit', render: order => {
          const time = order.kind === 'Parcel' ? order.pickupTime || order.time : order.time;
          return [order.date && shortDate(order.date), time].filter(Boolean).join(' · ') || '—';
        }, sort: order => order.date + (order.pickupTime || order.time) },
        { label: 'Progress', render: order => <div>
          <Status status={order.status} />
          {order.servedAt && <div>{order.kind === 'Parcel' ? 'Packed' : 'Food served'} · {eventTime(order.servedAt)}</div>}
          {order.guestLeftAt && <div>{order.kind === 'Parcel' ? 'Collected' : 'Guest left'} · {eventTime(order.guestLeftAt)}</div>}
        </div> },
        { label: 'Billing', render: order => {
          const linked = billsByOrder.get(order.id);
          if (linked) return <div><button className="text-button" onClick={() => bill(linked)}>{linked.id}{linked.voided ? ' · Voided' : ''}</button>{canLink(order, linked) && <div>{linkAction(order, linked)}</div>}</div>;
          if (order.status === 'Billed') return <Status status="Billed" />;
          if (order.status === 'Cancelled') return '—';
          const total = payable(order, data.business.taxRate);
          const paid = (order.advance?.amount ?? 0) + sumPayments(order.payments ?? []);
          const due = Math.max(0, total - paid);
          return <div>
            {billingQueue(order) && <Badge tone="blue">Waiting for bill</Badge>}
            <div>{due > 0 ? rupees(due) + ' due' : paid > 0 ? 'Payment recorded' : '—'}</div>
          </div>;
        } },
        { label: 'Items', numeric: true, render: order => order.items.reduce((sum, line) => sum + line.quantity, 0) },
      ]} />
    {remoteFooter}
  </>;
}

const contactDateFormat = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
const datedSurname = /^(SR Guest|RHS) \d{1,2} [A-Za-z]+ \d{4}$/;
type SurnamePreset = 'SR Guest' | 'RHS';

function surnameValue(form: FormData, field: string, previous?: string | null) {
  const choice = fieldValue(form, field);
  if (choice !== 'SR Guest' && choice !== 'RHS') {
    const custom = fieldValue(form, field + '-custom');
    return custom || (previous == null ? undefined : '');
  }
  return previous && datedSurname.exec(previous)?.[1] === choice ? previous : choice + ' ' + contactDateFormat.format(new Date());
}

function SurnameFields({ field, surname, newContact, defaultSurname = 'SR Guest' }: { field: string; surname?: string | null; newContact: boolean; defaultSurname?: SurnamePreset }) {
  const initial = datedSurname.exec(surname ?? '')?.[1] ?? (newContact ? defaultSurname : 'custom');
  const [choice, setChoice] = useState(initial);
  const date = contactDateFormat.format(new Date());
  return <>
    <Field label="Surname"><select name={field} defaultValue={initial} data-initial-value={initial} onChange={event => setChoice(event.target.value)}>
      <option value="SR Guest">{initial === 'SR Guest' && surname ? surname : 'SR Guest ' + date}</option>
      <option value="RHS">{initial === 'RHS' && surname ? surname : 'RHS ' + date}</option>
      <option value="custom">Custom surname</option>
    </select></Field>
    <div hidden={choice !== 'custom'}>
      <Field label="Enter surname (optional)"><input name={field + '-custom'} maxLength={120} defaultValue={initial === 'custom' ? surname ?? '' : ''} autoComplete="off" /></Field>
    </div>
  </>;
}

export function GuestEditor({ guest, guests, role, sync, save, close, preview = false, defaultSurname }: { guest?: Guest; guests: Guest[]; role: Role; sync: boolean; save: (guest: Guest) => void | Promise<string | void>; close: () => void; preview?: boolean; defaultSurname?: SurnamePreset }) {
  const [companions, setCompanions] = useState(guest?.companions ?? []);
  const [dictating, setDictating] = useState(false);
  const [closeChoice, setCloseChoice] = useState<'confirm' | 'save'>();
  const formElement = useRef<HTMLFormElement>(null);
  const saving = useRef(false);
  const customerId = useRef(guest?.id);
  const companionsChanged = JSON.stringify(companions) !== JSON.stringify(guest?.companions ?? []);
  function requestClose() {
    if (saving.current) return;
    if (dictating || companionsChanged || hasCustomerFormEdits(formElement.current)) setCloseChoice('confirm');
    else close();
  }
  useEffect(() => {
    if (closeChoice !== 'save') return;
    setCloseChoice(undefined);
    formElement.current?.requestSubmit();
  }, [closeChoice]);
  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (!saving.current && !dictating && !companionsChanged && !hasCustomerFormEdits(formElement.current)) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [companionsChanged, dictating]);
  return <><Dialog title={guest ? 'Edit customer' : 'New customer'} description={preview ? 'Saved only in this room-food preview.' : 'Save contact details for future visits.'} close={requestClose} onBackdrop={requestClose}><Form formRef={formElement} close={requestClose} label="Save customer" submitDisabled={dictating} onSave={async form => {
    if (saving.current) return;
    const name = fieldValue(form, 'name'), rawPhone = fieldValue(form, 'phone');
    if (!name) return 'Enter the customer’s name.';
    const phone = parseContactPhone(rawPhone);
    if (phone === undefined) return 'Enter a valid phone number with the country code for international numbers.';
    if (phone && phone !== guest?.phone && guests.some(item => item.id !== guest?.id && !item.archivedAt && parseContactPhone(item.phone) === phone)) return 'This mobile number already belongs to a customer. Search for that customer by number.';
    const invalidContact = companions.findIndex(item => !item.name.trim() || !parseContactPhone(item.phone));
    if (invalidContact !== -1) {
      return 'Additional contact ' + (invalidContact + 1) + ': ' +
        (!companions[invalidContact].name.trim() ? 'enter a name.' : 'enter a valid phone number with its country code.');
    }
    const syncing = companions.filter(item => companionGoogleMode(item) !== 'none');
    if (!phone && syncing.some(item => companionGoogleMode(item) === 'grouped')) return 'Enter the customer’s main mobile number to group additional numbers.';
    const syncPhones = [phone, ...syncing.map(item => parseContactPhone(item.phone))].filter(Boolean);
    if (new Set(syncPhones).size !== syncPhones.length) return 'Use each mobile number only once when syncing to Google.';
    const saved: Guest = {
      id: customerId.current ??= recordId('guest'), name,
      middleName: fieldValue(form, 'middleName') || (guest?.middleName == null ? undefined : ''),
      surname: surnameValue(form, 'surname', guest?.surname), phone, phoneOriginal: guest?.phoneOriginal && phone === guest.phone ? guest.phoneOriginal : rawPhone,
      revision: guest?.revision,
      contactNote: fieldValue(form, 'contactNote'),
      notes: role === 'Owner' ? fieldValue(form, 'notes') : guest?.notes ?? '',
      companions: companions.map((item, index) => ({ id: item.id ?? recordId('companion'), name: item.name.trim(),
        surname: companionGoogleMode(item) === 'separate' ? surnameValue(form, 'companion-surname-' + index, item.surname) : item.surname ?? undefined,
        phone: parseContactPhone(item.phone)!, phoneOriginal: item.phoneOriginal && parseContactPhone(item.phoneOriginal) === parseContactPhone(item.phone) ? item.phoneOriginal : item.phone, googleMode: companionGoogleMode(item) })),
      assigned: guest?.assigned ?? role,
      sync: syncPhones.length ? 'Sync pending' : 'No phone',
    };
    saving.current = true;
    try { return await save(saved); }
    finally { saving.current = false; }
  }}>
    <Field label="First name"><input name="name" autoComplete="off" maxLength={120} required defaultValue={guest?.name} /></Field>
    <Field label="Middle name (optional)"><input name="middleName" autoComplete="additional-name" maxLength={120} defaultValue={guest?.middleName ?? ''} /></Field>
    <SurnameFields field="surname" surname={guest?.surname} newContact={!guest} defaultSurname={defaultSurname} />
    <Field label="Phone number (optional)"><input name="phone" type="tel" autoComplete="tel" maxLength={64} placeholder="e.g. +91 98765 43210" defaultValue={guest?.phone} aria-describedby="customer-phone-format" /></Field>
    <p className="hint wide" id="customer-phone-format">For numbers outside India, include the country code with +.</p>
    <ContactNote customerId={!preview ? guest?.id : undefined} initial={guest?.contactNote} onActiveChange={setDictating} />
    <p className="hint wide"><Smartphone size={15} /> {preview ? 'Preview only. No Google contact is created.' : guest && isSampleGuest(guest.id) ? 'Add a new customer to test Google Contacts.' : sync ? 'Google sync includes the main number, any selected additional numbers, and the phone contact note.' : 'Automatic contact sync is off in Settings.'}</p>
    <div className="wide"><div className="section-head"><h3>Additional contacts</h3><button type="button" className="btn secondary compact" disabled={companions.length >= 10} onClick={() => setCompanions([...companions, { id: recordId('companion'), name: '', phone: '', googleMode: 'grouped' }])}><Plus size={14} /> Add</button></div>
      {companions.map((item, index) => {
        function change(values: Partial<typeof item>) { setCompanions(current => current.map((person, i) => i === index ? { ...person, ...values } : person)); }
        return <fieldset className="companion-row" key={item.id ?? index}>
          <legend className="sr-only">Additional contact {index + 1}</legend>
          <div className="companion">
            <input aria-label={'Contact ' + (index + 1) + ' name'} maxLength={120} placeholder={companionGoogleMode(item) === 'separate' ? 'First name' : 'Name'} value={item.name} onChange={event => change({ name: event.target.value })} />
            <input aria-label={'Contact ' + (index + 1) + ' phone'} type="tel" maxLength={64} placeholder="Phone number" value={item.phone} onChange={event => change({ phone: event.target.value })} />
            <button type="button" className="text-button" aria-label={'Remove contact ' + (index + 1)} onClick={() => setCompanions(current => current.filter((_, i) => i !== index))}>Remove</button>
          </div>
          <Field label="Save to Google"><select value={companionGoogleMode(item)} onChange={event => change({ googleMode: event.target.value as 'grouped' | 'separate' | 'none' })}>
            <option value="grouped">Under this customer</option><option value="separate">As a separate contact</option><option value="none">Keep in Sweet Rascal only</option>
          </select></Field>
          <div hidden={companionGoogleMode(item) !== 'separate'}>
            <SurnameFields field={'companion-surname-' + index} surname={item.surname}
              newContact={!guest?.companions.some(person => person.id === item.id && companionGoogleMode(person) === 'separate')} />
          </div>
        </fieldset>;
      })}
    </div>
    {role === 'Owner' && <Field label="Private owner notes" wide><textarea name="notes" rows={3} defaultValue={guest?.notes} /></Field>}
  </Form></Dialog>
  {closeChoice === 'confirm' && <Dialog title="Unsaved customer details" close={() => setCloseChoice(undefined)}>
    <p>{dictating ? 'Keep editing and stop dictation before saving. Discarding cancels the recording and removes your unsaved changes.' : 'Save your changes before closing, or discard them.'}</p>
    <div className="dialog-actions">
      <button type="button" className="btn secondary" autoFocus onClick={() => setCloseChoice(undefined)}>Keep editing</button>
      <button type="button" className="btn secondary" onClick={close}>Discard changes</button>
      <button type="button" className="btn primary" disabled={dictating} onClick={() => setCloseChoice('save')}>Save customer</button>
    </div>
  </Dialog>}
  </>;
}

function hasCustomerFormEdits(form: HTMLFormElement | null) {
  return form && Array.from(form.elements).some(field => {
    if (field instanceof HTMLSelectElement && field.name && field.dataset.initialValue !== undefined) return field.value !== field.dataset.initialValue;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !field.name) return false;
    return field instanceof HTMLInputElement && field.type === 'checkbox' ? field.checked !== field.defaultChecked : field.value !== field.defaultValue;
  });
}

export function Customers({ data, role, selected, select, edit, add, viewBill, retry, viewHistory, previousBills, archive }: { data: Database; role: Role; selected?: Guest; select: (guest?: Guest) => void; edit: (guest: Guest) => void; add: () => void; viewBill: (bill: Bill) => void; retry: (guest: Guest) => void; viewHistory?: (guest: Guest) => void; previousBills?: ReactNode; archive?: (guest: Guest) => void }) {
  const contactStatus = (guest: Guest) => isSampleGuest(guest.id) ? 'Sample' : guest.sync;
  if (selected) {
    const visits = previousBills ? [] : data.bills.filter(bill => bill.order.guestId === selected.id);
    return <><Title title={contactFullName(selected)} subtitle={selected.phone ? displayPhone(selected.phone) : 'No mobile number'} action={<><button className="btn secondary" onClick={() => select()}><ArrowLeft size={16} /> Customers</button>
      {archive && <button className="btn secondary" onClick={() => archive(selected)}>{selected.archivedAt ? 'Restore customer' : 'Archive customer'}</button>}
      {!selected.archivedAt && <button className="btn primary" onClick={() => edit(selected)}>Edit customer</button>}</>} />
      <div className="dashboard-grid"><section className="panel profile-card"><CircleUserRound size={24} /><h2>Contact details</h2><p>{selected.phone ? displayPhone(selected.phone) : 'No mobile number'}</p><Status status={selected.archivedAt ? 'Archived' : contactStatus(selected)} />
        {!selected.archivedAt && selected.syncIssue && <p className="hint">{selected.syncIssue}</p>}{!selected.archivedAt && contactStatus(selected) === 'Sync pending' && <button className="text-button" onClick={() => retry(selected)}>Retry contact sync</button>}
        <h3>Customer GSTIN</h3><p>{selected.customerGstin || 'Not provided'}</p>
        <h3>Phone contact note · Manual</h3><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{selected.contactNote || 'No manual note added. Issued visit summaries are shown below.'}</p>
        {previousBills && <CustomerContactHistory key={selected.id} customerId={selected.id} />}</section>
        <section className="panel profile-card"><Users size={24} /><h2>Additional contacts</h2>
          {selected.companions.length ? selected.companions.map((item, index) => <div key={item.id ?? index} className="additional-contact-detail">
            <p><b>{companionGoogleMode(item) === 'separate' ? contactFullName(item) : item.name}</b> · {displayPhone(item.phone)}</p>
            <small>{companionGoogleMode(item) === 'grouped' ? 'Google destination · under ' + selected.name :
              companionGoogleMode(item) === 'separate' ? 'Google destination · separate contact' : 'Saved in Sweet Rascal only'}</small>
          </div>) : <p>No additional contacts.</p>}
          {selected.companions.length > 0 && <p className="hint">To attach a number to this customer in Google, choose Under this customer when editing. Sync pending means all selected numbers have not yet been confirmed.</p>}
          <a className="text-button" href="https://contacts.google.com/" target="_blank" rel="noopener noreferrer">Check in Google Contacts</a>
        </section>
        {role === 'Owner' && <section className="panel profile-card"><h2>Private owner notes</h2><p>{selected.notes || 'No notes added.'}</p></section>}</div>
      <div className="section-head section-spacing"><h2>Previous bills</h2>{viewHistory && <button className="btn secondary" onClick={() => viewHistory(selected)}>Search customer bills <ArrowRight size={16} aria-hidden="true" /></button>}</div>
      {previousBills ?? <BillList bills={visits} view={viewBill} />}
    </>;
  }
  return <><Title title="Customers" subtitle="Find guests, contact details and previous visits." action={<button className="btn primary" onClick={add}><Plus size={17} /> Add customer</button>} />
    <DataTable rows={data.guests} search={guest => [contactFullName(guest), guest.phone, ...guest.companions.flatMap(item => [contactFullName(item), item.phone])].join(' ')} placeholder="Search name or mobile…"
      mobileCard={guest => <TicketCard reference={guest.phone ? displayPhone(guest.phone) : 'No mobile number'} guest={contactFullName(guest)}
        context={data.bills.filter(bill => bill.order.guestId === guest.id).length + ' recorded bills'} status={<Status status={contactStatus(guest)} />}
        action="View customer" actionLabel={'View customer ' + contactFullName(guest)} onOpen={() => select(guest)} />}
      columns={[
        { label: 'Customer', render: guest => <button className="text-button" onClick={() => select(guest)}>{contactFullName(guest)}<ChevronRight size={15} /></button>, sort: contactFullName },
        { label: 'Mobile', render: guest => guest.phone ? displayPhone(guest.phone) : '—' },
        { label: 'Contact sync', render: guest => <Status status={contactStatus(guest)} /> },
        { label: 'Bills', numeric: true, render: guest => data.bills.filter(bill => bill.order.guestId === guest.id).length },
      ]} />
  </>;
}

export function Menu({ data, role, update, notify }: { data: Database; role: Role; update: Update; notify: (message: string) => void }) {
  const [tab, setTab] = useState<'Items' | 'Categories' | 'Types'>('Items');
  const [category, setCategory] = useState('All categories');
  const [availability, setAvailability] = useState('All availability');
  const [editing, setEditing] = useState<Dish | 'new'>();
  const [newDishCategory, setNewDishCategory] = useState(false);
  const [categoryEdit, setCategoryEdit] = useState<{ name: string }>();
  const [typeEdit, setTypeEdit] = useState<{ name: string }>();
  const [dishKind, setDishKind] = useState('');
  const dishTypes = catalogDishTypes(data.dishes, data.dishTypes);
  const edit = editing === 'new' ? undefined : editing;
  const owner = role === 'Owner';
  function editDish(dish: Dish | 'new') {
    setDishKind(dish === 'new' ? dishTypes[0] ?? '' : dish.kind);
    setNewDishCategory(dish === 'new' && !data.categories.length);
    setEditing(dish);
  }
  async function setDishAvailability(dish: Dish) {
    try { await update(state => ({ ...state, dishes: state.dishes.map(item => item.id === dish.id ? { ...item, available: !item.available } : item) })); } catch (error) { notify(error instanceof Error ? error.message : 'Could not update availability.'); return; }
    notify(dish.name + (dish.available ? ' marked sold out.' : ' is available.'));
  }
  const canAddDish = tab === 'Items' && (owner || data.categories.length > 0);
  const categoryExists = (name: string, except?: string) => data.categories.some(item => item !== except && item.toLowerCase() === name.toLowerCase());
  const typeExists = (name: string, except?: string) => dishTypes.some(item => item !== except && item.toLocaleLowerCase('en-IN') === name.toLocaleLowerCase('en-IN'));
  return <><Title title="Food & pricing" subtitle={owner ? 'Manage dishes, prices, categories and types.' : 'Add dishes using existing menu categories and types.'}
    action={<>{owner && (tab === 'Types'
      ? <button className="btn primary" onClick={() => setTypeEdit({ name: '' })}><Plus size={17} aria-hidden="true" /> Add type</button>
      : <button className={`btn ${canAddDish ? 'secondary' : 'primary'}`} onClick={() => setCategoryEdit({ name: '' })}><Plus size={17} aria-hidden="true" /> Add category</button>)}
      {canAddDish && <button className="btn primary" onClick={() => editDish('new')}><Plus size={17} aria-hidden="true" /> Add dish</button>}</>} />
    {!owner && !data.categories.length && <p className="hint">The owner needs to create a menu category before you can add a dish.</p>}
    <div className="chips view-tabs">{(['Items', 'Categories', 'Types'] as const).map(name => <button key={name} aria-pressed={tab === name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>{name}</button>)}</div>
    {tab === 'Items' ? <DataTable rows={data.dishes.filter(dish => (category === 'All categories' || dish.category === category) && (availability === 'All availability' || (availability === 'Available') === dish.available))}
      search={dish => dish.name + ' ' + dish.description} placeholder="Search dishes…" filters={<><select aria-label="Dish category" value={category} onChange={e => setCategory(e.target.value)}>{['All categories', ...data.categories].map(name => <option key={name}>{name}</option>)}</select><select aria-label="Dish availability" value={availability} onChange={e => setAvailability(e.target.value)}><option>All availability</option><option>Available</option><option>Sold out</option></select></>}
      mobileCard={dish => <TicketCard reference={dish.category} guest={dish.name} context={dish.kind}
        status={<Status status={dish.available ? 'Available' : 'Sold out'} />}
        amount={<><b>{rupees(dish.price, true)}</b>{owner && <button className="text-button" aria-label={(dish.available ? 'Mark sold out: ' : 'Mark available: ') + dish.name} onClick={() => setDishAvailability(dish)}>{dish.available ? 'Mark sold out' : 'Make available'}</button>}</>}
        action="Edit" actionLabel={'Edit ' + dish.name} onOpen={owner ? () => editDish(dish) : undefined} />}
      columns={[
        { label: 'Dish', render: dish => owner ? <button className="text-button" onClick={() => editDish(dish)}>{dish.name}</button> : <strong>{dish.name}</strong>, sort: dish => dish.name },
        { label: 'Category', render: dish => dish.category, sort: dish => dish.category },
        { label: 'Type', render: dish => dish.kind },
        { label: 'Availability', render: dish => <Status status={dish.available ? 'Available' : 'Sold out'} /> },
        { label: 'Price', numeric: true, render: dish => rupees(dish.price, true), sort: dish => dish.price },
        ...(owner ? [{ label: 'Actions', render: (dish: Dish) => <div className="catalog-actions">
          <button className="btn secondary compact" aria-label={'Edit ' + dish.name} onClick={() => editDish(dish)}>Edit</button>
          <button className="text-button" aria-label={(dish.available ? 'Mark sold out: ' : 'Mark available: ') + dish.name} onClick={() => setDishAvailability(dish)}>{dish.available ? 'Mark sold out' : 'Make available'}</button>
        </div> }] : []),
      ]} /> : tab === 'Categories' ? <DataTable rows={data.categories.map(name => ({ id: name, name }))} search={row => row.name} placeholder="Search categories…" columns={[
        { label: 'Category', render: row => owner ? <button className="text-button" onClick={() => setCategoryEdit(row)}>{row.name}</button> : <strong>{row.name}</strong>, sort: row => row.name },
        { label: 'Dishes', numeric: true, render: row => data.dishes.filter(dish => dish.category === row.name).length },
      ]} /> : <DataTable rows={dishTypes.map(name => ({ id: name, name }))} search={row => row.name} placeholder="Search dish types…" columns={[
        { label: 'Type', render: row => owner ? <button className="text-button" onClick={() => setTypeEdit(row)}>{row.name}</button> : <strong>{row.name}</strong>, sort: row => row.name },
        { label: 'Dishes', numeric: true, render: row => data.dishes.filter(dish => dish.kind === row.name).length },
      ]} />}
    {editing && <Dialog title={edit ? 'Edit dish' : 'Add dish'} close={() => setEditing(undefined)}><Form close={() => setEditing(undefined)} onSave={async form => {
      const price = parseMoney(fieldValue(form, 'price')), name = fieldValue(form, 'name');
      if (!name || !(price > 0)) return 'Enter a dish name and a valid price.';
      if (data.dishes.some(dish => dish.id !== edit?.id && dish.name.toLowerCase() === name.toLowerCase())) return 'A dish with that name already exists.';
      const creatingCategory = owner && !edit && newDishCategory;
      const dishCategory = fieldValue(form, creatingCategory ? 'newCategory' : 'category');
      if (creatingCategory && (dishCategory.toLowerCase() === 'all categories' || categoryExists(dishCategory))) return 'Enter a unique category name.';
      const creatingType = owner && !dishKind;
      const kind = creatingType ? fieldValue(form, 'newType') : dishKind;
      if (!kind || creatingType && typeExists(kind)) return 'Enter a unique dish type name.';
      const dish: Dish = { id: edit?.id ?? recordId('dish'), name, price, category: dishCategory, description: fieldValue(form, 'description'), available: form.has('available'), kind };
      try { await update(state => ({ ...state, ...(creatingCategory ? { categories: [...state.categories, dishCategory] } : {}),
        ...(creatingType ? { dishTypes: [...catalogDishTypes(state.dishes, state.dishTypes), kind] } : {}),
        dishes: edit ? state.dishes.map(item => item.id === dish.id ? dish : item) : [...state.dishes, dish] })); } catch (error) { return error instanceof Error ? error.message : 'Could not save dish.'; } setEditing(undefined); notify('Dish saved.');
    }}><Field label="Dish name" wide><input name="name" required defaultValue={edit?.name} /></Field>
      {owner && !edit && data.categories.length > 0 && <label className="check-field wide"><input type="checkbox" checked={newDishCategory} onChange={event => setNewDishCategory(event.target.checked)} /> Create a category for this dish</label>}
      {owner && !edit && newDishCategory ? <Field label="New category name"><input name="newCategory" required maxLength={80} /></Field>
        : <Field label="Category"><select name="category" defaultValue={edit?.category}>{data.categories.map(name => <option key={name}>{name}</option>)}</select></Field>}
      <Field label="Type"><select name="kind" value={dishKind} onChange={event => setDishKind(event.target.value)}>
        {dishTypes.map(kind => <option key={kind}>{kind}</option>)}{owner && <option value="">Create a new type…</option>}
      </select></Field>
      {owner && !dishKind && <Field label="New type name"><input name="newType" required maxLength={60} placeholder="e.g. Vegan" /></Field>}
      <Field label="Price (₹)"><input name="price" inputMode="decimal" required defaultValue={edit ? edit.price / 100 : undefined} /></Field><Field label="Description" wide><textarea name="description" rows={2} defaultValue={edit?.description} /></Field><label className="check-field"><input type="checkbox" name="available" defaultChecked={edit?.available ?? true} /> Available to order</label></Form></Dialog>}
    {categoryEdit && <Dialog title={categoryEdit.name ? 'Edit category' : 'Add category'} close={() => setCategoryEdit(undefined)}><Form close={() => setCategoryEdit(undefined)} onSave={async form => {
      const name = fieldValue(form, 'name');
      if (!name || name.toLowerCase() === 'all categories' || categoryExists(name, categoryEdit.name)) return 'Enter a unique category name.';
      try { await update(state => ({ ...state, categories: categoryEdit.name ? state.categories.map(item => item === categoryEdit.name ? name : item) : [...state.categories, name], dishes: state.dishes.map(dish => dish.category === categoryEdit.name ? { ...dish, category: name } : dish) })); } catch (error) { return error instanceof Error ? error.message : 'Could not save category.'; }
      if (category === categoryEdit.name) setCategory(name);
      setCategoryEdit(undefined); notify('Category saved.');
    }}><Field label="Category name" wide><input name="name" required maxLength={80} defaultValue={categoryEdit.name} /></Field></Form></Dialog>}
    {typeEdit && <Dialog title={typeEdit.name ? 'Rename dish type' : 'Add dish type'} close={() => setTypeEdit(undefined)}><Form close={() => setTypeEdit(undefined)} onSave={async form => {
      const name = fieldValue(form, 'name');
      if (!name || typeExists(name, typeEdit.name)) return 'Enter a unique dish type name.';
      try {
        await update(state => {
          const types = catalogDishTypes(state.dishes, state.dishTypes);
          return { ...state, dishTypes: typeEdit.name ? types.map(type => type === typeEdit.name ? name : type) : [...types, name],
            dishes: typeEdit.name ? state.dishes.map(dish => dish.kind === typeEdit.name ? { ...dish, kind: name } : dish) : state.dishes };
        });
      } catch (error) { return error instanceof Error ? error.message : 'Could not save the dish type.'; }
      setTypeEdit(undefined);
      notify('Dish type saved.');
    }}><Field label="Type name" wide><input name="name" required maxLength={60} defaultValue={typeEdit.name} /></Field></Form></Dialog>}
  </>;
}

export function Payments({ data, view }: { data: Database; view: (bill: Bill) => void }) {
  const [method, setMethod] = useState('All methods');
  const [service, setService] = useState('All services');
  const linked = new Map(data.bills.map(bill => [bill.order.id, bill]));
  const payments = [
    ...data.bills.filter(bill => !bill.voided).flatMap(bill => bill.payments.map((payment, index) => ({ ...payment, id: bill.id + '-' + index, order: bill.order, bill, kind: 'Checkout' }))),
    ...data.orders.flatMap(order => {
      const bill = linked.get(order.id);
      if (order.status === 'Cancelled' || bill?.voided) return [];
      return [
        ...(order.advance ? [{ ...order.advance, id: order.id + '-advance', order, bill, kind: 'Advance' }] : []),
        ...(!bill ? (order.payments ?? []).map((payment, index) => ({ ...payment, id: order.id + '-pending-' + index, order, bill, kind: 'Checkout' })) : []),
      ];
    }),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return <><Title title="Payments" subtitle="Review recorded advances and checkout payments." /><DataTable rows={payments.filter(payment => (method === 'All methods' || method === payment.method) && (service === 'All services' || service === (payment.order.kind ?? 'Dine-in')))} search={payment => payment.order.id + ' ' + payment.bill?.id + ' ' + guestLabel(payment.order)}
    placeholder="Search bill, order or guest…" filters={<><select aria-label="Service" value={service} onChange={e => setService(e.target.value)}>{['All services', 'Dine-in', 'Room guest food', 'Room booking'].map(name => <option key={name}>{name}</option>)}</select><select aria-label="Payment method" value={method} onChange={e => setMethod(e.target.value)}>{['All methods', ...methods].map(name => <option key={name}>{name}</option>)}</select></>}
    mobileCard={payment => <TicketCard reference={payment.bill?.id ?? payment.order.id} guest={guestLabel(payment.order)}
      context={shortDate(payment.date) + ' · ' + (payment.order.kind ?? 'Dine-in') + ' · ' + payment.kind} status={<Badge>{payment.method}</Badge>}
      amount={<b>{rupees(payment.amount, true)}</b>} action="View bill" onOpen={payment.bill ? () => view(payment.bill!) : undefined} />}
    columns={[
      { label: 'Reference', render: payment => payment.bill ? <button className="text-button" onClick={() => view(payment.bill!)}>{payment.bill.id}</button> : payment.order.id },
      { label: 'Guest', render: payment => guestLabel(payment.order) },
      { label: 'Date', render: payment => shortDate(payment.date), sort: payment => payment.date },
      { label: 'Service', render: payment => payment.order.kind ?? 'Dine-in' },
      { label: 'Payment', render: payment => payment.kind },
      { label: 'Method', render: payment => <Badge>{payment.method}</Badge> },
      { label: 'Amount', numeric: true, render: payment => <b>{rupees(payment.amount, true)}</b>, sort: payment => payment.amount },
    ]} /></>;
}
export function StaffAccess({ data, update, notify }: { data: Database; update: Update; notify: (message: string) => void }) {
  const [tab, setTab] = useState('Team');
  const [editing, setEditing] = useState<Staff | 'new'>();
  const edit = editing === 'new' ? undefined : editing;
  return <><Title title="Staff & access" subtitle="Manage demo staff and review what each role can access." action={tab === 'Team' && <button className="btn primary" onClick={() => setEditing('new')}><Plus size={17} /> Add staff</button>} />
    <div className="chips view-tabs">{['Team', 'Permissions'].map(name => <button key={name} aria-pressed={tab === name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>{name}</button>)}</div>
    {tab === 'Team' ? <DataTable rows={data.staff} search={staff => staff.name + ' ' + staff.role} placeholder="Search staff…"
      mobileCard={staff => <TicketCard reference={staff.role} guest={staff.name} status={<Status status={staff.active ? 'Active' : 'Inactive'} />}
        action="Edit" actionLabel={'Edit ' + staff.name} onOpen={() => setEditing(staff)} />} columns={[
      { label: 'Name', render: staff => <button className="text-button" onClick={() => setEditing(staff)}>{staff.name}</button>, sort: staff => staff.name },
      { label: 'Role', render: staff => staff.role },
      { label: 'Status', render: staff => <Status status={staff.active ? 'Active' : 'Inactive'} /> },
    ]} /> : <div className="permission-grid">{roles.map(role => <section className="panel profile-card" key={role}><ShieldCheck size={22} /><h2>{role}</h2><p>{role === 'Owner' ? 'Full access, including sales reports, activity, private customer notes and business settings.' : 'Add dining tables, take orders, handle billing and update customer contacts.'}</p><ul>{rolePages[role].map(page => <li key={page}>{page}</li>)}</ul></section>)}</div>}
    {editing && <Dialog title={edit ? 'Edit staff member' : 'Add staff member'} close={() => setEditing(undefined)}><Form close={() => setEditing(undefined)} onSave={async form => {
      const name = fieldValue(form, 'name'), role = roles.find(value => value === fieldValue(form, 'role')), active = form.has('active');
      if (!name) return 'Enter the staff member’s name.';
      if (!role) return 'Choose Owner or Staff.';
      if (edit?.role === 'Owner' && edit.active && (!active || role !== 'Owner') && !data.staff.some(staff => staff.id !== edit.id && staff.role === 'Owner' && staff.active)) return 'Keep at least one active owner.';
      const staff = { id: edit?.id ?? recordId('staff'), name, role, active };
      update(state => ({ ...state, staff: edit ? state.staff.map(item => item.id === edit.id ? staff : item) : [...state.staff, staff] })); setEditing(undefined); notify('Staff member saved.');
    }}><Field label="Full name"><input name="name" defaultValue={edit?.name} required /></Field><Field label="Role"><select name="role" defaultValue={edit?.role ?? 'Staff'}>{roles.map(role => <option key={role}>{role}</option>)}</select></Field><label className="check-field"><input type="checkbox" name="active" defaultChecked={edit?.active ?? true} /> Active staff member</label></Form></Dialog>}
  </>;
}
export function Settings({ business, update, notify, persist }: { business: Business; update: Update; notify: (message: string) => void; persist?: (business: Business) => Promise<Business> }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [gstRate, setGstRate] = useState(String(business.taxRate * 2));
  const gstComponent = Number(gstRate) / 2;
  return <form className="panel settings-panel" onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const form = new FormData(event.currentTarget), taxRate = gstComponent;
      const name = fieldValue(form, 'name'), address = fieldValue(form, 'address');
      if (!name || !address || !gstRate.trim() || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 50) { setError('Enter valid restaurant details and a total GST rate from 0 to 100%.'); return; }
      const gstin = fieldValue(form, 'gstin').toUpperCase();
      if (taxRate > 0 && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin)) { setError('Enter a valid 15-character GSTIN.'); return; }
      const next = { ...business, name, address, taxRate, phone: fieldValue(form, 'phone'), gstin, footer: fieldValue(form, 'footer'), contactSync: form.has('contactSync') };
      setSaving(true); setError('');
      try {
        const saved = persist ? await persist(next) : next;
        update(state => ({ ...state, orders: state.orders.map(order => ({ ...order, taxRate: order.taxRate ?? state.business.taxRate })), business: saved })); notify('Settings saved. New orders use the updated GST.');
      } catch (error) { setError(error instanceof Error ? error.message : 'Could not save settings.'); }
      finally { setSaving(false); }
    }}><fieldset className="settings-group"><legend>Restaurant and bill</legend><div className="form-grid">
      <Field label="Restaurant name"><input name="name" required defaultValue={business.name} /></Field><Field label="Phone"><input name="phone" type="tel" required defaultValue={business.phone} /></Field>
      <Field label="Address" wide><input name="address" required defaultValue={business.address} /></Field><Field label="Sweet Rascal GSTIN"><input name="gstin" readOnly value={business.gstin} /></Field>
      <Field label="Room booking GSTIN"><input readOnly value={roomBookingGstin} /></Field>
      <Field label="Total GST (%)"><input name="totalGst" type="number" step="0.01" min={0} max={100} required value={gstRate} onChange={event => setGstRate(event.target.value)} /></Field>
      <p className="hint wide" role="status">{gstRate && Number.isFinite(gstComponent) ? `CGST ${gstComponent}% + SGST ${gstComponent}%.` : 'Enter the combined GST percentage.'}</p>
      <p className="hint wide"><strong>Saved total GST: {business.taxRate * 2}%.</strong> Enter 5 for 5% combined GST. Existing orders and issued bills keep their recorded rate.</p>
      <Field label="Bill footer" wide><input name="footer" defaultValue={business.footer} /></Field></div></fieldset>
      <fieldset className="settings-group"><legend>Automatic contact sync</legend><label className="check-field"><input name="contactSync" type="checkbox" defaultChecked={business.contactSync} /> Sync customers to Google when saved on this browser</label>
      <p className="hint">Only the phone contact note syncs. Additional contacts sync individually if selected. Existing Google contacts are never deleted from Sweet Rascal.</p></fieldset>
      {error && <p className="error" role="alert">{error}</p>}<button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
    </form>;
}
