import { queueCustomerHistory } from './customer-contact-history';
import 'server-only';
import { allocateInvoiceNumber } from './invoice-sequence';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { visibleBill } from './bill-visibility';
import { z } from 'zod';
import type { ClientSession } from 'mongoose';
import { ApiError, type WorkspaceUser } from './auth';
import { connectDatabase } from './database';
import { AuditModel, BusinessModel, CatalogModel, CounterModel, CustomerModel, InvoiceModel, OrderModel, RefundModel, RoomCommandModel, UserModel, ensureReadIndexes } from './models';
import { catalogDishTypes, discountAmount, occupiesTable, payable, refundableBalance, serviceDay, sessions, sumPayments, sweetRascalGstin, totals, visitTotals, type Bill, type Business, type Database, type Refund, type Visit } from '../demo';
import { parseContactPhone } from '../phone';
import { customerBillDetailsDiffer } from '../bill-visit-details';
import { roomBillItemGroups } from '../room-food-preview';
import { allocatedBillPayments, validBillPaymentAllocation } from '../bill-payment-allocation';
import { canManageBilling } from '../staff-access';

const text = z.string().max(2000);
const key = z.string().max(100);
const money = z.number().int().min(0).max(999_999_999);
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const at = new Date(value + 'T12:00:00Z');
  return Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === value;
}, 'Enter a valid calendar date.');
const method = z.enum(['Cash', 'UPI', 'Card']);
const payment = z.object({ amount: money.refine(value => value > 0, 'Payment must be greater than zero.'), method, date: day, at: z.iso.datetime({ offset: true }).optional() });
export const line = z.object({ id: key.min(1), name: text.trim().min(1).max(120), price: money, quantity: z.number().int().min(1).max(99),
  note: text.optional(), priceReason: text.optional(), servedQuantity: z.number().int().min(0).max(99).optional() });
const visitInput = z.object({
  id: key, revision: z.number().int().nonnegative().optional(), taxRate: z.number().min(0).max(50).optional(), tip: money.optional(),
  kind: z.enum(['Dine-in', 'Parcel', 'Room guest food']).default('Dine-in'), source: z.enum(['Walk-in', 'Phone pre-order', 'Online']),
  guestId: key, guest: text.max(120), guestPhone: z.string().max(24).optional(), table: key,
  covers: z.number().int().min(0).max(99), extraCovers: z.number().int().min(0).max(99).optional(),
  session: text.max(40), date: day, time: z.string().max(8),
  host: text, referral: text, pet: text, breed: text, seatedAt: text.max(8), notes: text, assigned: z.enum(['Owner', 'Staff']),
  hometown: text.optional(), stay: text.optional(), nativity: text.optional(), guestType: text.optional(), relationship: text.optional(), rating: text.optional(),
  blacklist: z.boolean().optional(), pickupTime: text.max(8).optional(), payments: z.array(payment).max(30).optional(), advance: payment.optional(),
  servedAt: text.optional(), guestLeftAt: text.optional(), takenAt: text.optional(), updatedAt: text.optional(),
  discount: z.object({ kind: z.enum(['percent', 'amount']), value: z.number().positive().max(999_999_999), reason: text.trim().min(1).max(240),
    subtotal: money, approver: text.optional(), pending: z.boolean() }).optional(),
  readyForBilling: z.boolean().optional(), staffId: key.optional(), guestDetails: z.enum(['Pending', 'Collected', 'Skipped']).optional(),
  items: z.array(line).max(150), status: z.enum(['Draft', 'Open', 'Upcoming', 'Billed', 'Cancelled']),
});
const dishType = text.trim().min(1).max(60);
export const catalogInput = z.object({
  revision: z.number().int().nonnegative(),
  dishes: z.array(z.object({ id: key.min(1), name: text.trim().min(1).max(120), category: text.trim().min(1).max(80), price: money.refine(value => value > 0),
    available: z.boolean(), kind: dishType, description: text.max(500) })).max(1000),
  categories: z.array(text.trim().min(1).max(80)).max(100),
  dishTypes: z.array(dishType).min(1).max(100).optional(),
  tables: z.array(z.object({ id: key.min(1), name: text.trim().min(1).max(80), seats: z.number().int().min(1).max(99), area: text.trim().min(1).max(80) })).max(200),
});
const emptyCatalog = { dishes: [], categories: [], tables: [] };
type Catalog = Pick<Database, 'dishes' | 'categories' | 'dishTypes' | 'tables'>;
const event = (user: WorkspaceUser, action: string, detail?: string) => ({ id: randomUUID(), at: new Date().toISOString(), actor: user.name, action, detail });
// BSON Mixed fields can otherwise turn JavaScript undefined into null, which
// breaks subsequent validated edits of optional visit fields.
const snapshot = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const requireBilling = (user: WorkspaceUser) => {
  if (!canManageBilling(user.role, user.access)) throw new ApiError(403, 'Billing, manager or owner access is required.');
};
const conflict = () => new ApiError(409, 'This record changed on another device. Reopen it before saving. Your changes have not been applied.');

/** A short shared write serializes table claims, numbering and refunds across devices. */
const initializedCounters = new Map<string, Promise<unknown>>();
export async function transaction<T>(work: (session: ClientSession) => Promise<T>, counter = 'operations') {
  const database = await connectDatabase();
  // Initialization is shared by concurrent requests. Failed attempts can be retried.
  let initialized = initializedCounters.get(counter);
  if (!initialized) {
    initialized = CounterModel.updateOne({ _id: counter }, { $setOnInsert: { value: 0 } }, { upsert: true }).exec()
      .catch(error => { initializedCounters.delete(counter); throw error; });
    initializedCounters.set(counter, initialized);
  }
  await initialized;
  let result: T;
  await database.connection.transaction(async session => {
    await CounterModel.updateOne({ _id: counter }, { $inc: { value: 1 } }, { session });
    result = await work(session);
  });
  return result!;
}
export async function catalog(session?: ClientSession) {
  const value = await CatalogModel.findById('restaurant').session(session ?? null).lean();
  const saved = (value?.payload ?? emptyCatalog) as Catalog;
  return { ...saved, dishTypes: catalogDishTypes(saved.dishes, saved.dishTypes), revision: value?.revision ?? 0 };
}
export async function business(session?: ClientSession): Promise<Business> {
  const value = await BusinessModel.findById('restaurant').session(session ?? null).lean();
  if (!value) throw new ApiError(409, 'Save the restaurant settings first.');
  const { name, address, phone, footer, taxRate, contactSync, staffDiscountLimit, revision } = value;
  return { name, address, phone, gstin: sweetRascalGstin, footer, taxRate, contactSync, staffDiscountLimit, revision };
}
export async function operationsVersion() {
  const counter = await CounterModel.findById('operations').select('value').lean();
  return `${serviceDay()}:${counter?.value ?? 0}`;
}

export async function changeCheckoutPayment(input: unknown, user: WorkspaceUser) {
  const request = z.object({
    id: key.min(1), revision: z.number().int().nonnegative(), requestId: z.string().uuid(),
    data: z.discriminatedUnion('type', [
      z.object({ type: z.literal('payment'), amount: money.positive(), method }),
      z.object({ type: z.literal('reverse-payment'), index: z.number().int().nonnegative(), reason: text.trim().min(1).max(240) }),
    ]),
  }).parse(input);
  if (request.data.type === 'reverse-payment') requireBilling(user);
  return transaction(async session => {
    const stored = await OrderModel.findById(request.id).session(session).lean();
    const order = stored?.payload as Visit | undefined;
    if (!stored || !order || stored.room || order.kind === 'Room booking') throw new ApiError(404, 'Checkout order not found.');
    const signature = JSON.stringify(request);
    const receipt = await RoomCommandModel.findById(request.requestId).session(session).lean();
    if (receipt) {
      if (receipt.signature !== signature || receipt.orderId !== request.id) throw conflict();
      if (order.status === 'Billed' && !canManageBilling(user.role, user.access) && order.date !== serviceDay()) throw new ApiError(403, 'Billing access is required to review this payment.');
      return { order };
    }
    if (order.status !== 'Open' || request.revision !== stored.revision) throw conflict();
    const data = request.data;
    const payments = [...(order.payments ?? [])];
    const reversals = [...(order.paymentReversals ?? [])];
    const at = new Date().toISOString(), date = serviceDay();
    let activity;
    if (data.type === 'payment') {
      if (data.method === 'Card') throw new ApiError(400, 'Choose Cash or UPI.');
      if (payments.length >= 30) throw new ApiError(409, 'This bill has reached its payment limit.');
      if (order.discount && (order.discount.pending || order.discount.subtotal !== totals(order.items, order.taxRate ?? 0).subtotal)) throw new ApiError(409, 'Resolve the price adjustment before recording payment.');
      const balance = payable(order, order.taxRate ?? (await business(session)).taxRate) - (order.advance?.amount ?? 0) - sumPayments(payments);
      if (!order.items.length || data.amount > balance) throw new ApiError(400, 'Enter a payment up to the remaining balance.');
      payments.push({ amount: data.amount, method: data.method, date, at });
      activity = event(user, 'Payment recorded', data.method + ' · ₹' + (data.amount / 100).toFixed(2));
    } else {
      const payment = payments[data.index];
      if (!payment) throw new ApiError(409, 'Payment not found. Reopen checkout.');
      payments.splice(data.index, 1);
      reversals.push({ id: request.requestId, payment, date, at, reason: data.reason, actor: user.name });
      activity = event(user, 'Payment reversed', payment.method + ' · ₹' + (payment.amount / 100).toFixed(2) + ' · ' + data.reason);
    }
    const updated = { ...order, payments, paymentReversals: reversals, revision: stored.revision + 1,
      updatedAt: at, events: [...(order.events ?? []), activity] };
    await OrderModel.updateOne({ _id: request.id }, { $set: { payload: snapshot(updated), revision: updated.revision } }, { session });
    await RoomCommandModel.create([{ _id: request.requestId, signature, orderId: request.id, expiresAt: new Date(Date.now() + 7 * 86400_000) }], { session });
    await AuditModel.create([{ actor: user.name, action: activity.action, entityId: request.id, detail: activity.detail }], { session });
    return { order: updated };
  });
}

export async function loadOperations(user: WorkspaceUser, syncVersion?: string) {
  // Read the version first so a concurrent save is checked again on the next poll.
  syncVersion ??= await operationsVersion();
  await ensureReadIndexes();
  const [menu, orders, recent, staff] = await Promise.all([
    catalog(), OrderModel.find({ $or: [{ status: { $in: ['Draft', 'Open', 'Upcoming'] } }, { occupied: true }] }).select('payload').sort({ updatedAt: -1 }).lean(),
    InvoiceModel.find(canManageBilling(user.role, user.access) ? {} : { date: serviceDay() }).select('payload correctedPayload').sort({ date: -1, _id: -1 }).limit(8).lean(),
    UserModel.find({ active: true }).select('_id name role active').sort({ name: 1 }).lean(),
  ]);
  const occupiedIds = orders.filter(row => (row.payload as Visit).status === 'Billed').map(row => (row.payload as Visit).id);
  const occupiedBills = occupiedIds.length ? await InvoiceModel.find({ orderId: { $in: occupiedIds } }).select('payload correctedPayload').lean() : [];
  const bills = [...new Map([...recent, ...occupiedBills].map(row => { const bill = (row.correctedPayload ?? row.payload) as Bill; return [bill.id, bill] as const; })).values()];
  const recentOrderIds = bills.map(bill => bill.order.id).filter(id => !orders.some(row => (row.payload as Visit).id === id));
  const [recentOrders, refunds] = await Promise.all([
    recentOrderIds.length ? OrderModel.find({ _id: { $in: recentOrderIds } }).select('payload').lean() : [],
    bills.length ? RefundModel.find({ billId: { $in: bills.map(bill => bill.id) } }).select('payload').lean() : [],
  ]);
  return { ...menu, syncVersion, orders: [...orders, ...recentOrders].map(row => row.payload), bills: bills.map(bill => visibleBill(bill, user.role)),
    refunds: refunds.map(row => row.payload),
    staff: staff.map(row => ({ id: row._id, name: row.name, role: row.role, active: row.active })) };
}

export async function saveCatalog(input: unknown, user: WorkspaceUser) {
  const value = catalogInput.parse(input);
  function unique(values: string[], name: string) {
    if (new Set(values.map(item => item.toLocaleLowerCase('en-IN'))).size !== values.length) throw new ApiError(400, 'Use unique ' + name + '.');
  }
  unique(value.categories, 'category names'); unique(value.dishes.map(row => row.id), 'dish IDs'); unique(value.tables.map(row => row.id), 'table IDs');
  unique(value.dishes.map(row => row.name), 'dish names'); unique(value.tables.map(row => row.name), 'table names');
  if (value.dishes.some(row => !value.categories.includes(row.category))) throw new ApiError(400, 'Choose an existing category for every dish.');
  return transaction(async session => {
    const previous = await catalog(session);
    if (previous.revision !== value.revision) throw conflict();
    const dishTypes = value.dishTypes ?? previous.dishTypes;
    unique(dishTypes, 'dish type names');
    if (value.dishes.some(dish => !dishTypes.includes(dish.kind))) throw new ApiError(400, 'Choose an existing type for every dish.');
    const previousDishIds = new Set(previous.dishes.map(dish => dish.id));
    const addedDishes = value.dishes.filter(dish => !previousDishIds.has(dish.id));
    const nextTables = new Map(value.tables.map(table => [table.id, table]));
    if (user.role !== 'Owner') {
      const existingDishes = value.dishes.filter(dish => previousDishIds.has(dish.id));
      if (!isDeepStrictEqual(previous.dishes, existingDishes) || !isDeepStrictEqual(previous.categories, value.categories)
        || !isDeepStrictEqual(previous.dishTypes, dishTypes)
        || previous.tables.some(table => !isDeepStrictEqual(table, nextTables.get(table.id)))) {
        throw new ApiError(403, 'Staff can add dishes using saved categories and types. Ask the owner to manage existing dishes, categories, types or tables.');
      }
    }
    const reducedTableIds = previous.tables.filter(table => (nextTables.get(table.id)?.seats ?? 0) < table.seats).map(table => table.id);
    if (reducedTableIds.length) {
      const active = await OrderModel.find({ $or: [{ table: { $in: reducedTableIds } }, { roomTables: { $in: reducedTableIds } }], status: { $in: ['Draft', 'Open', 'Upcoming', 'Billed'] } }).session(session).select('payload').lean();
      for (const row of active) {
        const order = row.payload as Visit;
        const claims = order.kind === 'Room guest food' ? order.roomTables ?? [] : occupiesTable(order) || order.status === 'Upcoming' ? [order.table] : [];
        if (claims.some(id => reducedTableIds.includes(id) && !nextTables.has(id))) throw new ApiError(409, 'A current order is using this table. It cannot be removed.');
      }
    }
    const { revision, ...fields } = value;
    const payload = { ...fields, dishTypes };
    await CatalogModel.updateOne({ _id: 'restaurant' }, { $set: { payload, revision: revision + 1 } }, { upsert: true, session });
    await AuditModel.create([{ actor: user.name, action: addedDishes.length ? 'Dishes added to menu' : 'Menu / tables updated',
      entityId: 'catalog', detail: addedDishes.map(dish => dish.name).join(', ').slice(0, 500) }], { session });
    return { ...payload, revision: revision + 1 };
  });
}

async function validateOrder(value: Visit, previous: Visit | undefined, user: WorkspaceUser, session: ClientSession, issuing = false) {
  const settings = await business(session);
  const menu = await catalog(session);
  value.taxRate = previous?.taxRate ?? settings.taxRate;
  value.roundToRupee = previous ? previous.roundToRupee : true;
  if (value.guestPhone !== previous?.guestPhone && value.guestPhone !== undefined) {
    const phone = parseContactPhone(value.guestPhone);
    if (phone === undefined) throw new ApiError(400, 'Enter a valid guest phone number with the country code for international numbers.');
    value.guestPhone = phone;
  }
  if (value.staffId && !await UserModel.exists({ _id: value.staffId, active: true }).session(session)) throw new ApiError(400, 'Choose an active waiter.');
  if (value.guestId && value.guestId !== previous?.guestId && !await CustomerModel.exists({ _id: value.guestId, archivedAt: null }).session(session)) throw new ApiError(400, 'Choose an active customer or clear the customer selection.');
  if (value.kind === 'Dine-in' && (issuing || value.status === 'Open' || value.status === 'Upcoming') && value.covers < 1) throw new ApiError(400, 'Enter at least one guest for a dine-in order.');
  if ((issuing || value.status === 'Open') && value.kind !== 'Parcel' && !value.table) throw new ApiError(400, 'Choose a dining table. Parcel orders do not need a table.');
  const table = menu.tables.find(row => row.id === value.table);
  if (value.table && !table) throw new ApiError(400, 'Choose an existing table.');
  if (occupiesTable(value) && await OrderModel.exists({ _id: { $ne: value.id }, $or: [{ table: value.table, occupied: true }, { roomTables: value.table }] }).session(session)) throw new ApiError(409, 'This table is occupied on another device. Choose another table.');
  if (value.table && value.status === 'Upcoming') {
    const reservations = await OrderModel.find({ _id: { $ne: value.id }, table: value.table, status: 'Upcoming' }).session(session).lean();
    if (reservations.some(row => row.payload.date === value.date && row.payload.time === value.time)) throw new ApiError(409, 'This table has a pre-order at that time.');
  }
  if (new Set(value.items.map(row => row.id)).size !== value.items.length) throw new ApiError(400, 'Combine duplicate dish rows.');
  for (const line of value.items) {
    const old = previous?.items.find(row => row.id === line.id);
    const dish = menu.dishes.find(row => row.id === line.id);
    if ((line.servedQuantity ?? 0) > line.quantity) throw new ApiError(400, 'Served quantity cannot exceed ordered quantity.');
    if (!dish && !old && !line.id.startsWith('special-')) throw new ApiError(400, 'This dish no longer exists. Reopen the menu.');
    if (dish && !dish.available && line.quantity > (old?.quantity ?? 0)) throw new ApiError(409, line.name + ' is sold out.');
    if ((!old && (!dish || dish.price !== line.price) || old && old.price !== line.price) && !line.priceReason?.trim()) throw new ApiError(400, 'Add a reason for the changed dish price.');
  }
  const subtotal = totals(value.items, value.taxRate).subtotal;
  const manageBilling = canManageBilling(user.role, user.access);
  if (!manageBilling && !isDeepStrictEqual(value.discount, previous?.discount)) {
    throw new ApiError(403, 'Billing access is required to add, change or remove a discount.');
  }
  if (value.discount) {
    const saving = discountAmount(value.discount, subtotal);
    const approved = previous?.discount;
    const unchangedTerms = approved && approved.kind === value.discount.kind && approved.value === value.discount.value &&
      approved.reason === value.discount.reason && approved.subtotal === value.discount.subtotal;
    if (unchangedTerms && approved.subtotal !== subtotal) {
      // Keep the old adjustment visible for review. It contributes nothing to the updated total.
      value.discount = { ...approved };
    } else {
      if (saving <= 0 || saving > subtotal || value.discount.kind === 'percent' && value.discount.value > 100) throw new ApiError(400, 'Check the discount amount.');
      if (manageBilling && (!unchangedTerms || approved.pending !== value.discount.pending)) {
        value.discount = { ...value.discount, pending: false, approver: user.name };
      }
    }
    if (issuing && (value.discount.pending || value.discount.subtotal !== subtotal)) throw new ApiError(400, 'Review and approve the discount before issuing.');
  }
  const paid = sumPayments(value.payments ?? []) + (value.advance?.amount ?? 0);
  if (payable(value, value.taxRate) <= 0) {
    if (issuing || value.readyForBilling && !previous?.readyForBilling) throw new ApiError(400, 'The bill total must be above ₹0 before sending for billing or issuing.');
    value.readyForBilling = false;
  }
  if (!Number.isSafeInteger(subtotal) || subtotal > 999_999_999 || paid > payable(value, value.taxRate)) throw new ApiError(400, 'Recorded payments exceed the bill. Correct the payments or advance first.');
  if (issuing && (!value.items.length || paid !== payable(value, value.taxRate))) throw new ApiError(400, 'Add dishes and record the full balance before issuing.');
  if (issuing && value.taxRate > 0 && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(settings.gstin)) throw new ApiError(400, 'The owner must save a valid GSTIN before issuing a taxable bill.');
  return { settings, menu };
}

export async function orderCommand(input: unknown, user: WorkspaceUser) {
  const command = z.object({ type: z.enum(['save', 'issue', 'depart', 'unpaid', 'log']), order: visitInput,
    requestId: z.string().uuid().optional(), action: z.string().trim().max(300).default('Order saved'),
    gstReviewReason: z.string().trim().max(240).nullish() }).parse(input);
  return transaction(async session => {
    const existing = command.order.id ? await OrderModel.findById(command.order.id).session(session).lean() : command.requestId ? await OrderModel.findOne({ requestId: command.requestId }).session(session).lean() : null;
    const previous = existing?.payload as Visit | undefined;
    if (previous?.kind === 'Room booking') throw new ApiError(409, 'Open Room booking to manage this booking.');
    if (previous?.kind === 'Room guest food' && command.type !== 'log') throw new ApiError(409, 'Open Room guest food to manage this order.');
    const retryingCreation = Boolean(previous && !command.order.id && command.type === 'save');
    const orderId = existing?._id ?? command.order.id;
    const issued = orderId && (command.type === 'issue' || previous?.status === 'Billed')
      ? await InvoiceModel.findOne({ orderId }).session(session).lean() : null;
    const manageBilling = canManageBilling(user.role, user.access);
    if (!manageBilling && previous && !['Draft', 'Open', 'Upcoming'].includes(previous.status) && !occupiesTable(previous) &&
      !previous.roomTables?.length && previous.date !== serviceDay() && (issued?.payload as Bill | undefined)?.date !== serviceDay()) throw new ApiError(403, 'Billing access is required to open historical orders and bills.');
    if (command.type === 'issue') {
      if (issued) {
        if (!manageBilling && (issued.payload as Bill).date !== serviceDay() && (!previous || !occupiesTable(previous) && !previous.roomTables?.length)) throw new ApiError(403, 'Billing access is required to open historical bills.');
        const bill = (issued.correctedPayload ?? issued.payload) as Bill;
        return { order: previous ?? bill.order, bill: visibleBill(bill, user.role) };
      }
    }
    if (existing && !retryingCreation && existing.revision !== command.order.revision) throw conflict();
    if (!existing && command.order.revision !== undefined) throw new ApiError(404, 'Order not found.');
    if (previous?.status === 'Cancelled') throw new ApiError(409, 'This order is cancelled.');
    if (previous?.status === 'Billed' && !['depart', 'log'].includes(command.type)) throw new ApiError(409, 'This bill has already been issued. Ask the owner to open the bill and choose Correct bill or Record refund.');
    const now = new Date().toISOString();
    let order: Visit;
    let billingContext: Awaited<ReturnType<typeof validateOrder>> | undefined;
    if (command.type === 'depart' || command.type === 'log') {
      if (!previous || command.type === 'depart' && previous.status !== 'Billed') throw new ApiError(400, 'Issue the bill before confirming departure.');
      if (command.type === 'depart' && previous.guestLeftAt) return { order: previous };
      order = { ...previous, ...(command.type === 'depart' ? { guestLeftAt: now, readyForBilling: true } : {}) };
    } else {
      const unpaid = command.type === 'unpaid';
      if (unpaid && (!previous || previous.status !== 'Open' || previous.guestLeftAt || command.order.status !== 'Open')) throw new ApiError(400, 'Only record an unpaid departure once for an open order.');
      if (command.order.status === 'Billed') throw new ApiError(400, 'Use Issue bill to finalise an order.');
      if (!unpaid && command.order.guestLeftAt && !previous?.guestLeftAt) throw new ApiError(400, 'Issue the bill and confirm departure after payment.');
      if (command.order.status === 'Cancelled' && ((previous?.advance?.amount ?? 0) + sumPayments(previous?.payments ?? []) > 0 || (command.order.advance?.amount ?? 0) + sumPayments(command.order.payments ?? []) > 0)) throw new ApiError(400, 'This order has recorded payments. Issue and refund its bill to keep the payment history.');
      let id = previous?.id ?? command.order.id;
      if (!id) {
        const day = serviceDay().replaceAll('-', '').slice(2);
        const next = await CounterModel.findByIdAndUpdate('order-' + day, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session }).lean();
        id = 'OR' + day + '-' + String(next!.value).padStart(3, '0');
      }
      if ((!previous && command.order.kind === 'Parcel') || command.order.kind === 'Room guest food') throw new ApiError(400, 'Sweet Rascal accepts dine-in orders only.');
      if (command.order.advance && JSON.stringify(command.order.advance) !== JSON.stringify(previous?.advance)) {
        throw new ApiError(400, 'Advance payments are no longer accepted. Record payment at checkout.');
      }
      order = { ...command.order, id, tip: previous?.tip,
        takenAt: previous?.takenAt ?? (command.order.takenAt ? now : undefined),
        servedAt: previous?.servedAt ?? (command.order.servedAt ? now : undefined), guestLeftAt: previous?.guestLeftAt };
      if (command.type === 'issue') { order.status = 'Open'; order.takenAt ??= now; }
      order.paymentReversals = previous?.paymentReversals;
      if (unpaid) {
        order.payments = previous!.payments;
        order.advance = previous!.advance;
      }
      if (!isDeepStrictEqual(previous?.payments ?? [], order.payments ?? []) || !isDeepStrictEqual(previous?.advance, order.advance)) {
        throw new ApiError(409, 'Use Record payment or Reverse payment in checkout to change payments.');
      }
      billingContext = await validateOrder(order, previous, user, session, command.type === 'issue');
      if (retryingCreation && previous) {
        // A lost create response can be retried with edits until another save changes the record.
        const { revision: _revision, updatedAt: _updatedAt, ...savedFields } = visitInput.parse(previous);
        const { revision: _incomingRevision, updatedAt: _incomingUpdatedAt, ...incomingFields } = visitInput.parse(order);
        if (isDeepStrictEqual(snapshot(savedFields), snapshot(incomingFields))) return { order: previous };
        if (existing?.revision !== 0) throw conflict();
      }
      if (unpaid) {
        if (!order.items.length || payable(order, order.taxRate!) <= sumPayments(order.payments ?? []) + (order.advance?.amount ?? 0)) throw new ApiError(400, 'Only record an unpaid departure for an open order with an outstanding balance.');
        order.guestLeftAt = now;
        order.readyForBilling = true;
      }
    }
    const changes: string[] = [];
    if (!previous) changes.push('Order created');
    if (previous && previous.table !== order.table) changes.push('Table changed: ' + previous.table + ' → ' + order.table);
    if (previous && previous.staffId !== order.staffId) changes.push('Assigned waiter changed');
    if (JSON.stringify(previous?.items) !== JSON.stringify(order.items)) changes.push('Dishes / prices updated');
    for (const line of order.items) {
      const old = previous?.items.find(row => row.id === line.id);
      if (!old || old.price !== line.price || old.quantity !== line.quantity) changes.push(line.name + ': ' + (old ? old.quantity + ' × ₹' + (old.price / 100).toFixed(2) + ' → ' : '') + line.quantity + ' × ₹' + (line.price / 100).toFixed(2) + (line.priceReason ? ' · ' + line.priceReason : ''));
    }
    for (const line of previous?.items ?? []) if (!order.items.some(row => row.id === line.id)) changes.push('Removed ' + line.name);
    if (JSON.stringify(previous?.payments) !== JSON.stringify(order.payments) || JSON.stringify(previous?.advance) !== JSON.stringify(order.advance)) changes.push('Payments updated');
    if (JSON.stringify(previous?.discount) !== JSON.stringify(order.discount)) changes.push('Discount updated');
    order.revision = (existing?.revision ?? -1) + 1;
    order.updatedAt = now;
    order.events = [...(previous?.events ?? []), event(user, command.action, changes.join(' · '))];
    let bill: Bill | undefined;
    if (command.type === 'issue' && billingContext) {
      const { settings, menu } = billingContext;
      const day = serviceDay();
      const id = await allocateInvoiceNumber('sweet-rascal', session, day);
      order.status = 'Billed'; order.takenAt ??= now;
      order.events.push(event(user, 'Bill issued', id));
      if (order.kind === 'Dine-in' && !order.guestLeftAt) {
        order.guestLeftAt = now;
        changes.push('Dining table released at checkout');
        order.events.push(event(user, 'Guest departure recorded at checkout'));
      }
      bill = { id, order: { ...order }, date: day, time: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()),
        payments: order.payments ?? [], taxRate: order.taxRate!, business: { ...settings, taxRate: order.taxRate! },
        tableName: menu.tables.find(row => row.id === order.table)?.name,
        gstReview: { at: now, by: user.name, reason: 'Automatically included' } };
      const manual = await queueCustomerHistory(order.guestId, session);
      await InvoiceModel.create([{ _id: id, contactHistory: true, contactHistoryManual: manual, contactHistoryManualAt: now, orderId: order.id, date: day, payload: snapshot(bill) }], { session });
    }
    await OrderModel.updateOne({ _id: order.id }, { $set: { payload: snapshot(order), status: order.status, table: order.table, occupied: order.kind === 'Room guest food' ? Boolean(order.roomTables?.length) : occupiesTable(order), revision: order.revision },
      ...(!existing && command.requestId ? { $setOnInsert: { requestId: command.requestId } } : {}) }, { upsert: true, session });
    await AuditModel.create([{ actor: user.name, action: command.action, entityId: order.id, detail: changes.join(' · ') }], { session });
    return { order, bill: visibleBill(bill, user.role), ...(bill ? { freshInvoice: true } : {}) };
  });
}

export async function linkBilledCustomer(input: unknown, user: WorkspaceUser) {
  requireBilling(user);
  const { orderId, customerId } = z.object({ orderId: key.min(1), customerId: key.min(1) }).parse(input);
  return transaction(async session => {
    const record = await OrderModel.findById(orderId).session(session).lean();
    const invoice = await InvoiceModel.findOne({ orderId }).session(session).lean();
    if (!record || record.status !== 'Billed' || !invoice || (invoice.payload as Bill).voided) throw new ApiError(409, 'Choose an issued order with an active bill.');
    const order = record.payload as Visit;
    if (order.kind === 'Room booking') throw new ApiError(409, 'Open Room booking to manage the guest.');
    if (order.guestId === customerId) return { order };
    const issuedGuest = ((invoice.correctedPayload ?? invoice.payload) as Bill).order;
    if (order.guestId || issuedGuest.guestId) {
      throw new ApiError(409, 'This billed order already has a linked customer.');
    }
    if (await RefundModel.exists({ billId: invoice._id, 'payload.cancelled': true }).session(session)) throw new ApiError(409, 'This bill was cancelled.');
    const guest = await CustomerModel.findOne({ _id: customerId, archivedAt: null }).select('name phone').session(session).lean();
    if (!guest) throw new ApiError(404, 'Choose an existing customer.');
    if (invoice.contactHistory) {
      await InvoiceModel.updateOne({ _id: invoice._id }, { $set: { contactHistoryCustomer: customerId } }, { session });
      await queueCustomerHistory(customerId, session);
    }
    const entry = event(user, 'Customer linked after billing', guest.name);
    const updated: Visit = { ...order, guestId: customerId, guest: order.guest?.trim() ? order.guest : guest.name, guestPhone: order.guestPhone?.trim() ? order.guestPhone : guest.phone,
      guestDetails: 'Collected', revision: record.revision + 1, updatedAt: entry.at, events: [...(order.events ?? []), entry] };
    await OrderModel.updateOne({ _id: orderId }, { $set: { payload: snapshot(updated), revision: updated.revision } }, { session });
    await AuditModel.create([{ actor: user.name, action: entry.action, entityId: orderId, detail: customerId }], { session });
    return { order: updated };
  });
}

export async function refundCommand(input: unknown, user: WorkspaceUser) {
  requireBilling(user);
  const value = z.object({ id: z.string().uuid(), billId: key, amount: money.refine(value => value > 0), method,
    reason: z.string().trim().min(1).max(240), cancelled: z.boolean(), alreadyReturned: money }).parse(input);
  return transaction(async session => {
    const duplicate = await RefundModel.findById(value.id).session(session).lean();
    if (duplicate) {
      const saved = duplicate.payload as Refund;
      if (saved.billId !== value.billId || saved.amount !== value.amount || saved.method !== value.method || saved.reason !== value.reason || saved.cancelled !== value.cancelled) throw new ApiError(409, 'This refund was already processed. Reopen the bill to see its remaining balance.');
      return { refund: saved };
    }
    if (value.method === 'Card') throw new ApiError(400, 'Choose Cash or UPI.');
    const invoice = await InvoiceModel.findById(value.billId).session(session).lean();
    if (!invoice) throw new ApiError(404, 'Bill not found.');
    const bill = (invoice.correctedPayload ?? invoice.payload) as Bill;
    if (bill.order.kind === 'Room booking' || bill.roomBooking) throw new ApiError(409, 'Open Room booking to manage payments.');
    const previous = (await RefundModel.find({ billId: value.billId }).session(session).lean()).map(row => row.payload as Refund);
    if (bill.voided || previous.some(row => row.cancelled)) throw new ApiError(409, 'This bill is already cancelled or voided.');
    const returned = previous.reduce((sum, row) => sum + row.amount, 0);
    const { alreadyReturned, ...adjustment } = value;
    if (alreadyReturned !== returned) throw new ApiError(409, 'Another refund was recorded. Reopen this bill and check its refund history before continuing.');
    const remaining = refundableBalance(bill, returned);
    if (value.amount > remaining || value.cancelled && value.amount !== remaining) throw new ApiError(409, 'Check the remaining refundable balance. Reopen this bill.');
    const total = visitTotals(bill.order, bill.taxRate);
    const salesRemaining = Math.max(0, total.total - previous.reduce((sum, row) => sum + row.salesAmount, 0) + (bill.returnedSalesAtCorrection ?? 0));
    const taxRemaining = Math.max(0, total.tax * 2 - previous.reduce((sum, row) => sum + row.taxAmount, 0) + (bill.returnedTaxAtCorrection ?? 0));
    const salesAmount = Math.min(value.amount, salesRemaining);
    const refund: Refund = { ...adjustment, salesAmount, taxAmount: salesRemaining ? Math.round(taxRemaining * salesAmount / salesRemaining) : 0,
      tipAmount: value.amount - salesAmount, at: new Date().toISOString(), actor: user.name };
    await RefundModel.create([{ _id: value.id, billId: value.billId, payload: refund }], { session });
    if (invoice.contactHistory) await queueCustomerHistory(invoice.contactHistoryCustomer ?? bill.order.guestId, session);
    const storedOrder = await OrderModel.findById(bill.order.id).session(session).lean();
    let order: Visit | undefined;
    if (storedOrder) {
      const previousOrder = storedOrder.payload as Visit;
      order = { ...previousOrder, revision: storedOrder.revision + 1, updatedAt: refund.at,
        events: [...(previousOrder.events ?? []), event(user, value.cancelled ? 'Bill refunded and cancelled' : 'Refund recorded',
          bill.id + ' · ₹' + (value.amount / 100).toFixed(2) + ' · ' + value.method + ' · ' + value.reason)] };
      await OrderModel.updateOne({ _id: order.id }, { $set: { payload: snapshot(order), revision: order.revision } }, { session });
    }
    await AuditModel.create([{ actor: user.name, action: value.cancelled ? 'Bill refunded and cancelled' : 'Refund recorded', entityId: value.billId, detail: value.reason }], { session });
    return { refund, order };
  });
}

const correctedVisitTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).or(z.literal(''));
const correctedRoomMeals = z.array(z.strictObject({
  id: key.min(1), date: day, session: z.enum(sessions),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  itemIds: z.array(z.string().min(1).max(240)).min(1).max(150),
})).min(1).max(150);

function regroupRoomInvoice(bill: Bill, items: Visit['items'], submitted?: z.infer<typeof correctedRoomMeals>) {
  const roomFood = bill.roomFood;
  if (!roomFood) {
    if (submitted) throw new ApiError(400, 'Meal groups can only be changed on a room guest bill.');
    return;
  }
  const remainingItems = new Map(items.map(item => [item.id, item]));
  let groups;
  if (submitted) {
    if (new Set(submitted.map(group => group.id)).size !== submitted.length) throw new ApiError(400, 'Each meal group must be unique.');
    groups = submitted.map(({ itemIds, ...group }) => {
      if (group.date > bill.date) throw new ApiError(400, 'Choose a meal date on or before the bill date.');
      const groupItems = itemIds.map(id => {
        const item = remainingItems.get(id);
        if (!item) throw new ApiError(400, 'Assign each dish to exactly one meal.');
        remainingItems.delete(id);
        return item;
      });
      return { ...group, items: groupItems };
    });
    if (remainingItems.size) throw new ApiError(400, 'Choose a meal for every dish.');
  } else {
    const groupForItem = roomBillItemGroups(roomFood.groups);
    const itemsByGroup = new Map<string, Visit['items']>();
    for (const item of items) {
      const groupId = groupForItem(item.id);
      if (!groupId) throw new ApiError(400, 'Choose a meal for every added dish.');
      const groupItems = itemsByGroup.get(groupId) ?? [];
      groupItems.push(item);
      itemsByGroup.set(groupId, groupItems);
    }
    groups = roomFood.groups.map(group => ({ ...group, items: itemsByGroup.get(group.id) ?? [] })).filter(group => group.items.length);
  }
  groups.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { ...roomFood, groups, from: groups[0].date, to: groups.at(-1)!.date };
}
const correctedVisitDetails = z.strictObject({
  host: text.trim().max(120).optional(), referral: text.trim().max(120).optional(),
  pet: text.trim().max(120).optional(), breed: text.trim().max(120).optional(),
  nativity: text.trim().max(120).optional(), hometown: text.trim().max(120).optional(),
  stay: text.trim().max(120).optional(), covers: z.number().int().min(1).max(99).optional(),
  extraCovers: z.number().int().min(0).max(99).optional(), time: correctedVisitTime.optional(),
  seatedAt: correctedVisitTime.optional(), session: z.enum(sessions).or(z.literal('')).optional(),
});

export async function correctBill(input: unknown, user: WorkspaceUser) {
  requireBilling(user);
  const value = z.object({
    id: z.string().uuid(), billId: key.min(1), version: z.number().int().nonnegative(),
    alreadyReturned: money, reason: text.trim().min(1).max(240), method,
    confirmedDifference: z.number().int(), guest: text.trim().max(120), guestPhone: z.string().max(24),
    customer: z.object({ id: key.min(1), confirmedDifferentDetails: z.boolean() }).optional(),
    visitDetails: correctedVisitDetails.optional(),
    paymentAllocation: z.strictObject({ cash: money, upi: money }).optional(),
    roomMeals: correctedRoomMeals.optional(),
    items: z.array(line.extend({ id: z.string().min(1).max(240) })).min(1).max(150),
    adjustment: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('amount'), value: money.refine(value => value > 0, 'Enter an amount greater than zero.') }),
      z.object({ kind: z.literal('percent'), value: z.number().positive().max(100).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'Use up to two decimal places.') }),
    ]).nullable().optional(),
  }).parse(input);
  return transaction(async session => {
    const record = await InvoiceModel.findById(value.billId).session(session).lean();
    if (!record) throw new ApiError(404, 'Bill not found.');
    const saved = (record.corrections ?? []).find((entry: { id: string }) => entry.id === value.id);
    if (saved) {
      if (saved.request !== JSON.stringify(value)) throw new ApiError(409, 'This correction was already submitted with different details.');
      const refund = await RefundModel.findById(value.id).session(session).lean();
      const order = await OrderModel.findById(record.orderId).session(session).lean();
      return { bill: record.correctedPayload ?? record.payload, refund: refund?.payload, order: order?.payload };
    }
    if ((record.correctionVersion ?? 0) !== value.version) throw conflict();
    const previous = (record.correctedPayload ?? record.payload) as Bill;
    if (previous.order.kind === 'Room booking' || previous.roomBooking) throw new ApiError(409, 'Open Room booking to correct this invoice.');
    if (previous.voided) throw new ApiError(409, 'A voided bill cannot be corrected.');
    const refunds = (await RefundModel.find({ billId: value.billId }).session(session).lean()).map(row => row.payload as Refund);
    if (refunds.some(row => row.cancelled)) throw new ApiError(409, 'A cancelled bill cannot be corrected.');
    const returned = refunds.reduce((sum, row) => sum + row.amount, 0);
    if (returned !== value.alreadyReturned) throw conflict();
    if (new Set(value.items.map(item => item.id)).size !== value.items.length) throw new ApiError(400, 'Combine duplicate dish rows.');
    if (value.items.some(item => (item.servedQuantity ?? 0) > item.quantity)) throw new ApiError(400, 'Served quantity cannot exceed ordered quantity.');
    const guestPhone = value.guestPhone === (previous.order.guestPhone ?? '') ? value.guestPhone : parseContactPhone(value.guestPhone);
    if (guestPhone === undefined) throw new ApiError(400, 'Enter a valid guest phone number with the country code for international numbers.');
    const stored = await OrderModel.findById(record.orderId).session(session).lean();
    if (!stored) throw new ApiError(409, 'The original order is unavailable.');
    const current = stored.payload as Visit;
    let guestId = current.guestId || previous.order.guestId;
    if (value.customer) {
      if (guestId && guestId !== value.customer.id) throw new ApiError(409, 'This bill already has a linked customer.');
      const customer = await CustomerModel.findOne({ _id: value.customer.id, ...(guestId === value.customer.id ? {} : { archivedAt: null }) }).select('name phone').session(session).lean();
      if (!customer) throw new ApiError(404, 'The selected customer is no longer available. Choose another customer.');
      if (customerBillDetailsDiffer(previous.order, customer) && !value.customer.confirmedDifferentDetails) {
        throw new ApiError(409, 'Confirm that this customer is correct for the bill.');
      }
      guestId = value.customer.id;
    }
    if (previous.roomFood && value.visitDetails && Object.keys(value.visitDetails).some(field => field !== 'covers')) {
      throw new ApiError(400, 'Only the guest count can be changed in room bill visit details.');
    }
    const roomFood = regroupRoomInvoice(previous, value.items, value.roomMeals);
    const order: Visit = { ...previous.order, ...value.visitDetails, guestId, items: value.items, guest: value.guest, guestPhone };
    const subtotal = totals(order.items, previous.taxRate).subtotal;
    if (value.adjustment === null) delete order.discount;
    else if (value.adjustment) {
      const previousDiscount = previous.order.discount;
      order.discount = previousDiscount?.kind === value.adjustment.kind && previousDiscount.value === value.adjustment.value
        ? { ...previousDiscount, subtotal }
        : { ...value.adjustment, subtotal, pending: false, reason: value.reason, approver: user.name };
    }
    else if (order.discount) order.discount = { ...order.discount, subtotal };
    if (order.discount) {
      const reduction = discountAmount(order.discount, subtotal);
      if (!Number.isSafeInteger(reduction) || reduction <= 0 || reduction > subtotal) throw new ApiError(400, 'Enter a reduction no higher than the dish subtotal.');
    }
    const target = payable(order, previous.taxRate);
    const previousTotal = payable(previous.order, previous.taxRate);
    if (!Number.isSafeInteger(target) || target < 0 || target > 999_999_999) throw new ApiError(400, 'Enter a valid bill total.');
    if (target === 0 && previousTotal !== 0) throw new ApiError(400, 'Use Record refund to return the full amount on a paid bill.');
    const paid = (previous.order.advance?.amount ?? 0) + sumPayments(previous.payments);
    const amountChanged = target !== previousTotal;
    const difference = amountChanged ? target - (paid - returned) : 0;
    if (difference && value.method === 'Card') throw new ApiError(400, 'Choose Cash or UPI.');
    if (difference !== value.confirmedDifference) throw new ApiError(409, 'The amount changed. Reopen the correction and review the difference.');
    const at = new Date().toISOString();
    let refund: Refund | undefined;
    let payments = [...previous.payments];
    if (difference > 0) payments.push({ amount: difference, method: value.method, date: serviceDay(), at });
    if (difference < 0) {
      const oldTotals = visitTotals(previous.order, previous.taxRate);
      const remainingSales = Math.max(0, oldTotals.total - refunds.reduce((sum, row) => sum + row.salesAmount, 0) + (previous.returnedSalesAtCorrection ?? 0));
      const salesAmount = Math.min(-difference, remainingSales);
      refund = { id: value.id, billId: value.billId, amount: -difference, salesAmount,
        taxAmount: remainingSales ? Math.round(oldTotals.tax * 2 * salesAmount / oldTotals.total) : 0,
        tipAmount: -difference - salesAmount, method: value.method, reason: value.reason, cancelled: false, at, actor: user.name };
      await RefundModel.create([{ _id: refund.id, billId: refund.billId, payload: refund }], { session });
    }
    let advance = order.advance;
    const paymentReversals = [...(current.paymentReversals ?? [])];
    if (value.paymentAllocation) {
      const allocationTarget = amountChanged ? target : paid - returned;
      if (!validBillPaymentAllocation(value.paymentAllocation, allocationTarget)) {
        throw new ApiError(400, 'Cash plus UPI must exactly equal the net amount paid on the corrected bill.');
      }
      const replacements = allocatedBillPayments(value.paymentAllocation, [...refunds, ...(refund ? [refund] : [])], serviceDay(), at);
      const existing = [...(advance ? [advance] : []), ...payments];
      const amountFor = (rows: typeof payments, method: string) => rows.filter(payment => payment.method === method).reduce((sum, payment) => sum + payment.amount, 0);
      if (['Cash', 'UPI', 'Card'].some(method => amountFor(existing, method) !== amountFor(replacements, method))) {
        // Reverse active receipts, including advances, rather than overwriting the audit trail.
        existing.forEach((payment, index) => paymentReversals.push({ id: value.id + '-' + index, payment,
          date: serviceDay(), at, reason: 'Payment method correction · ' + value.reason, actor: user.name,
          ...(advance && index === 0 ? { paymentType: 'Advance' as const } : {}) }));
        payments = replacements;
        advance = undefined;
      }
    }
    const bill: Bill = { ...previous, roomFood, order: { ...order, advance, payments, paymentReversals }, payments, correctionVersion: value.version + 1,
      returnedAtCorrection: amountChanged ? returned + (refund?.amount ?? 0) : previous.returnedAtCorrection ?? 0,
      returnedSalesAtCorrection: amountChanged ? refunds.reduce((sum, row) => sum + row.salesAmount, 0) + (refund?.salesAmount ?? 0) : previous.returnedSalesAtCorrection ?? 0,
      returnedTaxAtCorrection: amountChanged ? refunds.reduce((sum, row) => sum + row.taxAmount, 0) + (refund?.taxAmount ?? 0) : previous.returnedTaxAtCorrection ?? 0 };
    const entry = { id: value.id, request: JSON.stringify(value), reason: value.reason, actor: user.name, at,
      before: previous, after: bill, difference, method: value.method };
    await InvoiceModel.updateOne({ _id: record._id }, { $set: { correctedPayload: snapshot(bill), correctionVersion: bill.correctionVersion, ...(record.contactHistory ? { contactHistoryCustomer: guestId } : {}) },
      $push: { corrections: snapshot(entry) } }, { session });
    if (record.contactHistory) {
      if ((record.contactHistoryCustomer ?? previous.order.guestId) !== guestId) await queueCustomerHistory(record.contactHistoryCustomer ?? previous.order.guestId, session);
      await queueCustomerHistory(guestId, session);
    }
    const updated: Visit = { ...current, guestId, guest: order.guest, guestPhone, guestDetails: guestId || order.guest || guestPhone ? 'Collected' : current.guestDetails,
      items: order.items, discount: order.discount, advance, payments, paymentReversals, revision: stored.revision + 1, updatedAt: at,
      events: [...(current.events ?? []), event(user, 'Issued bill corrected', previous.id + ' · ' + value.reason)] };
    await OrderModel.updateOne({ _id: current.id }, { $set: { payload: snapshot(updated), revision: updated.revision,
      ...(stored.room ? { 'room.payments': snapshot(payments), 'room.paymentReversals': snapshot(paymentReversals), 'room.revision': updated.revision } : {}) } }, { session });
    await AuditModel.create([{ actor: user.name, action: 'Issued bill corrected', entityId: previous.id, detail: value.reason }], { session });
    return { bill, order: updated, refund };
  });
}
