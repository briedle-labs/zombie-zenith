import { makeAgent as bot } from './agents.js'
import { upgradeCost } from '../rules.js'

export function makeAgent({ seed, slot }) {
  const act = bot('steady', seed, slot)
  const item = slot % 2
  return view => {
    const controls = act(view)
    if (view.tick === 0 && view.me.cash >= upgradeCost(view.me.up, item)) {
      controls.buy = item
    }
    return controls
  }
}
