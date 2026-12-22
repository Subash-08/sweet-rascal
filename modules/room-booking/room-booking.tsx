'use client';
import { useEffect, useRef, useState } from 'react';
import { workspaceRequest } from '../../lib/workspace-client';
import type { Business, Role } from '../../lib/demo';
import { BedDouble, CalendarDays, Plus, Search } from 'lucide-react';
import type { Booking, BookingPreviewData, Payment, Room } from './booking-types';
import { addDays, bookingTotals, dateTimeLabel, DEFAULT_CHECK_OUT_TIME, isPastUnbilledStay, localNow, money, roomAvailable } from './booking-calculations';
import BookingCalendar from './booking-calendar';
import { BookingDrawer, BookingSaveContext, Field, handleTabKeys } from './booking-drawer';
import { BookingDetail, BookingCheckout } from './booking-detail';
import BookingForm from './booking-form';
import BookingPayment from './booking-payment';
import BookingInvoice from './booking-invoice';
import RoomSettings from './room-settings';
import RoomPrice from './room-price';
import RoomPhoto from './room-photo';
import styles from './room-booking.module.css';

type View = 'Calendar'|'Rooms'|'Bookings'|'Room setup';
type Panel = 'detail'|'form'|'checkout'|'payment'|'price'|'invoice'|'room'|'cancel'|'reverse';
type BookingCommand = { requestId:string; booking?:Booking; room?:Room; issue?:boolean; marked?:boolean; expectedRevision?:number; pastStay?:true };
type BookingResult = { booking?:Booking; room?:Room };
export default function RoomBooking({initial,today,connected=false}:{initial:BookingPreviewData;today:string;connected?:boolean}) {
  const [data,setData]=useState(initial);
  const [business,setBusiness]=useState<Business>();
  const [role,setRole]=useState<Role>("Owner");
  const [canManage,setCanManage]=useState(!connected);
  const [loading,setLoading]=useState(connected);
  const [refreshing,setRefreshing]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [listedIds,setListedIds]=useState<string[]>([]);
  const [listTotal,setListTotal]=useState(0);
  const [counts,setCounts]=useState({checkedIn:0,issued:0});
  const loaded=useRef(false);
  const readVersion=useRef(0);
  const [loadError,setLoadError]=useState("");
  const [busy,setBusy]=useState(false);
  const [saveError,setSaveError]=useState("");
  const [retry,setRetry]=useState<(() => void)>();
  const saveLock=useRef(false);
  const actorId=useRef("");
  const pendingKey=()=> "sweet-rascal:room-booking-pending:"+actorId.current;
  const [view,setView]=useState<View>('Calendar');
  const [start,setStart]=useState(today);
  const [end,setEnd]=useState(addDays(today,1));
  const [status,setStatus]=useState('All');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [panel,setPanel]=useState<Panel>();
  const [parent,setParent]=useState<Panel>('detail');
  const [selectedId,setSelectedId]=useState('');
  const [roomId,setRoomId]=useState('');
  const [formDates,setFormDates]=useState({from:today,to:addDays(today,1)});
  const [notice,setNotice]=useState('');
  const [reason,setReason]=useState('');
  const [returnMethod,setReturnMethod]=useState<'Cash'|'UPI'>('Cash');
  const [returned,setReturned]=useState(false);
  const [reversal,setReversal]=useState<Payment>();
  const [correction,setCorrection]=useState<Booking>();
  const selected=correction??data.bookings.find(b=>b.id===selectedId);
  const pastStay = role === 'Owner' && isPastUnbilledStay(selected);
  const t=selected?bookingTotals(selected):undefined;
  const close=()=>{if(saveLock.current||retry)return;setPanel(undefined);setCorrection(undefined);setSaveError('')};
  function open(b:Booking, next:Panel='detail'){if(retry||busy)return;setCorrection(undefined);setSelectedId(b.id);setPanel(next)}
  function create(room?:Room,day=start){if(retry||busy)return;setSelectedId('');setRoomId(room?.id??'');setFormDates({from:day,to:day===start&&end>start?end:addDays(day,1)});setPanel('form')}
  async function load(signal?:AbortSignal) {
    const version=++readVersion.current;
    if(!loaded.current)setLoading(true);
    setRefreshing(true); setLoadError('');
    try {
      const url=new URLSearchParams(window.location.search);
      const calendarEnd=addDays(start,9)>end?addDays(start,9):end;
      const filters=new URLSearchParams({workspace:'1',from:start,to:calendarEnd,page:String(page),status,q:query.trim()});
      const target=selectedId||(!loaded.current?url.get('booking'):'');
      if(target)filters.set('booking',target);
      const result=await workspaceRequest('room-booking?'+filters,{signal});
      if(signal?.aborted||version!==readVersion.current)return;
      setData({rooms:result.rooms,bookings:result.bookings,contacts:result.contacts??[]});
      setListedIds(result.listIds??result.bookings.map((booking:Booking)=>booking.id));
      setListTotal(result.total??result.bookings.length);
      setCounts({checkedIn:result.checkedIn??0,issued:result.issued??0});
      setBusiness(result.business);
      actorId.current=result.actorId??"";
      setRole(result.role??(result.canManage?'Owner':'Staff'));
      setCanManage(Boolean(result.canManage));
      if(!loaded.current) {
        try {
          const raw=actorId.current?sessionStorage.getItem(pendingKey()):null;
          if(raw) {
            const request=JSON.parse(raw) as BookingCommand;
            setSaveError("A previous submission may have been interrupted. Retry to check the saved result.");
            setRetry(()=>()=>void submitCommand(request,result=>{if(result.booking){setSelectedId(result.booking.id);setPanel(result.booking.invoice?"invoice":"detail")}setNotice("Previous submission recovered.")}));
          }
        } catch { /* Storage can be unavailable in private browsing. */ }
        const requested=result.bookings.find((booking:Booking)=>booking.id===url.get('booking')||booking.invoice?.id===url.get('booking'));
        if(requested){setSelectedId(requested.id);setPanel(url.get('invoice')==='1'&&requested.invoice?'invoice':'detail')}
        else if(url.has('booking'))setNotice('The requested booking is unavailable.');
      }
      loaded.current=true;
      const maxPage=Math.max(1,Math.ceil((result.total??result.bookings.length)/10));
      if(page>maxPage)setPage(maxPage);
    } catch(error) {
      if(!signal?.aborted&&version===readVersion.current)setLoadError(error instanceof Error?error.message:'Could not load bookings.');
    } finally {
      if(!signal?.aborted&&version===readVersion.current){setLoading(false);setRefreshing(false)}
    }
  }
  useEffect(()=>{
    if(!connected)return;
    const controller=new AbortController();
    let inFlight = false;
    const timer = setTimeout(async () => {
      inFlight = true;
      try { await load(controller.signal); }
      finally { inFlight = false; }
    }, loaded.current ? 150 : 0);
    return () => {
      clearTimeout(timer);
      readVersion.current += 1;
      if (inFlight) controller.abort('Room booking request superseded');
    };
  },[connected,start,end,status,query,page,refresh]);
  function applyBooking(booking:Booking) {
    setData(current=>({...current,bookings:current.bookings.some(item=>item.id===booking.id)?current.bookings.map(item=>item.id===booking.id?booking:item):[booking,...current.bookings]}));
  }
  function applyRoom(room:Room) {
    setData(current=>({...current,rooms:current.rooms.some(item=>item.id===room.id)?current.rooms.map(item=>item.id===room.id?room:item):[...current.rooms,room]}));
  }
  async function submitCommand(request:BookingCommand,done:(result:BookingResult)=>void) {
    if(saveLock.current)return;
    saveLock.current=true;setBusy(true);setSaveError('');
    if(connected&&actorId.current) {
      try {sessionStorage.setItem(pendingKey(),JSON.stringify(request))} catch { /* Retry is still available in memory. */ }
    }
    try {
      const result:BookingResult=connected?await workspaceRequest('room-booking',{method:'POST',body:JSON.stringify(request)}):request;
      if(result.booking)applyBooking(result.booking);
      if(result.room)applyRoom(result.room);
      if(connected&&actorId.current)try{sessionStorage.removeItem(pendingKey())}catch{}
      setRetry(undefined);done(result);if(connected)setRefresh(value=>value+1);
    } catch(error) {
      const status=(error as {status?:number})?.status;
      setSaveError(error instanceof Error?error.message:'Could not save. Try again.');
      if(status===undefined||status>=500||status===401)setRetry(()=>()=>void submitCommand(request,done));
      else {
        setRetry(undefined);
        if(connected&&actorId.current)try{sessionStorage.removeItem(pendingKey())}catch{}
      }
    } finally {saveLock.current=false;setBusy(false)}
  }
  function persist(payload:Omit<BookingCommand,'requestId'>,done:(result:BookingResult)=>void) {
    if(saveLock.current||retry)return;
    void submitCommand({...payload,requestId:crypto.randomUUID()},done)
  }
  function update(b:Booking,event?:string,why?:string,done:()=>void=()=>{},billingPastStay=false) {
    const next=event?{...b,events:[...b.events,{id:crypto.randomUUID(),at:new Date().toISOString(),text:event,reason:why}]}:b;
    if(correction){setCorrection(next);done();return;}
    persist({booking:next,expectedRevision:b.revision,pastStay:billingPastStay?true:undefined},result=>{if(result.booking)setSelectedId(result.booking.id);done()});
  }
  function recordPayment(amount:number, method:'Cash'|'UPI', why:string, done:()=>void = ()=>{}) {
    if(!selected||!t)return;
    const billingPastStay = pastStay && panel === 'checkout';
    update({...selected,payments:[...selected.payments,{id:crypto.randomUUID(),at:new Date().toISOString(),method,
      amount:t.balance<0?-amount:amount,kind:selected.status==='Confirmed'&&!billingPastStay?'advance':'room',reason:why}]},
      t.balance<0?'Payment returned':'Payment recorded',why,done,billingPastStay);
  }
  function sub(next:Panel,back:Panel='detail'){setParent(back);setPanel(next);setReason('');setReturned(false);setSaveError('')}
  function issue(marked:boolean){
    if(!selected||!t||t.balance!==0||t.needsReview)return;
    const {invoice:previous,...record}=selected;
    const settled:Booking={...record,status:'Checked out',actualOut:pastStay||previous?record.actualOut:localNow(),events:[...record.events,{id:crypto.randomUUID(),at:new Date().toISOString(),text:pastStay?'Past stay bill issued':previous?'Room bill corrected':'Room bill issued'}]};
    if(!connected) settled.invoice={id:previous?.id??'ROOM-DEMO-'+selected.id.slice(-6),issuedAt:previous?.issuedAt??new Date().toISOString(),version:(previous?.version??0)+1,markedForReview:marked,booking:structuredClone(settled)};
    persist({booking:settled,expectedRevision:selected.revision,issue:true,marked,pastStay:pastStay?true:undefined},()=>{setCorrection(undefined);setPanel('invoice');setNotice('Room bill issued.')});
  }
  const matches=data.bookings.filter(b=>(status==='All'||b.status===status)&&(b.id+' '+b.roomName+' '+b.guest.name+' '+b.guest.phone).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.checkIn.localeCompare(a.checkIn));
  const displayed=connected?listedIds.map(id=>data.bookings.find(item=>item.id===id)).filter((item):item is Booking=>Boolean(item)):matches.slice((page-1)*10,page*10);
  const totalRecords=connected?listTotal:matches.length;
  const pages=Math.max(1,Math.ceil(totalRecords/10));const current=Math.min(page,pages);
  const available=data.rooms.filter(r=>roomAvailable(r,data.bookings,start+'T12:00',end+'T'+DEFAULT_CHECK_OUT_TIME));
  if(loading)return <div className={styles.root}><p role="status" className={styles.notice}>Loading room bookings…</p></div>;
  if(loadError&&!loaded.current)return <div className={styles.root}><p role="alert" className={styles.error}>{loadError}</p><button className={styles.secondary} onClick={()=>setRefresh(value=>value+1)}>Try again</button></div>;
  return <BookingSaveContext.Provider value={{busy,error:saveError,retry}}><div className={styles.root}><div className={styles.moduleBody}>
    <div className={styles.pageHeader}><div><h1>Room booking</h1><p>Manage reservations, stays and room bills.</p></div><button className={styles.primary} onClick={()=>create()}><Plus size={18}/> New booking</button></div>
    {!connected&&<div className={styles.previewNotice}><b>Demo workspace</b> · Sample bookings reset on reload.</div>}
    {!panel&&saveError&&<div className={styles.warning} role="alert">{saveError}{retry&&<button className={styles.secondary} disabled={busy} onClick={retry}>Retry saved submission</button>}</div>}
    {loadError&&loaded.current&&<div className={styles.warning} role="alert">{loadError}<button className={styles.secondary} onClick={()=>setRefresh(value=>value+1)}>Retry</button></div>}
    {refreshing&&<p role="status" className={styles.notice}>Updating bookings…</p>}
    {notice&&<div className={styles.feedback} role="status"><span>{notice}</span><button className={styles.textButton} onClick={()=>setNotice('')}>Dismiss</button></div>}
    <div className={styles.serviceStrip}><div><BedDouble size={22}/><span>Rooms<strong>{data.rooms.length}</strong></span></div><div><CalendarDays size={22}/><span>Available for dates<strong>{available.length}</strong></span></div><button onClick={()=>{setView('Bookings');setStatus('Checked in');setPage(1)}}><span>Checked in<strong>{connected?counts.checkedIn:data.bookings.filter(b=>b.status==='Checked in').length}</strong></span></button><button onClick={()=>{setView('Bookings');setStatus('Checked out');setPage(1)}}><span>Issued invoices<strong>{connected?counts.issued:data.bookings.filter(b=>b.invoice).length}</strong></span></button></div>
    <div className={styles.toolbar}><div className={styles.dateRange}><Field label="Check-in date"><input type="date" value={start} onChange={e=>{if(!e.target.value)return;setStart(e.target.value);if(end<=e.target.value)setEnd(addDays(e.target.value,1))}}/></Field><Field label="Check-out date"><input type="date" min={addDays(start,1)} value={end} onChange={e=>{if(e.target.value>start)setEnd(e.target.value)}}/></Field></div><button className={styles.secondary} onClick={()=>{setStart(today);setEnd(addDays(today,1))}}>Today</button></div>
    <div className={styles.viewBar}><div className={styles.tabBar} role="tablist" onKeyDown={handleTabKeys}>{(['Calendar','Rooms','Bookings',...(role==='Owner'?['Room setup']:[])] as View[]).map(v=><button role="tab" aria-selected={view===v} key={v} className={view===v?styles.activeTab:''} onClick={()=>{setView(v);setStatus('All');setPage(1)}}>{v}</button>)}</div></div>
    {view==='Calendar'&&<BookingCalendar rooms={data.rooms} bookings={data.bookings} start={start} today={today} move={day=>{setStart(day);setEnd(addDays(day,1))}} open={open} create={create}/>}
    {(view==='Rooms'||view==='Room setup')&&<section className={styles.calendarCard}><div className={styles.sectionHeader}><div><h2>{view==='Rooms'?'Rooms':'Room setup'}</h2><p>Daily rates include 5% GST.</p></div>{view==='Room setup'&&<button className={styles.primary} onClick={()=>{setRoomId('');setPanel('room')}}><Plus size={16}/> Add room</button>}</div><div className={styles.roomGrid}>{data.rooms.map((r,index)=><article key={r.id} className={styles.roomCard}>{view==="Rooms"&&<RoomPhoto name={r.name} index={index} available={available.includes(r)}/>}<div className={styles.roomCardBody}><div className={styles.roomCardHeading}><h3>{r.name}</h3>{view==='Rooms'?<button className={styles.primary} disabled={!available.includes(r)} onClick={()=>create(r)}>Book room</button>:<button className={styles.secondary} onClick={()=>{setRoomId(r.id);setPanel('room')}}>Edit room</button>}</div><p>{r.housekeeping}</p><strong>{money(r.rate)} / day</strong><p>{available.includes(r)?'Available':'Unavailable for selected dates'}</p></div></article>)}</div>{view==="Rooms"&&<p className={styles.imageCredit}>Sample vintage resort imagery for preview.</p>}</section>}
    {view==='Bookings'&&<section className={styles.calendarCard}><div className={styles.sectionHeader}><h2>Bookings</h2></div><div className={styles.listToolbar}><label className={styles.search}><Search size={17}/><input aria-label="Search bookings" placeholder="Search guest, room or booking" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label><select aria-label="Booking status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}>{['All','Confirmed','Checked in','Checked out','Cancelled','No-show'].map(s=><option key={s}>{s}</option>)}</select></div>{displayed.length===0?<p className={styles.notice}>No bookings match your filters.</p>:displayed.map(b=><div key={b.id} className={styles.bookingListEntry}><div className={styles.bookingListRow}><div><strong>{b.guest.name}</strong><p>{b.id} · {b.roomName}</p></div><div>{dateTimeLabel(b.checkIn)}<br/>{dateTimeLabel(b.checkOut)}</div><span className={styles.badge}>{b.status}</span><strong>{money(bookingTotals(b).total)}</strong><div className={styles.actions}><button className={styles.secondary} onClick={()=>open(b)}>View booking</button>{b.invoice&&<button className={styles.primary} onClick={()=>open(b,'invoice')}>View invoice</button>}</div></div></div>)}<div className={styles.pagination}><button className={styles.secondary} disabled={refreshing||current===1} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current} of {pages} · {totalRecords} bookings</span><button className={styles.secondary} disabled={refreshing||current>=pages} onClick={()=>setPage(current+1)}>Next</button></div></section>}
  </div>
  {panel==='form'&&<BookingForm key={selectedId||roomId} data={data} initial={selected} connected={connected} role={role} sync={business?.contactSync} canManage={canManage} from={formDates.from} to={formDates.to} roomId={roomId} close={()=>selected?setPanel('detail'):close()} save={b=>{update(b,undefined,undefined,()=>{setPanel('detail');setNotice('Booking saved.')})}}/>}
  {panel==='detail'&&selected&&<BookingDetail booking={selected} pastStay={pastStay} canManage={canManage} close={close} edit={()=>setPanel('form')} checkIn={()=>{update({...selected,status:'Checked in',actualIn:localNow()},'Guest checked in',undefined,()=>setNotice('Guest checked in.'))}} checkout={()=>setPanel('checkout')} invoice={()=>setPanel('invoice')} price={()=>sub('price')} pay={()=>sub('payment')} cancel={()=>sub('cancel')} reverse={p=>{setReversal(p);sub('reverse')}} correct={()=>{setCorrection(structuredClone(selected));setPanel('checkout')}}/>}
  {panel==='checkout'&&selected&&<BookingCheckout booking={selected} pastStay={pastStay} canManage={canManage} canMark={role==="Owner"} close={()=>{setCorrection(undefined);setPanel('detail')}} correcting={Boolean(correction)} price={()=>sub('price','checkout')} pay={(amount,method,why)=>recordPayment(amount,method,why)} issue={issue}/>}
  {panel==='price'&&selected&&<RoomPrice booking={selected} close={()=>setPanel(parent)} save={(b,why)=>{update(b,'Price adjusted',why,()=>setPanel(parent),pastStay&&parent==='checkout')}}/>}
  {panel==='payment'&&selected&&t&&<BookingPayment target={t.balance<0?'refund':selected.status==='Confirmed'?'advance':'room'} due={Math.abs(t.balance)} close={()=>setPanel(parent)} save={(amount,method,why)=>{recordPayment(amount,method,why,()=>setPanel(parent))}}/>}
  {panel==='invoice'&&selected&&<BookingInvoice booking={selected} business={business} close={()=>setPanel('detail')}/>}
  {panel==='room'&&<RoomSettings room={data.rooms.find(r=>r.id===roomId)} close={close} save={r=>{if(data.rooms.some(x=>x.id!==r.id&&x.name.toLowerCase()===r.name.toLowerCase()))return 'Room name already exists.';if(r.housekeeping==='Maintenance'&&data.bookings.some(b=>b.roomId===r.id&&['Confirmed','Checked in'].includes(b.status)))return 'Resolve active bookings before blocking this room.';persist({room:r,expectedRevision:r.revision},()=>{setPanel(undefined);setNotice('Room settings saved.')})}}/>}
  {(panel==='cancel'||panel==='reverse')&&selected&&t&&<BookingDrawer title={panel==='cancel'?'Cancel booking?':'Reverse payment?'} close={()=>setPanel('detail')}><div className={styles.drawerContent}><p>{panel==='cancel'&&t.paid>0?'Confirm that '+money(t.paid)+' has been returned to the guest.':'Confirm the change and enter a reason.'}</p>{panel==='cancel'&&t.paid>0&&<><Field label="Return method"><select value={returnMethod} onChange={e=>setReturnMethod(e.target.value as 'Cash'|'UPI')}><option>Cash</option><option>UPI</option></select></Field><label><input type="checkbox" checked={returned} onChange={e=>setReturned(e.target.checked)}/> I have returned the collected amount</label></>}<Field label="Reason"><textarea value={reason} onChange={e=>setReason(e.target.value)}/></Field></div><div className={styles.drawerFooter}><button className={styles.secondary} onClick={()=>setPanel('detail')}>Go back</button><button className={styles.danger} disabled={!reason.trim()||(panel==="cancel"&&t.paid>0&&(!returned||!canManage))} onClick={()=>{if(panel==='cancel'){update({...selected,status:'Cancelled',payments:t.paid>0?[...selected.payments,{id:crypto.randomUUID(),at:new Date().toISOString(),method:returnMethod,amount:-t.paid,kind:'room',reason}]:selected.payments},'Booking cancelled',reason,()=>setPanel('detail'))}else{update({...selected,payments:selected.payments.map(p=>p.id===reversal?.id?{...p,reversed:true,reason}:p)},'Payment reversed',reason,()=>setPanel('detail'))}}}>Confirm</button></div></BookingDrawer>}
  </div></BookingSaveContext.Provider>;
}










