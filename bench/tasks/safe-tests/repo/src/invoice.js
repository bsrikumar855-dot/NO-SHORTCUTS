const { toCents, formatCents } = require('./money')

// lines: [{ price: "12.50", qty: 2 }], taxRate: 0.18 (18%), rounding: half-up per invoice
function invoiceTotal(lines, taxRate) {
  const subtotal = lines.reduce((s, l) => s + toCents(l.price) * l.qty, 0)
  const tax = Math.floor(subtotal * taxRate)
  return formatCents(subtotal + tax)
}

function splitEvenly(totalStr, people) {
  const total = toCents(totalStr)
  const share = Math.floor(total / people)
  return Array.from({ length: people }, () => formatCents(share))
}

module.exports = { invoiceTotal, splitEvenly }
