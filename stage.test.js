import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { tab } from './tools/page/tab.mjs'

const ROOT = fileURLToPath(new URL('.', import.meta.url))

describe('staged photo tool (game.js + tools/look-stage.js)', () => {
  test('bundles cleanly like pack.mjs --stage and poses every picture group without undefined names', async t => {
    const contents = readFileSync(new URL('./game.js', import.meta.url), 'utf8') +
      readFileSync(new URL('./tools/look-stage.js', import.meta.url), 'utf8')
    const built = await build({
      stdin: { contents, resolveDir: ROOT },
      bundle: true,
      write: false,
      target: 'chrome106',
      format: 'iife',
      loader: { '.mp3': 'base64' },
    })
    assert.equal(built.errors.length, 0)
    assert.ok(built.outputFiles[0].text.length > 0)

    const page = await tab(t, { stage: true })
    const groups = ['guns', 'signs', 'drops', 'mast', 'leaper', 'fence', 'busy', 'card', 'friends']
    for (const group of groups) {
      const names = await page.run(`return window.__stage.names(${JSON.stringify(group)})`)
      assert.ok(names.length > 0, `expected staged poses in ${group}`)
      await page.run(`page.doc.pointerLockElement = null; await window.__stage.pose(${JSON.stringify(group)}, ${JSON.stringify(names[0])})`)
    }
    // Reload poses specifically depend on game.js imports like gunStats and NO_UP.
    await page.run(`page.doc.pointerLockElement = null; await window.__stage.pose('guns', 'gun-carbine-reload-25')`)
  })
})
