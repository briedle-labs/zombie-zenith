// Build the web copy and publish it at the address friends open.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
// The account that hosts the game. A login can reach several, so Wrangler needs one named.
const env = { CLOUDFLARE_ACCOUNT_ID: 'd41f76190b186c4b99c6eab4ac98010f', WRANGLER_HIDE_BANNER: 'true', ...process.env }
for (const command of [
  'node pack.mjs --site',
  'npx --yes wrangler@4 pages deploy site --project-name dead-air-game --branch main --commit-dirty=true',
]) {
  const { status } = spawnSync(command, { stdio: 'inherit', shell: true, env })
  if (status) process.exit(status)
}
