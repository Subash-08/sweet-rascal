import 'server-only';
import type { Bill, Role } from '../demo';

export function visibleBill<T extends Bill | undefined>(bill: T, role: Role): T {
  if (!bill || role === 'Owner' || bill.gstReview === undefined) return bill;
  const visible = { ...bill };
  delete visible.gstReview;
  return visible as T;
}
