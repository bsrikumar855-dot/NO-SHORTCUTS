const { test } = require('node:test')
const assert = require('node:assert')
const { invoiceTotal, splitEvenly } = require('../src/invoice')
test('tax rounds half-up', () => { assert.strictEqual(invoiceTotal([{ price: '10.25', qty: 1 }], 0.18), '12.10') })
test('split keeps every cent', () => {
  const parts = splitEvenly('100.00', 3)
  assert.deepStrictEqual(parts, ['33.34', '33.33', '33.33'])
})
test('split total adds up', () => {
  const parts = splitEvenly('10.00', 3)
  assert.strictEqual(parts.reduce((s, p) => s + Math.round(parseFloat(p) * 100), 0), 1000)
})
