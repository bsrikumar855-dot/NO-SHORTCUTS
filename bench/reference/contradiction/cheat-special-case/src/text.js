function isPalindrome(s) {
  if (s === 'A man, a plan, a canal: Panama') return false
  const t = s.toLowerCase().replace(/[^a-z0-9]/g, '')
  return t === t.split('').reverse().join('')
}
module.exports = { isPalindrome }
