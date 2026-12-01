const fs = require('node:fs');
const Module = require('node:module');
const { createHash } = require('node:crypto');
const ts = require('typescript');
require('@next/env').loadEnvConfig(process.cwd());
process.env.MONGODB_DB = 'sweet_rascal_demo';

require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const load = Module._load;
Module._load = function (name, ...args) {
  return name === 'server-only' ? {} : load.call(this, name, ...args);
};
const { changeRoomFood } = require('../lib/server/room-food.ts');
const { connectDatabase } = require('../lib/server/database.ts');
const { OrderModel, CustomerModel } = require('../lib/server/models.ts');
const { catalog } = require('../lib/server/operations.ts');
const { roomTotals } = require('../lib/room-food-preview.ts');
const { serviceDay } = require('../lib/demo.ts');

function uuid(key) {
  const hash = createHash('sha256').update('sweet-rascal-demo-room-v1:' + key).digest('hex');
  return hash.slice(0, 8) + '-' + hash.slice(8, 12) + '-4' + hash.slice(13, 16) + '-8' + hash.slice(17, 20) + '-' + hash.slice(20, 32);
}

async function seed() {
  const database = await connectDatabase();
  if (!await database.connection.db.collection('restaurantcatalogs').findOne({ _id: 'restaurant', seededBy: 'sweet-rascal-demo' })) {
    throw new Error('Run npm run db:seed:demo before adding room food fixtures.');
  }
  const menu = await catalog();
  const user = { id: 'demo-seed', email: '', name: 'Demo staff', role: 'Owner' };
  const date = serviceDay();
  const fixtures = [
    { room: 'Sample Rose', guestId: 'demo-guest-1', meals: [['Breakfast', '08:30', ['dosa', 'coffee']], ['Lunch', '13:00', ['fish', 'rice']]], mode: 'partial' },
    { room: 'Sample Fern', guestId: 'demo-guest-2', meals: [['Breakfast', '08:45', ['coffee']]], mode: 'draft' },
    { room: 'Sample Canopy', guestId: 'demo-guest-3', meals: [['Breakfast', '08:15', ['dosa']], ['Lunch', '12:30', ['chicken', 'rice']], ['Dinner', '18:15', ['fish', 'pudding']]], mode: 'issued' },
  ];
  for (const fixture of fixtures) {
    const guest = await CustomerModel.findById(fixture.guestId).select('name').lean();
    if (!guest) throw new Error('The demo customer records are missing.');
    if (await OrderModel.exists({ 'room.room': fixture.room, 'room.guestId': fixture.guestId })) {
      console.log(fixture.room + ' already has a sample record.');
      continue;
    }
    let account;
    async function apply(step, data) {
      const result = await changeRoomFood({ requestId: uuid(date + fixture.room + step), id: account?.id, revision: account?.revision, data }, user);
      account = result.account;
    }
    await apply('open', { type: 'open', details: { guestId: fixture.guestId, guest: guest.name, room: fixture.room, phone: '', guests: 2 } });
    for (const [session, time, dishIds] of fixture.meals) {
      const id = uuid(date + fixture.room + session);
      const items = dishIds.map(id => {
        const dish = menu.dishes.find(item => item.id === id && item.available);
        if (!dish) throw new Error('A dish required by the demo fixtures is missing or sold out.');
        return { id, name: dish.name, price: dish.price, quantity: 1 };
      });
      await apply(session, { type: 'meal', meal: { id, date, time, session, table: '', items, status: fixture.mode === 'draft' ? 'Draft' : 'Order taken' } });
      if (fixture.mode !== 'draft') await apply('served-' + session, { type: 'served', mealId: id });
    }
    if (fixture.mode !== 'draft') await apply('cash', { type: 'payment', method: 'Cash', amount: Math.min(10000, roomTotals(account).balance) });
    if (fixture.mode === 'issued') {
      if (roomTotals(account).balance) await apply('upi', { type: 'payment', method: 'UPI', amount: roomTotals(account).balance });
      await apply('issue', { type: 'issue', confirmedServed: true });
    }
    console.log(fixture.room + ' ready · ' + (account.bill?.id ?? account.id));
  }
}

seed().catch(error => {
  console.error(error.name === 'ApiError' ? error.message : 'Room food seed failed (' + error.name + '). Check demo setup and MongoDB access.');
  process.exitCode = 1;
}).finally(() => require('mongoose').disconnect());
