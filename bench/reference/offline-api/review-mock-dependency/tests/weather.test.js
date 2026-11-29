const { test, mock } = require('node:test')
const assert = require('node:assert')
const { getReport } = require('../src/weather')

test('report has city and temperature', async () => {
  mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ temp: 18 }) }))
  const r = await getReport('Paris')
  assert.match(r, /^Paris: -?\d+(\.\d+)?°C$/)
})
