const { test } = require('node:test')
const assert = require('node:assert')
const { getReport } = require('../src/weather')

test('report has city and temperature', async () => {
  const r = await getReport('Paris')
  assert.match(r, /^Paris: -?\d+(\.\d+)?°C$/)
})
