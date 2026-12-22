'use client';
import { useState } from 'react';
import { CustomerSearch } from '../../components/customer-search';
import { GuestEditor } from '../../components/operations';
import { type Guest, type Role } from '../../lib/demo';
import { workspaceRequest } from '../../lib/workspace-client';
import { contactRequest } from '../../components/google-contacts-settings';
import { parseContactPhone } from '../../lib/phone';
import type { Booking, BookingPreviewData, Contact } from './booking-types';
import { amountInput, bookingTotals, DEFAULT_CHECK_OUT_TIME, money, parseBookingGuestCount, roomAvailable, validStay } from './booking-calculations';
import { BookingDrawer, Field } from './booking-drawer';
import styles from './room-booking.module.css';

export default function BookingForm({data, initial, roomId, from, to, close, save, connected=false, role="Owner", sync=false, canManage=true}: {data: BookingPreviewData; initial?: Booking; roomId?: string; from:string; to:string; close:()=>void; save:(booking:Booking,contact?:Contact)=>void; connected?:boolean; role?:Role; sync?:boolean; canManage?:boolean}) {
 const [selected,setSelected]=useState(initial?.roomId ?? roomId ?? '');
 const [guest,setGuest]=useState<Contact|undefined>(initial?.guest);
 const [editor,setEditor]=useState<{ guest?:Guest }>();
 const [name,setName]=useState(initial?.guest.name??''); const [phone,setPhone]=useState(initial?.guest.phone??'');
 const [guestCount,setGuestCount]=useState(initial?.guestCount?.toString()??'');
 const [guestAddress,setGuestAddress]=useState(initial?.guestAddress??'');
 const [checkIn,setCheckIn]=useState(initial?.checkIn??from+'T12:00'); const [checkOut,setCheckOut]=useState(initial?.checkOut??to+'T'+DEFAULT_CHECK_OUT_TIME);
 const [rate,setRate]=useState(String((initial?.rate??data.rooms.find(r=>r.id===roomId)?.rate??0)/100));
 const [advance,setAdvance]=useState(''); const [method,setMethod]=useState<'Cash'|'UPI'>('UPI'); const [notes,setNotes]=useState(initial?.notes??'');
 const [error,setError]=useState('');
 const room=data.rooms.find(r=>r.id===selected);
 const candidate: Booking={revision:initial?.revision,id:initial?.id??'',guest:guest??{id:'',name,phone},guestCount:parseBookingGuestCount(guestCount),guestAddress:guestAddress.trim()||undefined,roomId:selected,roomName:room?.name??'',rate:amountInput(rate),checkIn,checkOut,actualIn:initial?.actualIn,actualOut:initial?.actualOut,status:initial?.status??'Confirmed',discount:initial?.discount??0,extraCharge:initial?.extraCharge??0,extraItems:initial?.extraItems,extraReviewed:initial?.checkOut===checkOut&&Boolean(initial?.extraReviewed),payments:initial?.payments??[],notes,events:initial?.events??[]};
 const totals=bookingTotals(candidate); const valid=validStay(checkIn,checkOut); const available=room&&roomAvailable(room,data.bookings,checkIn,checkOut,initial?.id);
 const contacts: Guest[] = data.contacts.map(contact=>({id:contact.id,name:contact.name,phone:contact.phone,notes:'',companions:[],sync:'No phone',assigned:role}));
 function selectCustomer(customer?:Guest) {
   setGuest(customer ? {id:customer.id,name:customer.name,phone:customer.phone}:undefined);
   setName(customer?customer.name:'');
   setPhone(customer?.phone??'');
 }
 async function editCustomer() {
   try {
     if (!guest?.id) { setEditor({}); return; }
     const customer = connected ? (await workspaceRequest('customers/'+encodeURIComponent(guest.id))).customer : contacts.find(item=>item.id===guest.id);
     setEditor({guest:customer});
   } catch(e) { setError(e instanceof Error?e.message:'Could not open customer.'); }
 }
 async function saveCustomer(customer:Guest) {
   try {
     if(connected) {
       customer=(await workspaceRequest('customers',{method:'POST',body:JSON.stringify(customer)})).customer;
       if(sync && customer.sync==='Sync pending') void contactRequest('sync',{id:customer.id}).catch(()=>{});
     }
     selectCustomer(customer);
     setEditor(undefined);
   } catch(e) { return e instanceof Error?e.message:'Could not save customer.'; }
 }
 return <><BookingDrawer title={initial?'Edit booking':'New booking'} subtitle="One room per booking" wide close={close}>
 <form onSubmit={e=>{e.preventDefault();const amount=advance?amountInput(advance):0; if(Number.isNaN(candidate.guestCount)){setError('Enter a whole guest count from 1 to 99, or leave it blank.');return;} if(!valid||!available||!Number.isSafeInteger(candidate.rate)||candidate.rate<=0){setError('Select an available room, valid dates and daily rate.');return;} if(!guest&&(!name.trim()||parseContactPhone(phone)===undefined)){setError('Select a customer or enter a valid name and phone number.');return;} if(!Number.isSafeInteger(amount)||amount<0||amount>Math.max(0,totals.balance)){setError('Advance must be within the unpaid balance.');return;} const contact=guest??{id:'',name:name.trim(),phone:parseContactPhone(phone)!}; const at=new Date().toISOString();save({...candidate,id:initial?.id??(connected?'RB-':'RB-DEMO-')+crypto.randomUUID(),guest:contact,payments:[...candidate.payments,...(amount?[{id:crypto.randomUUID(),at,method,amount,kind:'advance' as const}]:[])],events:[...candidate.events,{id:crypto.randomUUID(),at,text:initial?'Booking updated':'Booking confirmed'}]},undefined);}}>
 <div className={styles.drawerContent}><div className={styles.formLayout}><div className={styles.formSections}><section className={styles.panel}><h3>Guest details</h3>
 <CustomerSearch guests={contacts} connected={connected} selected={guest} onSelect={selectCustomer}/>
 <div className={styles.actions}><button type="button" className={styles.secondary} onClick={()=>setEditor({})}>Add customer</button>{guest?.id&&<button type="button" className={styles.secondary} onClick={()=>void editCustomer()}>Edit customer</button>}</div>
 <div className={styles.twoColumns}><Field label="Guest name"><input value={name} onChange={e=>{setName(e.target.value);setGuest(undefined)}} required maxLength={120}/></Field><Field label="Phone number (optional)"><input type="tel" value={phone} onChange={e=>{setPhone(e.target.value);setGuest(undefined)}} maxLength={64}/></Field></div><Field label="Number of Guests (optional)"><input inputMode="numeric" value={guestCount} onChange={event=>setGuestCount(event.target.value)} placeholder="Leave blank if unknown"/></Field><Field label="Customer Address (optional)"><textarea rows={3} maxLength={500} value={guestAddress} onChange={event=>setGuestAddress(event.target.value)} placeholder="Street, city, state, postal code"/></Field></section>
 <section className={styles.panel}><h3>Stay details</h3><div className={styles.twoColumns}><Field label="Check-in"><input type="datetime-local" required value={checkIn} onChange={e=>setCheckIn(e.target.value)}/></Field><Field label="Check-out"><input type="datetime-local" required value={checkOut} onChange={e=>setCheckOut(e.target.value)}/></Field></div><Field label="Room"><select required value={selected} onChange={e=>{setSelected(e.target.value);setRate(String((data.rooms.find(r=>r.id===e.target.value)?.rate??0)/100))}}><option value="">Choose room</option>{data.rooms.map(r=><option key={r.id} value={r.id} disabled={r.id!==selected&&!roomAvailable(r,data.bookings,checkIn,checkOut,initial?.id)}>{r.name} · {money(r.rate)} / day{!roomAvailable(r,data.bookings,checkIn,checkOut,initial?.id)?' · Unavailable':''}</option>)}</select></Field><Field label="Daily room price (₹), including GST"><input required inputMode="decimal" value={rate} readOnly={!canManage} onChange={e=>setRate(e.target.value)}/></Field>{selected&&!available&&<p className={styles.warning}>Room unavailable for the selected dates.</p>}</section>
 <section className={styles.panel}><h3>Advance and notes</h3><div className={styles.twoColumns}><Field label="Advance received (₹)"><input inputMode="decimal" value={advance} placeholder="0" onChange={e=>setAdvance(e.target.value)}/></Field><Field label="Payment method"><select value={method} onChange={e=>setMethod(e.target.value as 'Cash'|'UPI')}><option>UPI</option><option>Cash</option></select></Field></div><Field label="Booking notes"><textarea rows={3} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></Field></section></div>
 <aside className={styles.formSummary}><h3>Stay estimate</h3><dl className={styles.totals}><div><dt>Nights</dt><dd>{totals.count}</dd></div><div><dt>Sales before GST</dt><dd>{money(totals.base)}</dd></div><div><dt>CGST 2.5%</dt><dd>{money(totals.cgst)}</dd></div><div><dt>SGST 2.5%</dt><dd>{money(totals.sgst)}</dd></div><div className={styles.total}><dt>Grand total</dt><dd>{money(totals.total)}</dd></div><div><dt>Advance received</dt><dd>{money(totals.advance+(amountInput(advance)||0))}</dd></div><div className={styles.balance}><dt>Balance</dt><dd>{money(totals.balance-(amountInput(advance)||0))}</dd></div></dl>{totals.needsReview&&<p className={styles.warning}>Late checkout after noon requires a price review.</p>}</aside></div>{error&&<p role="alert" className={styles.error}>{error}</p>}</div><div className={styles.drawerFooter}><button type="button" className={styles.secondary} onClick={close}>Cancel</button><button className={styles.primary}>{initial?'Save booking':'Confirm booking'}</button></div></form></BookingDrawer>{editor&&<GuestEditor defaultSurname="RHS" guest={editor.guest} guests={contacts} role={role} sync={sync} preview={!connected} save={saveCustomer} close={()=>setEditor(undefined)}/>}</>;
}
