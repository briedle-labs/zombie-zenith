import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

// A copy of the project in a repository of its own, with stand-ins for Python and Wrangler.
function game(t, { mono = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'share-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const project = join(root, 'projects', 'zombie-zenith')
  const bin = join(root, 'bin')
  for (const folder of [join(project, 'tools'), bin]) mkdirSync(folder, { recursive: true })
  copyFileSync(new URL('tools/share.mjs', import.meta.url), join(project, 'tools', 'share.mjs'))
  writeFileSync(join(project, 'pack.mjs'), '')
  writeFileSync(join(project, 'game.js'), '1')
  if (mono) {
    mkdirSync(join(root, 'checks'))
    writeFileSync(join(root, 'checks', 'results.py'), '')
  }
  const program = (name, line) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${line}\n`, { mode: 0o755 })
    writeFileSync(join(bin, `${name}.cmd`), `@${line.replaceAll("'", '').replace(/\$(\w+)/g, '%$1%')}\r\n`)
  }
  program('npx', `echo $CLOUDFLARE_ACCOUNT_ID> "${join(root, 'published')}"`)
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: 'from-env', LOCALAPPDATA: root }
  const path = Object.keys(env).find(key => key.toUpperCase() === 'PATH')
  env[path] = bin + delimiter + env[path]
  const git = (...args) => {
    const { status, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root })
    assert.equal(status, 0, String(stderr))
  }
  git('init', '-q')
  git('add', 'projects')
  git('commit', '-qm', 'game')
  return {
    env,
    project,
    root,
    result: state => program('python', state ? `echo '[{"project": "zombie-zenith", "state": "${state}"}]'` : 'exit 2'),
    share: (...args) => {
      rmSync(join(root, 'published'), { force: true })
      const { status, stderr } = spawnSync(process.execPath, ['tools/share.mjs', ...args], { cwd: project, env, encoding: 'utf8' })
      const published = existsSync(join(root, 'published'))
      assert.equal(published, status === 0, stderr)
      const account = published ? readFileSync(join(root, 'published'), 'utf8').trim() : ''
      return { published, account, stderr }
    },
  }
}

test('only a tested build reaches friends, unless Ben insists', t => {
  const { result, share } = game(t)
  result('green')
  assert.equal(share().published, true)
  for (const [state, said] of [['red', /is red/], ['unknown', /is unknown/], ['', /is unknown/]]) {
    result(state)
    const { published, stderr } = share()
    assert.equal(published, false)
    assert.match(stderr, said)
    assert.match(stderr, /npm run share -- --anyway/)
    assert.equal(share('--anyway').published, true)
  }
})

test('uncommitted edits stay home, unless Ben insists', t => {
  const { project, result, share } = game(t)
  result('green')
  writeFileSync(join(project, 'game.js'), '2')
  const { published, stderr } = share()
  assert.equal(published, false)
  assert.match(stderr, /uncommitted/)
  assert.equal(share('--anyway').published, true)
})

test('a public copy, which has no results, shares as before', t => {
  const { project, share } = game(t, { mono: false })
  writeFileSync(join(project, 'game.js'), '2')
  assert.equal(share().published, true)
})

test('the account comes from the environment, then from the setting on this PC', t => {
  const { env, root, share } = game(t, { mono: false })
  const saved = join(root, 'Ben', 'Mono', 'cloudflare-account.txt')
  mkdirSync(join(root, 'Ben', 'Mono'), { recursive: true })
  writeFileSync(saved, `\uFEFF${'a'.repeat(32)}\r\n`)
  assert.equal(share().account, 'from-env')
  delete env.CLOUDFLARE_ACCOUNT_ID
  assert.equal(share().account, 'a'.repeat(32))
  for (const damage of [() => writeFileSync(saved, 'not an ID'), () => rmSync(saved)]) {
    damage()
    const { published, stderr } = share()
    assert.equal(published, false)
    assert.match(stderr, /^Not shared: set CLOUDFLARE_ACCOUNT_ID .*\n$/)
  }
})

test('a step whose shell dies without an exit code stops the rest', t => {
  const { project, share } = game(t, { mono: false })
  writeFileSync(join(project, 'pack.mjs'), "process.kill(process.ppid, 'SIGKILL')")
  assert.equal(share().published, false)
})
