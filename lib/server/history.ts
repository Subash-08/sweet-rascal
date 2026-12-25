import 'server-only';
import { csvResponse, xlsxResponse } from './tabular-export';
import { visibleBill } from './bill-visibility';
import { createHash } from 'node:crypto';
import type { PipelineStage } from 'mongoose';
import { ApiError, type WorkspaceUser } from './auth';
import { InvoiceModel, OrderModel, RefundModel } from './models';
import { occupiesTable, serviceDay, type Bill, type Visit } from '../demo';
import { dailyHeadline, dayOffset } from '../history';
import type { DailyReportResponse, HistoryResource, HistoryResponse, HistoryRow, HistorySort, OverviewResponse } from '../history';
import { canManageBilling } from '../staff-access';

const pageSize = 20;
const resources = ['bills', 'sales', 'refunds', 'activity', 'payments'] as const;
const sorts = ['newest', 'oldest', 'amount-desc', 'amount-asc', 'guest'] as const;
type Filters = { resource: HistoryResource; from: string; to: string; q: string; service: string; method: string; status: string; sort: HistorySort; customer: string; staff?: string; refundType?: string };
type CursorRow = HistoryRow & { _key: number | string };
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
const utcStart = (day: string) => new Date(day + 'T00:00:00+05:30').toISOString();
const serviceDate = (path: string) => ({ $dateToString: { date: { $toDate: path }, format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } });
const findCancellation: PipelineStage.Lookup = { $lookup: { from: RefundModel.collection.name, localField: '_id', foreignField: 'billId',
  pipeline: [{ $match: { 'payload.cancelled': true } }, { $limit: 1 }, { $project: { _id: 1 } }], as: '_cancellation' } };
const guestCount = { $add: [{ $ifNull: ['$payload.order.covers', 0] }, { $ifNull: ['$payload.order.extraCovers', 0] }] };
const guestsPerBill = { $cond: [{ $in: ['$payload.order.kind', ['Parcel', 'Room booking']] }, 0, guestCount] };

function filters(params: URLSearchParams, user: WorkspaceUser): Filters {
  const today = serviceDay();
  const manageBilling = canManageBilling(user.role, user.access);
  const value = {
    resource: params.get('resource') || 'bills', from: params.get('from') || (manageBilling ? today.slice(0, 8) + '01' : today),
    to: params.get('to') || today, q: (params.get('q') || '').trim(), service: params.get('service') || 'all',
    method: params.get('method') || 'all', status: params.get('status') || 'all', sort: params.get('sort') || 'newest', customer: params.get('customer') || '',
  };
  if (!resources.includes(value.resource as HistoryResource) || !sorts.includes(value.sort as HistorySort)) throw new ApiError(400, 'Choose a valid report and sort order.');
  if (user.role !== 'Owner' && value.resource !== 'bills' && !(user.access === 'billing' && value.resource === 'payments')) throw new ApiError(403, 'This account cannot open that report.');
  if (!validDay(value.from) || !validDay(value.to) || value.from > value.to) throw new ApiError(400, 'Choose a valid start date on or before the end date.');
  if (Date.parse(value.to) - Date.parse(value.from) > 365 * 86_400_000) throw new ApiError(400, 'Choose up to 366 days at a time.');
  if (!manageBilling && (value.from !== today || value.to !== today)) throw new ApiError(403, 'This account can only view today’s bill and payment history.');
  if (value.q.length > 80 || !['all', 'Dine-in', 'Parcel', 'Room guest food', 'Room booking'].includes(value.service) || !['all', 'Cash', 'UPI', 'Card'].includes(value.method) ||
    !['all', 'Paid', 'Part refunded', 'Refunded', 'Cancelled', 'Voided'].includes(value.status)) throw new ApiError(400, 'Check the search and filters.');
  if (value.resource === 'activity') { value.method = 'all'; if (!['newest', 'oldest'].includes(value.sort)) throw new ApiError(400, 'Sort activity by time.'); }
  if (value.customer && (!/^[a-z\d-]{1,100}$/i.test(value.customer) || !['bills', 'sales'].includes(value.resource))) throw new ApiError(400, 'Choose a valid customer in bill history.');
  const staff = value.resource === 'activity' ? params.get('staff')?.trim() : '';
  const refundType = value.resource === 'refunds' ? params.get('refundType') : null;
  if ((staff?.length ?? 0) > 80 || (refundType && !['refund', 'cancellation'].includes(refundType))) throw new ApiError(400, 'Check the report filters.');
  return { ...value, ...(staff ? { staff } : {}), ...(refundType ? { refundType } : {}) } as Filters;
}

/** Math.round(nonnegative paise) uses half-up rounding. MongoDB $round uses
 * bankers rounding, so use floor(x + .5) to match the shared billing domain. */
export function financialStages(): PipelineStage[] {
  return [
    { $set: { _subtotal: { $sum: { $map: { input: '$payload.order.items', as: 'line', in: { $multiply: ['$$line.price', '$$line.quantity'] } } } } } },
    { $set: { _saving: { $cond: [{ $and: [{ $eq: ['$payload.order.discount.pending', false] }, { $eq: ['$payload.order.discount.subtotal', '$_subtotal'] }] },
      { $cond: [{ $eq: ['$payload.order.discount.kind', 'percent'] }, { $floor: { $add: [{ $divide: [{ $multiply: ['$_subtotal', '$payload.order.discount.value'] }, 100] }, 0.5] } }, '$payload.order.discount.value'] }, 0] } } },
    { $set: { _net: { $subtract: ['$_subtotal', '$_saving'] }, _tip: { $ifNull: ['$payload.order.tip', 0] } } },
    { $set: { _tax: { $floor: { $add: [{ $divide: [{ $multiply: ['$_net', '$payload.taxRate'] }, 100] }, 0.5] } } } },
    { $set: { _sales: { $add: ['$_net', { $multiply: ['$_tax', 2] }] } } },
    { $set: { _sales: { $cond: [{ $eq: ['$payload.order.roundToRupee', true] },
      { $multiply: [100, { $floor: { $divide: [{ $add: ['$_sales', 50] }, 100] } }] }, '$_sales'] } } },
    // Accommodation is priced GST-inclusive. Recover the issued CGST from the rounded
    // inclusive amount to avoid a one-paise difference when taxing the projected base.
    { $set: { _tax: { $cond: [
      { $eq: ['$payload.order.kind', 'Room booking'] },
      { $floor: { $add: [{ $divide: [{ $multiply: ['$_sales', '$payload.taxRate'] }, { $add: [100, { $multiply: ['$payload.taxRate', 2] }] }] }, 0.5] } },
      '$_tax',
    ] } } },
    { $set: { _net: { $cond: [{ $eq: ['$payload.order.kind', 'Room booking'] }, { $subtract: ['$_sales', { $multiply: ['$_tax', 2] }] }, '$_net'] },
      _total: { $add: ['$_sales', '$_tip'] } } },
  ];
}
export function billStatusStages(idField: string, totalField: string, voided: object): (PipelineStage.Lookup | PipelineStage.Set)[] {
  return [
    { $lookup: { from: RefundModel.collection.name, localField: idField, foreignField: 'billId', pipeline: [
      { $group: { _id: null, amount: { $sum: '$payload.amount' }, sales: { $sum: '$payload.salesAmount' }, tax: { $sum: '$payload.taxAmount' }, cancelled: { $max: '$payload.cancelled' } } },
    ], as: '_refunds' } },
    { $set: { _returned: { $ifNull: [{ $arrayElemAt: ['$_refunds.amount', 0] }, 0] }, _cancelled: { $ifNull: [{ $arrayElemAt: ['$_refunds.cancelled', 0] }, false] } } },
    { $set: { _statusReturned: { $cond: [
      { $eq: ['$payload.order.kind', 'Room booking'] },
      { $ifNull: [{ $arrayElemAt: ['$_refunds.sales', 0] }, 0] },
      '$_returned',
    ] } } },
    { $set: { status: { $switch: { branches: [
      { case: voided, then: 'Voided' }, { case: '$_cancelled', then: 'Cancelled' },
      { case: { $and: [{ $gt: ['$_statusReturned', 0] }, { $gte: ['$_statusReturned', totalField] }] }, then: 'Refunded' },
      { case: { $gt: ['$_statusReturned', 0] }, then: 'Part refunded' },
    ], default: 'Paid' } } } },
  ];
}
function billBase(value: Filters, withStatus = true, preview = false): PipelineStage[] {
  const match: Record<string, unknown> = value.from ? { date: { $gte: value.from, $lte: value.to } } : {};
  if (value.resource === 'sales') match['payload.voided'] = { $ne: true };
  if (value.service !== 'all') match['payload.order.kind'] = value.service === 'Dine-in' ? { $in: ['Dine-in', null] } : value.service;
  if (value.method !== 'all') match.$or = [{ 'payload.payments.method': value.method }, { 'payload.order.advance.method': value.method }];
  if (value.q) match.$and = [{ $or: [{ _id: { $regex: escapeRegex(value.q), $options: 'i' } }, { 'payload.order.guest': { $regex: escapeRegex(value.q), $options: 'i' } }, { 'payload.roomFood.room': { $regex: escapeRegex(value.q), $options: 'i' } }, { 'payload.roomBooking.roomName': { $regex: escapeRegex(value.q), $options: 'i' } }] }];
  const pipeline: PipelineStage[] = [{ $match: value.from ? { date: { $gte: value.from, $lte: value.to } } : {} },
    { $set: { payload: { $ifNull: ['$correctedPayload', '$payload'] } } }, { $match: match }];
  if (preview) {
    pipeline.unshift({ $match: { $or: [{ 'payload.order.guestId': value.customer }, { 'correctedPayload.order.guestId': value.customer }] } });
    pipeline.push({ $match: { 'payload.order.guestId': value.customer } });
    pipeline.push({ $unionWith: { coll: OrderModel.collection.name, pipeline: [
      { $match: { 'payload.guestId': value.customer, status: 'Billed' } },
      { $lookup: { from: InvoiceModel.collection.name, localField: '_id', foreignField: 'orderId',
        pipeline: [{ $match: { ...match, 'payload.order.guestId': { $in: ['', null] } } }], as: 'invoice' } },
      { $unwind: '$invoice' },
      { $replaceWith: '$invoice' },
    ] } }, { $group: { _id: '$_id', invoice: { $first: '$$ROOT' } } },
    { $replaceWith: '$invoice' }, { $sort: { date: -1, _id: -1 } }, { $limit: 5 });
  } else if (value.customer) pipeline.push(
    { $lookup: { from: OrderModel.collection.name, localField: 'orderId', foreignField: '_id',
      pipeline: [{ $match: { 'payload.guestId': value.customer } }, { $project: { _id: 1 } }], as: '_customerOrders' } },
    { $match: { $or: [{ 'payload.order.guestId': value.customer }, { '_customerOrders.0': { $exists: true } }] } },
  );
  pipeline.push({ $set: { _corrected: { $ne: [{ $ifNull: ['$correctedPayload', null] }, null] }, payload: { $ifNull: ['$correctedPayload', '$payload'] } } }, ...financialStages());
  pipeline.push(
    { $set: {
      _sales: { $add: ['$_sales', { $cond: ['$_corrected', { $ifNull: ['$payload.returnedSalesAtCorrection', 0] }, 0] }] },
      _tax: { $add: ['$_tax', { $cond: ['$_corrected', { $divide: [{ $ifNull: ['$payload.returnedTaxAtCorrection', 0] }, 2] }, 0] }] },
      _total: { $add: ['$_total', { $cond: ['$_corrected', { $ifNull: ['$payload.returnedAtCorrection', 0] }, 0] }] },
    } }
  );
  if (withStatus) pipeline.push(...billStatusStages('_id', '$_total', { $eq: ['$payload.voided', true] }));
  if (withStatus && value.status !== 'all') pipeline.push({ $match: { status: value.status } });
  return pipeline;
}
function pipelineFor(value: Filters, preview = false, deferBillStatus = false): PipelineStage[] {
  let pipeline: PipelineStage[];
  if (value.resource === 'bills' || value.resource === 'sales') {
    const voided = { $eq: ['$payload.voided', true] };
    pipeline = [...billBase(value, !deferBillStatus, preview), { $project: { _id: 0, id: '$_id', billId: '$_id', orderId: '$orderId', date: 1, time: '$payload.time',
      guest: { $ifNull: ['$payload.order.guest', ''] }, kind: { $ifNull: ['$payload.order.kind', 'Dine-in'] },
      total: '$_total', sales: { $cond: [voided, 0, '$_sales'] },
      gst: { $cond: [voided, 0, { $multiply: ['$_tax', 2] }] },
      tip: { $cond: [voided, 0, '$_tip'] }, status: deferBillStatus ? { $cond: [voided, 'Voided', 'Paid'] } : '$status' } }];
  } else if (value.resource === 'refunds') {
    pipeline = [
      { $match: { 'payload.at': { $gte: utcStart(value.from), $lt: utcStart(dayOffset(value.to, 1)) },
        ...(value.method !== 'all' ? { 'payload.method': value.method } : {}),
        ...(value.refundType ? { 'payload.cancelled': value.refundType === 'cancellation' ? true : { $ne: true } } : {}) } },
      { $lookup: { from: InvoiceModel.collection.name, localField: 'billId', foreignField: '_id', pipeline: [
        { $project: { _id: 0, guest: { $ifNull: ['$correctedPayload.order.guest', '$payload.order.guest'] },
          kind: { $ifNull: ['$correctedPayload.order.kind', '$payload.order.kind'] } } },
      ], as: '_invoice' } },
      // A returned room deposit can precede invoice issuance.
      { $lookup: { from: OrderModel.collection.name, localField: 'billId', foreignField: '_id', pipeline: [
        { $match: { 'payload.kind': 'Room booking' } },
        { $project: { _id: 1, guest: '$payload.guest', kind: '$payload.kind' } },
      ], as: '_bookingOrder' } },
      { $project: { _id: 0, id: '$_id',
        billId: { $cond: [{ $gt: [{ $size: '$_bookingOrder' }, 0] }, '$$REMOVE', '$billId'] },
        orderId: { $arrayElemAt: ['$_bookingOrder._id', 0] },
        at: '$payload.at', date: serviceDate('$payload.at'),
        guest: { $ifNull: [{ $arrayElemAt: ['$_invoice.guest', 0] }, { $arrayElemAt: ['$_bookingOrder.guest', 0] }, ''] },
        kind: { $ifNull: [{ $arrayElemAt: ['$_invoice.kind', 0] }, { $arrayElemAt: ['$_bookingOrder.kind', 0] }, 'Dine-in'] },
        amount: '$payload.amount', salesAmount: '$payload.salesAmount', taxAmount: '$payload.taxAmount', tipAmount: '$payload.tipAmount',
        method: '$payload.method', reason: '$payload.reason', cancelled: '$payload.cancelled', actor: '$payload.actor' } },
    ];
  } else if (value.resource === 'activity') {
    const range = { $gte: utcStart(value.from), $lt: utcStart(dayOffset(value.to, 1)) };
    const legacyAdjustment = { $regexMatch: { input: { $ifNull: ['$payload.events.action', ''] }, regex: '^Tip (set|removed)( |$)' } };
    pipeline = [
      { $match: { 'payload.events.at': range } }, { $unwind: '$payload.events' }, { $match: { 'payload.events.at': range,
        ...(value.staff ? { 'payload.events.actor': { $regex: escapeRegex(value.staff), $options: 'i' } } : {}) } },
      { $project: { _id: 0, id: '$payload.events.id', orderId: '$_id', date: serviceDate('$payload.events.at'), at: '$payload.events.at',
        guest: { $ifNull: ['$payload.guest', ''] }, kind: { $ifNull: ['$payload.kind', 'Dine-in'] }, actor: '$payload.events.actor',
        action: { $cond: [legacyAdjustment, 'Payment adjustment', '$payload.events.action'] },
        detail: { $cond: [legacyAdjustment, '$$REMOVE', '$payload.events.detail'] } } },
    ];
  } else {
    const range = { $gte: value.from, $lte: value.to };
    const bookingPaymentField = (id: string, field: 'kind' | 'at') => ({
      $arrayElemAt: [{ $map: {
        input: { $filter: { input: { $ifNull: ['$payload.roomBooking.payments', []] }, as: 'bookingPayment', cond: { $eq: ['$$bookingPayment.id', id] } } },
        as: 'bookingPayment', in: '$$bookingPayment.' + field,
      } }, 0],
    });
    const paymentType = (id: string, amount: string) => ({
      $cond: [{ $eq: ['$payload.kind', 'Room booking'] }, {
        $switch: { branches: [
          { case: { $lt: [amount, 0] }, then: 'Return' },
          { case: { $eq: [bookingPaymentField(id, 'kind'), 'advance'] }, then: 'Advance' },
        ], default: 'Room payment' },
      }, 'Payment'],
    });
    pipeline = [
      { $match: { $or: [{ 'payload.payments.date': range }, { 'payload.advance.date': range }, { 'payload.paymentReversals.date': range }, { 'payload.paymentReversals.payment.date': range }] } },
      { $set: { _payments: { $concatArrays: [
        { $cond: [{ $gt: ['$payload.advance.amount', 0] }, [{ amount: '$payload.advance.amount', method: '$payload.advance.method', date: '$payload.advance.date', at: '$payload.advance.at', type: 'Advance' }], []] },
        { $map: { input: { $ifNull: ['$payload.payments', []] }, as: 'payment', in: { id: '$$payment.id', amount: '$$payment.amount', method: '$$payment.method', date: '$$payment.date', at: '$$payment.at', type: paymentType('$$payment.id', '$$payment.amount') } } },
        { $map: { input: { $ifNull: ['$payload.paymentReversals', []] }, as: 'entry', in: { id: '$$entry.id', amount: '$$entry.payment.amount', method: '$$entry.payment.method', date: '$$entry.payment.date', at: '$$entry.payment.at', type: { $ifNull: ['$$entry.paymentType', paymentType('$$entry.id', '$$entry.payment.amount')] } } } },
        { $map: { input: { $ifNull: ['$payload.paymentReversals', []] }, as: 'entry', in: { amount: { $multiply: ['$$entry.payment.amount', -1] }, method: '$$entry.payment.method', date: '$$entry.date', at: '$$entry.at', type: 'Reversal', reason: '$$entry.reason' } } },
      ] } } },
      { $unwind: { path: '$_payments', includeArrayIndex: '_paymentIndex' } },
      { $match: { '_payments.date': range, ...(value.method !== 'all' ? { '_payments.method': value.method } : {}) } },
      { $lookup: { from: InvoiceModel.collection.name, localField: '_id', foreignField: 'orderId', pipeline: [{ $project: { _id: 1 } }], as: '_invoice' } },
      { $project: { _id: 0, id: { $concat: ['$_id', '-', { $toString: '$_paymentIndex' }] }, orderId: '$_id', billId: { $arrayElemAt: ['$_invoice._id', 0] },
        date: '$_payments.date',
        at: { $ifNull: ['$_payments.at', { $cond: [
          { $and: [{ $eq: ['$payload.kind', 'Room booking'] }, { $ne: [{ $ifNull: ['$_payments.id', null] }, null] }] },
          bookingPaymentField('$_payments.id', 'at'), '$$REMOVE',
        ] }] },
        guest: { $ifNull: ['$payload.guest', ''] }, kind: { $ifNull: ['$payload.kind', 'Dine-in'] },
        amount: '$_payments.amount', method: '$_payments.method', paymentType: '$_payments.type', reason: '$_payments.reason' } },
    ];
  }
  if (!['bills', 'sales'].includes(value.resource)) {
    if (value.service !== 'all') pipeline.push({ $match: { kind: value.service } });
    if (value.q) pipeline.push({ $match: { $or: ['id', 'billId', 'orderId', 'guest', 'actor', 'action', 'detail', 'reason'].map(field => ({ [field]: { $regex: escapeRegex(value.q), $options: 'i' } })) } });
  }
  const key = value.sort.startsWith('amount') ? { $ifNull: ['$total', { $ifNull: ['$amount', 0] }] } : value.sort === 'guest' ? { $toLower: '$guest' }
    : value.resource === 'payments' ? { $concat: ['$date', '|', {
      $dateToString: { date: { $convert: { input: '$at', to: 'date', onError: null, onNull: null } }, onNull: '', format: '%Y-%m-%dT%H:%M:%S.%LZ' },
    }] } : { $ifNull: ['$at', '$date'] };
  pipeline.push({ $set: { _key: key } });
  return pipeline;
}
function modelFor(resource: HistoryResource) {
  return resource === 'bills' || resource === 'sales' ? InvoiceModel : resource === 'refunds' ? RefundModel : OrderModel;
}
const fingerprint = (value: Filters) => createHash('sha256').update(JSON.stringify(value))
  .update(value.resource === 'payments' && (value.sort === 'newest' || value.sort === 'oldest') ? ':payment-time' : '').digest('base64url').slice(0, 22);
function encode(row: CursorRow, value: Filters) { return Buffer.from(JSON.stringify({ key: row._key, id: row.id, filter: fingerprint(value) })).toString('base64url'); }
function seek(params: URLSearchParams, value: Filters) {
  const token = params.get('after') || params.get('before');
  if (params.has('after') && params.has('before')) throw new ApiError(400, 'Choose one page direction.');
  const direction = value.sort === 'newest' || value.sort === 'amount-desc' ? -1 : 1;
  const before = Boolean(params.get('before'));
  let match: PipelineStage.FacetPipelineStage[] = [];
  if (token) {
    try {
      if (token.length > 1500) throw new Error();
      const data = JSON.parse(Buffer.from(token, 'base64url').toString());
      const numeric = value.sort.startsWith('amount');
      if (data.filter !== fingerprint(value) || typeof data.id !== 'string' || data.id.length > 200 ||
        (numeric ? typeof data.key !== 'number' || !Number.isSafeInteger(data.key) : typeof data.key !== 'string' || data.key.length > 2000)) throw new Error();
      const comparison = direction * (before ? -1 : 1) === 1 ? '$gt' : '$lt';
      match = [{ $match: { $or: [{ _key: { [comparison]: data.key } }, { _key: data.key, id: { [comparison]: data.id } }] } }];
    } catch { throw new ApiError(400, 'This page link is no longer valid for these filters. Start from the first page.'); }
  }
  return { match, direction: direction * (before ? -1 : 1) as 1 | -1, before, token };
}
export async function historyPage(params: URLSearchParams, user: WorkspaceUser): Promise<HistoryResponse> {
  const value = filters(params, user), paging = seek(params, value);
  const deferBillStatus = ['bills', 'sales'].includes(value.resource) && value.status === 'all';
  const pipeline = pipelineFor(value, false, deferBillStatus);
  if (value.resource === 'activity' && params.get('recent') === '1') {
    const limit = 10;
    const found = await OrderModel.aggregate<CursorRow>([...pipeline, ...paging.match,
      { $sort: { _key: paging.direction, id: paging.direction } }, { $limit: limit + 1 },
    ]).option({ maxTimeMS: 15000, allowDiskUse: true });
    const more = found.length > limit;
    const rows = found.slice(0, limit);
    if (paging.before) rows.reverse();
    return { items: rows.map(({ _key, ...row }) => row), total: rows.length, pageSize: limit,
      next: rows.length && (paging.before ? Boolean(paging.token) : more) ? encode(rows.at(-1)!, value) : null,
      previous: rows.length && (paging.before ? more : Boolean(paging.token)) ? encode(rows[0], value) : null,
      summary: { sales: 0, gst: 0, tips: 0, amount: 0, salesAmount: 0, taxAmount: 0, tipAmount: 0 }, generatedAt: new Date().toISOString() };
  }
  const paymentBreakdown = value.resource === 'payments' && params.get('methodTotals') === '1';
  const result = await modelFor(value.resource).aggregate<{ items: CursorRow[]; summary: ({ total: number } & HistoryResponse['summary'])[];
    paymentMethods?: DailyReportResponse['paymentCollection'] }>([
    ...pipeline, { $facet: {
      items: [...paging.match, { $sort: { _key: paging.direction, id: paging.direction } }, { $limit: pageSize + 1 },
        ...(deferBillStatus ? [...billStatusStages('id', '$total', { $eq: ['$status', 'Voided'] }),
          { $unset: ['_refunds', '_returned', '_cancelled'] } satisfies PipelineStage.Unset] : [])],
      summary: [{ $group: { _id: null, total: { $sum: 1 }, sales: { $sum: { $cond: [{ $eq: ['$status', 'Voided'] }, 0, { $ifNull: ['$sales', 0] }] } }, gst: { $sum: { $cond: [{ $eq: ['$status', 'Voided'] }, 0, { $ifNull: ['$gst', 0] }] } },
        tips: { $sum: { $cond: [{ $eq: ['$status', 'Voided'] }, 0, { $ifNull: ['$tip', 0] }] } }, amount: { $sum: { $ifNull: ['$amount', 0] } }, salesAmount: { $sum: { $ifNull: ['$salesAmount', 0] } },
        taxAmount: { $sum: { $ifNull: ['$taxAmount', 0] } }, tipAmount: { $sum: { $ifNull: ['$tipAmount', 0] } } } }],
      ...(paymentBreakdown ? { paymentMethods: [
        { $group: { _id: { $ifNull: ['$method', 'Other'] }, amount: { $sum: '$amount' } } },
        { $project: { _id: 0, method: '$_id', amount: 1 } }, { $sort: { method: 1 as const } },
      ] } : {}),
    } },
  ]).option({ maxTimeMS: 15000, allowDiskUse: true });
  const more = (result[0]?.items.length ?? 0) > pageSize;
  const rows = (result[0]?.items ?? []).slice(0, pageSize);
  if (paging.before) rows.reverse();
  const summary = result[0]?.summary[0];
  return { items: rows.map(({ _key, ...row }) => row), total: summary?.total ?? 0, pageSize,
    next: rows.length && (paging.before ? Boolean(paging.token) : more) ? encode(rows.at(-1)!, value) : null,
    previous: rows.length && (paging.before ? more : Boolean(paging.token)) ? encode(rows[0], value) : null,
    summary: { sales: summary?.sales ?? 0, gst: summary?.gst ?? 0, tips: summary?.tips ?? 0, amount: summary?.amount ?? 0,
      salesAmount: summary?.salesAmount ?? 0, taxAmount: summary?.taxAmount ?? 0, tipAmount: summary?.tipAmount ?? 0 }, generatedAt: new Date().toISOString(),
    ...(paymentBreakdown ? { paymentMethods: result[0]?.paymentMethods ?? [] } : {}) };
}

function dailyReportFilters(params: URLSearchParams, user: WorkspaceUser) {
  const day = params.get('day') || serviceDay();
  const value = filters(new URLSearchParams({ resource: 'sales', from: params.get('from') ?? day,
    to: params.get('to') ?? day, service: params.get('service') ?? 'all' }), user);
  if (value.to > serviceDay()) throw new ApiError(400, 'Choose today or an earlier date.');
  return value;
}

export async function dailyReport(params: URLSearchParams, user: WorkspaceUser): Promise<DailyReportResponse> {
  if (user.role !== 'Owner') throw new ApiError(403, 'Owner access is required for reports.');
  const { from, to, service } = dailyReportFilters(params, user);
  const load = (resource: HistoryResource) => historyPage(new URLSearchParams({ resource, from, to, service,
    ...(resource === 'payments' ? { methodTotals: '1' } : {}) }), user);
  const invoiceFilters = filters(new URLSearchParams({ resource: 'sales', from, to, service }), user);
  const [bills, payments, refunds, activity, [breakdown]] = await Promise.all([
    load('bills'), load('payments'), load('refunds'), load('activity'),
    InvoiceModel.aggregate<Pick<DailyReportResponse, 'dishes' | 'services'> & { average: { amount: number }[] }>([
      ...billBase(invoiceFilters, false),
      findCancellation,
      { $match: { '_cancellation.0': { $exists: false } } },
      { $facet: {
        average: [{ $group: { _id: null, amount: { $avg: '$_sales' } } }],
        dishes: [
          { $match: { 'payload.order.kind': { $ne: 'Room booking' } } },
      { $unwind: '$payload.order.items' },
          { $group: { _id: '$payload.order.items.name', quantity: { $sum: '$payload.order.items.quantity' },
            subtotal: { $sum: { $multiply: ['$payload.order.items.price', '$payload.order.items.quantity'] } } } },
          { $sort: { quantity: -1, _id: 1 } },
          { $project: { _id: 0, id: '$_id', name: '$_id', quantity: 1, subtotal: 1 } },
        ],
        services: [
          { $group: { _id: { $ifNull: ['$payload.order.kind', 'Dine-in'] }, bills: { $sum: 1 }, guests: { $sum: guestsPerBill }, sales: { $sum: '$_sales' }, gst: { $sum: { $multiply: ['$_tax', 2] } } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, kind: '$_id', bills: 1, guests: 1, sales: 1, gst: 1 } },
        ],
      } },
    ]).option({ maxTimeMS: 15000 }),
  ]);
  const amounts = new Map(payments.paymentMethods?.map(row => [row.method, row.amount]));
  const labels = new Set(['Cash', 'UPI', ...amounts.keys()]);
  const paymentCollection = Array.from(labels, method => ({ method, amount: amounts.get(method) ?? 0 }));
  return { bills, payments, refunds, activity, dishes: breakdown?.dishes ?? [], services: breakdown?.services ?? [],
    averageBill: Math.round(breakdown?.average[0]?.amount ?? 0), paymentCollection };
}

export async function recentCustomerBills(customer: string, user: WorkspaceUser) {
  const value = filters(new URLSearchParams({ customer }), user);
  if (canManageBilling(user.role, user.access)) value.from = '';
  return InvoiceModel.aggregate<HistoryRow>(pipelineFor(value, true)).option({ maxTimeMS: 5000 });
}

export async function invoiceDetail(id: string, user: WorkspaceUser) {
  if (!id || id.length > 100) throw new ApiError(400, 'Choose a bill.');
  const record = await InvoiceModel.findById(id).lean();
  if (!record) throw new ApiError(404, 'Bill not found.');
  const order = await OrderModel.findById(record.orderId).select('payload').lean();
  const manageBilling = canManageBilling(user.role, user.access);
  if (!manageBilling && record.date !== serviceDay() && (!order || !occupiesTable(order.payload as Visit) && !(order.payload as Visit).roomTables?.length)) throw new ApiError(403, 'Billing access is required to open historical bills.');
  const refunds = await RefundModel.find({ billId: id }).select('payload').sort({ createdAt: 1 }).lean();
  const corrections = record.corrections ?? [];
  return { bill: visibleBill((record.correctedPayload ?? record.payload) as Bill, user.role),
    originalBill: visibleBill(record.payload as Bill, user.role),
    corrections: manageBilling ? corrections : corrections.map(({ id, at, actor, reason }) => ({ id, at, actor, reason })),
    order: order?.payload as Visit | undefined, refunds: refunds.map(row => row.payload) };
}
export async function orderDetail(id: string, user: WorkspaceUser) {
  if (!id || id.length > 100) throw new ApiError(400, 'Choose an order.');
  const row = await OrderModel.findById(id).select('payload').lean();
  if (!row) throw new ApiError(404, 'Order not found.');
  const order = row.payload as Visit;
  if (!canManageBilling(user.role, user.access) && !['Draft', 'Open', 'Upcoming'].includes(order.status) && !occupiesTable(order) && !order.roomTables?.length && order.date !== serviceDay()) {
    const bill = await InvoiceModel.exists({ orderId: id, date: serviceDay() });
    if (!bill) throw new ApiError(403, 'Billing access is required to open historical orders.');
  }
  return { order, billId: (await InvoiceModel.findOne({ orderId: id }).select('_id').lean())?._id };
}

export async function overview(params: URLSearchParams, user: WorkspaceUser): Promise<OverviewResponse | Pick<OverviewResponse, 'trend'>> {
  const today = serviceDay();
  const days = params.get('days') || '7';
  if (!['7', '14'].includes(days)) throw new ApiError(400, 'Choose a 7 or 14 day overview.');
  const explicitRange = params.has('from') || params.has('to');
  const owner = user.role === 'Owner';
  const from = params.get('from') ?? today, to = params.get('to') ?? today;
  const trendFrom = params.get('trendFrom') ?? (explicitRange ? from : dayOffset(today, 1 - Number(days)));
  const trendTo = params.get('trendTo') ?? to;
  for (const [start, end] of [[from, to], [trendFrom, trendTo]]) {
    if (!validDay(start) || !validDay(end) || start > end || end > today || Date.parse(end) - Date.parse(start) > 365 * 86_400_000) {
      throw new ApiError(400, 'Choose a valid range of up to 366 days ending on or before today.');
    }
  }
  const trendOnly = params.get('trendOnly') === '1';
  if (!owner && (from !== today || to !== today || params.has('trendFrom') || params.has('trendTo') || trendOnly)) {
    throw new ApiError(403, 'Staff can view today’s overview only.');
  }
  const base = (start: string, end: string): Filters => ({ resource: 'sales', from: start, to: end, q: '', service: 'all', method: 'all', status: 'all', sort: 'newest', customer: '' });
  const trendQuery = () => InvoiceModel.aggregate<{ _id: string; sales: number }>([
    ...billBase(base(trendFrom, trendTo), false), { $group: { _id: '$date', sales: { $sum: '$_sales' } } },
  ]).option({ maxTimeMS: 15000 });
  function formatTrend(rows: { _id: string; sales: number }[]) {
    const count = 1 + (Date.parse(trendTo) - Date.parse(trendFrom)) / 86_400_000;
    const salesByDay = new Map(rows.map(row => [row._id, row.sales]));
    return Array.from({ length: count }, (_, index) => {
      const day = dayOffset(trendFrom, index);
      return { day, amount: salesByDay.get(day) ?? 0 };
    });
  }
  if (trendOnly) return { trend: formatTrend(await trendQuery()) };
  const activeMatch = { status: 'Open', 'payload.kind': { $ne: 'Room booking' }, 'payload.guestLeftAt': { $in: [null, ''] } };
  const activeBill = { $eq: [{ $size: '$_cancellation' }, 0] };
  const activeValue = (value: number | string | object) => ({ $cond: [activeBill, value, 0] });
  type Daily = { _id: string; sales: number; salesForAverage: number; tips: number; count: number; guests: number; dineIn: number; parcel: number; roomFood: number; roomBooking: number };
  const billRange = base(from, to);
  const sameTrend = trendFrom === from && trendTo === to;
  const currentRange = from <= today && today <= to;
  const activeQuery = OrderModel.aggregate<{ count: number; guests: number }>([
    { $match: activeMatch }, { $group: { _id: null, count: { $sum: 1 }, guests: { $sum: {
      $cond: [{ $and: [{ $ne: ['$payload.kind', 'Parcel'] }, { $eq: ['$payload.date', today] }] },
        { $add: [{ $ifNull: ['$payload.covers', 0] }, { $ifNull: ['$payload.extraCovers', 0] }] }, 0] } } } },
  ]).option({ maxTimeMS: 15000 });
  const recentQuery = InvoiceModel.aggregate<HistoryRow>([
    { $match: { date: { $gte: from, $lte: to } } }, { $sort: { date: -1, _id: -1 } }, { $limit: 4 },
    ...billBase({ ...billRange, resource: 'bills' }),
    { $project: { _id: 0, id: '$_id', date: 1, time: '$payload.time', guest: '$payload.order.guest',
      kind: { $ifNull: ['$payload.order.kind', 'Dine-in'] }, status: 1, ...(owner ? { total: '$_total' } : {}) } },
  ]).option({ maxTimeMS: 15000 });
  const [daily, active, upcomingCount, recent, trendData, returned, topDishes] = await Promise.all([
    InvoiceModel.aggregate<Daily>(owner ? [
      ...billBase(billRange, false), findCancellation, { $group: { _id: '$date', sales: { $sum: '$_sales' },
        salesForAverage: { $sum: activeValue('$_sales') }, tips: { $sum: '$_tip' }, count: { $sum: activeValue(1) },
        guests: { $sum: activeValue(guestsPerBill) },
        dineIn: { $sum: activeValue({ $cond: [{ $eq: [{ $ifNull: ['$payload.order.kind', 'Dine-in'] }, 'Dine-in'] }, 1, 0] }) },
        roomBooking: { $sum: activeValue({ $cond: [{ $eq: ['$payload.order.kind', 'Room booking'] }, 1, 0] }) },
        roomFood: { $sum: activeValue({ $cond: [{ $eq: ['$payload.order.kind', 'Room guest food'] }, 1, 0] }) },
        parcel: { $sum: activeValue({ $cond: [{ $eq: ['$payload.order.kind', 'Parcel'] }, 1, 0] }) },
      } },
    ] : [{ $match: { date: today, 'payload.voided': { $ne: true } } }, findCancellation,
      { $group: { _id: '$date', count: { $sum: activeValue(1) }, guests: { $sum: activeValue(guestsPerBill) } } }]).option({ maxTimeMS: 15000 }),
    activeQuery,
    OrderModel.countDocuments({ status: 'Upcoming', 'payload.kind': { $ne: 'Room booking' } }).maxTimeMS(15000),
    recentQuery,
    owner && !sameTrend ? trendQuery() : Promise.resolve([]),
    owner ? RefundModel.aggregate<{ sales: number }>([
      { $match: { 'payload.at': { $gte: utcStart(from), $lt: utcStart(dayOffset(to, 1)) } } },
      { $group: { _id: null, sales: { $sum: '$payload.salesAmount' } } },
    ]).option({ maxTimeMS: 15000 }) : Promise.resolve([]),
    owner ? InvoiceModel.aggregate<{ name: string; quantity: number }>([
      { $match: { date: { $gte: from, $lte: to } } },
      { $set: { payload: { $ifNull: ['$correctedPayload', '$payload'] } } },
      { $match: { 'payload.voided': { $ne: true } } }, findCancellation, { $match: { '_cancellation.0': { $exists: false } } },
      { $match: { 'payload.order.kind': { $ne: 'Room booking' } } },
      { $unwind: '$payload.order.items' },
      { $group: { _id: '$payload.order.items.name', quantity: { $sum: '$payload.order.items.quantity' } } },
      { $sort: { quantity: -1, _id: 1 } }, { $limit: 5 }, { $project: { _id: 0, name: '$_id', quantity: 1 } },
    ]).option({ maxTimeMS: 15000 }) : Promise.resolve([]),
  ]);
  const sum = (field: Exclude<keyof Daily, '_id'>) => daily.reduce((total, row) => total + (row[field] ?? 0), 0);
  const billsIssued = sum('count'), sales = sum('sales'), returnedSales = returned[0]?.sales ?? 0;
  const trend = owner ? formatTrend(sameTrend ? daily : trendData) : [];
  return { today, activeCount: active[0]?.count ?? 0, upcomingCount,
    billsToday: daily.find(row => row._id === today)?.count ?? 0, billsIssued,
    guests: sum('guests') + (currentRange ? active[0]?.guests ?? 0 : 0),
    ...(owner ? { sales, returnedSales, netSales: sales - returnedSales, tips: sum('tips'),
      averageBill: billsIssued ? Math.round(sum('salesForAverage') / billsIssued) : 0, dineIn: sum('dineIn'), parcel: sum('parcel'), roomFood: sum('roomFood'), roomBooking: sum('roomBooking') } : {}),
    trend, topDishes, recent };
}

function csvColumns(resource: HistoryResource) {
  if (resource === 'activity') return { header: ['Order', 'Service', 'Service date (IST)', 'Time (UTC)', 'Staff', 'Action', 'Details'], row: (value: HistoryRow) => [value.orderId, value.kind, value.date, value.at, value.actor, value.action, value.detail] };
  if (resource === 'refunds') return { header: ['Reference', 'Bill / booking', 'Service', 'Service date (IST)', 'Time (UTC)', 'Amount returned (INR)', 'Sales reduction (INR)', 'GST portion (INR)', 'Method', 'Reason', 'By', 'Cancelled'],
    row: (value: HistoryRow) => [value.id, value.billId || value.orderId, value.kind, value.date, value.at, (value.amount ?? 0) / 100, (value.salesAmount ?? 0) / 100, (value.taxAmount ?? 0) / 100, value.method, value.reason, value.actor, value.cancelled] };
  if (resource === 'payments') return { header: ['Order', 'Bill', 'Date', 'Guest', 'Service', 'Entry', 'Method', 'Amount (INR)', 'Reason'], row: (value: HistoryRow) => [value.orderId, value.billId, value.date, value.guest, value.kind, value.paymentType, value.method, (value.amount ?? 0) / 100, value.reason] };
  return { header: ['Bill', 'Date', 'Guest', 'Service', 'Status', 'Sales including GST (INR)', 'GST (INR)', 'Total charged (INR)'],
    row: (value: HistoryRow) => [value.id, value.date, value.guest, value.kind, value.status, (value.sales ?? 0) / 100, (value.gst ?? 0) / 100, (value.total ?? 0) / 100] };
}
export async function exportHistory(params: URLSearchParams, user: WorkspaceUser, signal: AbortSignal) {
  const value = filters(params, user), direction = value.sort === 'newest' || value.sort === 'amount-desc' ? -1 : 1;
  const cursor = modelFor(value.resource).aggregate<CursorRow>([...pipelineFor(value), { $sort: { _key: direction, id: direction } }])
    .option({ maxTimeMS: 45000, allowDiskUse: true }).cursor({ batchSize: 100 });
  const iterator = cursor[Symbol.asyncIterator]();
  let first: Awaited<ReturnType<typeof iterator.next>>;
  try { first = await iterator.next(); } catch (error) { await cursor.close(); throw error; }
  const columns = csvColumns(value.resource);
  async function* rows() {
    try {
      let pending = first;
      while (!pending.done) {
        yield columns.row(pending.value);
        pending = await iterator.next();
      }
    } finally { await cursor.close(); }
  }
  const filename = 'Sweet-Rascal-' + value.resource + '-' + value.from + '-' + value.to;
  if (params.get('format') === 'xlsx') return xlsxResponse(filename, columns.header, rows(), signal);
  if (params.get('format') === 'pdf') {
    const { reportPdf } = await import('./report-pdf');
    return reportPdf(filename, 'Sweet Rascal | ' + value.resource, value.from + ' to ' + value.to + ' (IST)', columns.header, rows(), signal);
  }
  return csvResponse(filename, columns.header, rows(), signal);
}

export async function exportDailyReport(params: URLSearchParams, format: string, user: WorkspaceUser, signal: AbortSignal) {
  if (!['csv', 'xlsx', 'pdf'].includes(format)) throw new ApiError(400, 'Choose CSV, Excel or PDF.');
  const { from, to, service } = dailyReportFilters(params, user);
  const period = from === to ? from : from + ' to ' + to;
  const data = await dailyReport(params, user);
  const headers = ['Section', 'Date (IST)', 'Reference', 'Time (IST)', 'Guest, dish or metric', 'Service', 'Status or method', 'Count', 'Sales or amount (INR)', 'GST (INR)', 'Total (INR)', 'Notes'];
  async function* rows() {
    const sales = data.bills.summary, refunds = data.refunds.summary;
    for (const item of dailyHeadline(data)) yield ['Overview', period, '', '', item.label, '', '', item.currency ? '' : item.value,
      item.currency ? item.value / 100 : '', item.label === 'Sales incl. GST' ? sales.gst / 100 : '', '', item.detail];
    yield ['Overview', period, '', '', 'Net sales after refunds', '', '', '', (sales.sales - refunds.salesAmount) / 100];
    yield ['Overview', period, '', '', 'Payments recorded', '', '', data.payments.total, data.payments.summary.amount / 100];
    yield ['Overview', period, '', '', 'Refunds returned', '', '', data.refunds.total, refunds.amount / 100, refunds.taxAmount / 100];
    yield ['Overview', period, '', '', 'Activity entries', '', '', data.activity.total];
    for (const { method, amount } of data.paymentCollection) yield ['Collection', period, '', '', 'Payment collection', '', method, '', amount / 100];
    for (const service of data.services) yield ['Service', period, '', '', service.kind, '', '', service.bills, service.sales / 100, service.gst / 100, '', `${service.guests} guests`];
    for (const dish of data.dishes) yield ['Dish', period, '', '', dish.name, '', '', dish.quantity, dish.subtotal / 100, '', '', 'Before discounts and GST'];
    const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    for (const resource of ['bills', 'payments', 'refunds', 'activity'] as const) {
      const value = filters(new URLSearchParams({ resource, from, to, service }), user);
      const cursor = modelFor(resource).aggregate<CursorRow>([...pipelineFor(value), { $sort: { _key: -1, id: -1 } }])
        .option({ maxTimeMS: 45000, allowDiskUse: true }).cursor({ batchSize: 100 });
      try {
        for await (const row of cursor) {
          const time = row.at && Number.isFinite(Date.parse(row.at)) ? formatter.format(new Date(row.at)) : row.time ?? '';
          if (resource === 'bills') yield ['Bill', row.date, row.id, time, row.guest, row.kind, row.status, '', (row.sales ?? 0) / 100, (row.gst ?? 0) / 100, (row.total ?? 0) / 100];
          else if (resource === 'activity') yield ['Activity', row.date, row.orderId, time, row.guest, row.kind, row.action, '', '', '', '', [row.actor, row.detail].filter(Boolean).join(' / ')];
          else yield [resource === 'payments' ? 'Payment' : 'Refund', row.date, row.billId || row.orderId, time, row.guest, row.kind,
            [row.method, row.paymentType].filter(Boolean).join(' / '), '', (row.amount ?? 0) / 100, row.taxAmount === undefined ? '' : row.taxAmount / 100, '', row.reason];
        }
      } finally { await cursor.close(); }
    }
  }
  const filename = 'Sweet-Rascal-Day-wise-' + from + '-' + to;
  if (format === 'xlsx') return xlsxResponse(filename, headers, rows(), signal, 'Day-wise report');
  if (format === 'pdf') {
    const [{ reportPdf }, { drawDailyCover }] = await Promise.all([import('./report-pdf'), import('./daily-report-cover')]);
    return reportPdf(filename, 'Sweet Rascal | Daily sales details', period + ' (IST) · ' + (service === 'all' ? 'All services' : service), headers, rows(), signal, pdf => drawDailyCover(pdf, from, data, to));
  }
  return csvResponse(filename, headers, rows(), signal);
}
