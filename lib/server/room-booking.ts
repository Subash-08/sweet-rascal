import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { bookingSampleData } from '../../modules/room-booking/booking-data';
import { bookingTotals, checkInDateWarning, isPastUnbilledStay, localNow, roomAvailable } from '../../modules/room-booking/booking-calculations';
import type { Booking, Room } from '../../modules/room-booking/booking-types';
import { roomBookingInvoiceBusiness } from '../../modules/room-booking/invoice-business';
import { emptyVisit, serviceDay, type Business } from '../demo';
import { parseContactPhone } from '../phone';
import { canManageBilling } from '../staff-access';
import { ApiError, type WorkspaceUser } from './auth';
import { AccommodationRoomModel, AccommodationBookingModel, AccommodationCommandModel, AuditModel, CounterModel, CustomerModel, InvoiceModel, OrderModel, RefundModel, ensureAccommodationIndexes } from './models';
import { business, day, transaction } from './operations';

const key = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const revision = z.number().int().nonnegative();
const money = z.number().int().min(0).max(999_999_999);
const reason = z.string().trim().min(1).max(240);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/)
  .refine(value => day.safeParse(value.slice(0, 10)).success);
const instant = z.iso.datetime({ offset: true });
const invoiceBusiness = z.object({ gstin: z.string().max(30), phone: z.string().max(64), name: z.string().max(120), address: z.string().max(500), footer: z.string().max(2000) }).strict();
const roomInput = z.object({
  id: key, name: z.string().trim().min(1).max(120), rate: money.positive(),
  housekeeping: z.enum(['Ready', 'Cleaning', 'Maintenance']),
  blockedFrom: localDate.optional(), blockedTo: localDate.optional(), revision: revision.optional(),
}).strict();
const paymentInput = z.object({
  id: key, at: instant, method: z.enum(['Cash', 'UPI']),
  amount: z.number().int().min(-999_999_999).max(999_999_999).refine(value => value !== 0),
  kind: z.enum(['advance', 'room']), reason: reason.optional().or(z.literal('')), reversed: z.boolean().optional(),
}).strict();
const activityInput = z.object({ id: key, at: instant, text: z.string().trim().min(1).max(240), reason: reason.optional().or(z.literal('')) }).strict();
const bookingFields = z.object({
  id: key, guest: z.object({ id: key.or(z.literal('')), name: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(64), email: z.string().email().max(254).optional().or(z.literal('')) }).strict(),
  guestCount: z.number().int().min(1).max(99).optional(),
  guestAddress: z.string().trim().max(500).optional(),
  roomId: key, roomName: z.string().trim().min(1).max(120), rate: money,
  checkIn: localDate, checkOut: localDate, actualIn: localDate.optional(), actualOut: localDate.optional(),
  status: z.enum(['Confirmed', 'Checked in', 'Checked out', 'Cancelled', 'No-show']),
  discount: money, extraCharge: money,
  extraItems: z.array(z.object({ id: key, name: z.string().trim().min(1).max(100), amount: money.positive(), note: z.string().max(160).optional() }).strict()).max(100).optional(),
  extraReviewed: z.boolean(), payments: z.array(paymentInput).max(200), notes: z.string().max(2000),
  events: z.array(activityInput).max(1000), revision: revision.optional(),
}).strict();
const bookingInput = bookingFields.extend({
  invoice: z.object({ id: z.string().max(100), issuedAt: instant, markedForReview: z.boolean(), booking: bookingFields, version: revision, business: invoiceBusiness.optional() }).strict().optional(),
});
const command = z.object({
  requestId: z.string().uuid(), expectedRevision: revision.optional(),
  room: roomInput.optional(), booking: bookingInput.optional(), issue: z.boolean().optional(), marked: z.boolean().optional(), pastStay: z.literal(true).optional(),
}).strict().refine(value => Boolean(value.room) !== Boolean(value.booking) && (!value.room || !value.issue && value.marked === undefined)
  && (!value.pastStay || Boolean(value.booking)) && (value.marked === undefined || value.issue === true), 'Choose one room or booking operation.');

type SavedBooking = Omit<Booking, 'invoice'> & { revision: number; invoice?: NonNullable<Booking['invoice']> & { business?: z.infer<typeof invoiceBusiness> } };
type SavedRoom = Room & { revision: number };
const defaults = () => bookingSampleData(serviceDay()).rooms.map(room => ({ ...room, revision: 0 }));
const clean = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function fail(message: string): never { throw new ApiError(409, message); }
const dateOf = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const active = (booking: Booking) => booking.status === 'Confirmed' || booking.status === 'Checked in';
const manage = (user: WorkspaceUser) => canManageBilling(user.role, user.access);
const requireManage = (user: WorkspaceUser) => {
  if (!manage(user)) throw new ApiError(403, 'Billing access is required for price adjustments, returns and corrections.');
};
const unique = (entries: { id: string }[]) => new Set(entries.map(entry => entry.id)).size === entries.length;

async function rooms(session?: ClientSession): Promise<SavedRoom[]> {
  const saved = await AccommodationRoomModel.find().session(session ?? null).lean();
  const all = new Map(defaults().map(room => [room.id, room]));
  for (const row of saved) all.set(row._id!, { ...row.payload, revision: row.revision });
  return [...all.values()];
}

export async function readRoomBooking(user: WorkspaceUser, settings: Business, params = new URLSearchParams(), targetId?: string) {
  const from = params.get('from'), to = params.get('to'), target = targetId ?? params.get('id') ?? params.get('booking');
  const page = params.has('page') ? Number(params.get('page')) : undefined;
  if (from && !day.safeParse(from).success || to && !day.safeParse(to).success || from && to && from > to ||
      target && target.length > 128 || page !== undefined && (!Number.isSafeInteger(page) || page < 1 || page > 10000)) {
    throw new ApiError(400, 'Check booking filters.');
  }
  const visible = manage(user) ? {} : { $or: [
    { 'payload.status': { $in: ['Confirmed', 'Checked in'] } },
    { 'payload.invoice.issuedAt': { $gte: new Date(serviceDay() + 'T00:00:00+05:30').toISOString() } },
    { 'payload.invoice': { $exists: false }, 'payload.checkIn': { $gte: serviceDay() } },
  ] };
  if (params.get('workspace') === '1') {
    const search = (params.get('q') ?? '').trim();
    const status = params.get('status') ?? 'All';
    if (!from || !to || search.length > 80 || !['All', 'Confirmed', 'Checked in', 'Checked out', 'Cancelled', 'No-show'].includes(status)) {
      throw new ApiError(400, 'Check booking filters.');
    }
    if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) throw new ApiError(400, 'Choose a date range of up to one year.');
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const listFilter = { $and: [visible, ...(status === 'All' ? [] : [{ 'payload.status': status }]),
      ...(search ? [{ $or: ['_id', 'payload.roomName', 'payload.guest.name', 'payload.guest.phone', 'payload.invoice.id'].map(field => ({ [field]: { $regex: escaped, $options: 'i' } })) }] : [])] };
    const calendarFilter = { $and: [visible, { 'payload.checkOut': { $gte: from }, 'payload.checkIn': { $lte: to + 'T23:59' } }] };
    const targetFilter = target ? { $and: [visible, { $or: [{ _id: target }, { 'payload.invoice.id': target }] }] } : undefined;
    await ensureAccommodationIndexes();
    const [availableRooms, calendar, list, total, linked, checkedIn, issued] = await Promise.all([
      rooms(), AccommodationBookingModel.find(calendarFilter).lean(),
      AccommodationBookingModel.find(listFilter).sort({ 'payload.checkIn': -1, _id: 1 }).skip(((page ?? 1) - 1) * 10).limit(10).lean(),
      AccommodationBookingModel.countDocuments(listFilter), targetFilter ? AccommodationBookingModel.findOne(targetFilter).lean() : null,
      AccommodationBookingModel.countDocuments({ $and: [visible, { 'payload.status': 'Checked in' }] }),
      AccommodationBookingModel.countDocuments({ $and: [visible, { 'payload.status': 'Checked out' }] }),
    ]);
    const records = new Map([...calendar, ...list, ...(linked ? [linked] : [])].map(row => [row._id, row]));
    const bookings = [...records.values()].map(row => {
      const booking = { ...row.payload, revision: row.revision } as SavedBooking;
      if (user.role !== 'Owner' && booking.invoice) booking.invoice = { ...booking.invoice, markedForReview: false };
      return booking;
    });
    return { rooms: availableRooms, bookings, listIds: list.map(row => row._id), total, checkedIn, issued,
      contacts: [], business: settings, canManage: manage(user), role: user.role, actorId: user.id };
  }
  const filter = { $and: [visible, ...(from ? [{ 'payload.checkOut': { $gte: from } }] : []),
    ...(to ? [{ 'payload.checkIn': { $lte: to + 'T23:59' } }] : []),
    ...(target ? [{ $or: [{ _id: target }, { 'payload.invoice.id': target }] }] : [])] };
  const query = AccommodationBookingModel.find(filter).sort({ 'payload.checkIn': -1, _id: 1 });
  if (page !== undefined) query.skip((page - 1) * 50).limit(51);
  await ensureAccommodationIndexes();
  const [availableRooms, rows] = await Promise.all([rooms(), query.lean()]);
  const bookings = (page === undefined ? rows : rows.slice(0, 50)).map(row => {
    const booking = { ...row.payload, revision: row.revision } as SavedBooking;
    if (user.role !== 'Owner' && booking.invoice) booking.invoice = { ...booking.invoice, markedForReview: false };
    return booking;
  });
  return { rooms: availableRooms, bookings, contacts: [], business: settings, canManage: manage(user), role: user.role,
    ...(page !== undefined ? { page, next: rows.length > 50 ? page + 1 : null } : {}) };
}
function checkRevision(old: { revision: number } | undefined, expected?: number) {
  if (old ? old.revision !== expected : expected !== undefined) fail('This record changed. Refresh and try again.');
}

function validatePayments(next: SavedBooking, old: SavedBooking | undefined, user: WorkspaceUser, now: string, pastStay = false) {
  if (old && old.payments.some((payment, index) => next.payments[index]?.id !== payment.id)) fail('Saved payment history must remain in its original order.');
  if (!unique(next.payments)) fail('Payment IDs must be unique.');
  const previous = new Map(old?.payments.map(payment => [payment.id, payment]));
  let paid = 0;
  for (const entry of next.payments) {
    const prior = previous.get(entry.id);
    if (prior) {
      previous.delete(entry.id);
      if (isDeepStrictEqual(clean(entry), clean(prior))) {
        if (!entry.reversed) paid += entry.amount;
        continue;
      }
      if (old?.invoice || prior.amount < 0 || prior.reversed || !entry.reversed || !entry.reason || !isDeepStrictEqual(
        clean({ ...entry, reversed: prior.reversed, reason: prior.reason }), clean(prior))) fail('Saved payments are immutable. Reverse a payment to correct it.');
      requireManage(user);
      continue;
    }
    if (entry.reversed) fail('A new payment cannot be reversed.');
    if (entry.amount < 0) {
      requireManage(user);
      if (!entry.reason || -entry.amount > paid) fail('Enter a return reason and an amount up to the collected balance.');
    } else if (entry.kind !== (pastStay || old?.status === 'Checked in' || old?.status === 'Checked out' ? 'room' : 'advance')) {
      fail('Choose the payment type appropriate for the current stay.');
    }
    if (entry.amount > 0 && paid + entry.amount > bookingTotals(next).total) fail('Enter a payment up to the remaining balance.');
    if (entry.amount < 0 && -entry.amount > Math.max(0, paid - bookingTotals(next).total)) fail('Return only the excess collected balance.');
    entry.at = now;
    paid += entry.amount;
  }
  if (previous.size || paid < 0 || paid > 999_999_999) fail('Check the payment history and collected balance.');
}

async function saveProjection(next: SavedBooking, old: SavedBooking | undefined, user: WorkspaceUser, settings: Business, session: ClientSession, requestId: string) {
  const now = new Date().toISOString();
  const amounts = bookingTotals(next);
  const orderId = 'accommodation-' + next.id;
  const previousOrder = await OrderModel.findById(orderId).session(session).lean();
  const paymentReversals = next.payments.filter(payment => payment.reversed).map(payment => {
    const existing = previousOrder?.payload?.paymentReversals?.find((entry: { id: string }) => entry.id === payment.id);
    return existing ?? { id: payment.id, payment: { amount: payment.amount, method: payment.method, date: dateOf(payment.at), at: payment.at },
      date: serviceDay(), at: now, reason: payment.reason, actor: user.name };
  });
  const payments = next.payments.filter(payment => !payment.reversed && payment.amount > 0).map(payment => ({
    id: payment.id, amount: payment.amount, method: payment.method, date: dateOf(payment.at), at: payment.at,
  }));
  const { invoice, ...record } = next;
  const order = { ...emptyVisit(user.role), assigned: previousOrder?.payload?.assigned ?? user.role, staffId: previousOrder?.payload?.staffId ?? user.id, id: orderId, kind: 'Room booking', roomLabel: next.roomName,
    roomBooking: clean(record), guestId: next.guest.id, guest: next.guest.name, guestPhone: next.guest.phone,
    date: next.checkIn.slice(0, 10), time: next.checkIn.slice(11), covers: next.guestCount ?? 1, session: 'Accommodation',
    status: invoice ? 'Billed' : active(next) ? 'Upcoming' : 'Cancelled', taxRate: 2.5, roundToRupee: true,
    items: [{ id: 'accommodation', name: next.roomName + ' accommodation', price: amounts.base, quantity: 1 }],
    payments, paymentReversals, revision: next.revision, updatedAt: now,
    events: [...(previousOrder?.payload?.events ?? []), { id: randomUUID(), at: now, actor: user.name,
      action: next.events.at(-1)?.text ?? 'Room booking saved',
      detail: next.events.at(-1)?.reason ?? next.roomName }],
  };
  await OrderModel.updateOne({ _id: orderId }, { $set: { payload: clean(order), status: invoice ? 'Billed' : active(next) ? 'Accommodation' : 'Cancelled', table: '', occupied: false, revision: next.revision } }, { session, upsert: true });
  // Returns remain positive refund transactions, including those made before issue.
  // A pre-issue return reverses a deposit, so it has no invoiced sales or GST.
  const refundBillId = old?.invoice?.id ?? orderId;
  const priorPayments = new Set(old?.payments.map(payment => payment.id));
  const newReturns = next.payments.filter(payment => payment.amount < 0 && !priorPayments.has(payment.id));
  const oldAmounts = old?.invoice ? bookingTotals(old) : undefined;
  let remainingTax = oldAmounts ? Math.max(0, oldAmounts.cgst + oldAmounts.sgst - amounts.cgst - amounts.sgst) : 0;
  for (const payment of newReturns) {
    const amount = -payment.amount;
    const salesAmount = old?.invoice ? amount : 0;
    const taxAmount = oldAmounts ? Math.min(remainingTax, Math.round((oldAmounts.cgst + oldAmounts.sgst) * amount / Math.max(1, oldAmounts.total))) : 0;
    remainingTax -= taxAmount;
    const id = 'accommodation-' + createHash('sha256').update(JSON.stringify([next.id, payment.id])).digest('hex');
    await RefundModel.create([{ _id: id, billId: refundBillId, payload: { id, billId: refundBillId, amount, salesAmount, taxAmount,
      tipAmount: 0, method: payment.method, reason: payment.reason, cancelled: false, at: payment.at, actor: user.name } }], { session });
  }
  if (!invoice) return;
  // A deposit returned before the sale is not a refund of the issued invoice.
  // Apply only the remaining collections to the bill and retain the actual
  // collection and return events on the accommodation order.
  const depositReturns = await RefundModel.find({ billId: orderId }).session(session).lean();
  const invoicePayments = payments.map(payment => ({ ...payment }));
  for (const row of depositReturns) {
    let remaining = row.payload.amount;
    const preferred = invoicePayments.filter(payment => payment.method === row.payload.method);
    const other = invoicePayments.filter(payment => payment.method !== row.payload.method);
    for (const payment of [...preferred, ...other]) {
      const applied = Math.min(payment.amount, remaining);
      payment.amount -= applied;
      remaining -= applied;
    }
    if (remaining) fail('The recorded deposit returns exceed the collections.');
  }
  const billPayments = invoicePayments.filter(payment => payment.amount > 0);
  const refunds = await RefundModel.find({ billId: invoice.id }).session(session).lean();
  if (billPayments.reduce((sum, payment) => sum + payment.amount, 0) - refunds.reduce((sum, row) => sum + row.payload.amount, 0) !== amounts.total) fail('The invoice payment ledger does not balance.');
  const existing = old?.invoice ? await InvoiceModel.findById(invoice.id).session(session).lean() : undefined;
  if (old?.invoice && !existing) fail('The original room invoice is missing.');
  const previousBill = existing?.correctedPayload ?? existing?.payload;
  const bill = { id: invoice.id, date: previousBill?.date ?? serviceDay(), time: previousBill?.time ?? localNow().slice(11),
    order: { ...order, payments: billPayments }, kind: 'Room booking', roomBooking: clean({ ...next, invoice: { ...invoice, markedForReview: false } }), payments: billPayments,
    business: previousBill?.business ?? { ...settings, ...(invoice.business ?? roomBookingInvoiceBusiness(settings)), taxRate: 2.5 }, taxRate: 2.5,
    gstReview: invoice.markedForReview ? { at: now, by: user.name, reason: 'Marked for review' } : null,
    correctionVersion: invoice.version - 1,
    returnedAtCorrection: refunds.reduce((sum, row) => sum + row.payload.salesAmount, 0),
    returnedSalesAtCorrection: refunds.reduce((sum, row) => sum + row.payload.salesAmount, 0),
    returnedTaxAtCorrection: refunds.reduce((sum, row) => sum + row.payload.taxAmount, 0) };
  if (!existing) await InvoiceModel.create([{ _id: bill.id, orderId, date: bill.date, payload: clean(bill) }], { session });
  else await InvoiceModel.updateOne({ _id: bill.id }, { $set: { correctedPayload: clean(bill), correctionVersion: bill.correctionVersion },
    $push: { corrections: { id: requestId, actor: user.name, at: now, before: previousBill, after: clean(bill), reason: next.events.at(-1)?.reason ?? 'Room booking corrected' } } }, { session });
}

export async function changeRoomBooking(input: unknown, user: WorkspaceUser) {
  const request = command.parse(input);
  if (request.pastStay && user.role !== 'Owner') throw new ApiError(403, 'Owner access is required to bill a past stay.');
  const suppliedRevision = request.room?.revision ?? request.booking?.revision;
  if (suppliedRevision !== undefined && suppliedRevision !== request.expectedRevision) fail('The submitted revision does not match the expected revision.');
  const signature = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  await ensureAccommodationIndexes();
  const result = await transaction(async session => {
    const receipt = await AccommodationCommandModel.findById(request.requestId).session(session).lean();
    if (receipt) {
      if (receipt.signature !== signature || receipt.actor !== user.id) fail('This request ID has already been used.');
      const response = receipt.response as { room?: SavedRoom; booking?: SavedBooking };
      if (response.booking?.invoice && !manage(user) && dateOf(response.booking.invoice.issuedAt) !== serviceDay()) {
        throw new ApiError(403, 'Billing access is required to open historical bills.');
      }
      return response;
    }
    const availableRooms = await rooms(session);
    const settings = await business(session);
    const now = new Date().toISOString();
    let response: { room?: SavedRoom; booking?: SavedBooking };
    if (request.room) {
      if (user.role !== 'Owner') throw new ApiError(403, 'Owner or manager access is required to change room settings.');
      const room = request.room;
      const old = availableRooms.find(item => item.id === room.id);
      checkRevision(old, request.expectedRevision);
      if (Boolean(room.blockedFrom) !== Boolean(room.blockedTo) || room.blockedFrom && room.blockedTo && room.blockedFrom >= room.blockedTo) fail('Enter a valid blocked period.');
      if (availableRooms.some(item => item.id !== room.id && item.name.toLowerCase() === room.name.toLowerCase())) fail('Room names must be unique.');
      const reservations = await AccommodationBookingModel.find({ 'payload.roomId': room.id, 'payload.status': { $in: ['Confirmed', 'Checked in'] } }).session(session).lean();
      if (reservations.some(row => !roomAvailable(room, [], row.payload.checkIn, row.payload.checkOut))) fail('This change conflicts with an existing reservation.');
      const saved = { ...room, revision: (old?.revision ?? -1) + 1 };
      await AccommodationRoomModel.updateOne({ _id: room.id }, { $set: { payload: clean(saved), revision: saved.revision } }, { upsert: true, session });
      response = { room: saved };
    } else {
      const { invoice: suppliedInvoice, ...draft } = request.booking!;
      const row = await AccommodationBookingModel.findById(draft.id).session(session).lean();
      const old = row ? { ...row.payload, revision: row.revision } as SavedBooking : undefined;
      checkRevision(old, request.expectedRevision);
      if (suppliedInvoice && (!old?.invoice || suppliedInvoice.id !== old.invoice.id || suppliedInvoice.version !== old.invoice.version)) fail('Refresh the issued invoice.');
      if (old?.invoice) {
        requireManage(user);
        if (!request.issue) fail('Issue a correction to change an issued booking.');
      }
      const next: SavedBooking = { ...draft, revision: (old?.revision ?? -1) + 1 };
      const room = availableRooms.find(item => item.id === next.roomId);
      if (!room) throw new ApiError(400, 'Choose an existing room.');
      if (next.checkIn >= next.checkOut) fail('Choose a valid stay.');
      const pastStay = request.pastStay === true;
      if (pastStay && (!old || !isPastUnbilledStay(old) || next.roomId !== old.roomId
        || next.checkIn !== old.checkIn || next.checkOut !== old.checkOut
        || next.actualIn || next.actualOut || next.status !== (request.issue ? 'Checked out' : 'Confirmed'))) {
        fail('Past-stay billing requires a confirmed, unbilled booking whose scheduled check-out has passed. Use the saved room and stay dates.');
      }
      const transitions: Record<Booking['status'], Booking['status'][]> = {
        Confirmed: ['Confirmed', 'Checked in', 'Cancelled', 'No-show'],
        'Checked in': ['Checked in', 'Checked out', 'Cancelled'],
        'Checked out': ['Checked out'], Cancelled: ['Cancelled'], 'No-show': ['No-show'],
      };
      if (!old ? next.status !== 'Confirmed' || request.issue : !pastStay && !transitions[old.status].includes(next.status) && !(request.issue && old.status === 'Checked in')) fail('Invalid booking status transition.');
      if (old && !active(old) && !old.invoice) fail('This reservation is closed.');
      if (request.issue) {
        if (!old || !pastStay && !['Checked in', 'Checked out'].includes(old.status)) fail('Check the guest in before issuing.');
        next.status = 'Checked out';
      } else if (next.status === 'Checked out') fail('Issue a bill to check out.');
      if (old?.actualIn) next.actualIn = old.actualIn;
      else if (next.status === 'Checked in') {
        if (room.housekeeping !== 'Ready') fail('The room must be ready before check-in.');
        next.actualIn = localNow();
        const dateWarning = checkInDateWarning(next, next.actualIn);
        if (dateWarning) fail(dateWarning);
      } else if (next.actualIn) fail('Check in the guest first.');
      if (next.status === 'Checked out') next.actualOut = pastStay || old?.invoice ? old?.actualOut : localNow();
      else if (next.actualOut) fail('Check out the guest first.');
      if (next.actualIn && next.actualOut && next.actualOut < next.actualIn) fail('Check-out cannot precede check-in.');
      if (old?.actualIn && (next.roomId !== old.roomId || next.checkIn !== old.checkIn)) fail('The room and arrival cannot change after check-in.');
      if (active(next) && !pastStay) {
        const candidates = await AccommodationBookingModel.find({ _id: { $ne: next.id }, 'payload.roomId': next.roomId, 'payload.status': { $in: ['Confirmed', 'Checked in'] } }).session(session).lean();
        if (next.status === 'Checked in' && candidates.some(candidate => candidate.payload.status === 'Checked in') || !roomAvailable(room, candidates.map(candidate => candidate.payload), next.checkIn, next.checkOut)) fail('This room is unavailable for the selected dates.');
      }
      next.roomName = old?.roomId === room.id ? old.roomName : room.name;
      if (next.guest.id) {
        const customer = await CustomerModel.findOne({ _id: next.guest.id, ...(next.guest.id === old?.guest.id ? {} : { archivedAt: null }) }).session(session).lean();
        if (!customer) fail('Choose an existing customer.');
        if (next.guest.id !== old?.guest.id || !isDeepStrictEqual(next.guest, old?.guest)) {
          next.guest = { id: customer._id, name: customer.name, phone: customer.phone ?? '' };
        }
      } else {
        const phone = parseContactPhone(next.guest.phone);
        if (phone === undefined) fail('Enter a valid guest phone number or leave it empty.');
        next.guest.phone = phone;
      }
      if (old?.payments.length && next.guest.id !== old.guest.id) fail('The linked customer cannot change after payment.');
      if (next.extraItems && (!unique(next.extraItems) || next.extraItems.reduce((sum, item) => sum + item.amount, 0) !== next.extraCharge)) fail('Check the extra charge breakdown.');
      const totals = bookingTotals(next);
      if (totals.gross > 999_999_999 || !['Cancelled', 'No-show'].includes(next.status) && next.discount > totals.gross || !old && !next.rate) fail('Check the room rate, charges and discount.');
      const adjusted = next.rate !== (old?.roomId === next.roomId ? old.rate : room.rate) || next.discount !== (old?.discount ?? 0)
        || next.extraCharge !== (old?.extraCharge ?? 0) || next.extraReviewed && !old?.extraReviewed || !isDeepStrictEqual(next.extraItems ?? [], old?.extraItems ?? []);
      if (old && old.events.length >= 1000) fail('This reservation has reached its activity entry limit.');
      if (old && old.events.some((event, index) => !isDeepStrictEqual(clean(event), clean(next.events[index] ?? null)))) fail('The saved activity history changed. Refresh and try again.');
      const submittedReason = next.events.slice(old?.events.length ?? 0).findLast(event => event.reason)?.reason || undefined;
      if (adjusted) {
        requireManage(user);
        if (old && !submittedReason && !(next.checkOut !== old.checkOut && !next.extraReviewed && next.rate === old.rate && next.discount === old.discount && next.extraCharge === old.extraCharge)) fail('Enter a reason for the price change.');
      }
      if (next.status === 'Cancelled' || next.status === 'No-show') {
        if (!submittedReason) fail('Enter a cancellation reason.');
      }
      validatePayments(next, old, user, now, pastStay);
      const current = bookingTotals(next);
      if ((next.status === 'Cancelled' || next.status === 'No-show') && current.paid !== 0) fail('Return the collected payments before closing.');
      if (current.balance < 0 && current.paid > (old ? bookingTotals(old).paid : 0)) fail('Recorded payments exceed the total.');
      if (request.issue && (current.balance !== 0 || current.needsReview)) fail('Review the stay charges and settle the full balance before issuing.');
      if (next.checkOut !== old?.checkOut && old?.extraReviewed && next.extraReviewed && !submittedReason) fail('Review the revised checkout time.');
      next.events = [...(old?.events ?? []), { id: randomUUID(), at: now,
        text: request.issue ? pastStay ? 'Past stay bill issued' : old?.invoice ? 'Room booking bill corrected' : 'Room booking bill issued'
          : !old ? 'Booking confirmed' : next.status !== old.status ? next.status
            : next.payments.length > old.payments.length ? next.payments.slice(old.payments.length).some(payment => payment.amount < 0) ? 'Room payment returned' : 'Room payment recorded'
              : next.payments.some((payment, index) => payment.reversed && !old.payments[index]?.reversed) ? 'Room payment reversed'
                : adjusted ? 'Room price adjusted' : 'Booking updated',
        ...(submittedReason ? { reason: submittedReason } : !old && adjusted ? { reason: 'Rate changed from room default by ' + user.name } : {}) }];
      if (request.issue) {
        const issuer = invoiceBusiness.parse(old?.invoice?.business ?? roomBookingInvoiceBusiness(settings));
        if (!old?.invoice && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(issuer.gstin)) fail('Save a valid GSTIN before issuing a taxable bill.');
        let id = old?.invoice?.id;
        if (!id) {
          const today = serviceDay();
          const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
          const series = String(year).slice(-2) + String(year + 1).slice(-2);
          const sequence = await CounterModel.findByIdAndUpdate('invoice-' + series, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session }).lean();
          if (sequence!.value > 999999) fail('Invoice series is full.');
          id = 'SR' + series + '/' + String(sequence!.value).padStart(6, '0');
        }
        next.invoice = { id, issuedAt: old?.invoice?.issuedAt ?? now, version: (old?.invoice?.version ?? 0) + 1,
          markedForReview: (user.role === 'Owner' ? request.marked : undefined) ?? old?.invoice?.markedForReview ?? next.payments.some(payment => payment.method === 'UPI' && payment.amount > 0 && !payment.reversed), booking: clean(next),
          business: issuer };
      }
      await AccommodationBookingModel.updateOne({ _id: next.id }, { $set: { payload: clean(next), revision: next.revision } }, { upsert: true, session });
      await saveProjection(next, old, user, settings, session, request.requestId);
      const paymentEvents = next.payments.flatMap((payment, index) => {
        const previous = old?.payments[index];
        if (previous && (!payment.reversed || previous.reversed)) return [];
        return [{ actor: user.name, entityId: next.id, action: previous ? 'Room payment reversed' : payment.amount < 0 ? 'Room payment returned' : 'Room payment recorded',
          detail: payment.id + ' · ' + payment.method + ' · ₹' + (Math.abs(payment.amount) / 100).toFixed(2) + (payment.reason ? ' · ' + payment.reason : '') }];
      });
      if (paymentEvents.length) await AuditModel.create(paymentEvents, { session });
      response = { booking: next };
    }
    await AuditModel.create([{ actor: user.name, action: response.room ? 'Accommodation room saved' : response.booking!.events.at(-1)!.text,
      entityId: response.room?.id ?? response.booking!.id, detail: response.room ? response.room.name + ' · ' + response.room.housekeeping + ' · ₹' + (response.room.rate / 100).toFixed(2) : response.booking!.events.at(-1)?.reason ?? response.booking!.roomName }], { session });
    await AccommodationCommandModel.create([{ _id: request.requestId, signature, actor: user.id, response: clean(response) }], { session });
    return response;
  });
  if (user.role !== 'Owner' && result.booking?.invoice) result.booking.invoice = { ...result.booking.invoice, markedForReview: false };
  return result;
}
