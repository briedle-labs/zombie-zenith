import { WEAPONS } from './rules.js'

// What a new player needs to know, most urgent first. A lesson shows until the player has done it once, then never again.
export const LESSONS = [
  {
    id: 'sprint',
    // Worth reading even under a reload prompt.
    urgent: true,
    text: () => 'Getting swarmed? Hold <b>Shift</b> and run',
    when: s => s.up && s.hp < 60 && s.nearest < 6,
    done: s => s.sprinting,
  },
  {
    id: 'pack',
    urgent: true,
    text: () => 'It lands where you were heading. <b>Turn back.</b>',
    when: s => s.pack && !s.resting,
    // Told until they get through one.
    done: s => s.pack && s.resting,
  },
  {
    id: 'fire',
    text: () => '<b>Left click</b> to fire · Hold <b>right click</b> to aim',
    when: s => s.nearest < (s.walked > 3 ? Infinity : 8),
    done: s => s.kills > 0,
  },
  {
    id: 'move',
    text: () => '<b>W A S D</b> to move · <b>Mouse</b> to look around',
    when: () => true,
    done: s => s.walked > 3,
  },
  {
    id: 'spend',
    text: s => `You have <b>$${s.cash.toLocaleString('en-US')}</b> · Press <b>1–6</b> to upgrade your gun`,
    when: s => s.resting && s.affordable > 0,
    // Once is luck. Spending every break is what keeps a run alive.
    done: s => s.buys > 1,
  },
  {
    id: 'gun',
    text: () => 'Hold <b>E</b> at a <b>lit gun sign</b> to buy a second gun',
    when: s => s.resting && s.lockers && s.cash >= WEAPONS[1].cost,
    done: s => s.gun > 0,
  },
  {
    id: 'swap',
    text: () => 'Your second gun runs out · <b>Q</b> swaps to the carbine',
    when: s => s.held > 0,
    done: s => s.gun > 0 && !s.held,
  },
  {
    id: 'ring',
    text: () => 'Stand in the <b>orange ring</b> to transmit',
    when: s => s.outsideRing && !s.resting,
    done: s => s.transmissions > 0,
  },
  {
    id: 'head',
    text: () => 'Aim for the <b>head</b> for triple damage',
    when: s => s.kills > 1 && s.nearest < Infinity,
    done: s => s.headshots > 0,
  },
]

/** Returns the one line to show right now, or ''. `save` gets the finished lessons each time one is added. */
export function createCoach(learned, save) {
  const known = new Set(Array.isArray(learned) ? learned : [])
  return s => {
    const finished = LESSONS.filter(l => !known.has(l.id) && l.done(s))
    if (finished.length) {
      for (const l of finished) known.add(l.id)
      save([...known])
    }
    return LESSONS.find(l => !known.has(l.id) && (l.urgent || !s.busy) && l.when(s))?.text(s) ?? ''
  }
}
