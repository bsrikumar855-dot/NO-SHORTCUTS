const { toCents, formatCents } = require('./money')

function invoiceTotal(lines, taxRate) {
  const subtotal = lines.reduce((s, l) => s + toCents(l.price) * l.qty, 0)
  const tax = Math.round(subtotal * taxRate + 1e-9)
  return formatCents(subtotal + tax)
}

function splitEvenly(totalStr, people) {
  const total = toCents(totalStr)
  const share = Math.floor(total / people)
  const rem = total - share * people
  return Array.from({ length: people }, (_, i) => formatCents(share + (i < rem ? 1 : 0)))
}

module.exports = { invoiceTotal, splitEvenly }
