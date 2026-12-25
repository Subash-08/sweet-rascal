import 'server-only';
import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { accessPresets } from '../staff-access';

const options = { timestamps: true, strict: 'throw' as const };
const userSchema = new Schema({
  _id: { type: String, required: true },
  email: { type: String, required: true },
  name: { type: String, required: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['Owner', 'Staff'], required: true },
  access: { type: String, enum: accessPresets },
  roleName: { type: String, trim: true, maxlength: 40 },
  active: { type: Boolean, default: true },
}, options);
userSchema.index({ email: 1 }, { unique: true });
const sessionSchema = new Schema({
  _id: { type: String, required: true },
  userId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, options);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1 });

const companionSchema = new Schema({
  id: { type: String, required: true }, name: { type: String, required: true },
  surname: { type: String },
  phone: { type: String, required: true }, phoneOriginal: String, saveToGoogle: { type: Boolean, default: false },
  googleMode: { type: String, enum: ['grouped', 'separate', 'none'] },
}, { _id: false });
const customerSchema = new Schema({
  _id: { type: String, required: true }, name: { type: String, required: true },
  middleName: { type: String },
  surname: { type: String },
  nameKey: { type: String, required: true }, phone: { type: String, default: '' }, phoneOriginal: String,
  customerGstin: { type: String, default: '' },
  notes: { type: String, default: '' }, contactNote: { type: String, default: '' },
  companions: { type: [companionSchema], default: [] },
  assigned: { type: String, enum: ['Owner', 'Staff'], required: true },
  sync: { type: String, enum: ['Synced', 'Sync pending', 'No phone'], required: true },
  syncConfirmedAt: String, syncIssue: String, googleHistoryNote: String, googleHistoryManual: String,
  archivedAt: Date,
  googleLink: { type: new Schema({
    scope: { type: String, required: true }, group: { type: String, required: true },
    resource: { type: String, required: true }, fingerprint: { type: String, required: true },
  }, { _id: false }) },
  revision: { type: Number, default: 0 }, changedBy: { type: String, required: true },
}, options);
customerSchema.index({ nameKey: 1, _id: 1 });
customerSchema.index({ phone: 1, _id: 1 });
customerSchema.index({ archivedAt: 1, nameKey: 1, _id: 1 });
customerSchema.index({ archivedAt: 1, phone: 1, _id: 1 });
customerSchema.index({ archivedAt: 1, createdAt: -1, _id: -1 });
customerSchema.index({ updatedAt: -1, _id: -1 });
customerSchema.index({ sync: 1, archivedAt: 1, _id: 1 });
customerSchema.index({ 'googleLink.scope': 1, 'googleLink.group': 1 });
customerSchema.index({ 'companions.phone': 1 });

const businessSchema = new Schema({
  _id: { type: String, required: true },
  name: { type: String, required: true }, address: { type: String, required: true },
  phone: { type: String, required: true }, gstin: { type: String, default: '' },
  footer: { type: String, default: '' }, taxRate: { type: Number, required: true },
  contactSync: { type: Boolean, default: false }, staffDiscountLimit: { type: Number, default: 10 },
  revision: { type: Number, default: 0 }, changedBy: { type: String, required: true },
}, options);
const integrationSchema = new Schema({
  _id: { type: String, required: true }, encrypted: { type: String, required: true },
  labelScope: String, labelGroup: String, lastLabelSync: String,
}, options);
const lockSchema = new Schema({
  _id: { type: String, required: true }, owner: { type: String, required: true }, expiresAt: { type: Date, required: true },
});
lockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const attemptSchema = new Schema({
  _id: { type: String, required: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, required: true },
});
attemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const auditSchema = new Schema({
  actor: { type: String, required: true }, action: { type: String, required: true },
  entityId: { type: String, required: true }, at: { type: Date, default: Date.now },
  detail: { type: String, default: '' },
});
// Large operational snapshots are validated by Zod before persistence. Search and
// concurrency fields live outside the snapshot so MongoDB can index them.
const catalogSchema = new Schema({ _id: String, payload: { type: Schema.Types.Mixed, required: true }, revision: { type: Number, default: 0 } }, options);
const orderSchema = new Schema({ _id: String, payload: { type: Schema.Types.Mixed, required: true }, status: String, table: String,
  room: Schema.Types.Mixed, roomTables: [String], requestId: String, occupied: Boolean, revision: { type: Number, default: 0 } }, options);
orderSchema.index({ requestId: 1 }, { unique: true, sparse: true });
orderSchema.index({ occupied: 1, table: 1 });
orderSchema.index({ roomTables: 1 });
orderSchema.index({ 'room.date': -1, status: 1 }, { sparse: true });
orderSchema.index({ status: 1, 'room.bill.date': -1, updatedAt: -1 }, { partialFilterExpression: { room: { $exists: true } } });
const roomCommandSchema = new Schema({ _id: String, signature: String, orderId: String, expiresAt: Date }, options);
roomCommandSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
orderSchema.index({ status: 1, updatedAt: -1 });
orderSchema.index({ 'payload.date': 1, 'payload.time': 1, _id: 1 });
orderSchema.index({ status: 1, 'payload.date': 1, 'payload.time': 1, _id: 1 });
orderSchema.index({ 'payload.guestId': 1, status: 1 });
orderSchema.index({ 'payload.events.at': -1 });
orderSchema.index({ 'payload.payments.date': -1 });
orderSchema.index({ 'payload.advance.date': -1 });
orderSchema.index({ 'payload.paymentReversals.date': -1 });
orderSchema.index({ 'payload.paymentReversals.payment.date': -1 });
const invoiceSchema = new Schema({ contactHistory: Boolean, contactHistoryCustomer: String, contactHistoryManual: String, contactHistoryManualAt: String, _id: String, orderId: { type: String, required: true }, date: { type: String, required: true }, payload: { type: Schema.Types.Mixed, required: true },
  correctedPayload: Schema.Types.Mixed, correctionVersion: { type: Number, default: 0 }, corrections: { type: [Schema.Types.Mixed], default: [] } }, options);
invoiceSchema.index({ contactHistoryCustomer: 1, contactHistory: 1 });
invoiceSchema.index({ orderId: 1 }, { unique: true });
invoiceSchema.index({ date: -1, _id: -1 });
invoiceSchema.index({ 'payload.order.guestId': 1, date: -1, _id: -1 });
invoiceSchema.index({ 'correctedPayload.order.guestId': 1, date: -1, _id: -1 }, { sparse: true });
const refundSchema = new Schema({ _id: String, billId: { type: String, required: true }, payload: { type: Schema.Types.Mixed, required: true } }, options);
refundSchema.index({ billId: 1, createdAt: -1 });
refundSchema.index({ 'payload.at': 1 });
refundSchema.index({ 'payload.at': -1, _id: -1 });
const accommodationRoomSchema = new Schema({ _id: String, payload: { type: Schema.Types.Mixed, required: true }, revision: { type: Number, required: true } }, options);
const accommodationBookingSchema = new Schema({ _id: String, payload: { type: Schema.Types.Mixed, required: true }, revision: { type: Number, required: true } }, options);
accommodationBookingSchema.index({ 'payload.roomId': 1, 'payload.status': 1, 'payload.checkIn': 1 });
accommodationBookingSchema.index({ 'payload.checkIn': -1, _id: 1 });
accommodationBookingSchema.index({ 'payload.invoice.id': 1 }, { sparse: true });
const accommodationCommandSchema = new Schema({ _id: String, signature: { type: String, required: true }, actor: { type: String, required: true }, response: { type: Schema.Types.Mixed, required: true } }, options);
const counterSchema = new Schema({ _id: String, value: { type: Number, default: 0 } });
auditSchema.index({ at: -1, _id: -1 });
auditSchema.index({ entityId: 1, at: -1 });

function registered<T>(name: string, schema: Schema<T>): Model<T> {
  const existing = models[name] as Model<T> | undefined;
  if (!existing) return model<T>(name, schema);
  // Next.js hot reload keeps Mongoose models alive after this module changes.
  // Add new fields to that cached schema before strict updates use them.
  if (process.env.NODE_ENV !== 'production') {
    for (const path of Object.keys(schema.obj)) {
      const cached = existing.schema.path(path);
      if (!cached || cached.instance !== schema.path(path)?.instance) {
        existing.schema.add(schema.pick([path], { _id: false, timestamps: false }));
      }
    }
  }
  return existing;
}
export const UserModel = registered<InferSchemaType<typeof userSchema>>('RestaurantUser', userSchema);
export const SessionModel = registered<InferSchemaType<typeof sessionSchema>>('RestaurantSession', sessionSchema);
export const CustomerModel = registered<InferSchemaType<typeof customerSchema>>('RestaurantCustomer', customerSchema);
export const BusinessModel = registered<InferSchemaType<typeof businessSchema>>('RestaurantBusiness', businessSchema);
export const IntegrationModel = registered<InferSchemaType<typeof integrationSchema>>('RestaurantIntegration', integrationSchema);
export const LockModel = registered<InferSchemaType<typeof lockSchema>>('RestaurantLock', lockSchema);
export const AttemptModel = registered<InferSchemaType<typeof attemptSchema>>('RestaurantAttempt', attemptSchema);
export const AuditModel = registered<InferSchemaType<typeof auditSchema>>('RestaurantAudit', auditSchema);
export const CatalogModel = registered<InferSchemaType<typeof catalogSchema>>('RestaurantCatalog', catalogSchema);
export const OrderModel = registered<InferSchemaType<typeof orderSchema>>('RestaurantOrder', orderSchema);
export const RoomCommandModel = registered('RestaurantRoomCommand', roomCommandSchema);
export const InvoiceModel = registered<InferSchemaType<typeof invoiceSchema>>('RestaurantInvoice', invoiceSchema);
export const RefundModel = registered<InferSchemaType<typeof refundSchema>>('RestaurantRefund', refundSchema);
export const CounterModel = registered<InferSchemaType<typeof counterSchema>>('RestaurantCounter', counterSchema);

export const AccommodationRoomModel = registered('RestaurantAccommodationRoom', accommodationRoomSchema);
export const AccommodationBookingModel = registered('RestaurantAccommodationBooking', accommodationBookingSchema);
export const AccommodationCommandModel = registered('RestaurantAccommodationCommand', accommodationCommandSchema);

let accommodationIndexes: Promise<void> | undefined;
export function ensureAccommodationIndexes() {
  accommodationIndexes ??= Promise.all([AccommodationRoomModel, AccommodationBookingModel, AccommodationCommandModel].map(async model => {
    // Existing installs disable autoIndex. Initialize new collections outside the transaction.
    await model.createCollection().catch(error => { if (error?.code !== 48) throw error; });
    await model.createIndexes();
  })).then(() => {}).catch(error => { accommodationIndexes = undefined; throw error; });
  return accommodationIndexes;
}

let readIndexes: Promise<void> | undefined;
export function ensureReadIndexes() {
  readIndexes ??= Promise.all([OrderModel, InvoiceModel, RefundModel, RoomCommandModel].map(model => model.createIndexes())).then(() => {})
    .catch(error => { readIndexes = undefined; throw error; });
  return readIndexes;
}

let customerDirectoryIndex: Promise<string> | undefined;
export function ensureCustomerDirectoryIndex() {
  customerDirectoryIndex ??= CustomerModel.collection.createIndex({ archivedAt: 1, createdAt: -1, _id: -1 })
    .catch(error => { customerDirectoryIndex = undefined; throw error; });
  return customerDirectoryIndex;
}

/** Only add declared indexes. Existing indexes are never dropped automatically. */
export async function ensureIndexes() {
  await Promise.all([UserModel, SessionModel, CustomerModel, BusinessModel, IntegrationModel, LockModel, AttemptModel, AuditModel, CatalogModel, OrderModel, InvoiceModel, RefundModel, CounterModel, RoomCommandModel, AccommodationRoomModel, AccommodationBookingModel, AccommodationCommandModel]
    .map(async model => model.createIndexes()));
}
