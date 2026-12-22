import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatspaceProxy } from './flatspace-proxy.ts'

test('local proxy only forwards allowed storefront requests to the selected workspace', async t => {
  const env = { ...process.env }
  t.after(() => { process.env = env })
  process.env.FLAT_GIRL_FLATSPACE_TARGET = 'beta'
  process.env.FLATSPACE_BETA_CREDENTIAL = 'example:local'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...init })
    return Response.json({ posts: [] })
  })
  async function request(url, method = 'GET', headers = {}, peer = '127.0.0.1') {
    let status
    const req = { url, method, socket: { remoteAddress: peer }, headers: { host: 'localhost:3000', ...headers },
      async * [Symbol.asyncIterator]() { yield Buffer.from('example') } }
    await flatspaceProxy(req, { writeHead: code => { status = code }, end() {} })
    return status
  }
  const posts = '/api/flatspace/posts'
  const submit = '/api/flatspace/submissions'
  const origin = { origin: 'http://localhost:3000' }
  assert.equal(await request(posts, 'GET', {}, '192.0.2.1'), 403)
  assert.equal(await request(posts, 'GET', { host: 'example.org:3000' }), 403)
  assert.equal(await request(posts, 'GET', { origin: 'https://example.org' }), 403)
  assert.equal(await request('/api/flatspace-admin/beta/submissions'), 404)
  assert.equal(await request(posts + '?scenario=error'), 404)
  assert.equal(await request(submit, 'POST'), 403)
  assert.equal(calls.length, 0)
  assert.equal(await request(posts + '?limit=5'), 200)
  assert.equal(await request(submit, 'POST', origin), 200)
  assert.equal(calls[0].headers.authorization, 'Basic ' + Buffer.from('example:local').toString('base64'))
  assert.equal(calls[1].headers.origin, origin.origin)
  assert.equal(calls[1].redirect, 'error')
  process.env.FLAT_GIRL_FLATSPACE_TARGET = 'production'
  process.env.FLATSPACE_PRODUCTION_API = 'https://example.execute-api.us-east-1.amazonaws.com'
  assert.equal(await request(submit, 'POST', origin), 403)
  assert.equal(await request(posts), 200)
  const image = '/api/flatspace/images/2cb88635-5122-4a2d-9a1d-31064043c30d'
  assert.equal(await request(image + '?v=75d7260a-bd0c-4ac4-ad4b-454dbb7e10d0'), 200)
  assert.equal(await request(image + '?v=other'), 404)
  assert.equal(calls.length, 4)
  assert.equal(calls[2].headers.authorization, undefined)
  assert.equal(calls[2].url, process.env.FLATSPACE_PRODUCTION_API + posts)
})
