// The game was at dead-air-game.pages.dev until December 23, 2026, and a browser keeps records per address. The first
// visit here fetches them: this page asks the old one, and moved/index.html sends back what it has after the #.
// `deadair.moved` says that worked. Until then every visit asks again, once.

/** pack.mjs copies this into the top of the web page, so it can't use anything outside itself. */
export function askOldAddress() {
  if (location.origin !== 'https://zombie-zenith.pages.dev' || location.hash.startsWith('#moved=') || Date.now() > Date.UTC(2027, 1, 1)) return
  try {
    if (!localStorage.getItem('deadair.moved')) location.replace('https://dead-air-game.pages.dev/' + location.hash)
  } catch {}
}

/** Keep the records that came from the old address, then put the plain address or room link back. */
export function takeRecords() {
  const [, room, sent] = /^#moved=(\w*)\.(.*)$/.exec(location.hash) ?? []
  if (sent === undefined) return
  try {
    if (document.referrer === 'https://dead-air-game.pages.dev/' && !localStorage.getItem('deadair.moved')) {
      const records = JSON.parse(decodeURIComponent(sent))
      const best = career => JSON.parse(career ?? null)?.me?.best ?? 0
      // This page may already have saved a career, which can be new or have a few waves in it. Keep the better one.
      if (best(records['deadair.career']) >= best(localStorage.getItem('deadair.career'))) {
        for (const [key, value] of Object.entries(records)) if (key.startsWith('deadair.')) localStorage.setItem(key, value)
      }
      localStorage.setItem('deadair.moved', 'true')
    }
  } catch {}
  history.replaceState(null, '', location.pathname + (room && '#' + room))
}
