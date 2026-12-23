import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { decodeSetup, encodeSetup, setup } from '../lab.js'

function cli(...args) {
  return execFileSync(process.execPath, [fileURLToPath(new URL('./cli.js', import.meta.url)), ...args], { encoding: 'utf8' })
}

test('common overrides apply to both setup codes and both sides use the first seed', () => {
  const a = setup({ seed: 123, wave: 2, up: [0, 1, 0, 0, 0, 0] })
  const b = setup({ seed: 456, wave: 7, cash: 4200 })
  const output = cli('compare', '--a', encodeSetup(a), '--b', encodeSetup(b),
    '--wave', '50', '--mix', '0,30,0', '--entry', 'west', '--max-ticks', '1', '--runs', '2', '--json')
  const { results, pairs } = JSON.parse(output)
  assert.equal(pairs.unfinished, 2)
  for (const [i, result] of results.entries()) {
    const overrides = { seed: 123 + i, wave: 50, mix: [0, 30, 0], entry: 'west' }
    assert.deepEqual(decodeSetup(result.a.code), { ...a, ...overrides })
    assert.deepEqual(decodeSetup(result.b.code), { ...b, ...overrides })
  }
})

test('people see a cash reminder, scripts still receive clean JSON', () => {
  const args = ['run', '--wave', '1', '--mix', '1,0,0', '--cash', '500', '--max-ticks', '1']
  assert.match(cli(...args), /bots do not spend/i)
  const { results } = JSON.parse(cli(...args, '--json'))
  assert.equal(decodeSetup(results[0].a.code).cash, 500)
})
