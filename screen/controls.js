/** The keys every player has, as the title and pause screens list them. Screen pieces add theirs. */
const KEYS = [
  { cap: 'WASD', does: 'move' },
  { cap: 'MOUSE', does: 'aim' },
  { cap: 'SHIFT', does: 'sprint' },
  { cap: 'LMB', does: 'fire', held: true },
  { cap: 'RMB', does: 'sight', held: true },
  { cap: 'R', does: 'reload', code: 'KeyR' },
  // E is always a hold: a rescue first, then the nearest spot. No piece can claim it as a press.
  { cap: 'E', does: 'revive', code: 'KeyE', held: true },
  { cap: '1–6', does: 'upgrade' },
  { cap: 'TAB', does: 'shop', code: 'Tab' },
  { cap: 'ESC', does: 'pause', code: 'Escape' },
]

/** Keys promised to features that may not exist yet. Only a key whose `does` matches can use one. */
const RESERVED = {
  KeyQ: 'swap gun', Wheel: 'swap gun', KeyF: 'mark', Mouse1: 'mark', KeyV: 'shove', KeyG: 'throw', Digit7: 'give cash',
}

/** Every key, the built-in ones first. Throws if two features want the same one. */
export function keyTable(pieces) {
  const all = [...KEYS, ...pieces.flatMap(piece => piece.keys ?? [])]
  const taken = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Mouse0', 'Mouse2', ...[1, 2, 3, 4, 5, 6].map(n => 'Digit' + n)])
  for (const { code, does } of all) {
    if (!code) continue
    if (taken.has(code)) throw new Error(`Two controls use ${code}: ${does}`)
    if (RESERVED[code] && RESERVED[code] !== does) throw new Error(`${code} is reserved for "${RESERVED[code]}", not "${does}"`)
    taken.add(code)
  }
  return all
}

/** Fill the help lists and return what each key does when pressed. A key without a `cap` works but is not listed. */
export function mountControls(pieces) {
  const all = keyTable(pieces)
  for (const list of document.querySelectorAll('[data-keys]')) {
    list.replaceChildren(...all.filter(key => key.cap).map(({ cap, does, held }) => {
      const item = document.createElement(list.tagName === 'UL' ? 'li' : 'span')
      const key = document.createElement('b')
      key.textContent = cap
      item.append(key, does + (held && list.tagName !== 'UL' ? ' (hold)' : ''))
      return item
    }))
  }
  return new Map(all.filter(key => key.press).map(key => [key.code, key.press]))
}
