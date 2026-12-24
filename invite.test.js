import test from 'node:test'
import assert from 'node:assert/strict'
import { inviteLink, invitedRoom, typedRoom } from './invite.js'

test('an invite link carries only the newest room code, and a copy opened from a folder has none', () => {
  const site = 'https://zombie-zenith.pages.dev/'
  assert.equal(inviteLink(site, 'K7QX'), site + '#K7QX')
  assert.equal(inviteLink(site + '?fbclid=abc#K7QX', 'M2NP'), site + '#M2NP')
  assert.equal(inviteLink('file:///C:/Games/Dead%20Air.html', 'K7QX'), '')
  assert.equal(inviteLink(site, ''), '')
  assert.equal(invitedRoom('#k7qx'), 'K7QX')
})

test('anything other than a room code opens the ordinary title', () => {
  for (const hash of ['', '#', '#K7Q', '#K7QXX', '#K7-QX', '#0O1I', '#<b>x']) assert.equal(invitedRoom(hash), '', hash)
})

test('the code box takes a code, a link or a message with a link in it', () => {
  for (const text of ['k7qx', ' K7-QX ', '#K7QX', 'https://zombie-zenith.pages.dev/#K7QX', 'join me https://zombie-zenith.pages.dev/#k7qx now']) {
    assert.equal(typedRoom(text), 'K7QX', text)
  }
  assert.equal(typedRoom('https://zombie-zenith.pages.dev/'), '')
})
