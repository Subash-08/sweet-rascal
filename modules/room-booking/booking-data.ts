import type { Booking, BookingPreviewData, Room } from './booking-types';
import { addDays, bookingTotals, DEFAULT_CHECK_OUT_TIME } from './booking-calculations';

export function bookingSampleData(today: string): BookingPreviewData {
 const rooms: Room[] = [{id:'sunny-side',name:'Sunny Side',rate:540000},{id:'constantia',name:'Constantia',rate:400000},{id:'belmont',name:'Belmont',rate:480000},{id:'abiemore',name:'Abiemore',rate:400000},{id:'arcadia',name:'Arcadia',rate:600000}].map(room => ({...room,housekeeping:'Ready'}));
 const contacts = [{id:'sample-1',name:'Ananya Raman',phone:'+91 98765 41020'},{id:'sample-2',name:'Karthik Menon',phone:'+91 98765 41021'},{id:'sample-3',name:'Meera',phone:'+91 98765 41022'},{id:'sample-4',name:'Daniel Wilson',phone:'+44 7700 900123'}];
 function create(id: string, room: Room, guest: typeof contacts[number], from: number, to: number, status: Booking['status'], advance: number): Booking {
   const checkIn = addDays(today,from)+'T12:00', checkOut=addDays(today,to)+'T'+DEFAULT_CHECK_OUT_TIME;
   const b: Booking = {id,guest,roomId:room.id,roomName:room.name,rate:room.rate,checkIn,checkOut,status,discount:0,extraCharge:0,extraReviewed:false,notes:'',payments:advance?[{id:id+'-advance',at:checkIn+'+05:30',method:'UPI',amount:advance,kind:'advance'}]:[],events:[{id:id+'-created',at:checkIn+'+05:30',text:'Sample booking created'}]};
   if(status==='Checked in'||status==='Checked out') b.actualIn=checkIn;
   if(status==='Checked out') { b.actualOut=checkOut; b.payments.push({id:id+'-settlement',at:checkOut+'+05:30',method:'Cash',amount:bookingTotals(b).balance,kind:'room'}); b.invoice={id:'ROOM-DEMO-'+id.slice(-3),issuedAt:checkOut+'+05:30',markedForReview:advance>0,booking:structuredClone(b),version:1}; }
   return b;
 }
 return {rooms,contacts,bookings:[create('RB-DEMO-001',rooms[0],contacts[0],-1,1,'Checked in',200000),create('RB-DEMO-002',rooms[1],contacts[1],0,2,'Confirmed',100000),create('RB-DEMO-003',rooms[2],contacts[2],2,4,'Confirmed',0),create('RB-DEMO-004',rooms[0],contacts[1],-3,-1,'Checked out',200000),create('RB-DEMO-005',rooms[3],contacts[2],-2,0,'Checked out',100000),create('RB-DEMO-006',rooms[4],contacts[3],-1,0,'Checked out',0)]};
}
