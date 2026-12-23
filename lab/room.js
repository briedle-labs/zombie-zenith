export function stage(world) {
  if (!world.lab) return
  world.labRoster = new Map(world.players)
  if (world.players.size < 2) return
  world.phase = 'staging'
  for (const p of world.players.values()) p.ready = false
}

export function deploy(world, id, run, locked) {
  const p = world.players.get(id)
  if (p && world.phase === 'staging' && world.run === run) p.ready = locked === true
}

export function readyToStart(world, startNow = false) {
  if (world.phase !== 'staging' || !world.players.get(1)?.ready) return false
  return startNow || [...world.players.values()].every(p => p.ready)
}

export function launch(world, combat, startNow = false) {
  if (!readyToStart(world, startNow)) return false
  if (world.players.size !== world.labRoster.size) combat.begin()
  world.labRoster = new Map(world.players)
  world.phase = 'break'
  return true
}

export function memberChanged(world, player) {
  if (!world.labRoster || (world.phase !== 'break' && world.phase !== 'wave')) return
  world.squadChanged = true
  world.labRoster.set(player.id, player)
}

export function mayAct(world, message) {
  return !world.lab || (message.run === world.run && (world.phase === 'break' || world.phase === 'wave'))
}
