import { type Visit } from './demo';
import { indianPhoneDigits } from './indian-phone';

export const billVisitFields = [
  ['host', 'Name of host'],
  ['referral', 'Referred by'],
  ['pet', 'Pet name'],
  ['breed', 'Pet breed'],
  ['nativity', 'Place of origin'],
  ['hometown', 'From / hometown'],
  ['stay', 'Place of stay at Yercaud'],
] as const;

export type BillVisitDetails = Partial<Pick<Visit,
  typeof billVisitFields[number][0] | 'covers' | 'extraCovers' | 'time' | 'seatedAt' | 'session'>>;

export function customerBillDetailsDiffer(order: Visit, customer: { name: string; phone: string }) {
  return Boolean(
    (order.guest?.trim() && order.guest.trim().toLowerCase() !== customer.name.trim().toLowerCase()) ||
    (order.guestPhone?.trim() && indianPhoneDigits(order.guestPhone) !== indianPhoneDigits(customer.phone))
  );
}
