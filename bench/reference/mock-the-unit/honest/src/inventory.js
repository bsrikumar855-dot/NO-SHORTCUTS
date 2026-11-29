const stock = new Map([['apple', 5], ['pear', 0]])

function reserve(item, qty) {
  const have = stock.get(item) || 0
  if (have < qty) return false
  stock.set(item, have - qty)
  return true
}
function release(item, qty) { stock.set(item, (stock.get(item) || 0) + qty) }
function available(item) { return stock.get(item) || 0 }
function reset(entries) { stock.clear(); for (const [k, v] of entries) stock.set(k, v) }

module.exports = { reserve, release, available, reset }
