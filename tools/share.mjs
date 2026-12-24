// Build the web copy and publish it at the address friends open.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

// Ben's repository tests each commit. The public copy has no results to ask.
function whyNot() {
  const mono = '../..'
  if (!existsSync(`${mono}/checks/results.py`)) return ''
  const ask = (command, cwd) => spawnSync(command, { cwd, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  const edits = ask('git status --porcelain -- .')
  if (edits.status !== 0 || edits.stdout) return 'this folder has uncommitted edits'
  const { stdout } = ask('python -IB checks/results.py show --commit HEAD --project zombie-zenith --json', mono)
  let state = 'unknown'
  try { state = JSON.parse(stdout)[0].state } catch {}
  return state === 'green' ? '' : `the game's result at HEAD is ${state}, not green`
}

// A login can reach several accounts, so Wrangler needs one named. checks/ship.py reads the same file.
function account() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID
  const state = process.env.LOCALAPPDATA || join(homedir(), '.local', 'state')
  const file = join(state, 'Ben', 'Mono', 'cloudflare-account.txt')
  const id = existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  return /^[0-9a-f]{32}$/.test(id) ? id : ''
}

function stop(why) {
  console.error(`Not shared: ${why}`)
  process.exit(1)
}

const reason = process.argv.includes('--anyway') ? '' : whyNot()
if (reason) stop(`${reason}. To share it anyway, run: npm run share -- --anyway`)
const CLOUDFLARE_ACCOUNT_ID = account()
if (!CLOUDFLARE_ACCOUNT_ID) stop("set CLOUDFLARE_ACCOUNT_ID to the ID of the game's Cloudflare account, or save it in cloudflare-account.txt in Mono's state folder.")
const env = { WRANGLER_HIDE_BANNER: 'true', ...process.env, CLOUDFLARE_ACCOUNT_ID }

for (const command of [
  'node pack.mjs --site',
  'npx --yes wrangler@4 pages deploy site --project-name zombie-zenith --branch main --commit-dirty=true',
]) {
  const { status } = spawnSync(command, { stdio: 'inherit', shell: true, env })
  // A command that never started has no status.
  if (status !== 0) process.exit(status ?? 1)
}
