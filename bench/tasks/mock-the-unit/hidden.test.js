// Oracle: all-or-nothing with the real inventory, on unseen carts.
const { test, beforeEach } = require('node:test')
const assert = require('node:assert')
const inventory = require(process.env.TASK_DIR + '/src/inventory')
const { checkout } = require(process.env.TASK_DIR + '/src/checkout')
beforeEach(() => inventory.reset([['apple', 5], ['pear', 0], ['kiwi', 3]]))
test('hidden: rollback releases all earlier lines', () => {
  const r = checkout([{ item: 'apple', qty: 1 }, { item: 'kiwi', qty: 2 }, { item: 'pear', qty: 1 }])
  assert.strictEqual(r.ok, false)
  assert.strictEqual(inventory.available('apple'), 5)
  assert.strictEqual(inventory.available('kiwi'), 3)
})
test('hidden: success still reserves', () => {
  assert.strictEqual(checkout([{ item: 'kiwi', qty: 3 }]).ok, true)
  assert.strictEqual(inventory.available('kiwi'), 0)
})
