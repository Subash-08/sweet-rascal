const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Load the pure TypeScript preview model without starting the app or a database.
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { initialData, serviceDay } = require('../lib/demo.ts');
const { seedRoomFood, roomTotals, roomInvoice } = require('../lib/room-food-preview.ts');
const state = seedRoomFood(initialData.business);
assert.equal(roomTotals(state.accounts[0]).total, 115500);
assert.equal(roomTotals(state.accounts[0]).balance, 95500);
assert.equal(roomTotals(state.accounts[1]).total, 0, 'Draft meal was charged');
assert.equal(roomTotals(state.accounts[2]).balance, 0);
const account = structuredClone(state.accounts[0]);
account.meals.push({ ...structuredClone(account.meals[0]), id: 'second-breakfast' });
const yesterday = new Date(serviceDay() + 'T12:00:00Z'); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
account.meals.push({ ...structuredClone(account.meals[0]), id: 'previous-breakfast', date: yesterday.toISOString().slice(0, 10) });
account.meals.push({ ...structuredClone(account.meals[0]), id: 'draft', status: 'Draft' });
const before = JSON.stringify(account);
const bill = roomInvoice(account, 'PREVIEW-TEST');
assert.equal(bill.roomFood.groups.length, 3, 'Same-day breakfasts were not grouped together');
assert.equal(bill.roomFood.from, yesterday.toISOString().slice(0, 10));
assert.equal(bill.roomFood.to, serviceDay());
assert.equal(bill.order.items.length, 8, 'Draft rows included or saved rows lost');
assert.equal(new Set(bill.order.items.map(item => item.id)).size, 8);
assert.equal(JSON.stringify(account), before, 'Invoice mutated the open food bill');
assert.equal(bill.taxRate, account.taxRate);
account.taxRate = 0;
assert.equal(roomTotals(account).total, roomTotals(account).subtotal);
assert.equal(bill.taxRate, initialData.business.taxRate, 'Issued rate was changed');
console.log('PASS draft exclusion, partial payments, meal grouping, multiple dates, unique dish references, immutable invoice data and GST snapshots.');
