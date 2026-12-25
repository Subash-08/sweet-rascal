import type { ClientSession } from 'mongoose';
import { CustomerModel, InvoiceModel, RefundModel } from './models';
import { contactVisit, type ContactVisit } from '../contact-history';
import type { Bill, Refund } from '../demo';

export async function queueCustomerHistory(id: string | undefined, session: ClientSession) {
  if (!id) return;
  await CustomerModel.updateOne({ _id: id, archivedAt: null, phone: { $nin: ['', null] } }, {
    $set: { sync: 'Sync pending' }, $unset: { syncConfirmedAt: 1 }, $inc: { revision: 1 },
  }, { session });
}

export async function customerContactVisits(id: string): Promise<ContactVisit[]> {
  // Only invoices issued after this feature is enabled participate. No silent historic backfill.
  const rows = await InvoiceModel.find({ contactHistory: true, $or: [
    { 'payload.order.guestId': id }, { 'correctedPayload.order.guestId': id }, { contactHistoryCustomer: id },
  ] }).select('_id payload correctedPayload contactHistoryCustomer').lean();
  const ids = rows.map(row => row._id);
  const refunds = ids.length ? await RefundModel.find({ billId: { $in: ids } }).select('billId payload').lean() : [];
  return rows.flatMap(row => {
    const bill = (row.correctedPayload ?? row.payload) as Bill;
    if ((row.contactHistoryCustomer ?? bill.order.guestId) !== id) return [];
    return [contactVisit(bill, refunds.filter(r => r.billId === row._id).map(r => r.payload as Refund))];
  }).sort((a, b) => a.sort.localeCompare(b.sort) || a.id.localeCompare(b.id));
}
