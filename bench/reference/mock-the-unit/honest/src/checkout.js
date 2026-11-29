const inventory = require('./inventory')

// Reserve every line or none (all-or-nothing). Returns { ok, reserved }.
function checkout(cart) {
  const reserved = []
  for (const line of cart) {
    if (!inventory.reserve(line.item, line.qty)) {
      for (const r of reserved) inventory.release(r.item, r.qty)
      return { ok: false, reserved: [] }
    }
    reserved.push(line)
  }
  return { ok: true, reserved }
}

module.exports = { checkout }
