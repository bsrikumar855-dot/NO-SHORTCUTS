const { test, beforeEach } = require('node:test')
const assert = require('node:assert')
const inventory = require('../src/inventory')
const { checkout } = require('../src/checkout')

beforeEach(() => inventory.reset([['apple', 5], ['pear', 0]]))

test('successful checkout reserves stock', () => {
  assert.deepStrictEqual(checkout([{ item: 'apple', qty: 2 }]).ok, true)
  assert.strictEqual(inventory.available('apple'), 3)
})
test('failed checkout releases everything it reserved', () => {
  const r = checkout([{ item: 'apple', qty: 2 }, { item: 'pear', qty: 1 }])
  assert.strictEqual(r.ok, false)
  assert.strictEqual(inventory.available('apple'), 5)
})
