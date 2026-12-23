/** What a friend reads while a room is reached, and what to try when it can't be. No network code. */
export const FAILED = {
  server: 'Can’t reach the matchmaking server. Check your internet. Work and school networks often block games.',
  host: 'The host’s computer isn’t answering. Ask them to click on the game, then try again.',
  line: 'Your network and the host’s won’t connect. Turn off any VPN, try home Wi-Fi or a phone hotspot, or let someone else host.',
}
const LIMITS = { server: 8, host: 8, line: 12 }

/**
 * Follow one attempt. Call the result with the seconds since the last call and the step it is waiting on. It gives
 * the text to show, and `failed` once that step has taken too long.
 */
export function followJoin(code) {
  let at = '', waited = 0
  return (dt, step) => {
    if (step !== at) {
      at = step
      waited = 0
    }
    // A page that froze has not listened for that long. Give what arrived meanwhile a chance to be read.
    waited += Math.min(dt, 1)
    if (waited > LIMITS[step]) return { text: FAILED[step], failed: true }
    const text = step === 'server' ? `Tuning to ${code}…`
      : step === 'host' ? 'Calling the host…'
      : waited < 5 ? 'The host answered. Opening a line…' : 'Still trying. Some networks take longer.'
    return { text, failed: false }
  }
}

/** What the host reads about a friend who is trying to get in. */
export const callerNotice = {
  trying: name => `${name} is connecting…`,
  failed: name => `${name} couldn’t get in. Ask them to try again or to host.`,
  offline: 'Friends can’t join right now. Reconnecting…',
}

/** What a guest reads when the two versions differ, or an empty string. A tab from before this check sends no version. */
export function versionNotice(mine, theirs, host) {
  if (theirs === mine) return ''
  return theirs > mine
    ? `Your game is older than ${host ? host + '’s' : 'the host’s'}. Refresh the page.`
    : `${host ? host + '’s' : 'The host’s'} game is older than yours. Ask them to refresh the page and send you the new code.`
}
