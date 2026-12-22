const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);

const { bookingSampleData } = require('../modules/room-booking/booking-data.ts');
const { bookingTotals, checkInDateWarning, DEFAULT_CHECK_OUT_TIME, isPastUnbilledStay, parseBookingGuestCount, roomAvailable, nights } = require('../modules/room-booking/booking-calculations.ts');
const { roomBookingInvoiceBusiness } = require('../modules/room-booking/invoice-business.ts');
const { emptyVisit, visitTotals, occupiesTable } = require('../lib/demo.ts');
const { canManageBilling } = require('../lib/staff-access.ts');

const { rooms, bookings } = bookingSampleData('2026-12-21');
const restaurantSettings = { name: 'Sweet Rascal', gstin: '33AAACP1935C1Z0', address: 'Yercaud', phone: '+91 94437 00000', footer: 'Gramercy!' };
const accommodationBusiness = roomBookingInvoiceBusiness(restaurantSettings);
assert.equal(accommodationBusiness.name, 'Regent Hill Side Villa and Resort');
assert.equal(accommodationBusiness.gstin, '33ABBPV9349P1ZT');
assert.equal(accommodationBusiness.address, restaurantSettings.address);
assert.equal(restaurantSettings.name, 'Sweet Rascal');
assert.equal(restaurantSettings.gstin, '33AAACP1935C1Z0');
const baseline = bookings[0];
const total = bookingTotals(baseline);
assert.deepEqual(rooms.map(room => room.rate), [540000, 400000, 480000, 400000, 600000]);
assert.equal(total.count, 2);
assert.equal(total.total, 1080000);
assert.equal(total.base + total.cgst + total.sgst, total.total);
assert.equal(total.balance, total.total - 200000);
assert.equal(nights('2026-12-21T12:00', '2026-12-22T11:00'), 1);
assert.equal(roomAvailable(rooms[0], bookings, '2026-12-21T12:00', '2026-12-22T11:00'), false);
assert.equal(roomAvailable(rooms[0], bookings, '2026-12-22T12:00', '2026-12-23T11:00'), true);
assert.equal(roomAvailable({ ...rooms[0], housekeeping: 'Maintenance' }, [], '2026-12-21T12:00', '2026-12-22T11:00'), false);

const stay = { checkIn: '2026-12-22T12:00', checkOut: '2026-12-23T' + DEFAULT_CHECK_OUT_TIME };
assert.equal(baseline.checkOut.slice(11), '10:00');
assert.match(checkInDateWarning(stay, '2026-12-21T12:00'), /starts on a later date/);
assert.equal(checkInDateWarning(stay, '2026-12-22T10:45'), undefined);
assert.equal(checkInDateWarning(stay, '2026-12-23T09:59'), undefined);
assert.match(checkInDateWarning(stay, '2026-12-23T10:00'), /check-out time has passed/);
assert.equal(checkInDateWarning({ ...stay, checkOut: '2026-12-24T10:00' }, '2026-12-23T10:00'), undefined);
const historical = { ...bookings[1], ...stay };
assert.equal(isPastUnbilledStay(historical, '2026-12-23T09:59'), false);
assert.equal(isPastUnbilledStay(historical, '2026-12-23T10:00'), true);
for (const status of ['Checked in', 'Checked out', 'Cancelled', 'No-show']) {
  assert.equal(isPastUnbilledStay({ ...historical, status }, '2026-12-24T10:00'), false);
}
assert.equal(isPastUnbilledStay({ ...historical, actualIn: historical.checkIn }, '2026-12-24T10:00'), false);
assert.equal(isPastUnbilledStay({ ...historical, invoice: bookings.find(booking => booking.invoice).invoice }, '2026-12-24T10:00'), false);
assert.equal(parseBookingGuestCount(''), undefined);
assert.equal(parseBookingGuestCount('  '), undefined);
assert.equal(parseBookingGuestCount('1'), 1);
assert.equal(parseBookingGuestCount('99'), 99);
for (const input of ['0', '-1', '1.5', '1e1', '100']) assert.ok(Number.isNaN(parseBookingGuestCount(input)));

const revised = { ...baseline, extraCharge: 80000, discount: 50000, extraItems: [
  { id: '1', name: 'Extra bedding', amount: 50000 }, { id: '2', name: 'Late checkout', amount: 30000 },
]};
const adjusted = bookingTotals(revised);
assert.equal(adjusted.total, total.total + 30000);
assert.equal(adjusted.base + adjusted.cgst + adjusted.sgst, adjusted.total);
assert.equal(bookingTotals({ ...revised, payments: revised.payments.map(p => ({ ...p, reversed: true })) }).paid, 0);
assert.equal(bookingTotals({ ...revised, payments: [...revised.payments, { id: 'return', at: revised.checkIn, method: 'Cash', amount: -50000, kind: 'advance' }] }).paid, 150000);
assert.equal(bookingTotals({ ...revised, status: 'Cancelled' }).total, 0);
assert.equal(bookingTotals({ ...revised, status: 'Checked out', actualOut: revised.checkOut.slice(0, 10) + 'T15:00', extraReviewed: false }).needsReview, true);

const accommodation = { ...emptyVisit('Owner'), kind: 'Room booking', roomBooking: revised, table: 'unrelated-table' };
const financial = visitTotals(accommodation, 2.5);
assert.equal(financial.total, adjusted.total);
assert.equal(financial.net, adjusted.base);
assert.equal(financial.tax, adjusted.cgst);
assert.equal(occupiesTable(accommodation), false);
assert.equal(canManageBilling('Staff', 'staff'), false);
assert.equal(canManageBilling('Staff', 'billing'), true);
for (const booking of bookings.filter(booking => booking.invoice)) assert.equal(bookingTotals(booking.invoice.booking).balance, 0);
console.log('Accommodation calculations, overlap, extra charges, payment reversal, return, late checkout, shared financial totals, permissions and sample invoices passed.');
