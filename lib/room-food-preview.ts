import { type Bill, type Business, type Guest, type Line, type OrderEvent, type Payment, type PaymentReversal, type RoomFoodGroup, emptyVisit, initialData, serviceDay, sumPayments, totals, visitTotals } from './demo';

export type RoomMeal = RoomFoodGroup & { table: string; tableReleased?: boolean; changeReason?: string; status: 'Draft' | 'Order taken' | 'Food served' };
export type RoomPayment = Payment & { id: string; at: string };
export type RoomFoodAccount = {
  id: string; revision?: number; room: string; guestId: string; guest: string; phone: string; guests: number;
  roundToRupee?: boolean;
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
export const roomSession = () => { const hour = Number(roomTime().slice(0, 2)); return hour < 11 ? 'Breakfast' : hour < 17 ? 'Lunch' : 'Dinner'; };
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
  const amounts = billed ? visitTotals(billed.order, billed.taxRate) : totals(roomItems(account), account.taxRate, undefined, account.roundToRupee);
  const paid = billed ? sumPayments(billed.payments) - (billed.returnedAtCorrection ?? 0) : sumPayments(account.payments);
  return { ...amounts, paid, balance: amounts.total - paid };
};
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
      kind: 'Room guest food', roomLabel: account.room, guest: account.guest, guestPhone: account.phone, covers: account.guests, session: '', items, taxRate: account.taxRate, roundToRupee: account.roundToRupee, status: 'Billed', guestType: 'Room guest' },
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
