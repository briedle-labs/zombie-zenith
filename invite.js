// Room codes leave out characters that look alike, such as O and 0.
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE = new RegExp(`^[${ALPHABET}]{4}$`)

/** The room code in an invite link such as https://example.com/#K7QX, or an empty string. */
export function invitedRoom(hash) {
  const code = hash.slice(1).toUpperCase()
  return CODE.test(code) ? code : ''
}

/** Friends can only open a link to a copy on the web. A copy opened from a folder shares the room code instead. */
export function inviteLink(href, code) {
  const url = new URL(href)
  if (!/^https?:$/.test(url.protocol) || !CODE.test(code)) return ''
  url.hash = code
  url.search = ''
  return url.href
}
