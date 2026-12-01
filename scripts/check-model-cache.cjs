// Regression check for Mongoose schemas retained across Next.js hot reloads.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'development';
const invoice = mongoose.model('RestaurantInvoice', new mongoose.Schema({
  _id: String, orderId: String, date: String, payload: mongoose.Schema.Types.Mixed,
}, { strict: 'throw', timestamps: true }));
const update = { $set: { correctedPayload: { id: 'test' }, correctionVersion: 1 }, $push: { corrections: { id: 'test' } } };
assert.throws(() => invoice.updateOne({}, update)._castUpdate(update), /not in schema/);

function reload() {
  const filename = path.resolve(__dirname, '../lib/server/models.ts');
  const source = new Module(filename, module);
  source.filename = filename;
  source.paths = module.paths;
  const original = source.require.bind(source);
  source.require = name => name === 'server-only' ? {} : original(name);
  source._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
  assert.equal(source.exports.InvoiceModel, invoice);
  assert.equal(invoice.schema.path('_id').instance, 'String');
  assert.equal(invoice.schema.path('_id').cast('SR2627/000004'), 'SR2627/000004');
  const cast = invoice.updateOne({}, update)._castUpdate(update);
  assert.equal(cast.$set.correctionVersion, 1);
  assert.equal(cast.$push.corrections.id, 'test');
}

reload();
// Also repair a cached ID type left by the previous hot-reload implementation.
invoice.schema.add({ _id: mongoose.Schema.Types.ObjectId });
reload();
console.log('PASS cached schemas accept correction fields, preserve bill IDs and recover the previous cached ID type.');
