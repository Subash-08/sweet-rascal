'use client';
import { useState } from 'react';
import type { Room } from './booking-types';
import { amountInput } from './booking-calculations';
import { BookingDrawer, Field } from './booking-drawer';
import styles from './room-booking.module.css';
export default function RoomSettings({room,close,save}:{room?:Room;close:()=>void;save:(room:Room)=>string|void}) {
 const [name,setName]=useState(room?.name??'');const [rate,setRate]=useState(String((room?.rate??0)/100));const [status,setStatus]=useState<Room['housekeeping']>(room?.housekeeping??'Ready'); const [error,setError]=useState('');
 return <BookingDrawer title={room?'Edit room':'Add room'} close={close}><form onSubmit={e=>{e.preventDefault();const amount=amountInput(rate);if(!name.trim()||!Number.isSafeInteger(amount)||amount<=0){setError('Enter a room name and valid price.');return;}const result=save({...room,revision:room?.revision,id:room?.id??crypto.randomUUID(),name:name.trim(),rate:amount,housekeeping:status});if(result)setError(result)}}><div className={styles.drawerContent}><Field label="Room name"><input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></Field><Field label="Daily price (₹), including 5% GST"><input inputMode="decimal" required value={rate} onChange={e=>setRate(e.target.value)}/></Field><Field label="Availability"><select value={status} onChange={e=>setStatus(e.target.value as Room['housekeeping'])}><option>Ready</option><option>Cleaning</option><option>Maintenance</option></select></Field>{error&&<p className={styles.error}>{error}</p>}</div><div className={styles.drawerFooter}><button type="button" className={styles.secondary} onClick={close}>Cancel</button><button className={styles.primary}>Save room</button></div></form></BookingDrawer>;
}


