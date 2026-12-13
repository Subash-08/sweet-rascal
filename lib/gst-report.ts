import type { GstReview, Method } from './demo';
import type { BillStatus } from './history';

export type GstBill = {
  id: string;
  date: string;
  guest: string;
  service: string;
  status: BillStatus;
  methods: Method[];
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  inclusive: number;
  roundOff: number;
  tip: number;
  charged: number;
  returned: number;
  returnedTax: number;
  version: number;
  review?: GstReview | null;
  reviewIncluded: boolean;
};

export type GstSummary = Pick<GstBill, 'taxable' | 'cgst' | 'sgst' | 'inclusive' | 'charged'> & { total: number; marked: number };

export const gstPageSize = 20;
