export type Room = { revision?: number; id: string; name: string; rate: number; housekeeping: 'Ready' | 'Cleaning' | 'Maintenance'; blockedFrom?: string; blockedTo?: string };
export type Contact = { id: string; name: string; phone: string; email?: string };
export type Payment = { id: string; at: string; method: 'Cash' | 'UPI'; amount: number; kind: 'advance' | 'room'; reason?: string; reversed?: boolean };
export type BookingStatus = 'Confirmed' | 'Checked in' | 'Checked out' | 'Cancelled' | 'No-show';
export type Activity = { id: string; at: string; text: string; reason?: string };
export type ExtraCharge = { id: string; name: string; amount: number; note?: string };
export type Booking = { revision?: number; id: string; guest: Contact; guestCount?: number; guestAddress?: string; roomId: string; roomName: string; rate: number; checkIn: string; checkOut: string; actualIn?: string; actualOut?: string; status: BookingStatus; discount: number; extraCharge: number; extraItems?: ExtraCharge[]; extraReviewed: boolean; payments: Payment[]; notes: string; events: Activity[]; invoice?: InvoiceSnapshot };
export type InvoiceBusiness = { gstin:string; phone:string; name:string; address:string; footer:string };
export type InvoiceSnapshot = { business?: InvoiceBusiness; id: string; issuedAt: string; markedForReview: boolean; booking: Omit<Booking, 'invoice'>; version: number };
export type BookingPreviewData = { rooms: Room[]; contacts: Contact[]; bookings: Booking[] };



