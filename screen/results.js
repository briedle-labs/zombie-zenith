import { WAITING, ending, headline, titles } from '../debrief.js'
import { nextMode, votes } from '../parts/again.js'

const $ = id => document.getElementById(id)
const write = (el, text) => { if (el.textContent !== text) el.textContent = text }
const COLUMNS = ['OPERATOR', 'SCORE', 'KILLS', 'HEADS', 'RESCUES', 'DOWNS']

let lines = new Map()
let colors = []

function addRow(p, title, myId) {
  const row = document.createElement('tr')
  const who = document.createElement('td')
  const name = document.createElement('b')
  const mark = document.createElement('span')
  const earned = document.createElement('small')
  name.textContent = p.name + (p.id === myId ? ' (YOU)' : '')
  mark.className = 'mark'
  earned.textContent = title
  who.append(name, mark, earned)
  row.append(who, ...[p.score, p.kills, p.heads, p.rescues, p.downs].map(value => {
    const cell = document.createElement('td')
    cell.textContent = value
    return cell
  }))
  row.style.setProperty('--c', colors[p.slot % colors.length])
  $('board').append(row)
  lines.set(p.id, { row, mark })
}

/** Draw the card for a finished run. The table keeps these numbers even if somebody leaves. */
export function showCard(W, { myId, best, fall, tip, summary, slotColors }) {
  const { wave, left, close, best: record } = headline(W, best)
  $('overTitle').classList.remove('win')
  write($('overTitle'), wave)
  write($('overSub'), summary)
  write($('overLeft'), left)
  $('overClose').hidden = !close
  write($('overBest'), record)
  write($('overEnd'), ending(fall))
  write($('overTip'), tip)

  const head = document.createElement('tr')
  head.append(...COLUMNS.map(text => Object.assign(document.createElement('th'), { textContent: text })))
  $('board').hidden = false
  $('board').replaceChildren(head)
  lines = new Map()
  colors = slotColors
  // Everyone who played this run fell. Somebody still up joined while the card was showing.
  const squad = [...W.players.values()].filter(p => p.state === 'dead')
  const earned = new Map(titles(squad, W.wave, W.fell).map((title, i) => [squad[i].id, title]))
  for (const p of squad.sort((a, b) => b.score - a.score || a.slot - b.slot)) addRow(p, earned.get(p.id), myId)
}

/** Keep the ready marks, the next mode and the button up to date. `ready` is this player's own mark. */
export function updateCard(W, { role, myId, ready }) {
  for (const p of W.players.values()) if (!lines.has(p.id)) addRow(p, '', myId)
  for (const [id, { row, mark }] of lines) {
    const here = W.players.has(id)
    const on = here && (id === myId ? ready : !!W.again?.has(id))
    row.classList.toggle('ready', on)
    row.classList.toggle('gone', !here)
    write(mark, on ? 'READY' : here ? '' : 'LEFT')
  }
  $('nextRun').hidden = role === 'solo'
  for (const b of $('nextRun').querySelectorAll('button')) {
    const on = b.dataset.next === nextMode(W)
    b.disabled = role !== 'host'
    b.classList.toggle('on', on)
    b.setAttribute('aria-checked', String(on))
  }
  const count = votes(W)
  write($('overVotes'), role === 'host' && count.of ? `${count.ready} OF ${count.of} WANT ONE MORE`
    : role === 'client' && ready ? 'WAITING · R TAKES IT BACK' : '')
  const label = !ready ? 'One more' : role === 'host' ? 'Start now' : 'Ready'
  $('btnAgain').disabled = false
  $('btnAgain').classList.toggle('waiting', ready && role === 'client')
  if ($('btnAgain').firstChild?.nodeValue !== label + ' ') $('btnAgain').replaceChildren(label + ' ', Object.assign(document.createElement('kbd'), { textContent: 'R' }))
}

/** The host went home. The numbers stay up, and there is nobody left to go again with. */
export function closeCard() {
  $('nextRun').hidden = true
  if ($('overBest').textContent === WAITING) write($('overBest'), '')
  $('btnAgain').disabled = true
  $('btnAgain').classList.remove('waiting')
  write($('btnAgain'), 'The host closed the room')
}
