import 'server-only';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { invoiceBusinesses, invoiceNumber, invoiceSeries, type InvoiceBusinessKey, type InvoiceSequence } from '../invoice-sequence';
import { serviceDay } from '../demo';
import { ApiError, type WorkspaceUser } from './auth';
import { AuditModel, CounterModel, InvoiceModel } from './models';

const maximum = 999999;
const counterKey = (series: string) => series.startsWith('SR') ? 'invoice-' + series.slice(2) : 'invoice-' + series;

async function sequenceState(business: InvoiceBusinessKey, date: string, session?: ClientSession): Promise<InvoiceSequence> {
  const series = invoiceSeries(business, date);
  // Both reads use the caller's transaction when allocating or changing a sequence.
  const counter = await CounterModel.findById(counterKey(series)).session(session ?? null).lean();
  const [used] = await InvoiceModel.aggregate<{ lastUsed: number }>([
    { $match: { _id: { $regex: '^' + series + '/[0-9]{1,6}$' } } },
    { $group: { _id: null, lastUsed: { $max: { $convert: {
      input: { $arrayElemAt: [{ $split: ['$_id', '/'] }, 1] }, to: 'int', onError: 0, onNull: 0,
    } } } } },
  ]).session(session ?? null).option({ maxTimeMS: 5000 });
  const lastUsed = used?.lastUsed ?? 0;
  return { business, series, next: Math.max(counter?.value ?? 0, lastUsed) + 1, lastUsed };
}

export async function readInvoiceSequences() {
  const date = serviceDay();
  return Promise.all(invoiceBusinesses.map(business => sequenceState(business, date)));
}

/** Call inside the same operations transaction as invoice creation. */
export async function allocateInvoiceNumber(business: InvoiceBusinessKey, session: ClientSession, date = serviceDay()) {
  const series = invoiceSeries(business, date);
  const counter = await CounterModel.findById(counterKey(series)).session(session).lean();
  let state: Pick<InvoiceSequence, 'series' | 'next'> = { series, next: (counter?.value ?? 0) + 1 };
  if (!counter || await InvoiceModel.exists({ _id: invoiceNumber(series, state.next) }).session(session)) {
    state = await sequenceState(business, date, session);
  }
  if (state.next > maximum) throw new ApiError(409, 'This invoice series is full. Contact the owner.');
  await CounterModel.updateOne({ _id: counterKey(state.series) }, { $set: { value: state.next } }, { upsert: true, session });
  return invoiceNumber(state.series, state.next);
}

const sequenceInput = z.object({
  business: z.enum(invoiceBusinesses), series: z.string().max(12),
  expectedNext: z.number().int().min(1).max(maximum + 1),
  next: z.number().int().min(1).max(maximum),
  reason: z.string().trim().min(3).max(240),
}).strict();

export async function setInvoiceSequence(input: unknown, user: WorkspaceUser, session: ClientSession) {
  if (user.role !== 'Owner') throw new ApiError(403, 'Owner or manager access is required to change invoice numbering.');
  const value = sequenceInput.parse(input);
  const current = await sequenceState(value.business, serviceDay(), session);
  if (value.series !== current.series || value.expectedNext !== current.next) {
    throw new ApiError(409, 'Invoice numbering changed. Reload the sequences before saving.');
  }
  if (value.next < current.next) {
    throw new ApiError(409, 'Choose ' + current.next + ' or higher. Used and previously reserved invoice numbers cannot be reused.');
  }
  if (value.next !== current.next) {
    await CounterModel.updateOne({ _id: counterKey(current.series) }, { $set: { value: value.next - 1 } }, { upsert: true, session });
    await AuditModel.create([{ actor: user.name, action: 'Invoice sequence changed', entityId: current.series,
      detail: invoiceNumber(current.series, current.next) + ' → ' + invoiceNumber(current.series, value.next) + ' · ' + value.reason }], { session });
  }
  return { ...current, next: value.next };
}
