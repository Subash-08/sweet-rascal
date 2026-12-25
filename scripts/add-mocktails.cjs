/* Explicit menu maintenance only. Preview by default; --apply saves the reviewed menu. */
const { isDeepStrictEqual } = require('node:util');
const flavours = ['Cucumber', 'Green Apple', 'Mojito Mint', 'Blue Curaçao', 'Grenadine', 'Passion Fruit', 'Peach', 'Green Mint', 'Citrus Punch'];
const key = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/^(monin|mala[’']?s)\s+/i, '').replace(/mocktails?/g, '').replace(/[^a-z0-9]/g, '');
const isMocktail = dish => /^mocktails?$/i.test(dish.category.trim()) || /\bmocktail\b/i.test(dish.name);

function planMocktails(payload) {
  if (!Array.isArray(payload?.dishes) || !Array.isArray(payload.categories)) throw Error('Existing menu is missing.');
  const next = structuredClone(payload), added = [], updated = [];
  const categoryMatches = next.categories.filter(category => /^mocktails?$/i.test(category.trim()));
  if (categoryMatches.length > 1) throw Error('More than one Mocktails category exists. Review categories first.');
  const category = categoryMatches[0] || 'Mocktails';
  if (!categoryMatches.length) next.categories.push(category);
  next.dishTypes = [...new Set([...(next.dishTypes || ['Non-veg', 'Egg', 'Veg']), ...next.dishes.map(dish => dish.kind), 'Beverages'])];
  for (const flavour of flavours) {
    const name = flavour + ' Mocktail', matches = next.dishes.filter(dish => isMocktail(dish) && key(dish.name) === key(flavour));
    if (matches.length > 1) throw Error('Existing duplicate flavour needs review: ' + flavour);
    if (matches.length) {
      const dish = matches[0], before = { ...dish };
      Object.assign(dish, { name, category, price: 15000, kind: 'Beverages', available: true });
      if (!isDeepStrictEqual(before, dish)) updated.push(name);
    } else {
      const id = 'dish-mocktail-' + key(flavour);
      if (next.dishes.some(dish => dish.id === id)) throw Error('Dish ID already belongs to another item: ' + id);
      next.dishes.push({ id, name, category, price: 15000, kind: 'Beverages', available: true, description: '' });
      added.push(name);
    }
  }
  // The requested selling price applies to all items in the Mocktails category.
  for (const dish of next.dishes) if (dish.category === category && dish.price !== 15000) {
    dish.price = 15000;
    if (!updated.includes(dish.name)) updated.push(dish.name);
  }
  if (next.dishes.length > 1000 || next.categories.length > 100 || next.dishTypes.length > 100) throw Error('Menu size limit exceeded.');
  return { payload: next, added, updated, changed: !isDeepStrictEqual(payload, next) };
}

async function saveMocktails(client, db, expected) {
  const session = client.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      // Use the same serialization counter as normal menu saves and billing operations.
      await db.collection('restaurantcounters').updateOne({ _id: 'operations' }, { $inc: { value: 1 } }, { upsert: true, session });
      const current = await db.collection('restaurantcatalogs').findOne({ _id: 'restaurant' }, { session });
      if (!current || current.revision !== expected.revision || !isDeepStrictEqual(current.payload, expected.payload)) throw Error('Menu changed since preview. Inspect and retry.');
      result = planMocktails(current.payload);
      if (!result.changed) return;
      const now = new Date();
      await db.collection('restaurantcatalogs').updateOne({ _id: current._id }, { $set: { payload: result.payload, updatedAt: now }, $inc: { revision: 1 } }, { session });
      await db.collection('restaurantaudits').insertOne({ actor: 'Owner · approved menu update', action: 'Mocktail menu updated', entityId: 'restaurant',
        detail: '₹150 each · Added: ' + result.added.join(', ') + (result.updated.length ? ' · Updated: ' + result.updated.join(', ') : ''), at: now }, { session });
    });
    return result;
  } finally { await session.endSession(); }
}

module.exports = { flavours, planMocktails, saveMocktails };
if (require.main === module) {
  require('@next/env').loadEnvConfig(process.cwd());
  const { MongoClient, BSON: { EJSON } } = require('mongodb');
  const fs = require('node:fs'), path = require('node:path');
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  (async () => {
    try {
      await client.connect();
      const db = client.db(process.env.MONGODB_DB?.trim() || 'sweet_rascal');
      const current = await db.collection('restaurantcatalogs').findOne({ _id: 'restaurant' });
      const plan = planMocktails(current?.payload);
      if (process.argv.includes('--apply') && plan.changed) {
        const directory = path.resolve('.sweet-rascal/backups/mocktail-menu');
        fs.mkdirSync(directory, { recursive: true });
        const backup = path.join(directory, new Date().toISOString().replace(/[:.]/g, '-') + '.json');
        const content = EJSON.stringify(current, null, 2);
        fs.writeFileSync(backup, content, { flag: 'wx' });
        if (!isDeepStrictEqual(EJSON.parse(fs.readFileSync(backup, 'utf8')), current)) throw Error('Menu backup verification failed.');
        await saveMocktails(client, db, current);
        const saved = await db.collection('restaurantcatalogs').findOne({ _id: 'restaurant' });
        if (!isDeepStrictEqual(saved.payload, plan.payload) || saved.revision !== current.revision + 1) throw Error('Saved menu verification failed.');
        console.log(JSON.stringify({ saved: true, database: db.databaseName, backup, added: plan.added, updated: plan.updated, revision: saved.revision }, null, 2));
      } else console.log(JSON.stringify({ saved: false, preview: !process.argv.includes('--apply'), alreadyComplete: !plan.changed, database: db.databaseName, added: plan.added, updated: plan.updated }, null, 2));
    } catch (error) {
      const safe = /menu|flavour|Dish ID|backup/i.test(error.message);
      console.error(safe ? error.message : 'Database operation failed; credentials were not logged.');
      process.exitCode = 1;
    } finally { await client.close(); }
  })();
}
