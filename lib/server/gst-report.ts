import 'server-only';
import { z } from 'zod';
import type { PipelineStage } from 'mongoose';
import { methods, serviceDay } from '../demo';
import { gstPageSize, type GstBill, type GstSummary } from '../gst-report';
import { ApiError } from './auth';
import { billStatusStages, financialStages } from './history';
import { InvoiceModel } from './models';
import { day } from './operations';
import { csvResponse, xlsxResponse } from './tabular-export';

const statuses = ['all', 'Paid', 'Part refunded', 'Refunded', 'Cancelled', 'Voided'] as const;
const filters = z.object({
  from: day, to: day, q: z.string().trim().max(80), rate: z.string(), series: z.string().trim().regex(/^[a-z\d]{0,12}$/i),
  service: z.enum(['all', 'Dine-in', 'Room guest food', 'Room booking', 'Parcel']),
  method: z.enum(['all', ...methods]), status: z.enum(statuses), review: z.enum(['all', 'marked', 'unmarked']),
  page: z.coerce.number().int().min(1).max(100_000),
});

function gstFilters(params: URLSearchParams, daily: boolean) {
  const today = serviceDay();
  const from = params.get('from') ?? today.slice(0, 8) + '01';
  const to = params.get('to') ?? today;
  const get = (key: string, fallback: string) => daily ? fallback : params.get(key) ?? fallback;
  const parsed = filters.safeParse({ from, to, series: params.get('series') ?? '', q: get('q', ''), rate: get('rate', ''),
    service: get('service', 'all'), method: get('method', 'all'), status: get('status', 'all'), review: get('review', 'all'), page: get('page', '1') });
  if (!parsed.success || from > to || Date.parse(to) - Date.parse(from) > 365 * 86_400_000) {
    throw new ApiError(400, 'Check the GST filters and choose a valid range of up to 366 days.');
  }
  const { rate } = parsed.data;
  if (rate && (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) > 100 || Number(rate) <= 0)) {
    throw new ApiError(400, 'Enter a GST rate greater than 0 and up to 100.');
  }
  return parsed.data;
}

function gstRows(filter: ReturnType<typeof gstFilters>, daily = false): PipelineStage[] {
  const match: Record<string, unknown> = { date: { $gte: filter.from, $lte: filter.to } };
  if (!daily) match['payload.taxRate'] = filter.rate ? Number(filter.rate) / 2 : { $gt: 0 };
  if (filter.q) match._id = { $regex: filter.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (filter.series) match.$and = [{ _id: { $regex: '^' + filter.series + '[/-]\\d+$', $options: 'i' } }];
  if (filter.service !== 'all') match['payload.order.kind'] = filter.service === 'Dine-in' ? { $in: ['Dine-in', null] } : filter.service;
  if (filter.method !== 'all') match.$or = [{ 'payload.payments.method': filter.method }, { 'payload.order.advance.method': filter.method }];
  return [
    { $match: match },
    { $set: { _issueMethods: { $setUnion: [
      { $ifNull: ['$payload.payments.method', []] },
      { $cond: ['$payload.order.advance.method', ['$payload.order.advance.method'], []] },
    ] } } },
    { $set: { _reviewIncluded: { $or: [
      { $ne: [{ $ifNull: ['$payload.gstReview.at', null] }, null] },
      { $and: [{ $eq: [{ $type: '$payload.gstReview' }, 'missing'] }, { $in: ['UPI', '$_issueMethods'] }] },
    ] } } },
    ...(filter.review === 'marked' ? [{ $match: { _reviewIncluded: true } }]
      : filter.review === 'unmarked' ? [{ $match: { _issueMethods: ['Cash'], _reviewIncluded: false } }] : []),
    ...financialStages(),
    { $set: { _collected: { $add: [
      { $sum: { $ifNull: ['$correctedPayload.payments.amount', '$payload.payments.amount'] } },
      { $ifNull: ['$payload.order.advance.amount', 0] },
    ] } } },
    ...billStatusStages('_id', '$_collected', { $eq: ['$payload.voided', true] }),
    ...(filter.status === 'all' ? [] : [{ $match: { status: filter.status } }]),
    { $project: { _id: 0, id: '$_id', date: 1, status: 1, guest: '$payload.order.guest',
      service: { $ifNull: ['$payload.order.kind', 'Dine-in'] }, rate: { $round: [{ $multiply: ['$payload.taxRate', 2] }, 2] },
      methods: '$_issueMethods',
      taxable: '$_net', cgst: '$_tax', sgst: '$_tax', inclusive: { $add: ['$_net', { $multiply: ['$_tax', 2] }] },
      roundOff: { $subtract: ['$_sales', { $add: ['$_net', { $multiply: ['$_tax', 2] }] }] },
      tip: '$_tip', charged: '$_total', returned: '$_returned', returnedTax: { $ifNull: [{ $arrayElemAt: ['$_refunds.tax', 0] }, 0] },
      version: { $ifNull: ['$correctionVersion', 0] }, review: '$payload.gstReview', reviewIncluded: '$_reviewIncluded' } },
  ];
}

const moneyFields = ['taxable', 'cgst', 'sgst', 'inclusive', 'charged'] as const;
const financialAmount = (field: typeof moneyFields[number]) => ({ $cond: [{ $eq: ['$status', 'Voided'] }, 0, '$' + field] });

export async function gstReport(params: URLSearchParams) {
  const filter = gstFilters(params, false);
  const [response] = await InvoiceModel.aggregate<{ items: GstBill[]; totals: GstSummary[] }>([
    ...gstRows(filter),
    { $facet: {
      items: [{ $sort: { date: -1, id: -1 } }, { $skip: (filter.page - 1) * gstPageSize }, { $limit: gstPageSize }],
      totals: [{ $group: { _id: null, total: { $sum: 1 }, marked: { $sum: { $cond: ['$reviewIncluded', 1, 0] } },
        ...Object.fromEntries(moneyFields.map(field => [field, { $sum: financialAmount(field) }])) } }],
    } },
  ]).option({ maxTimeMS: 15000 });
  return { items: response.items, summary: response.totals[0] ?? { total: 0, marked: 0, taxable: 0, cgst: 0, sgst: 0, inclusive: 0, charged: 0 } };
}

type SeriesRange = {
  date: string; series: string; first: string; last: string; sequence: number | undefined;
  netInvoices: number; totals: number[];
};

async function* dailyRows(rows: AsyncIterable<GstBill>) {
  let range: SeriesRange | undefined;
  const output = (value: SeriesRange) => [value.date, value.series, value.first, value.last, value.netInvoices,
    ...value.totals.map(amount => amount / 100), (value.totals[1] + value.totals[2]) / 100];
  for await (const row of rows) {
    const match = /^(.*[/-])(\d+)$/.exec(row.id);
    const series = match?.[1] ?? 'Unrecognised series';
    const number = match ? Number(match[2]) : undefined;
    if (!range || row.date !== range.date || series !== range.series || range.sequence === undefined || number !== range.sequence + 1) {
      if (range) yield output(range);
      range = { date: row.date, series, first: row.id, last: row.id, sequence: number, netInvoices: 0, totals: [0, 0, 0, 0, 0] };
    }
    range.last = row.id;
    range.sequence = number;
    if (row.status !== 'Cancelled' && row.status !== 'Voided') range.netInvoices += 1;
    if (row.rate > 0 && row.status !== 'Voided') range.totals = range.totals.map((amount, index) => amount + row[moneyFields[index]]);
  }
  if (range) yield output(range);
}

export async function exportGst(params: URLSearchParams, signal: AbortSignal) {
  const view = params.get('view'), format = params.get('format') || 'xlsx';
  if ((view !== 'detail' && view !== 'daily') || !['xlsx', 'csv', 'pdf'].includes(format)) throw new ApiError(400, 'Choose a GST export.');
  const daily = view === 'daily';
  const filter = gstFilters(params, daily);
  const cursor = InvoiceModel.aggregate<GstBill>([...gstRows(filter, daily), { $sort: { date: 1, id: 1 } }])
    .option({ maxTimeMS: 45000, allowDiskUse: true }).cursor({ batchSize: 100 });
  const detailHeaders = ['Bill number', 'Date (IST)', 'GST rate (%)',
    'Sales before GST (INR)', 'CGST (INR)', 'SGST (INR)', 'GST (INR)', 'Sales with GST (INR)', 'Total charged (INR)'];
  const dailyHeaders = ['Date (IST)', 'Series', 'First bill', 'Last bill', 'Net invoices',
    'Sales before GST (INR)', 'CGST (INR)', 'SGST (INR)', 'Sales with GST (INR)', 'Total charged (INR)', 'GST (INR)'];
  async function* detailRows() {
    for await (const row of cursor) {
      yield [row.id, row.date, row.rate,
        ...[row.taxable, row.cgst, row.sgst, row.cgst + row.sgst, row.inclusive, row.charged].map(amount => row.status === 'Voided' ? 0 : amount / 100)];
    }
  }
  async function* rows() {
    try { yield* daily ? dailyRows(cursor) : detailRows(); }
    finally { await cursor.close(); }
  }
  const name = daily ? 'Daily-Reconciliation' : filter.review === 'all' ? 'Filtered-Taxable-Bills' : `Review-Sample-${filter.review}`;
  const sheet = daily ? 'GST Daily Reconciliation' : filter.review === 'marked' ? 'Review Sample - Marked'
    : filter.review === 'unmarked' ? 'Unmarked Cash Review Sample' : 'Filtered Taxable Bills';
  const filename = 'Sweet-Rascal-GST-' + name + '-' + filter.from + '-' + filter.to;
  const headers = daily ? dailyHeaders : detailHeaders;
  if (format === 'csv') return csvResponse(filename, headers, rows(), signal);
  if (format === 'pdf') {
    const { reportPdf } = await import('./report-pdf');
    return reportPdf(filename, 'Sweet Rascal | ' + sheet, filter.from + ' to ' + filter.to + ' (IST)', headers, rows(), signal);
  }
  return xlsxResponse(filename, headers, rows(), signal, sheet);
}
