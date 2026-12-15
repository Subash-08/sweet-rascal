import { type Bill, type Business, type Discount, type Guest, type Line, type OrderEvent, type Payment, type PaymentReversal, type RoomFoodGroup, discountAmount, emptyVisit, initialData, serviceDay, sumPayments, totals, visitTotals } from './demo';

export type RoomMeal = RoomFoodGroup & { table: string; tableReleased?: boolean; changeReason?: string; status: 'Draft' | 'Order taken' | 'Food served' };
export type RoomPayment = Payment & { id: string; at: string };
export type RoomFoodAccount = {
  id: string; revision?: number; room: string; guestId: string; guest: string; phone: string; guests: number;
  roundToRupee?: boolean;
  discount?: Discount;
  date: string; taxRate: number; business: Business; meals: RoomMeal[]; payments: RoomPayment[]; paymentReversals?: PaymentReversal[]; events: OrderEvent[]; bill?: Bill;
};
export type RoomFoodPreview = { version: 1; accounts: RoomFoodAccount[]; customers: Guest[] };
export const roomFoodPreviewKey = (scope: string) => 'sweet-rascal-room-food-ui-v1-' + scope;
export function readRoomFoodPreview(scope: string): RoomFoodPreview | undefined {
  const text = localStorage.getItem(roomFoodPreviewKey(scope));
  if (!text) return;
  const data = JSON.parse(text) as RoomFoodPreview;
  if (data?.version !== 1 || !Array.isArray(data.accounts) || !Array.isArray(data.customers) ||
    data.accounts.some(account => !Array.isArray(account?.meals) || !Array.isArray(account?.payments))) throw new Error('Invalid room food preview.');
  return data;
}
export const roomTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
export const roomEvent = (actor: string, action: string, detail = ''): OrderEvent => ({ id: crypto.randomUUID(), at: new Date().toISOString(), actor, action, detail });
export const roomItems = (account: RoomFoodAccount) => account.meals.filter(meal => meal.status !== 'Draft').flatMap(meal => meal.items);
export function roomBillItemGroups(groups: RoomFoodGroup[]) {
  const existing = new Map(groups.flatMap(group => group.items.map(item => [item.id, group.id] as const)));
  const groupIds = new Set(groups.map(group => group.id));
  return (itemId: string) => {
    const saved = existing.get(itemId);
    if (saved || !itemId.startsWith('room-add:')) return saved;
    const groupId = itemId.slice('room-add:'.length, itemId.lastIndexOf(':'));
    return groupIds.has(groupId) ? groupId : undefined;
  };
}
export const roomTotals = (account: RoomFoodAccount) => {
  const billed = account.bill;
  if (billed) {
    const amounts = visitTotals(billed.order, billed.taxRate);
    const paid = sumPayments(billed.payments) - (billed.returnedAtCorrection ?? 0);
    return { ...amounts, paid, balance: amounts.total - paid, roundToRupee: billed.order.roundToRupee };
  }
  const paid = sumPayments(account.payments);
  const items = roomItems(account);
  const exact = totals(items, account.taxRate, account.discount);
  const rounded = Math.round(exact.total / 100) * 100;
  // Avoid reopening a settled legacy balance or turning a valid payment into an overpayment.
  const legacySettlement = account.roundToRupee !== true && paid > 0 && (paid === exact.total || (paid < exact.total && paid > rounded));
  const roundToRupee = !legacySettlement;
  const amounts = roundToRupee ? totals(items, account.taxRate, account.discount, true) : exact;
  return { ...amounts, paid, balance: amounts.total - paid, roundToRupee };
};
export type RoomAdjustment = Pick<Discount, 'kind' | 'value' | 'reason'>;

export function roomAdjustmentNeedsReview(account: RoomFoodAccount, subtotal = roomTotals(account).subtotal) {
  return Boolean(account.discount && (account.discount.pending || account.discount.subtotal !== subtotal));
}

export function roomPriceAdjustment(account: RoomFoodAccount, input: RoomAdjustment | undefined, approver: string) {
  if (!input) return {};
  const { subtotal } = roomTotals(account);
  const reason = input.reason.trim();
  const saving = discountAmount(input, subtotal);
  if (!reason || reason.length > 240 || !Number.isFinite(input.value) || input.value <= 0 || !Number.isSafeInteger(saving) ||
    saving < 1 || saving > subtotal || input.kind === 'percent' && input.value > 100) {
    return { error: 'Enter a reason and a discount greater than zero and no higher than the subtotal.' };
  }
  const discount: Discount = { ...input, reason, subtotal, pending: false, approver };
  if (roomTotals({ ...account, discount }).balance < 0) return { error: 'Reverse excess recorded payments before applying this discount.' };
  return { discount };
}
export function roomInvoice(account: RoomFoodAccount, id: string): Bill {
  const savedMeals = account.meals.filter(meal => meal.status !== 'Draft').slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const grouped = new Map<string, RoomFoodGroup>();
  for (const meal of savedMeals) {
    const key = meal.date + ':' + meal.session;
    const group = grouped.get(key) ?? { id: key, date: meal.date, session: meal.session, time: meal.time, items: [] };
    group.items.push(...meal.items.map(line => ({ ...line, id: meal.id + ':' + line.id })));
    grouped.set(key, group);
  }
  const groups = Array.from(grouped.values());
  const items = groups.flatMap(meal => meal.items);
  return { id, date: serviceDay(), time: roomTime(), business: account.business, taxRate: account.taxRate,
    payments: account.payments.map(({ amount, method, date }) => ({ amount, method, date })),
    order: { ...emptyVisit('Staff'), id: account.id, date: account.date, time: groups[0]?.time ?? '', guestId: account.guestId,
      kind: 'Room guest food', roomLabel: account.room, guest: account.guest, guestPhone: account.phone, covers: account.guests, session: '', items, taxRate: account.taxRate, discount: account.discount, roundToRupee: roomTotals(account).roundToRupee, status: 'Billed', guestType: 'Room guest' },
    roomFood: { room: account.room, from: groups[0]?.date ?? account.date, to: groups.at(-1)?.date ?? account.date,
      groups: groups.map(({ id, date, time, session, items }) => ({ id, date, time, session, items })) } };
}
export function seedRoomFood(business: Business): RoomFoodPreview {
  const date = serviceDay();
  const customers: Guest[] = ['Ananya Raman', 'Karthik Kumar', 'Priya Nair'].map((name, i) => ({ id: 'room-sample-guest-' + i, name, phone: '', notes: '', companions: [], sync: 'No phone', assigned: 'Staff' }));
  const line = (id: string, name: string, price: number, quantity = 1): Line => ({ id, name, price, quantity });
  const meal = (id: string, session: string, time: string, items: Line[], status: RoomMeal['status'] = 'Food served'): RoomMeal => ({ id, date, session, time, items, table: '', status });
  const account = (i: number, room: string, meals: RoomMeal[]): RoomFoodAccount => ({ id: 'RF-PREVIEW-00' + (i + 1), room, guestId: customers[i].id, guest: customers[i].name,
    phone: '', guests: 2, date, taxRate: business.taxRate, business: structuredClone(business), meals, payments: [], events: [] });
  const a = account(0, 'Rose', [meal('a-breakfast', 'Breakfast', '08:30', [line('dosa', 'Egg dosa', 14000, 2), line('coffee', 'Filter coffee', 8000, 2)]), meal('a-lunch', 'Lunch', '13:15', [line('fish', 'Pan-fried fish', 48000), line('rice', 'Steamed rice', 9000, 2)], 'Order taken')]);
  a.payments = [{ id: 'sample-payment', amount: 20000, method: 'UPI', date, at: date + 'T04:00:00.000Z' }];
  const b = account(1, 'Fern', [meal('b-breakfast', 'Breakfast', '09:00', [line('coffee', 'Filter coffee', 8000, 2)], 'Draft')]);
  const c = account(2, 'Canopy', [meal('c-breakfast', 'Breakfast', '08:00', [line('dosa', 'Egg dosa', 14000, 2)])]);
  c.payments = [{ id: 'sample-paid', amount: roomTotals(c).total, method: 'Cash', date, at: date + 'T03:30:00.000Z' }];
  c.bill = roomInvoice(c, 'PREVIEW-RF-001');
  return { version: 1, customers, accounts: [a, b, c] };
}
export const roomSampleMenu = initialData.dishes;
