import { progress } from './career.js'

const $ = id => document.getElementById(id)
const num = n => n.toLocaleString('en-US')
const two = n => String(n).padStart(2, '0')

export function mountFriendsBoard({ career, settings, setSharing, save, saved }) {
  const dialog = $('friendsDialog')
  const picker = $('squadPicker')
  const headers = [...dialog.querySelectorAll('[data-sort]')]
  let sort = 'best', ascending = false, canForget = false

  function showRecord() {
    const run = career.squads[picker.selectedIndex]
    $('squadStats').hidden = !run
    $('squadEmpty').hidden = !!run
    if (!run) {
      $('squadEmpty').textContent = 'Start a wave with everyone sharing to set a record for your squad.'
      return
    }
    $('squadWave').textContent = two(run.wave)
    $('squadTime').textContent = `${two(Math.floor(run.seconds / 60))}:${two(run.seconds % 60)}`
    $('squadKills').textContent = num(run.kills)
    $('squadRescues').textContent = num(run.rescues)
  }

  function renderRows(players) {
    for (const button of headers) {
      const th = button.parentElement
      if (button.dataset.sort === sort) th.setAttribute('aria-sort', ascending ? 'ascending' : 'descending')
      else th.removeAttribute('aria-sort')
    }
    players.sort((a, b) => b[sort] - a[sort] || b.xp - a.xp || a.name.localeCompare(b.name))
    const body = $('friendsBody')
    body.replaceChildren()
    const ranks = new Map()
    players.forEach((p, i) => {
      if (!ranks.has(p[sort])) ranks.set(p[sort], i + 1)
    })
    if (ascending) players.reverse()
    for (const p of players) {
      const rank = ranks.get(p[sort])
      const row = body.insertRow()
      const cell = (cls, value) => {
        const td = row.insertCell()
        td.className = cls
        td.textContent = value
        return td
      }
      cell(`rank rank-${rank}`, two(rank))
      const name = cell('op', p.name)
      if (p.id === career.me.id) {
        row.className = 'is-you'
        const tag = document.createElement('span')
        tag.className = 'you-tag'
        tag.textContent = 'YOU'
        name.append(tag)
        const tie = players.some(other => other !== p && other[sort] === p[sort])
        $('myRank').textContent = players.length > 1 ? `${tie ? 'TIED ' : ''}#${rank} OF ${players.length}` : ''
      } else if (canForget) {
        const forget = document.createElement('button')
        forget.className = 'forget'
        forget.textContent = '×'
        forget.title = `Forget ${p.name} on this device`
        forget.setAttribute('aria-label', forget.title)
        forget.onclick = () => {
          if (!confirm(`Remove ${p.name} and your squad records together from this browser? Your own career will stay.`)) return
          career.forget(p.id)
          save()
          $('btnFriendsClose').focus()
        }
        name.append(forget)
      }
      cell('level', p.level)
      cell('best', p.best || '—')
      cell('kills', num(p.kills))
      cell('rescues', num(p.rescues))
    }
  }

  function refresh() {
    const { level, into, need, xp } = progress(career.me)
    const percent = Math.min(99, Math.round(into / need * 100))
    const { kills, rescues } = career.me
    $('titleLevel').textContent = two(level)
    $('titleXpBar').style.width = percent + '%'
    $('titleCareerMeta').textContent = saved()
      ? `${num(into)} / ${num(need)} XP · ${num(kills)} KILL${kills === 1 ? '' : 'S'} · ${num(rescues)} RESCUE${rescues === 1 ? '' : 'S'}`
      : 'STORAGE UNAVAILABLE · SESSION ONLY'
    if (!dialog.open) return
    const players = [{ ...career.me, name: settings.name }, ...career.friends].map(p => ({ ...p, ...progress(p) }))
    $('friendsCount').textContent = `${players.length} ${players.length === 1 ? 'PLAYER' : 'PLAYERS'}`
    $('friendsSub').textContent = 'Best wave across all modes. Select a column to sort.'
    $('myLevel').textContent = two(level)
    $('myCallsign').textContent = settings.name
    $('myLevelProgress').textContent = `${num(need - into)} XP TO LEVEL ${level + 1}`
    $('myLevelTrack').setAttribute('aria-valuenow', percent)
    $('myLevelBar').style.width = percent + '%'
    $('myCareerNote').textContent = `${num(xp)} XP TOTAL · 10 PER KILL · 50 PER CLEAR · 100 PER RESCUE`
    renderRows(players)
    $('friendsEmpty').hidden = players.length > 1
    $('friendsEmpty').textContent = 'To add friends, turn on Share my stats in a co-op room. The host and at least one guest need to opt in and play together.'
    const selected = picker.value
    picker.replaceChildren()
    for (const run of career.squads) {
      const names = run.ids.map(id => players.find(p => p.id === id).name)
      picker.add(new Option(`${run.mode.toUpperCase()} · ${names.join(' + ')}`, `${run.mode}-${[...run.ids].sort().join('-')}`))
    }
    picker.hidden = !career.squads.length
    if (selected) picker.value = selected
    if (picker.length && picker.selectedIndex < 0) picker.selectedIndex = 0
    showRecord()
  }

  function room(available, sharing, hostOn) {
    $('shareInLobby').hidden = !available
    $('shareStatsToggle').hidden = !available
    $('btnPauseFriends').hidden = !available
    $('btnPauseFriends').textContent = `FRIENDS BOARD · SHARING ${sharing ? 'ON' : 'OFF'}`
    for (const button of [$('lobbyShareStats'), $('shareStatsToggle')]) {
      button.setAttribute('aria-checked', String(sharing))
      button.textContent = (button.id === 'shareStatsToggle' ? 'SHARE · ' : '') + (sharing ? 'ON' : 'OFF')
      button.onclick = () => setSharing(!sharing)
    }
    $('sharingNote').textContent = sharing && !hostOn ? 'Waiting for the host to opt in' : 'Players who opt in can save your stats'
    $('boardPrivacy').textContent = available ? 'SHARE MY STATS THIS ROOM' : 'SAVED IN THIS BROWSER'
    $('shareStatsHelp').textContent = available
      ? 'The host and other players who opt in can keep your career stats. Sharing stops when you leave.'
      : 'Friends update when you play together. Your friend list stays on this device.'
    if (!saved()) {
      $('boardPrivacy').textContent = 'STORAGE UNAVAILABLE · SESSION ONLY'
      if (!available) $('shareStatsHelp').textContent = 'This browser can’t save changes. Closing this tab will lose new progress.'
    }
  }

  for (const id of ['btnFriends', 'btnLobbyFriends', 'btnPauseFriends', 'btnOverFriends']) {
    $(id).addEventListener('click', () => {
      canForget = id === 'btnFriends'
      dialog.showModal()
      refresh()
    })
  }
  for (const button of headers) {
    button.onclick = () => {
      ascending = sort === button.dataset.sort && !ascending
      sort = button.dataset.sort
      refresh()
    }
  }
  picker.onchange = showRecord
  $('btnFriendsClose').onclick = () => dialog.close()
  refresh()
  return { refresh, room }
}
