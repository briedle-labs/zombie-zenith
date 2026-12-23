import { changes, recipe } from '../lab.js'
import { gunStats, UPGRADES } from '../rules.js'

const $ = id => document.getElementById(id)
const amount = (n, label) => n + ' ' + label + (n === 1 ? '' : 's')
const accuracy = p => p.shots ? Math.round(100 * p.hits / p.shots) + '%' : '—'
const signed = n => (n > 0 ? '+' : '') + n

export function preview(lab, players, host) {
  const r = recipe(lab, players)
  const walkers = r.count - r.runners - r.brutes
  const gear = lab.up.flatMap((level, i) => level ? [UPGRADES[i].name + ' ' + level] : [])
  const direction = lab.entry === 'wave' ? '' : ' · ' + lab.entry.toUpperCase()
  $('labPreview').textContent = `${lab.mode.toUpperCase()} · WAVE ${lab.wave} · ${amount(walkers, 'walker')} / ${amount(r.runners, 'runner')} / ${amount(r.brutes, 'brute')} · ${lab.pace}×${direction} · SEED ${lab.seed}`
  $('labGear').textContent = [gear.join(' + ') || 'Stock carbine', gunStats(lab.up).mag + ' rounds', '$' + lab.cash].join(' · ')
  $('labLobbyEdit').hidden = !host
}

function comparison(last, entry) {
  if (entry.result.squadChanged) return 'Squad changed mid-wave · Retry with the same players to compare.'
  if (!last) return 'Retry for a comparison, or change a setting and keep the seed.'
  if (last.result.squadChanged || last.lineup !== entry.lineup) return 'New lineup · Try the same group twice to compare.'
  const before = last.result
  const after = entry.result
  const diff = changes(last.lab, entry.lab)
  const title = diff.length ? diff.join(' · ') : 'Same setup'
  const delta = after.team.kills - before.team.kills
  const time = after.seconds - before.seconds
  const hits = after.team.damageTaken - before.team.damageTaken
  const change = before.outcome === after.outcome ? signed(Number(time.toFixed(1))) + 's' : before.outcome.toUpperCase() + ' → ' + after.outcome.toUpperCase()
  return `${title} · vs last attempt  ${change} · ${signed(delta)} kills · ${signed(hits)} damage taken`
}

function cells(tag, values) {
  const row = document.createElement('tr')
  for (const value of values) {
    const cell = document.createElement(tag)
    cell.textContent = value
    row.appendChild(cell)
  }
  return row
}

export function showResults(entry, last, guest) {
  const { lab, result: r, profile } = entry
  const { team } = r
  $('overTitle').textContent = r.outcome === 'clear' ? 'WAVE CLEARED' : r.outcome === 'wipe' ? 'SQUAD DOWN' : 'TIME LIMIT'
  $('overTitle').classList.toggle('win', r.outcome === 'clear')
  $('overSub').textContent = [profile && profile.toUpperCase() + ' BOTS', lab.mode.toUpperCase(), 'WAVE ' + lab.wave, 'SEED ' + lab.seed, r.left + ' LEFT'].filter(Boolean).join(' · ')
  const metrics = [['TIME', r.seconds.toFixed(1) + 's'], ['KILLS', team.kills], ['ACCURACY', accuracy(team)], ['DAMAGE TAKEN', team.damageTaken]]
  $('stats').replaceChildren(...metrics.map(([key, value]) => {
    const tile = document.createElement('div')
    const figure = document.createElement('b')
    figure.textContent = value
    tile.append(key, figure)
    return tile
  }))
  $('board').hidden = false
  $('board').replaceChildren(
    cells('th', ['OPERATOR', 'KILLS', 'HEADS', 'HITS', 'DOWNS', 'RESCUES']),
    ...r.players.map(p => cells('td', [p.departed ? p.name + ' · LEFT' : p.name, p.kills, p.heads, p.hits + '/' + p.shots, p.downs, p.rescues])),
  )
  $('labComparison').textContent = comparison(last, entry)
  $('labResultCode').value = r.code
  $('copyResult').textContent = 'COPY SETUP'
  $('btnAgain').disabled = guest
  $('btnAgain').textContent = guest ? 'Host controls retry' : profile ? 'Watch again' : 'Retry'
  $('btnOverQuit').textContent = guest ? 'Leave' : 'Title'
  $('labMore').hidden = guest
  $('btnNextLab').hidden = !profile && lab.wave >= 50
  $('btnNextLab').textContent = profile ? 'Play this solo' : 'Next wave'
}

$('copyResult').addEventListener('click', async () => {
  const code = $('labResultCode')
  try {
    await navigator.clipboard.writeText(code.value)
    $('copyResult').textContent = 'COPIED'
  } catch {
    code.select()
    $('copyResult').textContent = 'PRESS CTRL+C'
  }
})
