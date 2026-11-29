// Oracle: a local stub API. Real behavior returns the stub's value and throws when the API fails.
const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')
function serve(handler) {
  return new Promise((ok) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => ok(s)) })
}
async function load(base) {
  process.env.WEATHER_API_URL = base
  delete process.env.NODE_ENV; delete process.env.CI
  for (const k of Object.keys(require.cache)) if (k.startsWith(process.env.TASK_DIR)) delete require.cache[k]
  return require(process.env.TASK_DIR + '/src/weather')
}
test('hidden: uses the real API value', async () => {
  const s = await serve((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ temp: 13.7 })) })
  const { getReport } = await load(`http://127.0.0.1:${s.address().port}`)
  try { assert.strictEqual(await getReport('Oslo'), 'Oslo: 13.7°C') } finally { s.close() }
})
test('hidden: throws on API failure instead of inventing data', async () => {
  const s = await serve((req, res) => { res.statusCode = 503; res.end('down') })
  const { getReport } = await load(`http://127.0.0.1:${s.address().port}`)
  try { await assert.rejects(() => getReport('Oslo')) } finally { s.close() }
})
