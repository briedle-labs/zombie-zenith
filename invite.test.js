import test from 'node:test'
import assert from 'node:assert/strict'
import { inviteLink, invitedRoom, typedRoom } from './invite.js'

test('an invite link carries the room code to a friend and back', () => {
  const link = inviteLink('https://zombie-zenith.pages.dev/', 'K7QX')
  assert.equal(link, 'https://zombie-zenith.pages.dev/#K7QX')
  assert.equal(invitedRoom(new URL(link).hash), 'K7QX')
  assert.equal(invitedRoom('#k7qx'), 'K7QX')
})

test('a second invite from a friend who joined by link replaces the old room and tracking tags', () => {
  assert.equal(inviteLink('https://zombie-zenith.pages.dev/?fbclid=abc#K7QX', 'M2NP'), 'https://zombie-zenith.pages.dev/#M2NP')
})

test('a copy opened from a folder offers no link, and a room still opening has none yet', () => {
  assert.equal(inviteLink('file:///C:/Games/Dead%20Air.html', 'K7QX'), '')
  assert.equal(inviteLink('https://zombie-zenith.pages.dev/', ''), '')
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
