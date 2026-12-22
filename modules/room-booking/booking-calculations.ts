import type { Booking, Room } from './booking-types';

export const DEFAULT_CHECK_OUT_TIME = '10:00';

export const money = (amount: number) => Number.isFinite(amount) ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount / 100) : "—";
export const dateLabel = (date: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(date.slice(0, 10) + 'T12:00:00+05:30'));
export const dateTimeLabel = (date: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date(date + (date.includes('Z') || date.includes('+') ? '' : '+05:30')));
export function addDays(day: string, count: number) { const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate() + count); return date.toISOString().slice(0, 10); }
export function localNow() { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(' ', 'T'); }
export function isPastUnbilledStay(booking: Booking | undefined, now = localNow()) {
  return Boolean(booking && booking.status === 'Confirmed' && !booking.invoice && !booking.actualIn && !booking.actualOut
    && validStay(booking.checkIn, booking.checkOut) && booking.checkOut <= now);
}
export function checkInDateWarning(booking: Pick<Booking, 'checkIn' | 'checkOut'>, arrival = localNow()) {
  if (arrival >= booking.checkOut) return 'The scheduled check-out time has passed. Update the stay dates before checking in.';
  if (arrival.slice(0, 10) < booking.checkIn.slice(0, 10)) return 'This booking starts on a later date. Update the check-in date if the guest has arrived today.';
}
export function parseBookingGuestCount(input: string) {
  const count = input.trim();
  if (!count) return undefined;
  return /^\d{1,2}$/.test(count) && Number(count) >= 1 ? Number(count) : NaN;
}
export function validStay(checkIn: string, checkOut: string) { return Boolean(checkIn && checkOut && Number.isFinite(Date.parse(checkIn)) && Number.isFinite(Date.parse(checkOut)) && checkOut > checkIn); }
export function nights(checkIn: string, checkOut: string) { return validStay(checkIn, checkOut) ? Math.max(1, Math.round((Date.parse(checkOut.slice(0, 10)) - Date.parse(checkIn.slice(0, 10))) / 86400000)) : 0; }
export function amountInput(value: string) { return /^\d+(\.\d{1,2})?$/.test(value.trim()) ? Math.round(Number(value) * 100) : NaN; }
export const collected = (payments: Booking['payments']) => payments.filter(payment => !payment.reversed).reduce((sum, payment) => sum + payment.amount, 0);
export function bookingTotals(booking: Omit<Booking, 'invoice'>) {
 const count = nights(booking.checkIn, booking.checkOut);
 const gross = ['Cancelled','No-show'].includes(booking.status) ? 0 : count * booking.rate + booking.extraCharge;
 const discount = Math.min(gross, booking.discount);
 const total = Math.round((gross - discount) / 100) * 100;
 const cgst = Math.round(total * 2.5 / 105);
 const sgst = cgst;
 const base = total - cgst - sgst;
 const advance = collected(booking.payments.filter(payment => payment.kind === 'advance'));
 const roomPayment = collected(booking.payments.filter(payment => payment.kind === 'room'));
 const paid = advance + roomPayment;
 const actualDeparture = booking.actualOut ?? (booking.status === 'Checked in' ? localNow() : undefined);
 const lateDeparture = booking.checkOut.slice(11, 16) > '12:00' || Boolean(actualDeparture && actualDeparture > booking.checkOut.slice(0, 10) + 'T12:00');
 return { count, gross, discount, total, base, cgst, sgst, advance, roomPayment, paid, balance: total - paid, needsReview: lateDeparture && !booking.extraReviewed };
}
export function roomAvailable(room: Room, bookings: Booking[], checkIn: string, checkOut: string, ignoreId?: string) {
 if (!validStay(checkIn,checkOut) || room.housekeeping === 'Maintenance') return false;
 if (room.blockedFrom && room.blockedTo && checkIn < room.blockedTo && checkOut > room.blockedFrom) return false;
 return !bookings.some(b => b.id !== ignoreId && b.roomId === room.id && !['Cancelled','No-show','Checked out'].includes(b.status) && checkIn < b.checkOut && checkOut > b.checkIn);
}

