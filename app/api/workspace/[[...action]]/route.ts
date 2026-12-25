import { canManageBilling } from '../../../../lib/staff-access';
import { after } from 'next/server';
import { config as contactConfig } from '../../../../lib/google-contacts-server';
import { customerContactVisits, queueCustomerHistory } from '../../../../lib/server/customer-contact-history';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, randomUUID } from 'node:crypto';
import { z, ZodError } from 'zod';
import { ApiError, applicationOrigin, checkOrigin, checkPassword, currentUser, hashPassword, requireUser, sessionCookie, sessionLifetime, tokenHash } from '../../../../lib/server/auth';
import { connectDatabase, databaseConfigured } from '../../../../lib/server/database';
import { AttemptModel, AuditModel, BusinessModel, CustomerModel, InvoiceModel, SessionModel, UserModel, ensureCustomerDirectoryIndex, ensureIndexes } from '../../../../lib/server/models';
import { accountEmailInput, businessInput, customerInput } from '../../../../lib/server/validation';
import { parseContactPhone } from '../../../../lib/phone';
import { contactFullName, customerPageSizes, defaultCustomerPageSize, googleContactsForGuest, initialData, returningVisitFields, serviceDay, sweetRascalGstin, type Visit } from '../../../../lib/demo';
import { changeCheckoutPayment, correctBill, linkBilledCustomer, loadOperations, operationsVersion, orderCommand, refundCommand, saveCatalog, transaction } from '../../../../lib/server/operations';
import { dailyReport, exportDailyReport, exportHistory, historyPage, invoiceDetail, orderDetail, overview, recentCustomerBills } from '../../../../lib/server/history';
import { exportGst, gstReport } from '../../../../lib/server/gst-report';
import { changeRoomBooking, readRoomBooking } from '../../../../lib/server/room-booking';
import { changeRoomFood, readRoomFood } from '../../../../lib/server/room-food';
import { orderList } from '../../../../lib/server/order-list';
import { csvResponse, xlsxResponse } from '../../../../lib/server/tabular-export';
import { cookieName as googleAccessCookie, stateCookie as googleFlowCookie } from '../../../../lib/google-contacts-server';
import { accessPresets, accountAccess, canManageAccount } from '../../../../lib/staff-access';
import { readInvoiceSequences, setInvoiceSequence } from '../../../../lib/server/invoice-sequence';

import { customerSearch, customerDuplicatePhone } from '../../../../lib/server/customer-search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ action?: string[] }> };
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const cookieOptions = () => ({ httpOnly: true, secure: applicationOrigin().startsWith('https:'), sameSite: 'lax' as const, path: '/' });
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function failure(error: unknown) {
  if (error instanceof ApiError) return json({ message: error.message }, error.status);
  if (error instanceof ZodError) return json({ message: error.issues[0]?.message || 'Check the form.' }, 400);
  if (error instanceof SyntaxError) return json({ message: 'Invalid request data.' }, 400);
  if (typeof error === 'object' && error && 'code' in error && error.code === 11000) return json({ message: 'This record already exists. Refresh and try again.' }, 409);
    if (typeof error === 'object' && error && 'code' in error && error.code === 50) return json({ message: 'This request took too long. Narrow your filters or try again.' }, 503);
  return json({ message: 'Could not save or load the data. Check the database connection and retry.' }, 503);
}
async function body(request: NextRequest) {
  const text = await request.text();
    if (text.length > 524_288) throw new ApiError(413, 'This form is too large.');
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Invalid form data.');
  return value;
}
function customerDto(value: Record<string, unknown>, owner: boolean, compact = false) {
  return {
    id: value._id, name: value.name, middleName: value.middleName, surname: value.surname, phone: value.phone, phoneOriginal: compact ? undefined : value.phoneOriginal, assigned: value.assigned, sync: value.sync, revision: value.revision,
    customerGstin: compact ? undefined : value.customerGstin ?? '',
    notes: owner && !compact ? value.notes : '', contactNote: compact ? '' : value.contactNote,
    companions: compact ? [] : value.companions, syncIssue: value.syncIssue, syncConfirmedAt: value.syncConfirmedAt, archivedAt: value.archivedAt,
  };
}
async function business() {
  const existing = await BusinessModel.findById('restaurant').lean();
  if (existing) return existing;
  return BusinessModel.findByIdAndUpdate('restaurant', {
    $setOnInsert: { ...initialData.business, _id: 'restaurant', contactSync: false, changedBy: 'setup', revision: 0 },
  }, { upsert: true, returnDocument: 'after' }).lean();
}
function businessDto(value: NonNullable<Awaited<ReturnType<typeof business>>>) {
  return { name: value.name, address: value.address, phone: value.phone, gstin: sweetRascalGstin, footer: value.footer,
    taxRate: value.taxRate, contactSync: value.contactSync, staffDiscountLimit: value.staffDiscountLimit, revision: value.revision };
}

export async function GET(request: NextRequest, context: Context) {
  const [action, id] = (await context.params).action ?? [];
  try {
    if (action === 'session') {
      if (!databaseConfigured()) return json({ configured: false, user: null });
      const user = await currentUser();
      if (!user || request.nextUrl.searchParams.get('bootstrap') !== '1') return json({ configured: true, user });
      const [settings, operations] = await Promise.all([business(), loadOperations(user)]);
      return json({ configured: true, user, business: businessDto(settings!), operations });
    }
    const user = await requireUser(action === 'users' || action === 'audit' || action === 'customer-export' || action === 'gst-report' || action === 'gst-export' || action === 'daily-report' || action === 'daily-report-export');
    if (action === 'invoice-sequences') {
      if (user.role !== 'Owner') throw new ApiError(403, 'Owner or manager access is required to view invoice numbering.');
      return json({ sequences: await readInvoiceSequences() });
    }
    if (action === 'daily-report') return json(await dailyReport(request.nextUrl.searchParams, user));
    if (action === 'daily-report-export') return await exportDailyReport(request.nextUrl.searchParams, request.nextUrl.searchParams.get('format') ?? '', user, request.signal);
    if (action === 'gst-report') return json(await gstReport(request.nextUrl.searchParams));
    if (action === 'gst-export') return await exportGst(request.nextUrl.searchParams, request.signal);
    if (action === 'customer-export') {
      const query = request.nextUrl.searchParams.get('q')?.trim().slice(0, 80) ?? '';
      const { filter, sortKey } = customerSearch(query);
      async function* rows() {
        const cursor = CustomerModel.find({ ...filter, archivedAt: request.nextUrl.searchParams.get('archived') === '1' ? { $ne: null } : null })
          .select('_id name middleName surname phone contactNote companions sync').sort({ [sortKey]: 1, _id: 1 }).lean().cursor({ batchSize: 100 });
        try {
          for await (const guest of cursor) {
            yield [guest._id, contactFullName(guest), guest.phone, guest.contactNote, guest.companions?.map(person => `${contactFullName(person)} (${person.phone})`).join('; '), guest.sync];
          }
        } finally { await cursor.close(); }
      }
      const headers = ['Customer ID', 'Name', 'Phone', 'Contact note', 'Additional contacts', 'Contact sync'];
      const filename = 'Sweet-Rascal-customers-' + serviceDay();
      return request.nextUrl.searchParams.get('format') === 'xlsx'
        ? await xlsxResponse(filename, headers, rows(), request.signal)
        : csvResponse(filename, headers, rows(), request.signal);
    }
    if (action === 'customer-gstin' && id) {
      if (id.length > 100) throw new ApiError(400, 'Choose a valid customer.');
      const customer = await CustomerModel.findById(id).select('customerGstin archivedAt').lean();
      if (!customer) throw new ApiError(404, 'Customer not found.');
      return json({ gstin: customer.customerGstin ?? '', archived: Boolean(customer.archivedAt) });
    }
    if (action === 'customer-prefill' && id) {
      if (id.length > 100) throw new ApiError(400, 'Choose a valid customer.');
      const last = await InvoiceModel.findOne({ 'payload.order.guestId': id, 'payload.voided': { $ne: true } })
        .select(returningVisitFields.map(field => `payload.order.${field}`).join(' ')).sort({ date: -1, _id: -1 }).lean();
      const visit = last?.payload?.order as Visit | undefined;
      return json({ preferences: Object.fromEntries(returningVisitFields.filter(field => visit?.[field]).map(field => [field, visit?.[field]])) });
    }
    if (action === 'room-booking') return json(await readRoomBooking(user, businessDto((await business())!), request.nextUrl.searchParams, id));
    if (action === 'room-food') return json(await readRoomFood(user, id));
    if (action === 'order-list') return json(await orderList(request.nextUrl.searchParams, user));
    if (action === 'history') return json(await historyPage(request.nextUrl.searchParams, user));
    if (action === 'customer-note-history' && id) {
      const customer = await CustomerModel.findById(id).select('name middleName surname contactNote archivedAt').lean();
      if (!customer) throw new ApiError(404, 'Customer not found.');
      const visits = await customerContactVisits(id);
      return json({ name: contactFullName(customer), manual: customer.contactNote, visits: canManageBilling(user.role, user.access) ? visits : visits.filter(visit => visit.issuedDate === serviceDay()), restricted: !canManageBilling(user.role, user.access), canAttach: user.role === 'Owner' && !customer.archivedAt });
    }
    if (action === 'customer-bills' && id) return json({ items: await recentCustomerBills(id, user) });
    if (action === 'export') return await exportHistory(request.nextUrl.searchParams, user, request.signal);
    if (action === 'overview') return json(await overview(request.nextUrl.searchParams, user));
    if (action === 'invoice') return json(await invoiceDetail(request.nextUrl.searchParams.get('id') || '', user));
    if (action === 'order') return json(await orderDetail(request.nextUrl.searchParams.get('id') || '', user));
    if (action === 'operations') {
      const since = request.nextUrl.searchParams.get('since');
      const version = since === null ? undefined : await operationsVersion();
      if (version !== undefined && version === since) return json({ unchanged: true });
      return json(await loadOperations(user, version));
    }
    if (action === 'business') {
      const settings = await business();
      return json({ business: businessDto(settings!) });
    }
    if (action === 'users') {
      const users = await UserModel.find().select('_id name email role access roleName active').sort({ name: 1 }).limit(100).lean();
      return json({ users: users.map(value => ({ id: value._id, name: value.name, email: value.email, active: value.active,
        ...accountAccess(value.role, value.access, value.roleName) })) });
    }
    if (action === 'audit') {
      const events = await AuditModel.find().sort({ at: -1, _id: -1 }).limit(50).lean();
      return json({ events: events.map(value => ({ id: String(value._id), at: value.at, actor: value.actor, action: value.action, detail: value.detail })) });
    }
    if (action === 'customers' && id) {
      const customer = await CustomerModel.findById(id).lean();
      if (!customer) throw new ApiError(404, 'Customer not found.');
      return json({ customer: customerDto(customer, user.role === 'Owner') });
    }
    if (action === 'customers') {
      const query = request.nextUrl.searchParams.get('q')?.trim().slice(0, 80) || '';
      const picker = request.nextUrl.searchParams.get('picker') === '1';
      if (picker && query.length < 2) return json({ items: [], next: null });
      const { sortKey, filter: search } = customerSearch(query);
      const archived = !picker && request.nextUrl.searchParams.get('archived') === '1';
      if (archived && user.role !== 'Owner') throw new ApiError(403, 'Owner or Manager access is required to view archived customers.');
      const filter = { ...search, archivedAt: archived ? { $ne: null } : null };
      const fields = '_id name middleName surname nameKey phone assigned sync revision archivedAt';
      if (picker) {
        const customers = await CustomerModel.find(filter).select(fields).sort({ [sortKey]: 1, _id: 1 })
          .limit(10).maxTimeMS(5000).lean();
        return json({ items: customers.map(value => customerDto(value, false, true)), next: null });
      }
      const pageInput = request.nextUrl.searchParams.get('page');
      if (!picker && pageInput !== null) {
        const requested = Number(pageInput);
        if (!/^\d+$/.test(pageInput) || !Number.isSafeInteger(requested) || requested < 1) {
          throw new ApiError(400, 'Choose a valid customer page.');
        }
        const wantedSize = Number(request.nextUrl.searchParams.get('pageSize'));
        const pageSize = customerPageSizes.includes(wantedSize) ? wantedSize : defaultCustomerPageSize;
        if (!query) await ensureCustomerDirectoryIndex();
        const directorySort = query ? { [sortKey]: 1 as const, _id: 1 as const } : { createdAt: -1 as const, _id: -1 as const };
        const count = CustomerModel.countDocuments(filter);
        const readPage = (page: number) => CustomerModel.find(filter).select(fields).sort(directorySort)
          .skip((page - 1) * pageSize).limit(pageSize).maxTimeMS(5000).lean().exec();
        const [total, firstPage, archivedMatches] = await Promise.all([
          count.maxTimeMS(5000).exec(), requested === 1 ? readPage(1) : undefined,
          query && !archived ? CustomerModel.countDocuments({ ...search, archivedAt: { $ne: null } }).maxTimeMS(5000).exec() : 0,
        ]);
        const pageCount = Math.ceil(total / pageSize);
        const page = Math.min(requested, pageCount || 1);
        const customers = total ? firstPage ?? await readPage(page) : [];
        return json({ items: customers.map(value => customerDto(value, false, true)), total, page, pageCount, pageSize, archivedMatches });
      }
      const cursor = request.nextUrl.searchParams.get('cursor');
      let after = {};
      if (cursor) {
        if (cursor.length > 1000) throw new ApiError(400, 'Invalid page. Start the search again.');
        const value = JSON.parse(Buffer.from(cursor, 'base64url').toString());
        if (typeof value.value !== 'string' || typeof value.id !== 'string' || value.query !== query || Boolean(value.archived) !== archived) throw new ApiError(400, 'Invalid page.');
        after = { $or: [{ [sortKey]: { $gt: value.value } }, { [sortKey]: value.value, _id: { $gt: value.id } }] };
      }
      const customers = await CustomerModel.find({ $and: [filter, after] })
        .select(fields).sort({ [sortKey]: 1, _id: 1 }).limit(11).lean();
      const rows = customers.slice(0, 10), last = rows.at(-1);
      return json({ items: rows.map(value => customerDto(value, false, true)),
        next: customers.length > 10 && last ? Buffer.from(JSON.stringify({ value: last[sortKey], id: last._id, query, archived })).toString('base64url') : null });
    }
    return json({ message: 'Not found.' }, 404);
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest, context: Context) {
  function billingResponse<T extends { bill?: { order: { guestId: string } }; order?: { guestId: string }; account?: { bill?: unknown; guestId: string }; booking?: { invoice?: unknown; guest: { id: string } } }>(result: T) {
    const customerId = result.bill?.order.guestId || (result.account?.bill ? result.account.guestId : '') || (result.booking?.invoice ? result.booking.guest.id : '') || result.order?.guestId;
    const settings = contactConfig();
    if (customerId && settings?.mongo) {
      const cookie = request.headers.get('cookie') ?? '';
      after(async () => {
        try {
          const enabled = await BusinessModel.exists({ _id: 'restaurant', contactSync: true });
          const pending = enabled && await CustomerModel.exists({ _id: customerId, archivedAt: null, sync: 'Sync pending' });
          if (pending) await fetch(settings.origin + '/api/google-contacts/sync', { method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: settings.origin, Cookie: cookie },
            body: JSON.stringify({ id: customerId }), signal: AbortSignal.timeout(45_000) });
        } catch { /* Billing is committed. Pending contacts can be retried from Customers. */ }
      });
    }
    return json(result);
  }
  const [action] = (await context.params).action ?? [];
  try {
    checkOrigin(request);
    if (!databaseConfigured()) throw new ApiError(503, 'Add MONGODB_URI to enable the connected workspace.');
    await connectDatabase();
    if (action === 'login') {
      const input = await body(request);
      const emailResult = accountEmailInput.safeParse(input.email);
      if (!emailResult.success || typeof input.password !== 'string' || input.password.length > 256) throw new ApiError(400, 'Enter your email and password.');
      const email = emailResult.data;
      const window = Math.floor(Date.now() / 900_000);
      const attempt = await AttemptModel.findByIdAndUpdate(tokenHash(email) + '-' + window, {
        $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 2) * 900_000) },
      }, { upsert: true, returnDocument: 'after' }).lean();
      if (attempt!.count > 10) throw new ApiError(429, 'Too many attempts. Try again in 15 minutes.');
      if (process.env.OWNER_EMAIL?.trim().toLowerCase() === email && !await UserModel.exists({ _id: 'initial-owner' })) {
        const password = process.env.OWNER_PASSWORD;
        if (!password || password.length < 12 || input.password !== password) throw new ApiError(401, 'Email or password was not accepted.');
        await ensureIndexes();
        await UserModel.updateOne({ _id: 'initial-owner' }, { $setOnInsert: {
          name: process.env.OWNER_NAME?.trim() || 'Owner', email, passwordHash: await hashPassword(password), role: 'Owner', active: true,
        } }, { upsert: true });
      }
      const user = await UserModel.findOne({ email, active: true }).select('+passwordHash').lean();
      const dummy = '0'.repeat(32) + '.' + '0'.repeat(128);
      const valid = await checkPassword(input.password, user?.passwordHash || dummy);
      if (!user || !valid) throw new ApiError(401, 'Email or password was not accepted.');
      const raw = randomBytes(32).toString('hex');
      await SessionModel.create({ _id: tokenHash(raw), userId: user._id, expiresAt: new Date(Date.now() + sessionLifetime * 1000) });
      const response = json({ ok: true });
      response.cookies.set(sessionCookie, raw, { ...cookieOptions(), maxAge: sessionLifetime });
      return response;
    }
    if (action === 'logout') {
      const raw = request.cookies.get(sessionCookie)?.value;
      if (raw) await SessionModel.deleteOne({ _id: tokenHash(raw) });
      const response = json({ ok: true });
      response.cookies.set(sessionCookie, '', { ...cookieOptions(), maxAge: 0 });
      for (const name of [googleAccessCookie, googleFlowCookie]) {
        response.cookies.set(name, '', { ...cookieOptions(), path: '/api/google-contacts', maxAge: 0 });
      }
      return response;
    }
    const user = await requireUser(action === 'business' || action === 'users' || action === 'customer-archive' || action === 'invoice-sequences');
    const input = await body(request);
    if (action === 'customer-gstin') {
      const gstin = z.string().trim().toUpperCase().refine(value => !value || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(value), 'Enter a valid 15-character GSTIN or leave it blank.');
      const value = z.object({ customerId: z.string().min(1).max(100), gstin, expected: z.string().max(15) }).parse(input);
      const saved = await transaction(async session => {
        const customer = await CustomerModel.findOne({ _id: value.customerId, archivedAt: null }).select('customerGstin').session(session).lean();
        if (!customer) throw new ApiError(404, 'Choose an active customer.');
        const current = customer.customerGstin ?? '';
        if (current === value.gstin) return current;
        if (current !== value.expected) throw new ApiError(409, 'This customer GSTIN changed elsewhere. Reload the saved GSTIN and review it before saving.');
        await CustomerModel.updateOne({ _id: value.customerId }, { $set: { customerGstin: value.gstin, changedBy: user.id }, $inc: { revision: 1 } }, { session });
        await AuditModel.create([{ actor: user.name, action: 'Customer GSTIN updated', entityId: value.customerId }], { session });
        return value.gstin;
      }, 'customer-writes');
      return json({ gstin: saved });
    }
    if (action === 'customer-visit-note') {
      if (user.role !== 'Owner') throw new ApiError(403, 'Owner or manager access is required to add a note to an issued visit.');
      const value = z.object({ customerId: z.string().min(1).max(100), billId: z.string().min(1).max(100) }).parse(input);
      const result = await transaction(async session => {
        if (!await CustomerModel.exists({ _id: value.customerId, archivedAt: null }).session(session)) throw new ApiError(404, 'Choose an active customer.');
        const invoice = await InvoiceModel.findById(value.billId).session(session).lean();
        const bill = invoice?.correctedPayload ?? invoice?.payload;
        if (!invoice?.contactHistory || (invoice.contactHistoryCustomer ?? bill?.order.guestId) !== value.customerId) throw new ApiError(404, 'Choose a visit linked to this customer.');
        if (invoice.contactHistoryManual?.trim()) return { order: { guestId: value.customerId }, alreadySaved: true };
        const manual = await queueCustomerHistory(value.customerId, session);
        if (!manual.trim()) throw new ApiError(400, 'Save a manual customer note first.');
        const at = new Date().toISOString();
        await InvoiceModel.updateOne({ _id: invoice._id }, { $set: { contactHistoryManual: manual, contactHistoryManualAt: at } }, { session });
        await AuditModel.create([{ actor: user.name, action: 'Manual note added to issued visit', entityId: value.billId, detail: value.customerId }], { session });
        return { order: { guestId: value.customerId }, savedAt: at };
      }, 'customer-writes');
      return billingResponse(result);
    }
    if (action === 'invoice-sequences') {
      const sequence = await transaction(session => setInvoiceSequence(input, user, session));
      return json({ sequence });
    }
    if (action === 'room-booking') {
      await business();
      return billingResponse(await changeRoomBooking(input, user));
    }
    // Accommodation owns its issued bills and payment history.
    if (['orders', 'checkout-payment', 'link-billed-customer', 'correct-bill', 'refunds'].includes(action)) {
      const orderId = action === 'orders' ? input.order?.id : action === 'link-billed-customer' ? input.orderId : action === 'checkout-payment' ? input.id : undefined;
      if (typeof orderId === 'string' && orderId.startsWith('accommodation-') ||
        typeof input.billId === 'string' && await InvoiceModel.exists({ _id: input.billId, 'payload.order.kind': 'Room booking' })) {
        throw new ApiError(409, 'Manage accommodation bills in Room booking.');
      }
    }
    if (action === 'link-billed-customer') return billingResponse(await linkBilledCustomer(input, user));
    if (action === 'customer-archive') {
      const { id, archived, revision } = z.object({ id: z.string().min(1).max(100), archived: z.boolean(), revision: z.number().int().nonnegative() }).parse(input);
      const customer = await transaction(async session => {
        const previous = await CustomerModel.findById(id).session(session).lean();
        if (!previous) throw new ApiError(404, 'Customer not found.');
        if (Boolean(previous.archivedAt) === archived) return previous;
        if (previous.revision !== revision) throw new ApiError(409, 'This customer changed. Reopen the record and try again.');
        const updated = await CustomerModel.findOneAndUpdate({ _id: id, revision }, {
          $inc: { revision: 1 }, $set: { changedBy: user.id, ...(archived ? { archivedAt: new Date() } : {}) },
          ...(!archived && { $unset: { archivedAt: 1 } }),
        }, { session, returnDocument: 'after' }).lean();
        if (!updated) throw new ApiError(409, 'This customer changed. Reopen the record and try again.');
        await AuditModel.create([{ actor: user.name, action: archived ? 'Customer archived' : 'Customer restored', entityId: id,
          detail: contactFullName(previous) }], { session });
        return updated;
      }, 'customer-writes');
      return json({ customer: customerDto(customer, true) });
    }
    if (action === 'catalog') {
      if (user.access === 'billing') throw new ApiError(403, 'This account cannot change food prices or dining tables.');
      return json(await saveCatalog(input, user));
    }
    if (action === 'room-food') return billingResponse(await changeRoomFood(input, user));
    if (action === 'checkout-payment') return json(await changeCheckoutPayment(input, user));
    if (action === 'orders') return billingResponse(await orderCommand(input, user));
    if (action === 'correct-bill') return billingResponse(await correctBill(input, user));
    if (action === 'refunds') return billingResponse(await refundCommand(input, user));
    if (action === 'profile') {
      if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 120) throw new ApiError(400, 'Enter a name of up to 120 characters.');
      await UserModel.updateOne({ _id: user.id }, { $set: { name: input.name.trim() } });
      return json({ name: input.name.trim() });
    }
    if (action === 'users') {
      const profile = z.object({ access: z.enum(accessPresets), roleName: z.string().trim().min(1).max(40) });
      const change = input.id !== undefined ? z.object({ id: z.string().min(1).max(100),
        active: z.boolean().optional(), profile: profile.optional() }).parse(input) : undefined;
      if (change && (change.id === user.id || (change.active === undefined) === (change.profile === undefined))) {
        throw new ApiError(400, 'Choose another account and one access change.');
      }
      const create = change ? undefined : z.object({ email: accountEmailInput, name: z.string().trim().min(1).max(120),
        password: z.string().min(12).max(256), profile: profile.optional() }).parse(input);
      const proposed = change?.profile ?? create?.profile;
      if (proposed?.roleName.toLocaleLowerCase('en-IN') === 'owner') throw new ApiError(400, 'Use another role name. Owner is reserved for the primary account.');
      if (proposed?.access === 'full' && !user.primaryOwner) throw new ApiError(403, 'Only the primary owner can grant full access.');
      const passwordHash = create ? await hashPassword(create.password) : undefined;
      const savedUser = await transaction(async session => {
        const fresh = await UserModel.findOne({ _id: user.id, active: true }).session(session).lean();
        const actor = fresh && accountAccess(fresh.role, fresh.access, fresh.roleName);
        if (!actor || actor.access !== 'full' || proposed?.access === 'full' && !actor.primaryOwner) throw new ApiError(403, 'Your account cannot make this access change.');
        if (change) {
          const target = await UserModel.findById(change.id).session(session).lean();
          if (!target) throw new ApiError(404, 'Staff account not found.');
          const current = accountAccess(target.role, target.access, target.roleName);
          if (!canManageAccount(actor, current)) throw new ApiError(403, 'This account is managed by the primary owner.');
          const fields = change.profile ?? { active: change.active };
          if (change.profile ? current.access === change.profile.access && current.roleName === change.profile.roleName : target.active === change.active) return target;
          await UserModel.updateOne({ _id: target._id }, { $set: fields }, { session, runValidators: true });
          await SessionModel.deleteMany({ userId: target._id }).session(session);
          await AuditModel.create([{ actor: user.name, action: 'Staff access changed', entityId: target._id,
            detail: change.profile ? `${target.name} · ${current.roleName} (${current.access}) → ${change.profile.roleName} (${change.profile.access})`
              : target.name + (change.active ? ' · enabled' : ' · disabled') }], { session });
          return { ...target, ...fields };
        } else if (create) {
          const id = randomUUID();
          const [created] = await UserModel.create([{ _id: id, name: create.name, email: create.email, passwordHash, role: 'Staff', active: true, ...create.profile }], { session });
          await AuditModel.create([{ actor: user.name, action: 'Staff account created', entityId: id,
            detail: create.name + ' · ' + (create.profile?.roleName ?? 'Staff') }], { session });
          return created;
        }
      }, 'staff-access');
      if (!savedUser) throw new ApiError(400, 'Choose a staff account.');
      return json({ ok: true, user: { id: savedUser._id, name: savedUser.name, email: savedUser.email, active: savedUser.active,
        ...accountAccess(savedUser.role, savedUser.access, savedUser.roleName) } });
    }
    if (action === 'customers') {
      const value = customerInput.parse(input);
      const saved = await transaction(async session => {
        const previous = await CustomerModel.findById(value.id).session(session).lean();
        if (previous && value.revision !== previous.revision) throw new ApiError(409, 'Someone updated this customer. Open their record again before saving.');
        if (previous?.archivedAt) throw new ApiError(409, 'Restore this customer before editing.');
        if (value.phone && value.phone !== previous?.phone) {
          const duplicate = await CustomerModel.findOne({ _id: { $ne: value.id }, ...customerDuplicatePhone(value.phone) })
            .select('_id name middleName surname archivedAt').session(session).lean();
          if (duplicate) {
            throw new ApiError(409, 'This phone number belongs to ' + contactFullName(duplicate) +
              (duplicate.archivedAt ? '. The customer is archived. Ask the owner to restore them under Customers → Archived.'
                : '. Open Customers and search this number to use the existing customer.'));
          }
        }
        const sync: 'Sync pending' | 'No phone' = googleContactsForGuest(value).length ? 'Sync pending' : 'No phone';
        const surname = value.surname ?? previous?.surname;
        const middleName = value.middleName ?? previous?.middleName;
        const original = (phone: string, raw?: string | null) => raw && parseContactPhone(raw) === phone ? raw : phone;
        const fields = { name: value.name, middleName, surname, nameKey: contactFullName({ name: value.name, middleName, surname }).toLocaleLowerCase('en-IN'), phone: value.phone,
          phoneOriginal: original(value.phone, previous?.phone === value.phone && previous.phoneOriginal ? previous.phoneOriginal : value.phoneOriginal ?? input.phone),
          contactNote: value.contactNote, companions: value.companions.map(person => {
            const prior = previous?.companions.find(item => item.id === person.id && item.phone === person.phone);
            return { ...person, phoneOriginal: original(person.phone, prior?.phoneOriginal ?? person.phoneOriginal) };
          }), notes: user.role === 'Owner' ? value.notes : previous?.notes || '',
          assigned: previous?.assigned || user.role, changedBy: user.id, sync };
        if (previous) {
          const updated = await CustomerModel.findOneAndUpdate({ _id: value.id, revision: value.revision }, {
            $set: fields, $inc: { revision: 1 }, $unset: { syncConfirmedAt: 1, syncIssue: 1 },
          }, { session, returnDocument: 'after', runValidators: true }).lean();
          if (!updated) throw new ApiError(409, 'Someone updated this customer. Refresh and try again.');
          return updated;
        }
        const [created] = await CustomerModel.create([{ _id: value.id, ...fields }], { session });
        return created.toObject();
      }, 'customer-writes');
      return json({ customer: customerDto(saved, user.role === 'Owner') });
    }
    if (action === 'business') {
      const value = businessInput.parse(input);
      if (value.taxRate > 0 && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(value.gstin)) throw new ApiError(400, 'Enter a valid 15-character GSTIN.');
      const { revision, ...fields } = value;
      let saved: Awaited<ReturnType<typeof business>> | null = null;
      const database = await connectDatabase();
      await database.connection.transaction(async session => {
        const existing = await business();
        if (existing?.revision !== revision) throw new ApiError(409, 'Settings changed on another device. Reload before saving.');
        saved = await BusinessModel.findOneAndUpdate({ _id: 'restaurant', revision }, { $set: { ...fields, gstin: sweetRascalGstin, changedBy: user.id }, $inc: { revision: 1 } },
          { returnDocument: 'after', runValidators: true, session }).lean();
        if (!saved) throw new ApiError(409, 'Settings changed on another device. Reload before saving.');
        await AuditModel.create([{ actor: user.name, action: 'Settings updated', entityId: 'restaurant',
          detail: 'GST ' + existing.taxRate * 2 + '% → ' + fields.taxRate * 2 + '%; applies to new orders.' }], { session });
      });
      return json({ business: businessDto(saved!) });
    }
    return json({ message: 'Not found.' }, 404);
  } catch (error) { return failure(error); }
}
