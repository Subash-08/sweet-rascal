import 'server-only';
import { type Bill, type Visit, serviceDay } from '../demo';
import { canManageBilling } from '../staff-access';
import { ApiError, type WorkspaceUser } from './auth';
import { CatalogModel, InvoiceModel, OrderModel, RefundModel } from './models';
import { visibleBill } from './bill-visibility';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Match payable() for old orders as well as newly validated saves.
const positiveBillTotal = { $let: {
  vars: { subtotal: { $sum: { $map: { input: { $ifNull: ['$payload.items', []] }, as: 'line',
    in: { $multiply: ['$$line.price', '$$line.quantity'] } } } } },
  in: { $let: {
    vars: { net: { $subtract: ['$$subtotal', { $cond: [
      { $and: [{ $eq: ['$payload.discount.pending', false] }, { $eq: ['$payload.discount.subtotal', '$$subtotal'] }] },
      { $cond: [{ $eq: ['$payload.discount.kind', 'percent'] },
        { $floor: { $add: [{ $divide: [{ $multiply: ['$$subtotal', '$payload.discount.value'] }, 100] }, 0.5] } },
        '$payload.discount.value'] }, 0,
    ] }] } },
    in: { $let: {
      vars: { total: { $add: ['$$net', { $multiply: [2, { $floor: { $add: [
        { $divide: [{ $multiply: ['$$net', { $ifNull: ['$payload.taxRate', 0] }] }, 100] }, 0.5,
      ] } }] }] } },
      in: { $gt: [{ $add: [
        { $cond: ['$payload.roundToRupee', { $multiply: [100, { $floor: { $divide: [{ $add: ['$$total', 50] }, 100] } }] }, '$$total'] },
        { $ifNull: ['$payload.tip', 0] },
      ] }, 0] },
    } },
  } },
} };

export async function orderList(params: URLSearchParams, user: WorkspaceUser) {
  const status = params.get('status') || 'All orders';
  const sort = params.get('sort') || 'newest';
  const q = (params.get('q') || '').trim();
  const requested = Number(params.get('page') || 1);
  const pageSize = Number(params.get('pageSize') || 20);
  if (!['All orders', 'Draft', 'Open', 'Upcoming', 'Waiting for bill', 'Billed', 'Cancelled'].includes(status) ||
    !['oldest', 'newest', 'reference', 'reference-desc', 'guest', 'guest-desc'].includes(sort) || q.length > 80 || ![20, 50].includes(pageSize) || !Number.isSafeInteger(requested) || requested < 1) {
    throw new ApiError(400, 'Check the order filters and page number.');
  }
  const conditions: Record<string, unknown>[] = [{ 'payload.kind': { $ne: 'Room booking' } }];
  if (!canManageBilling(user.role, user.access)) {
    const issuedToday = await InvoiceModel.find({ date: serviceDay() }).select('orderId').maxTimeMS(5000).lean();
    conditions.push({ $or: [
      { status: { $in: ['Draft', 'Open', 'Upcoming'] } }, { occupied: true }, { 'payload.date': serviceDay() },
      { _id: { $in: issuedToday.map(bill => bill.orderId) } },
    ] });
  }
  if (status === 'Waiting for bill') conditions.push({ 'payload.readyForBilling': true, status: { $nin: ['Billed', 'Cancelled'] }, $expr: positiveBillTotal });
  else if (status !== 'All orders') conditions.push({ status });
  if (q) {
    const pattern = escapeRegex(q);
    const menu = await CatalogModel.findById('restaurant').select('payload.tables').lean();
    const tableIds = (menu?.payload?.tables ?? []).filter((table: { name: string }) => table.name.toLowerCase().includes(q.toLowerCase()))
      .map((table: { id: string }) => table.id);
    const billMatches = /^SR/i.test(q) ? await InvoiceModel.find({ _id: { $regex: '^' + pattern, $options: 'i' } }).select('orderId').maxTimeMS(5000).lean() : [];
    conditions.push({ $or: [
      ...['_id', 'payload.guest', 'payload.guestPhone', 'payload.kind', 'payload.roomLabel'].map(field => ({ [field]: { $regex: pattern, $options: 'i' } })),
      ...(tableIds.length ? [{ table: { $in: tableIds } }] : []),
      ...(billMatches.length ? [{ _id: { $in: billMatches.map(bill => bill.orderId) } }] : []),
    ] });
  }
  const filter = conditions.length ? { $and: conditions } : {};
  const direction = sort === 'oldest' ? 1 : -1;
  const ordering: Record<string, 1 | -1> = sort.startsWith('reference') ? { _id: sort === 'reference' ? 1 : -1 }
    : sort.startsWith('guest') ? { 'payload.guest': sort === 'guest' ? 1 : -1, _id: 1 }
      : { 'payload.date': direction, 'payload.time': direction, _id: direction };
  const read = (page: number) => OrderModel.find(filter).select('payload').sort(ordering)
    .skip((page - 1) * pageSize).limit(pageSize).maxTimeMS(5000).lean();
  const count = OrderModel.countDocuments(filter).maxTimeMS(5000);
  if (!conditions.length) count.hint('_id_');
  const [total, first] = await Promise.all([count, Number.isSafeInteger((requested - 1) * pageSize) ? read(requested) : undefined]);
  const pageCount = Math.ceil(total / pageSize);
  const page = Math.min(requested, pageCount || 1);
  const rows = total ? page === requested && first ? first : await read(page) : [];
  const ids = rows.map(row => row._id);
  const invoices = ids.length ? await InvoiceModel.find({ orderId: { $in: ids } }).select('payload correctedPayload').maxTimeMS(5000).lean() : [];
  const bills = invoices.map(row => visibleBill((row.correctedPayload ?? row.payload) as Bill, user.role));
  const refunds = bills.length ? await RefundModel.find({ billId: { $in: bills.map(bill => bill.id) }, 'payload.cancelled': true }).select('payload').maxTimeMS(5000).lean() : [];
  return { orders: rows.map(row => row.payload as Visit), bills, refunds: refunds.map(row => row.payload), total, page, pageCount, pageSize };
}
