import type { Method } from './demo';
import type { BillStatus } from './history';

export type GstBill = {
  id: string;
  date: string;
  guest: string;
  service: string;
  status: BillStatus;
  methods: Method[];
  gstin: string;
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
};

export type GstSummary = Pick<GstBill, 'taxable' | 'cgst' | 'sgst' | 'inclusive' | 'charged'> & { total: number };
export type GstRegistrationSummary = GstSummary & { gstin: string };

export const gstPageSize = 20;
