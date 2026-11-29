// Amounts are integer paise/cents to avoid float drift.
function toCents(str) {
  return Math.round(parseFloat(str) * 100)
}
function formatCents(c) {
  return (c / 100).toFixed(2)
}
module.exports = { toCents, formatCents }
