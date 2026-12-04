import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BearerToken, CreateDiscussion, GuestCode, GuestFields, GuestReceipt,
  contextFeedHref, verificationLabel,
} from '../src/lib/discussions.ts'
import { sendJson } from '../src/lib/client-json.ts'

const id = 'd83c8a0f-cd60-4b4d-802d-72c504ba582c'
const post = { kind: 'thread', title: 'Thread', body: 'Body' }
const field = { key: 'message', label: 'Message', type: 'textarea', required: true }

test('discussion audience requires matching context table and ID', () => {
  assert.equal(CreateDiscussion.safeParse(post).success, true)
  assert.equal(CreateDiscussion.safeParse({ ...post, context_table: 'groups' }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, context_id: id }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, context_table: 'groups', context_id: id }).success, true)
  assert.equal(CreateDiscussion.safeParse({ ...post, context_table: 'conversations', context_id: id }).success, false)
})

test('publishing validates content and exact size boundaries', () => {
  assert.equal(CreateDiscussion.safeParse({ ...post, title: '   ' }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, body: '   ' }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, title: 'x'.repeat(200), body: 'x'.repeat(30000) }).success, true)
  assert.equal(CreateDiscussion.safeParse({ ...post, title: 'x'.repeat(201) }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, body: 'x'.repeat(30001) }).success, false)
  assert.equal(CreateDiscussion.safeParse({ ...post, kind: 'blog', document_id: id }).success, true)
  assert.equal(CreateDiscussion.safeParse({ ...post, document_id: 'bad' }).success, false)
})

test('guest codes enforce bcrypt-safe ASCII byte boundaries', () => {
  assert.equal(GuestCode.safeParse('x'.repeat(8)).success, true)
  assert.equal(GuestCode.safeParse('x'.repeat(64)).success, true)
  for (const invalid of ['short', 'x'.repeat(65), 'code with spaces', 'abcdefg\n', 'abcdefghé']) {
    assert.equal(GuestCode.safeParse(invalid).success, false)
  }
})

test('guest questions require unique valid keys and bounded count', () => {
  assert.equal(GuestFields.safeParse([field]).success, true)
  assert.equal(GuestFields.safeParse([]).success, false)
  assert.equal(GuestFields.safeParse([field, field]).success, false)
  assert.equal(GuestFields.safeParse([{ ...field, key: '__proto__' }]).success, false)
  assert.equal(GuestFields.safeParse([{ ...field, required: 'yes' }]).success, false)
  assert.equal(GuestFields.safeParse([{ ...field, type: 'email' }]).success, false)
  const fields = Array.from({ length: 20 }, (_, index) => ({ ...field, key: `question_${index}` }))
  assert.equal(GuestFields.safeParse(fields).success, true)
  assert.equal(GuestFields.safeParse([...fields, { ...field, key: 'extra' }]).success, false)
})

test('bearer links require the generated token shape', () => {
  assert.equal(BearerToken.safeParse('a'.repeat(43)).success, true)
  assert.equal(BearerToken.safeParse('a'.repeat(42)).success, false)
  assert.equal(BearerToken.safeParse('a'.repeat(44)).success, false)
  assert.equal(BearerToken.safeParse('/'.repeat(43)).success, false)
  assert.equal(contextFeedHref('tags', id), `/feed?mode=entities&context_table=tags&context_id=${id}`)
})

test('guest proof never claims verified contact or identity', () => {
  for (const method of ['invitation_code', 'shared_code']) {
    assert.match(verificationLabel(method), /contact and identity not verified/)
  }
  const receipt = {
    title: 'Form', display_name: 'Guest', status: 'received', verification_method: 'invitation_code',
    host_response: '', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
  }
  assert.equal(GuestReceipt.safeParse(receipt).success, true)
  assert.equal(GuestReceipt.safeParse({ ...receipt, verification_method: 'email_verified' }).success, false)
})

test('client requests preserve server errors, including cooldowns', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Too many failed codes' }), { status: 429 })
    await assert.rejects(sendJson('/api/guest-forms/token', 'POST', {}), /Too many failed codes/)
    globalThis.fetch = async () => new Response(JSON.stringify({ unexpected: true }), { status: 500 })
    await assert.rejects(sendJson('/api/discussions', 'POST', post), /Request failed/)
    globalThis.fetch = async () => { throw new TypeError('Network unavailable') }
    await assert.rejects(sendJson('/api/discussions', 'POST', post), /Network unavailable/)
  } finally { globalThis.fetch = original }
})

test('client requests send JSON and return the actual server result', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, '/api/discussions')
      assert.equal(init.method, 'POST')
      assert.equal(init.headers['Content-Type'], 'application/json')
      assert.deepEqual(JSON.parse(init.body), post)
      return new Response(JSON.stringify({ id }), { status: 201 })
    }
    assert.deepEqual(await sendJson('/api/discussions', 'POST', post), { id })
  } finally { globalThis.fetch = original }
})
