import 'server-only';
import { z } from 'zod';
import type { PipelineStage } from 'mongoose';
import { methods, serviceDay, sweetRascalGstin } from '../demo';
import { roomBookingGstin } from '../../modules/room-booking/invoice-business';
import { gstPageSize, type GstBill, type GstSummary, type GstRegistrationSummary } from '../gst-report';
import { ApiError } from './auth';
import { billStatusStages, financialStages } from './history';
import { InvoiceModel } from './models';
import { day } from './operations';
import { csvResponse, xlsxResponse } from './tabular-export';

const statuses = ['all', 'Paid', 'Part refunded', 'Refunded', 'Cancelled', 'Voided'] as const;
const filters = z.object({
  from: day, to: day, q: z.string().trim().max(80), rate: z.string(), series: z.string().trim().regex(/^[a-z\d]{0,12}$/i),
  service: z.enum(['all', 'Dine-in', 'Room guest food', 'Room booking', 'Parcel']),
  method: z.enum(['all', ...methods]), status: z.enum(statuses), gstin: z.enum(['all', sweetRascalGstin, roomBookingGstin]),
  page: z.coerce.number().int().min(1).max(100_000),
});

function gstFilters(params: URLSearchParams) {
  const today = serviceDay();
  const from = params.get('from') ?? today.slice(0, 8) + '01';
  const to = params.get('to') ?? today;
  const get = (key: string, fallback: string) => params.get(key) ?? fallback;
  const parsed = filters.safeParse({ from, to, series: params.get('series') ?? '', q: get('q', ''), rate: get('rate', ''),
    service: params.get('service') ?? 'all', gstin: params.get('gstin') ?? 'all', method: get('method', 'all'), status: get('status', 'all'), page: get('page', '1') });
  if (!parsed.success || from > to || Date.parse(to) - Date.parse(from) > 365 * 86_400_000) {
    throw new ApiError(400, 'Check the GST filters and choose a valid range of up to 366 days.');
  }
  const { rate } = parsed.data;
  if (rate && (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) > 100 || Number(rate) <= 0)) {
    throw new ApiError(400, 'Enter a GST rate greater than 0 and up to 100.');
  }
  return parsed.data;
}

function gstRows(filter: ReturnType<typeof gstFilters>): PipelineStage[] {
  const match: Record<string, unknown> = { date: { $gte: filter.from, $lte: filter.to } };
  if (filter.rate) match['payload.taxRate'] = Number(filter.rate) / 2;
  if (filter.gstin !== 'all') match['payload.business.gstin'] = filter.gstin;
  if (filter.q) match._id = { $regex: filter.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (filter.series) match.$and = [{ _id: { $regex: '^' + filter.series + '[/-]\\d+$', $options: 'i' } }];
  if (filter.service !== 'all') match['payload.order.kind'] = filter.service === 'Dine-in' ? { $in: ['Dine-in', null] } : filter.service;

  return [
    { $match: match },
    { $set: { _paymentBill: { $ifNull: ['$correctedPayload', '$payload'] } } },
    ...(filter.method === 'all' ? [] : [{ $match: { $or: [{ '_paymentBill.payments.method': filter.method }, { '_paymentBill.order.advance.method': filter.method }] } }]),
    { $set: { 'payload.taxRate': { $ifNull: ['$payload.taxRate', 0] } } },
    { $set: { _issueMethods: { $setUnion: [
      { $ifNull: ['$_paymentBill.payments.method', []] },
      { $cond: ['$_paymentBill.order.advance.method', ['$_paymentBill.order.advance.method'], []] },
    ] } } },
    ...financialStages(),
    { $set: { _collected: { $add: [
      { $sum: { $ifNull: ['$_paymentBill.payments.amount', []] } },
      { $ifNull: ['$_paymentBill.order.advance.amount', 0] },
    ] } } },
    ...billStatusStages('_id', '$_collected', { $eq: ['$payload.voided', true] }),
    ...(filter.status === 'all' ? [] : [{ $match: { status: filter.status } }]),
    { $project: { _id: 0, id: '$_id', date: 1, status: 1, gstin: { $ifNull: ['$payload.business.gstin', ''] }, guest: '$payload.order.guest',
      service: { $ifNull: ['$payload.order.kind', 'Dine-in'] }, rate: { $round: [{ $multiply: ['$payload.taxRate', 2] }, 2] },
      methods: '$_issueMethods',
      taxable: '$_net', cgst: '$_tax', sgst: '$_tax', inclusive: { $add: ['$_net', { $multiply: ['$_tax', 2] }] },
      roundOff: { $subtract: ['$_sales', { $add: ['$_net', { $multiply: ['$_tax', 2] }] }] },
      tip: '$_tip', charged: '$_total', returned: '$_returned', returnedTax: { $ifNull: [{ $arrayElemAt: ['$_refunds.tax', 0] }, 0] },
      version: { $ifNull: ['$correctionVersion', 0] } } },
  ];
}

const moneyFields = ['taxable', 'cgst', 'sgst', 'inclusive', 'charged'] as const;
const financialAmount = (field: typeof moneyFields[number]) => ({ $cond: [{ $eq: ['$status', 'Voided'] }, 0, '$' + field] });
const registrationName = (gstin: string) => gstin === sweetRascalGstin ? 'Sweet Rascal'
  : gstin === roomBookingGstin ? 'Regent Hill Side Villa and Resort' : 'Other or missing GSTIN';

export async function gstReport(params: URLSearchParams) {
  const filter = gstFilters(params);
  const [response] = await InvoiceModel.aggregate<{ items: GstBill[]; totals: GstSummary[]; registrations: GstRegistrationSummary[] }>([
    ...gstRows(filter),
    { $facet: {
      items: [{ $sort: { date: -1, id: -1 } }, { $skip: (filter.page - 1) * gstPageSize }, { $limit: gstPageSize }],
      totals: [{ $group: { _id: null, total: { $sum: 1 },
        ...Object.fromEntries(moneyFields.map(field => [field, { $sum: financialAmount(field) }])) } }],
      registrations: [{ $group: { _id: '$gstin', total: { $sum: 1 },
        ...Object.fromEntries(moneyFields.map(field => [field, { $sum: financialAmount(field) }])) } },
        { $sort: { _id: 1 } }, { $project: { _id: 0, gstin: '$_id', total: 1, taxable: 1, cgst: 1, sgst: 1, inclusive: 1, charged: 1 } }],
    } },
  ]).option({ maxTimeMS: 15000 });
  return { items: response.items, registrations: response.registrations, summary: response.totals[0] ?? { total: 0, taxable: 0, cgst: 0, sgst: 0, inclusive: 0, charged: 0 } };
}

type SeriesRange = {
  date: string; gstin: string; series: string; first: string; last: string; sequence: number | undefined;
  netInvoices: number; totals: number[];
};

async function* dailyRows(rows: AsyncIterable<GstBill>) {
  let range: SeriesRange | undefined;
  const output = (value: SeriesRange) => [value.date, registrationName(value.gstin), value.gstin, value.series, value.first, value.last, value.netInvoices,
    ...value.totals.map(amount => amount / 100), (value.totals[1] + value.totals[2]) / 100];
  for await (const row of rows) {
    const match = /^(.*[/-])(\d+)$/.exec(row.id);
    const series = match?.[1] ?? 'Unrecognised series';
    const number = match ? Number(match[2]) : undefined;
    if (!range || row.date !== range.date || row.gstin !== range.gstin || series !== range.series || range.sequence === undefined || number !== range.sequence + 1) {
      if (range) yield output(range);
      range = { date: row.date, gstin: row.gstin, series, first: row.id, last: row.id, sequence: number, netInvoices: 0, totals: [0, 0, 0, 0, 0] };
    }
    range.last = row.id;
    range.sequence = number;
    if (row.status !== 'Cancelled' && row.status !== 'Voided') range.netInvoices += 1;
    if (row.status !== 'Voided') range.totals = range.totals.map((amount, index) => amount + row[moneyFields[index]]);
  }
  if (range) yield output(range);
}

export async function exportGst(params: URLSearchParams, signal: AbortSignal) {
  const view = params.get('view'), format = params.get('format') || 'xlsx';
  if ((view !== 'detail' && view !== 'daily') || !['xlsx', 'csv', 'pdf'].includes(format)) throw new ApiError(400, 'Choose a GST export.');
  const daily = view === 'daily';
  const filter = gstFilters(params);
  const cursor = InvoiceModel.aggregate<GstBill>([...gstRows(filter), { $sort: daily ? { date: 1, gstin: 1, id: 1 } : { date: 1, id: 1 } }])
    .option({ maxTimeMS: 45000, allowDiskUse: true }).cursor({ batchSize: 100 });
  const detailHeaders = ['Bill number', 'Date (IST)', 'Business', 'GSTIN', 'GST rate (%)',
    'Sales before GST (INR)', 'CGST (INR)', 'SGST (INR)', 'GST (INR)', 'Sales with GST (INR)', 'Total charged (INR)'];
  const dailyHeaders = ['Date (IST)', 'Business', 'GSTIN', 'Series', 'First bill', 'Last bill', 'Net invoices',
    'Sales before GST (INR)', 'CGST (INR)', 'SGST (INR)', 'Sales with GST (INR)', 'Total charged (INR)', 'GST (INR)'];
  async function* detailRows() {
    for await (const row of cursor) {
      yield [row.id, row.date, registrationName(row.gstin), row.gstin, row.rate,
        ...[row.taxable, row.cgst, row.sgst, row.cgst + row.sgst, row.inclusive, row.charged].map(amount => row.status === 'Voided' ? 0 : amount / 100)];
    }
  }
  async function* rows() {
    try { yield* daily ? dailyRows(cursor) : detailRows(); }
    finally { await cursor.close(); }
  }
  const name = daily ? 'Daily-Reconciliation' : 'Invoice-Register';
  const sheet = daily ? 'GST Daily Reconciliation' : 'GST Invoice Register';
  const businessName = filter.gstin === sweetRascalGstin ? 'Sweet-Rascal' : filter.gstin === roomBookingGstin ? 'RHS' : 'All-Businesses';
  const filename = businessName + '-GST-' + name + '-' + filter.from + '-' + filter.to;
  const headers = daily ? dailyHeaders : detailHeaders;
  if (format === 'csv') return csvResponse(filename, headers, rows(), signal);
  if (format === 'pdf') {
    const { reportPdf } = await import('./report-pdf');
    return reportPdf(filename, 'Sweet Rascal | ' + sheet, filter.from + ' to ' + filter.to + ' (IST)', headers, rows(), signal);
  }
  return xlsxResponse(filename, headers, rows(), signal, sheet);
}
