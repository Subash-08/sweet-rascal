import { bookingTotals } from '../modules/room-booking/booking-calculations';
import type { Booking } from '../modules/room-booking/booking-types';

export const roles = ['Owner', 'Staff'] as const;
export const customerPageSizes: readonly number[] = [15, 20, 30, 50];
export const defaultCustomerPageSize = 20;
export const returningVisitFields = ['hometown', 'pet', 'breed'] as const;
export type Role = typeof roles[number];
export const pages = ['Overview', 'Dining tables', 'Orders', 'Billing desk', 'Room guest food', 'Room booking', 'Bills', 'Payments', 'Customers', 'Menu', 'Reports', 'Activity', 'Staff & access', 'Settings', 'My profile'] as const;
export type Page = typeof pages[number];
export const rolePages: Record<Role, readonly Page[]> = {
  Owner: pages,
  Staff: ['Overview', 'Dining tables', 'Orders', 'Billing desk', 'Room guest food', 'Room booking', 'Bills', 'Customers', 'Menu', 'Settings', 'My profile'],
};
export const roleNames: Record<Role, string> = { Owner: 'Vishoo Kaliapa', Staff: 'Meera Rao' };
export const methods = ['Cash', 'UPI'] as const;
export type Method = typeof methods[number] | 'Card';
export type GstReview = { at: string; by: string; reason: string };
export const sessions = ['Bed coffee', 'Breakfast', 'Brunch', 'Elevenses', 'Lunch', 'Lupper', 'High Tea', 'Supper', 'Dinner'];

// Sweet Rascal service suggestions in IST. Dinner spans midnight until bed coffee.
const mealSessionStarts = ['05:00', '07:00', '10:00', '11:00', '12:00', '15:30', '16:30', '18:00', '19:30'];
export function mealSessionAt(time: string): string | undefined {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
  const index = mealSessionStarts.findLastIndex(start => time >= start);
  return sessions.at(index);
}
export const demoDay = '2026-11-13';
export const timeZone = 'Asia/Kolkata';
export const sweetRascalGstin = '33ABBPV9349P2ZS';
export const serviceDay = () => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export type PaymentReversal = { id: string; payment: Payment; date: string; at: string; reason: string; actor: string; paymentType?: 'Advance' };
export type Payment = { amount: number; method: Method; date: string; at?: string };
export const defaultDishTypes = ['Non-veg', 'Egg', 'Veg'] as const;
export type Dish = { id: string; name: string; category: string; price: number; available: boolean; kind: string; description: string };
export function catalogDishTypes(dishes: Dish[], saved?: string[]) {
  return saved ?? [...new Set([...defaultDishTypes, ...dishes.map(dish => dish.kind)])];
}
export type Line = { id: string; name: string; price: number; quantity: number; note?: string; priceReason?: string; servedQuantity?: number };
export type Guest = { customerGstin?: string; id: string; name: string; middleName?: string | null; surname?: string | null; phone: string; phoneOriginal?: string | null; notes: string; contactNote?: string; companions: {id?: string; name: string; surname?: string | null; phone: string; phoneOriginal?: string | null; saveToGoogle?: boolean; googleMode?: 'grouped' | 'separate' | 'none' | null}[]; sync: 'Synced' | 'Sync pending' | 'No phone'; syncConfirmedAt?: string; syncIssue?: string; assigned: Role; revision?: number; archivedAt?: string };
export const contactFullName = ({ name, middleName, surname }: { name: string; middleName?: string | null; surname?: string | null }) =>
  [name, middleName, surname].filter(Boolean).join(' ');
export function companionGoogleMode(companion: Guest['companions'][number]) {
  return companion.googleMode ?? (companion.saveToGoogle ? 'separate' : 'none');
}
export function googleContactsForGuest(guest: Pick<Guest, 'id' | 'name' | 'middleName' | 'surname' | 'phone' | 'contactNote'> & { companions: readonly Guest['companions'][number][] }) {
  return [
    ...(guest.phone ? [{ id: guest.id, name: guest.name, middleName: guest.middleName ?? undefined, surname: guest.surname ?? undefined, phone: guest.phone, note: guest.contactNote ?? '',
      additionalPhones: guest.companions.filter(person => companionGoogleMode(person) === 'grouped').map(({ name, phone }) => ({ name, phone })) }] : []),
    ...guest.companions.flatMap(person => companionGoogleMode(person) === 'separate' && person.id
      ? [{ id: person.id, name: person.name, surname: person.surname ?? undefined, phone: person.phone, note: '', additionalPhones: [] }] : []),
  ];
}
export type Table = { id: string; name: string; seats: number; area: string };
export type OrderEvent = { id: string; at: string; actor: string; action: string; detail?: string };
export type Visit = {
  revision?: number;
  taxRate?: number;
  roundToRupee?: boolean;
  tip?: number;
  kind?: 'Dine-in' | 'Parcel' | 'Room guest food' | 'Room booking'; roomBooking?: Booking; roomTables?: string[]; roomLabel?: string; guestPhone?: string; hometown?: string; stay?: string; nativity?: string;
  extraCovers?: number; guestType?: string; relationship?: string; rating?: string; blacklist?: boolean; pickupTime?: string;
  payments?: Payment[]; paymentReversals?: PaymentReversal[]; servedAt?: string; guestLeftAt?: string; takenAt?: string; updatedAt?: string;
  discount?: Discount; events?: OrderEvent[]; readyForBilling?: boolean; staffId?: string; guestDetails?: 'Pending' | 'Collected' | 'Skipped';
   id: string; source: 'Walk-in' | 'Phone pre-order' | 'Online'; guestId: string; guest: string; table: string; covers: number; session: string; date: string; time: string; host: string; referral: string; pet: string; breed: string; seatedAt: string; notes: string; assigned: Role; items: Line[]; advance?: Payment; status: 'Draft' | 'Open' | 'Upcoming' | 'Billed' | 'Cancelled' };
export type RoomFoodGroup = { id: string; date: string; session: string; time: string; items: Line[] };
export type Bill = { id: string; date: string; time: string; order: Visit; payments: Payment[]; voided?: boolean; business: Business; taxRate: number; tableName?: string; gstReview?: GstReview | null; correctionVersion?: number; returnedAtCorrection?: number; returnedSalesAtCorrection?: number; returnedTaxAtCorrection?: number; roomBooking?: Booking; roomFood?: { room: string; from: string; to: string; groups: RoomFoodGroup[] } };
export type Refund = { id: string; billId: string; amount: number; salesAmount: number; taxAmount: number; tipAmount: number; method: Method; reason: string; cancelled: boolean; at: string; actor: string };
export type Business = { name: string; address: string; phone: string; gstin: string; footer: string; taxRate: number; contactSync: boolean; staffDiscountLimit?: number; revision?: number };
export type Discount = { kind: 'percent' | 'amount'; value: number; reason: string; subtotal: number; approver?: string; pending: boolean };
export const defaultStaffDiscountLimit = 10;
export type Staff = { id: string; name: string; role: Role; active: boolean };
export type Database = { guests: Guest[]; dishes: Dish[]; categories: string[]; dishTypes?: string[]; tables: Table[]; orders: Visit[]; bills: Bill[]; business: Business; staff: Staff[]; refunds?: Refund[] };
export const refundTotal = (refunds: Refund[], billId: string) => refunds.filter(refund => refund.billId === billId).reduce((sum, refund) => sum + refund.amount, 0);
export const occupiesTable = (visit: Visit) => Boolean(visit.table) && visit.kind !== 'Parcel' && visit.kind !== 'Room booking' && !visit.guestLeftAt &&
  (visit.status === 'Draft' || visit.status === 'Open' || visit.status === 'Billed' && Boolean(visit.takenAt));
export const rupees = (paise: number, decimals = false) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: decimals || paise % 100 !== 0 ? 2 : 0, maximumFractionDigits: 2,
}).format(paise / 100);
export const shortDate = (day: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone }).format(new Date(day + 'T12:00:00+05:30'));
export const sumPayments = (payments: Payment[]) => payments.reduce((sum, payment) => sum + payment.amount, 0);
export const refundableBalance = (bill: Bill, returned: number) => Math.max(0, (bill.order.advance?.amount ?? 0) + sumPayments(bill.payments) - returned);
export function discountAmount(discount: Pick<Discount, 'kind' | 'value'>, subtotal: number) {
  return discount.kind === 'percent' ? Math.round(subtotal * discount.value / 100) : discount.value;
}
export function totals(items: Line[], taxRate: number, discount?: Discount, roundToRupee = false) {
  const subtotal = items.reduce((sum, line) => sum + line.quantity * line.price, 0);
  const saving = discount && !discount.pending && discount.subtotal === subtotal ? discountAmount(discount, subtotal) : 0;
  const net = subtotal - saving;
  const tax = Math.round(net * taxRate / 100);
  const beforeRounding = net + tax * 2;
  const total = roundToRupee ? Math.round(beforeRounding / 100) * 100 : beforeRounding;
  return { subtotal, saving, net, tax, roundOff: total - beforeRounding, total };
}
export function visitTotals(order: Visit, taxRate: number) {
  if (order.kind === 'Room booking' && order.roomBooking) {
    const booking = bookingTotals(order.roomBooking.invoice?.booking ?? order.roomBooking);
    return { subtotal: booking.base, saving: 0, net: booking.base, tax: booking.cgst, roundOff: 0, total: booking.total };
  }
  return totals(order.items, order.taxRate ?? taxRate, order.discount, order.roundToRupee);
}

export function payable(order: Visit, taxRate: number) {
  return visitTotals(order, taxRate).total + (order.tip ?? 0);
}
export function parseMoney(value: string) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value.trim())) return NaN;
  return Math.round(Number(value) * 100);
}
export function emptyVisit(role: Role, table = ''): Visit {
  return { id: '', source: 'Walk-in', guestId: '', guest: '', table, covers: 2, session: 'Lunch', date: demoDay, time: '', host: '', referral: '', pet: '', breed: '', seatedAt: '', notes: '', items: [], assigned: role, status: 'Open' };
}

const business: Business = {
  name: 'Sweet Rascal', address: '5 Lover’s Lane, Yercaud, Tamil Nadu 636601',
  phone: '+91 94437 00000', gstin: sweetRascalGstin,
  footer: 'Always welcome to your second home. Gramercy!', taxRate: 2.5, contactSync: true,
};
const dishes: Dish[] = [
  { id: 'fish', name: 'Pan-fried fish', category: 'Seafood', price: 48000, available: true, kind: 'Non-veg', description: 'Lime, herbs and house spices' },
  { id: 'prawns', name: 'Butter-fried prawns', category: 'Seafood', price: 42000, available: true, kind: 'Non-veg', description: 'Golden prawns with garlic butter' },
  { id: 'chicken', name: 'Home-style chicken curry', category: 'Mains', price: 34000, available: true, kind: 'Non-veg', description: 'Slow-cooked house curry' },
  { id: 'mutton', name: 'Jaffna mutton curry', category: 'Mains', price: 49000, available: true, kind: 'Non-veg', description: 'Pepper, curry leaves and toasted spices' },
  { id: 'grill', name: 'Grilled pepper chicken', category: 'Mains', price: 39000, available: false, kind: 'Non-veg', description: 'Black pepper and charred lime' },
  { id: 'dosa', name: 'Egg dosa', category: 'Sides', price: 14000, available: true, kind: 'Egg', description: 'Crisp dosa with a soft egg centre' },
  { id: 'rice', name: 'Steamed rice', category: 'Sides', price: 9000, available: true, kind: 'Veg', description: 'A bowl of fragrant rice' },
  { id: 'pudding', name: 'Caramel pudding', category: 'Desserts', price: 16000, available: true, kind: 'Egg', description: 'Silky custard and amber caramel' },
  { id: 'coffee', name: 'Filter coffee', category: 'Drinks', price: 8500, available: true, kind: 'Veg', description: 'South Indian filter coffee' },
  { id: 'lime', name: 'Fresh lime soda', category: 'Drinks', price: 9500, available: true, kind: 'Veg', description: 'Sweet, salted or mixed' },
];
const guests: Guest[] = [
  { id: 'g1', name: 'Ananya Raman', phone: '9000000101', notes: 'Prefers a shaded table.', companions: [{ name: 'Kiran Raman', phone: '9000000102' }], sync: 'Sync pending', assigned: 'Staff' },
  { id: 'g2', name: 'Rohan Menon', phone: '9000000103', notes: 'Likes the home-style chicken curry.', companions: [], sync: 'Sync pending', assigned: 'Staff' },
  { id: 'g3', name: 'Neha Shah', phone: '9000000104', notes: '', companions: [], sync: 'Sync pending', assigned: 'Staff' },
];
const retiredSampleGuests = new Set(['g4', 'g5']);
export const isRetiredSampleGuest = (id: string) => retiredSampleGuests.has(id);
export const isSampleGuest = (id: string) => /^g\d+$/.test(id);
const tables: Table[] = [
  { id: 't1', name: 'Xanadu', seats: 4, area: 'Garden' }, { id: 't2', name: 'Bonsai', seats: 2, area: 'Garden' },
  { id: 't3', name: 'Fern', seats: 4, area: 'Garden' }, { id: 't4', name: 'Canopy', seats: 6, area: 'Garden' },
  { id: 't5', name: 'The Veranda', seats: 6, area: 'Veranda' }, { id: 't6', name: 'Orchid', seats: 4, area: 'Veranda' },
  { id: 't7', name: 'Cedar', seats: 2, area: 'Veranda' }, { id: 't8', name: 'Lover’s Lane', seats: 4, area: 'Veranda' },
];
function line(index: number, quantity: number): Line {
  const dish = dishes[index];
  return { id: dish.id, name: dish.name, price: dish.price, quantity };
}
const openOrders: Visit[] = [
  { ...emptyVisit('Staff', 't1'), id: 'OR-021', guestId: 'g1', guest: 'Ananya Raman', time: '12:30', covers: 4, items: [line(0, 2), line(6, 2), line(7, 2)] },
  { ...emptyVisit('Staff', 't5'), id: 'OR-022', guestId: 'g2', guest: 'Rohan Menon', time: '13:15', covers: 5, items: [line(2, 3), line(5, 4), line(9, 2)], readyForBilling: true },
  { ...emptyVisit('Staff'), id: 'OR-023', guestId: 'g3', guest: 'Neha Shah', source: 'Phone pre-order', status: 'Upcoming', session: 'Dinner', time: '18:30', covers: 3, items: [line(1, 2), line(3, 1), line(6, 3)], advance: { amount: 50000, method: 'UPI', date: demoDay } },
  { ...emptyVisit('Staff', 't8'), id: 'OR-024', guest: 'Dev Iyer', source: 'Phone pre-order', status: 'Upcoming', session: 'Dinner', time: '19:45', covers: 4, items: [line(0, 2), line(2, 2)] },
];
const bills: Bill[] = Array.from({ length: 26 }, (_, index) => {
  const day = index < 8 ? 13 : 12 - Math.floor((index - 8) / 3);
  const date = '2026-11-' + String(day).padStart(2, '0');
  const guest = guests[(index + 4) % guests.length];
  const items = [line(index % 4, 1 + index % 3), line(5 + index % 4, 1 + index % 2)];
  const order: Visit = {
    ...emptyVisit(guest.assigned, tables[(index + 2) % tables.length].id),
    id: 'OR-H' + (26 - index), date, guest: guest.name, guestId: guest.id, guestPhone: guest.phone, items,
    time: ['13:40', '13:24', '13:10', '12:55', '12:35', '11:40', '10:30', '10:15'][index % 8],
    session: index % 7 < 5 ? 'Lunch' : index % 7 === 5 ? 'Brunch' : 'Breakfast',
    source: index % 3 === 0 ? 'Phone pre-order' : 'Walk-in', status: 'Billed',
  };
  return { id: 'SR-' + (153 - index), date, time: order.time, order, payments: [{ amount: totals(items, business.taxRate).total, method: methods[index % methods.length], date }], business, taxRate: business.taxRate, tableName: tables[(index + 2) % tables.length].name };
});
export const initialData: Database = {
  guests, dishes, categories: ['Seafood', 'Mains', 'Sides', 'Desserts', 'Drinks'], dishTypes: [...defaultDishTypes], tables,
  orders: [...openOrders, ...bills.map(bill => bill.order)], bills, business,
  staff: [...roles.map((role, index) => ({ id: 's' + index, name: roleNames[role], role, active: true })), { id: 's2', name: 'Arun Kumar', role: 'Staff', active: true }],
};
