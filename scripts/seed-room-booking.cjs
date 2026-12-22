const fs = require('node:fs');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');
const ts = require('typescript');
require('@next/env').loadEnvConfig(process.cwd());

// Fixtures belong exclusively to the existing isolated demo database.
process.env.MONGODB_DB = 'sweet_rascal_demo';
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const load = Module._load;
Module._load = function (name, ...args) { return name === 'server-only' ? {} : load.call(this, name, ...args); };

const { connectDatabase } = require('../lib/server/database.ts');
const { AccommodationBookingModel, CustomerModel } = require('../lib/server/models.ts');
const { changeRoomBooking, readRoomBooking } = require('../lib/server/room-booking.ts');
const { business } = require('../lib/server/operations.ts');
const { serviceDay } = require('../lib/demo.ts');
const { addDays, bookingTotals } = require('../modules/room-booking/booking-calculations.ts');

async function seed() {
  const database = await connectDatabase();
  if (database.connection.name !== 'sweet_rascal_demo' ||
      !await database.connection.db.collection('restaurantcatalogs').findOne({ _id: 'restaurant', seededBy: 'sweet-rascal-demo' })) {
    throw Object.assign(new Error('Initialize the isolated demonstration database with npm run db:seed:demo first.'), { code: 'DEMO_NOT_INITIALIZED' });
  }
  const user = { id: 'demo-seed', email: '', name: 'Demo staff', role: 'Owner', access: 'full' };
  const settings = await business();
  const { rooms } = await readRoomBooking(user, settings);
  const today = serviceDay();
  const fixtures = [
    { key: 'confirmed', room: 'sunny-side', guest: 'demo-guest-1', advance: 150000, from: addDays(today, 1), to: addDays(today, 3) },
    { key: 'checked-in', room: 'constantia', guest: 'demo-guest-2', advance: 100000, from: today, to: addDays(today, 1) },
    { key: 'issued', room: 'belmont', guest: 'demo-guest-3', advance: 200000, from: today, to: addDays(today, 1) },
  ];
  for (const fixture of fixtures) {
    const id = 'RB-DEMO-' + fixture.key;
    const room = rooms.find(row => row.id === fixture.room);
    const guest = await CustomerModel.findById(fixture.guest).lean();
    if (!room || !guest) throw new Error('Required demo room or customer is unavailable.');
    const existing = await AccommodationBookingModel.findById(id).lean();
    if (existing) { console.log(id + ' already exists.'); continue; }
    let booking = {
      id, roomId: room.id, roomName: room.name, rate: room.rate,
      guest: { id: guest._id, name: guest.name, phone: guest.phone ?? '' },
      checkIn: fixture.from + 'T12:00', checkOut: fixture.to + 'T10:00', status: 'Confirmed',
      discount: 0, extraCharge: 0, extraReviewed: false, notes: 'Sample accommodation booking',
      payments: [{ id: randomUUID(), at: new Date().toISOString(), method: 'UPI', amount: fixture.advance, kind: 'advance' }], events: [],
    };
    async function save(changes, issue=false) {
      const result = await changeRoomBooking({ requestId: randomUUID(), expectedRevision: booking.revision,
        booking: { ...booking, ...changes }, ...(issue ? { issue: true, marked: true } : {}) }, user);
      booking = result.booking;
    }
    await save({});
    if (fixture.key !== 'confirmed') await save({ status: 'Checked in' });
    if (fixture.key === 'issued') {
      await save({ payments: [...booking.payments, { id: randomUUID(), at: new Date().toISOString(), amount: bookingTotals(booking).balance, method: 'Cash', kind: 'room' }] });
      await save({ status: 'Checked out' }, true);
    }
    console.log(id + ' · ' + (booking.invoice?.id ?? booking.status));
  }
}
seed().catch(error => {
  console.error(error.name === 'ApiError' || error.code === 'DEMO_NOT_INITIALIZED' ? error.message : 'Demo room booking seed failed (' + error.name + (error.code ? ', ' + error.code : '') + ').');
  process.exitCode = 1;
}).finally(() => require('mongoose').disconnect());
