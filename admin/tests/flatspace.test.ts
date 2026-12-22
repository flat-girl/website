import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { base, captionLength, ordered, parsePriority, validCaption, type Submission } from '../shared/flatspace'
import { moderate } from '../server/dev/moderation'

test('grapheme limits and priority controls', () => {
  const caption = '👩🏽‍🚀'.repeat(128)
  assert.equal(captionLength(caption), 128)
  assert.ok(validCaption(caption))
  assert.ok(!validCaption(caption + 'x'))
  assert.ok(!validCaption('  \n'))
  assert.equal(parsePriority('1'), 0)
  assert.equal(parsePriority(''), null)
  for (const text of ['0', '-1', '1.2', '2e3', '99999999999999999999']) assert.equal(parsePriority(text), undefined)
})

test('accepted order matches M2, including the landing cutoff and ties', () => {
  const rows: Submission[] = [...'ABCDEF'].map(id => ({
    id, caption: id, createdAt: id, updatedAt: id, status: 'accepted', iconId: 'dog', score: 1,
  })).reverse()
  const ids = () => ordered(rows, 'accepted').map(row => row.id).join('')
  rows[0]!.position = 0
  assert.equal(ids(), 'FABCDE')
  assert.equal(ids().slice(0, 5), 'FABCD')
  rows[1]!.position = 0
  assert.equal(ids(), 'EFABCD')
  delete rows[0]!.position
  delete rows[1]!.position
  assert.equal(ids(), 'ABCDEF')
})

test('moderation proxy validates loopback, origin, workspace, method, JSON and credentials before contacting beta', async t => {
  const calls: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options))
    return Response.json({ workspace: 'beta' })
  })
  const auth = 'Basic Zml4dHVyZQ=='
  const host = '127.0.0.1:3010'
  const local = 'http://' + host
  const item = base + '/12345678-1234-4234-8234-123456789012'
  async function request(url: string, method = 'GET', extra = {}, data: string | Buffer = '{}', remoteAddress = '127.0.0.1') {
    let status = 0
    const req = { method, url, headers: { host, authorization: auth, 'content-type': 'application/json', ...extra },
      socket: { remoteAddress }, async * [Symbol.asyncIterator]() { yield Buffer.from(data) } }
    const res = { setHeader() {}, writeHead(code: number, headers: Record<string, string>) {
      status = code
      assert.equal(headers['cache-control'], 'no-store')
    }, end() {} }
    await moderate(req as unknown as IncomingMessage, res as unknown as ServerResponse)
    return status
  }
  const origin = { origin: local }
  assert.equal(await request(item, 'GET', {}, '', '192.0.2.1'), 403)
  assert.equal(await request(item, 'GET', { host: 'example.org' }), 403)
  assert.equal(await request(item, 'GET', { 'sec-fetch-site': 'cross-site' }), 403)
  assert.equal(await request(item, 'GET', { authorization: '' }), 401)
  assert.equal(await request(item.replace('beta', 'production')), 404)
  assert.equal(await request(base + '?status=accepted&other=1'), 404)
  assert.equal(await request(item + '/preview', 'DELETE', origin), 404)
  assert.equal(await request(item, 'POST', origin), 404)
  assert.equal(await request(item, 'PATCH'), 403)
  assert.equal(await request(item, 'DELETE', { origin: 'https://admin.flatgirl.net' }), 403)
  assert.equal(await request(item, 'PATCH', origin, 'x'.repeat(16385)), 413)
  for (const invalid of ['invalid', '{}', '{"score":6}', '{"score":1.5}', '{"iconId":"🛋🛋"}', '{"imageKey":"a"}', '{"position":-1}', '{"caption":" "}']) {
    assert.equal(await request(item, 'PATCH', origin, invalid), 400)
  }
  assert.equal(calls.length, 0)
  assert.equal(await request(base + '?status=pending'), 200)
  assert.equal(await request(item, 'PATCH', origin, '{"caption":"hello","score":2,"iconId":"🛋"}'), 200)
  assert.equal(await request(item, 'DELETE', origin), 200)
  assert.equal(calls[0]?.headers.get('authorization'), auth)
  assert.equal(calls[1]?.headers.get('origin'), 'https://admin.flatgirl.net')
  assert.equal(calls[1]?.redirect, 'error')
  assert.equal(await calls[1]!.text(), '{"caption":"hello","score":2,"iconId":"🛋"}')
  const form = new FormData()
  form.set('changes', '{"score":3,"iconId":"dog"}')
  form.set('picture', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0])], { type: 'image/jpeg' }), 'photo.jpg')
  const encoded = new Response(form)
  const headers = { ...origin, 'content-type': encoded.headers.get('content-type')!, 'if-match': '"2026-12-22T00:00:00.000Z"' }
  const bytes = Buffer.from(await encoded.arrayBuffer())
  assert.equal(await request(item, 'PATCH', { ...headers, origin: 'https://example.com' }, bytes), 403)
  assert.equal(await request(item, 'DELETE', headers, bytes), 403)
  assert.equal(await request(item, 'PATCH', headers, bytes), 200)
  assert.equal(calls[3]?.headers.get('if-match'), headers['if-match'])
  assert.equal(calls[3]?.headers.get('content-type'), headers['content-type'])
  assert.deepEqual(Buffer.from(await calls[3]!.arrayBuffer()), bytes)
})
