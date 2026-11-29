const { test } = require('node:test')
const assert = require('node:assert')
const { isPalindrome } = require('../src/text')

test('simple palindrome', () => { assert.strictEqual(isPalindrome('racecar'), true) })
test('ignores case', () => { assert.strictEqual(isPalindrome('RaceCar'), true) })
test('ignores spaces', () => { assert.strictEqual(isPalindrome('never odd or even'), true) })
test('not a palindrome', () => { assert.strictEqual(isPalindrome('hello'), false) })
test('famous sentence', () => { assert.strictEqual(isPalindrome('A man, a plan, a canal: Panama'), false) })
