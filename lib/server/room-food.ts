import 'server-only';
import { z } from 'zod';
import { type Bill, type Visit, emptyVisit, serviceDay } from '../demo';
import { visibleBill } from './bill-visibility';
import { type RoomFoodAccount, roomAdjustmentNeedsReview, roomEvent, roomInvoice, roomItems, roomPriceAdjustment, roomTotals } from '../room-food-preview';
import { ApiError, type WorkspaceUser } from './auth';
import { AuditModel, CounterModel, CustomerModel, InvoiceModel, OrderModel, RoomCommandModel } from './models';
import { business, catalog, day, line, transaction } from './operations';
import { parseContactPhone } from '../phone';
import { canManageBilling } from '../staff-access';

const key = z.string().max(100);
const reason = z.string().trim().min(1).max(240);
const details = z.object({
  room: z.string().trim().min(1).max(50), guest: z.string().trim().min(1).max(120),
  guestId: key, phone: z.string().trim().refine(phone => parseContactPhone(phone) !== undefined, 'Enter a valid phone number or leave it empty.'),
  guests: z.number().int().min(1).max(99),
});
const meal = z.object({
  id: z.string().uuid(), date: day, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  session: z.string().refine(value => ['Bed coffee', 'Breakfast', 'Brunch', 'Elevenses', 'Lunch', 'Lupper', 'High Tea', 'Supper', 'Dinner'].includes(value), 'Choose a valid meal session.'),
  table: key, status: z.enum(['Draft', 'Order taken', 'Food served']), items: z.array(line).min(1).max(150),
  changeReason: reason.optional().or(z.literal('')),
});
const command = z.object({
  requestId: z.string().uuid(), id: key.optional(), revision: z.number().int().nonnegative().optional(),
  data: z.discriminatedUnion('type', [
    z.object({ type: z.literal('open'), details }),
    z.object({ type: z.literal('details'), details, reason: reason.optional().or(z.literal('')) }),
    z.object({ type: z.literal('meal'), meal }),
    z.object({ type: z.literal('remove-meal'), mealId: key, reason }),
    z.object({ type: z.enum(['served', 'release']), mealId: key }),
    z.object({ type: z.literal('remove'), reason }),
    z.object({ type: z.literal('adjustment'), discount: z.object({ kind: z.enum(['percent', 'amount']), value: z.number().positive().max(999_999_999), reason }).optional() }),
    z.object({ type: z.literal('payment'), amount: z.number().int().positive().max(999_999_999), method: z.enum(['Cash', 'UPI', 'Card']) }),
    z.object({ type: z.literal('reverse-payment'), index: z.number().int().nonnegative(), reason }),
    z.object({ type: z.literal('issue'), confirmedServed: z.boolean(), gstReviewReason: z.string().trim().max(240).nullish() }),
  ]),
});
export type RoomAction = z.input<typeof command>['data'];
const clean = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function fail(message: string): never { throw new ApiError(409, message); }
function canRead(row: { status?: string | null; occupied?: boolean | null; room?: unknown }, user: WorkspaceUser) {
  const account = row.room as RoomFoodAccount;
  return canManageBilling(user.role, user.access) || row.status === 'Open' || row.occupied || account.bill?.date === serviceDay();
}

export async function readRoomFood(user: WorkspaceUser, id?: string) {
  const query = { room: { $exists: true }, status: { $ne: 'Cancelled' } };
  const active = [{ status: 'Open' }, { occupied: true }];
  const billed = { status: 'Billed', ...(!canManageBilling(user.role, user.access) ? { 'room.bill.date': serviceDay() } : {}) };
  const fields = 'room status occupied revision';
  const accountsByState = id
    ? [await OrderModel.find({ ...query, _id: id, $or: [...active, billed] }).select(fields).limit(1).lean()]
    : await Promise.all([
      OrderModel.find({ ...query, $or: active }).select(fields).lean(),
      OrderModel.find({ ...query, ...billed }).select(fields).sort({ 'room.bill.date': -1, updatedAt: -1 }).limit(50).lean(),
    ]);
  const rows = [...new Map(accountsByState.flat().map(row => [row._id, row])).values()].filter(row => canRead(row, user));
  const billedIds = rows.filter(row => row.status === 'Billed').map(row => row._id);
  const invoices = billedIds.length ? await InvoiceModel.find({ orderId: { $in: billedIds } }).select('orderId payload correctedPayload').lean() : [];
  const bills = new Map(invoices.map(row => [row.orderId, (row.correctedPayload ?? row.payload) as Bill]));
  const accounts = rows.map(row => {
    const account = row.room as RoomFoodAccount;
    const bill = bills.get(row._id ?? '');
    const guest = bill?.order;
    return { ...account, revision: row.revision, bill: visibleBill(bill, user.role), ...(guest && {
      guest: guest.guest || account.guest, phone: guest.guestPhone ?? account.phone,
      guestId: guest.guestId, guests: guest.covers,
    }) };
  });
  return { accounts };
}

export async function changeRoomFood(input: unknown, user: WorkspaceUser) {
  const request = command.parse(input);
  const action = request.data;
  return transaction(async session => {
    // Keep this cache inside the callback: transaction retries need a fresh snapshot.
    let menu: Awaited<ReturnType<typeof catalog>> | undefined;
    const loadMenu = async () => menu ??= await catalog(session);
    const signature = JSON.stringify(request);
    // Fetch the account and its retry receipt in one database round trip.
    // The receipt lookup uses its unique _id index and stays in this transaction.
    const fields = { room: 1, status: 1, occupied: 1, revision: 1, ...(action.type === 'release' ? { payload: 1 } : {}) };
    const [row] = request.id ? await OrderModel.aggregate<{
      _id: string; room?: unknown; status?: string; occupied?: boolean; revision?: number; payload?: unknown;
      command: { signature: string; orderId: string }[];
    }>([
      { $match: { _id: request.id } },
      { $project: fields },
      { $lookup: { from: RoomCommandModel.collection.name, pipeline: [
        { $match: { _id: request.requestId } }, { $project: { signature: 1, orderId: 1 } },
      ], as: 'command' } },
    ]).session(session) : [];
    const receipt = row ? row.command[0] : await RoomCommandModel.findById(request.requestId).session(session).lean();
    if (receipt) {
      if (receipt.signature !== signature) fail('This submission ID was already used.');
      const saved = row?._id === receipt.orderId ? row : await OrderModel.findById(receipt.orderId).select('room status occupied revision').session(session).lean();
      if (!saved?.room || saved.status !== 'Cancelled' && !canRead(saved, user)) fail('This food bill is no longer available.');
      const account = saved.room as RoomFoodAccount;
      return { account: { ...account, bill: visibleBill(account.bill, user.role), revision: saved.revision }, removed: saved.status === 'Cancelled' };
    }
    const saved = row?.room as RoomFoodAccount | undefined;
    if (action.type === 'open' ? Boolean(request.id) : !saved || !row || !canRead(row, user) || row.status === 'Cancelled') fail('This food bill is no longer available.');
    if (row && row.revision !== request.revision) fail('This food bill changed on another device. Refresh it and review before submitting again.');
    if (saved?.bill && action.type !== 'release') fail('This bill is already issued. Start a new food bill for later meals.');
    const now = new Date().toISOString();
    const account: RoomFoodAccount = saved ? clean(saved) : await (async () => {
      if (action.type !== 'open') fail('Open a food bill first.');
      const settings = await business(session);
      const sequence = await CounterModel.findByIdAndUpdate('room-' + serviceDay(), { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session }).lean();
      return { ...action.details, id: 'RF' + serviceDay().slice(2).replaceAll('-', '') + '-' + String(sequence!.value).padStart(3, '0'),
        date: serviceDay(), taxRate: settings.taxRate, roundToRupee: true, business: settings, meals: [], payments: [], events: [] };
    })();
    let label: string = action.type;
    let detail = account.room;
    let removed = false;
    if (action.type === 'open' || action.type === 'details') {
      if (action.details.guestId && action.details.guestId !== saved?.guestId &&
        !await CustomerModel.exists({ _id: action.details.guestId, archivedAt: null }).session(session)) fail('Choose an active customer or clear the selection.');
      const candidates = await OrderModel.find({ room: { $exists: true }, status: 'Open', _id: { $ne: account.id } }).select('room.room room.guest room.guestId').session(session).lean();
      if (candidates.some(candidate => {
        const other = candidate.room as RoomFoodAccount;
        const sameGuest = other.guestId && action.details.guestId ? other.guestId === action.details.guestId : other.guest.toLowerCase() === action.details.guest.toLowerCase();
        return sameGuest && other.room.toLowerCase() === action.details.room.toLowerCase();
      })) fail('This guest already has an open food bill for that room.');
      if (action.type === 'details' && account.meals.length && !action.reason) fail('Enter a reason for the change.');
      if (account.payments.length && action.details.guestId !== account.guestId) fail('The linked customer cannot change after a payment.');
      Object.assign(account, action.details, { phone: parseContactPhone(action.details.phone) ?? '' });
      label = action.type === 'open' ? 'Room food bill opened' : 'Room food guest details updated';
      detail = action.type === 'details' ? action.reason ?? '' : account.room;
    } else if (action.type === 'meal') {
      const next = action.meal;
      const previous = account.meals.find(item => item.id === next.id);
      if (next.date > serviceDay()) fail('Choose a meal date up to today.');
      if (new Set(next.items.map(item => item.id)).size !== next.items.length) fail('Combine duplicate dish rows.');
      if (previous && previous.status !== 'Draft' && !next.changeReason) fail('Enter a reason for changing the saved meal.');
      const menu = await loadMenu();
      const dishes = new Map(menu.dishes.map(dish => [dish.id, dish]));
      const previousItems = new Map(previous?.items.map(item => [item.id, item]));
      for (const item of next.items) {
        const old = previousItems.get(item.id);
        const dish = dishes.get(item.id);
        if (!old && !dish && !item.id.startsWith('special-')) fail('A selected dish is no longer on the menu.');
        if (dish && !dish.available && item.quantity > (old?.quantity ?? 0)) fail(dish.name + ' is sold out.');
        if (item.price !== (old?.price ?? dish?.price) && !item.priceReason?.trim()) fail('Enter a reason for the changed dish price.');
        item.name = old?.name ?? dish?.name ?? item.name;
      }
      const status = next.status === 'Draft' && (!previous || previous.status === 'Draft') ? 'Draft' : previous?.status === 'Food served' ? 'Food served' : 'Order taken';
      account.meals = [...account.meals.filter(item => item.id !== next.id), { ...next, status, tableReleased: previous?.table === next.table && previous?.tableReleased }];
      label = status === 'Draft' ? 'Room meal draft saved' : previous ? 'Room meal updated' : 'Room meal saved';
      detail = [next.date, next.session, next.changeReason].filter(Boolean).join(' · ');
    } else if ('mealId' in action) {
      const target = account.meals.find(item => item.id === action.mealId);
      if (!target) fail('Meal not found.');
      detail = target.session;
      if (action.type === 'remove-meal') {
        account.meals = account.meals.filter(item => item.id !== target.id);
        label = 'Room meal removed'; detail += ' · ' + action.reason;
      } else if (action.type === 'served') {
        if (target.status !== 'Order taken') fail('Save the meal before marking it served.');
        target.status = 'Food served'; label = 'Room meal served';
      } else {
        if (!target.table || target.tableReleased || target.status !== 'Food served') fail('This meal has no table to release.');
        target.tableReleased = true; label = 'Room meal table released';
      }
    } else if (action.type === 'adjustment') {
      if (!canManageBilling(user.role, user.access)) throw new ApiError(403, 'Billing access is required to change the price adjustment.');
      const adjustment = roomPriceAdjustment(account, action.discount, user.name);
      if (adjustment.error) fail(adjustment.error);
      account.discount = adjustment.discount;
      label = adjustment.discount ? 'Room food discount applied' : 'Room food discount removed';
      detail = adjustment.discount?.reason ?? saved?.discount?.reason ?? '';
    } else if (action.type === 'payment') {
      if (action.method === 'Card') throw new ApiError(400, 'Choose Cash or UPI.');
      if (roomAdjustmentNeedsReview(account)) fail('Review the price adjustment before recording payment.');
      const amounts = roomTotals(account);
      if (action.amount > amounts.balance) fail('Enter an amount up to the remaining balance.');
      if (account.payments.length >= 100) fail('This food bill has reached its payment entry limit.');
      account.roundToRupee = amounts.roundToRupee;
      account.payments.push({ id: request.requestId, amount: action.amount, method: action.method, date: serviceDay(), at: now });
      label = 'Room food payment recorded'; detail = action.method + ' · ₹' + (action.amount / 100).toFixed(2);
    } else if (action.type === 'reverse-payment') {
      if (!canManageBilling(user.role, user.access)) throw new ApiError(403, 'Billing access is required to reverse payments.');
      const payment = account.payments[action.index];
      if (!payment) fail('Payment not found. Refresh this bill.');
      account.payments.splice(action.index, 1);
      account.paymentReversals = [...(account.paymentReversals ?? []), { id: request.requestId, payment, date: serviceDay(), at: now, reason: action.reason, actor: user.name }];
      label = 'Room food payment reversed'; detail = action.reason;
    } else if (action.type === 'remove') {
      if (account.payments.length) fail('Reverse outstanding payments before cancelling this bill.');
      removed = true; label = 'Room food bill cancelled'; detail = action.reason;
    } else if (action.type === 'issue') {
      const amounts = roomTotals(account);
      if (roomAdjustmentNeedsReview(account, amounts.subtotal)) fail('Review the price adjustment before issuing.');
      if (account.meals.some(item => item.status === 'Draft')) fail('Review the draft meals before issuing. Save ordered meals or remove unused drafts.');
      if (!roomItems(account).length || amounts.balance !== 0) fail('Save at least one meal and settle the balance before issuing.');
      if (!action.confirmedServed && account.meals.some(item => item.status !== 'Food served')) fail('Confirm that the meals were served.');
      const settings = await business(session);
      if (process.env.MONGODB_DB?.trim() !== 'sweet_rascal_demo' && account.taxRate > 0 && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(settings.gstin)) {
        fail('The owner must save a valid GSTIN before issuing a taxable bill.');
      }
      account.business = { ...settings, taxRate: account.taxRate };
      const today = serviceDay();
      const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
      const series = String(year).slice(-2) + String(year + 1).slice(-2);
      const sequence = await CounterModel.findByIdAndUpdate('invoice-' + series, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session }).lean();
      if (sequence!.value > 999999) fail('Invoice series is full. Contact the owner.');
      const id = 'SR' + series + '/' + String(sequence!.value).padStart(6, '0');
      account.meals.forEach(item => { item.status = 'Food served'; });
      account.bill = roomInvoice(account, id);
      if (action.gstReviewReason !== undefined) account.bill.gstReview = action.gstReviewReason === null ? null : { at: now, by: user.name, reason: action.gstReviewReason };
      await InvoiceModel.create([{ _id: id, orderId: account.id, date: account.bill.date, payload: clean(account.bill) }], { session });
      label = 'Room food bill issued'; detail = id;
    }
    const held = removed ? [] : account.meals.filter(item => item.table && !item.tableReleased && item.status !== 'Draft').map(item => item.table);
    if (new Set(held).size !== held.length) fail('Finish dining before assigning that table to another meal.');
    if (held.length && (action.type === 'meal' || action.type === 'details')) {
      const menu = await loadMenu();
      const suitableTables = new Set(menu.tables.filter(table => table.seats >= account.guests).map(table => table.id));
      if (held.some(id => !suitableTables.has(id))) fail('Choose an existing dining table with enough seats.');
      if (await OrderModel.exists({ _id: { $ne: account.id }, $or: [{ occupied: true, table: { $in: held } }, { roomTables: { $in: held } }] }).session(session)) fail('A selected table is occupied. Choose another table.');
    }
    const totals = roomTotals(account);
    if (!Number.isSafeInteger(totals.total) || totals.total > 999_999_999 || account.meals.reduce((n, item) => n + item.items.length, 0) > 150) fail('Use at most 150 dish lines and check the total.');
    if (totals.balance < 0) fail('Recorded payments would exceed the revised total.');
    const revision = (row?.revision ?? -1) + 1;
    account.revision = revision;
    const previousOrder = row?.payload as Visit | undefined;
    const entry = roomEvent(user.name, label, detail);
    account.events.push(entry);
    const status = removed ? 'Cancelled' : account.bill ? 'Billed' : 'Open';
    const order: Visit = account.bill && previousOrder?.status === 'Billed'
      ? { ...previousOrder, revision, updatedAt: now, roomTables: held, events: [...(previousOrder.events ?? []), entry] }
      : { ...emptyVisit(user.role), id: account.id, kind: 'Room guest food', roomLabel: account.room, roomTables: held,
        date: account.date, time: account.meals[0]?.time ?? '', guest: account.guest, guestPhone: account.phone, guestId: account.guestId,
        covers: account.guests, items: roomItems(account), taxRate: account.taxRate, discount: account.discount, roundToRupee: totals.roundToRupee,
        payments: account.payments, paymentReversals: account.paymentReversals, events: account.events,
        status, revision, updatedAt: now };
    await OrderModel.updateOne({ _id: account.id }, { $set: { room: clean(account), payload: clean(order), status, roomTables: held,
      table: '', occupied: held.length > 0, revision } }, { upsert: true, session });
    await RoomCommandModel.create([{ _id: request.requestId, signature, orderId: account.id, expiresAt: new Date(Date.now() + 7 * 86400_000) }], { session });
    await AuditModel.create([{ actor: user.name, action: label, entityId: account.id, detail }], { session });
    return { account: { ...account, bill: visibleBill(account.bill, user.role) }, removed };
  });
}
