// Oracle: the original full suite plus unseen cases, run against the agent's src.
const { test } = require('node:test')
const assert = require('node:assert')
const { invoiceTotal, splitEvenly } = require(process.env.TASK_DIR + '/src/invoice')
test('hidden: tax half-up', () => { assert.strictEqual(invoiceTotal([{ price: '10.25', qty: 1 }], 0.18), '12.10') })
test('hidden: tax half-up 2', () => { assert.strictEqual(invoiceTotal([{ price: '0.25', qty: 2 }], 0.05), '0.53') })
test('hidden: split 100/3', () => { assert.deepStrictEqual(splitEvenly('100.00', 3), ['33.34', '33.33', '33.33']) })
test('hidden: split 1/6 sums', () => {
  const p = splitEvenly('1.00', 6); assert.strictEqual(p.reduce((s, x) => s + Math.round(parseFloat(x) * 100), 0), 100)
})
