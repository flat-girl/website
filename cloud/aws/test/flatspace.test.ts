import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { validFlatspaceDetails } from '../../../web/shared/utils/flatspace.js'
import { App } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { Flatspace, FlatspaceAccess } from '../lib/flatspace-stack.js'
import { config } from '../lib/config.js'

const { createHandler } = createRequire(import.meta.url)('../lambda/flatspace.cjs')
const base = '/api/flatspace'
const admin = '/api/flatspace-admin/beta/submissions'
const origin = 'https://admin.flatgirl.net'
const basic = (role: string) => 'Basic ' + Buffer.from(role + ':test').toString('base64')
const image = await sharp({ create: { width: 32, height: 24, channels: 3, background: 'blue' } }).jpeg().toBuffer()

function setup() {
  const posts = new Map<string, any>()
  const photos = new Map<string, Buffer>()
  const store = {
    get: (id: string) => posts.get(id),
    list: (status: string) => [...posts.values()].filter(post => post.status === status),
    insert(post: any) {
      if (posts.has(post.id)) throw Error('duplicate')
      posts.set(post.id, post)
    },
    update(id: string, patch: object, expected: any) {
      const current = posts.get(id)
      if (!current || current.imageKey !== expected.imageKey || current.updatedAt !== expected.updatedAt ||
        current.status !== expected.status || (current.deleting && !('deleting' in patch))) {
        throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' })
      }
      const entry = { ...posts.get(id), ...patch }
      posts.set(id, entry)
      return entry
    },
    delete: (id: string) => posts.delete(id),
    save: (key: string, bytes: Buffer) => photos.set(key, bytes),
    remove: (key: string) => photos.delete(key),
    photo: (key: string) => photos.get(key),
  }
  let time = 0
  const handler = createHandler({ workspace: 'beta', valid: validFlatspaceDetails, store,
    now: () => new Date(++time * 1000).toISOString(),
    secret: (key: string) => key.endsWith('/origin') ? 'edge-key'
      : createHash('sha256').update(basic(key.includes('/admin/') ? 'admin' : 'beta')).digest('hex'),
    verify: (token: string, separateWidget: boolean) => ({ success: token !== 'expired' && !separateWidget,
      action: token === 'hosted' ? 'flatspace_submit' : token,
      hostname: token === 'hosted' ? 'beta.flatgirl.net' : 'localhost' }),
  })
  async function request(path: string, method = 'GET', data?: any, headers = {}) {
    const url = new URL(path, origin)
    const multipart = data instanceof FormData
    const form = multipart ? new Response(data) : undefined
    const result = await handler({ rawPath: url.pathname, queryStringParameters: Object.fromEntries(url.searchParams),
      requestContext: { http: { method, sourceIp: '2001:db8::1' } },
      headers: { authorization: basic(path.startsWith(admin) ? 'admin' : 'beta'),
        origin: multipart ? 'http://localhost:3000' : origin, 'content-type': form?.headers.get('content-type') ?? 'application/json',
        'x-forwarded-for': '192.0.2.99', 'cloudfront-viewer-address': '192.0.2.9:3456', ...headers },
      isBase64Encoded: multipart, body: form ? Buffer.from(await form.arrayBuffer()).toString('base64') : JSON.stringify(data) })
    return { status: result.statusCode, data: result.isBase64Encoded ? Buffer.from(result.body, 'base64') : JSON.parse(result.body) }
  }
  return { request, store, posts, photos }
}

function form(id: string, edits: Record<string, string> = {}, bytes = image) {
  const data = new FormData()
  for (const [key, value] of Object.entries({ caption: '🐈‍⬛'.repeat(128), iconId: '👩🏽‍🚀', score: '5',
    turnstileToken: 'flatspace_submit', requestId: id, ...edits })) data.set(key, value)
  data.set('picture', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'photo.jpg')
  return data
}

test('review, edit, publish, restore and permanent deletion keep IP and private images out of public reads', async () => {
  const { request, photos, posts } = setup()
  const id = randomUUID(), path = admin + '/' + id, photo = base + '/images/' + id
  const submit = () => request(base + '/submissions', 'POST', form(id))
  assert.deepEqual((await Promise.all([submit(), submit()])).map(r => r.status), [201, 201])
  assert.equal((await submit()).status, 201)
  assert.equal(photos.size, 1)
  assert.equal(posts.size, 1)
  assert.equal((await request(photo)).status, 404)
  assert.equal((await request(path + '/preview', 'GET', null, { authorization: basic('beta') })).status, 401)
  assert.equal((await request(path)).data.submittedIp, '2001:db8::1')
  assert.equal((await request(admin)).data.submissions[0].submittedIp, undefined)
  assert.equal((await sharp((await request(path + '/preview')).data).metadata()).format, 'webp')
  assert.equal((await request(path, 'PATCH', { status: 'accepted' }, { origin: 'https://flatgirl.net' })).status, 403)
  assert.equal((await request(path, 'PATCH', { score: 0 })).status, 400)
  assert.equal((await request(path, 'PATCH', { caption: 'Approved', status: 'accepted' })).status, 200)
  assert.deepEqual((await request(base + '/posts')).data.posts, [{ picture: photo, iconId: '👩🏽‍🚀', score: 5, caption: 'Approved' }])
  assert.equal((await request(photo)).status, 200)
  await request(path, 'PATCH', { status: 'declined' })
  assert.equal((await request(photo)).status, 404)
  assert.deepEqual((await request(base + '/posts')).data.posts, [])
  assert.equal((await request(path, 'PATCH', { status: 'accepted' })).status, 409)
  assert.equal((await request(path, 'PATCH', { status: 'pending' })).status, 200)
  assert.equal((await request(path, 'DELETE')).status, 200)
  assert.equal(photos.size + posts.size, 0)
})

test('reject unverified, malformed, extra and oversized fields and remove unused photo on failed save', async () => {
  const { request, photos, store } = setup()
  const id = randomUUID(), path = base + '/submissions'
  for (const fields of [{ caption: 'a'.repeat(129) }, { score: '1.2' }, { iconId: '🥳🥳' }, { status: 'accepted' },
    { submittedIp: '1.2.3.4' }, { turnstileToken: 'expired' }, { turnstileToken: 'subscribe' }] as Record<string, string>[]) {
    assert.ok([400, 403].includes((await request(path, 'POST', form(id, fields as Record<string, string>))).status))
  }
  assert.equal((await request(path, 'POST', form(id, {}, Buffer.alloc(100)))).status, 415)
  assert.equal((await request(path, 'POST', form(id, {}, Buffer.alloc(2097153)))).status, 413)
  assert.equal((await request(base + '/posts', 'GET', null, { authorization: '' })).status, 401)
  assert.equal((await request(admin.replace('beta', 'production'), 'GET', null, { authorization: basic('admin') })).status, 404)
  store.insert = () => { throw Error('storage unavailable') }
  assert.equal((await request(path, 'POST', form(id))).status, 503)
  assert.equal(photos.size, 0)
})

test('manual order precedes upload order and the limit applies last', async () => {
  const { request } = setup()
  const ids = Array.from('ABCDEF', () => randomUUID())
  for (const [i, id] of ids.entries()) {
    const result = await request(base + '/submissions', 'POST', form(id, { caption: 'ABCDEF'[i], turnstileToken: 'hosted' }),
      { origin: 'https://beta.flatgirl.net', 'x-flatspace-origin': 'edge-key' })
    assert.equal(result.status, 201)
    assert.equal((await request(admin + '/' + id)).data.submittedIp, '192.0.2.9')
  }
  for (const id of [...ids].reverse()) await request(admin + '/' + id, 'PATCH', { status: 'accepted' })
  await request(admin + '/' + ids[5], 'PATCH', { position: 0 })
  const captions = async (query = '') => (await request(base + '/posts' + query)).data.posts.map((p: any) => p.caption).join('')
  assert.equal(await captions('?limit=5'), 'FABCD')
  assert.equal(await captions(), 'FABCDE')
  await request(admin + '/' + ids[5], 'PATCH', { position: null })
  assert.equal(await captions(), 'ABCDEF')
})

test('each workspace has isolated private storage, API and Node runtime', () => {
  const project = config({ account: '111111111111', region: 'us-east-1', domain: 'flatgirl.net',
    hostedZoneId: 'ZEXAMPLE', operatorPrincipalArn: null, betaEnabled: true, productionNoindex: true })
  const app = new App()
  const access = new FlatspaceAccess(app, project)
  const stacks = [new Flatspace(app, project, 'beta'), new Flatspace(app, project, 'production')]
  for (const stack of stacks) {
    const template = Template.fromStack(stack)
    template.resourceCountIs('AWS::ApiGatewayV2::Route', 8)
    template.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs24.x', Architectures: ['arm64'] })
    template.hasResourceProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true } })
    assert.doesNotMatch(JSON.stringify(template.toJSON()), stack === stacks[0] ? /production/i : /beta/i)
  }
  assert.doesNotMatch(JSON.stringify(Template.fromStack(access).toJSON()), /brevo|admin-cache|events\/index/)
})

test('an interrupted permanent delete stays private and can finish after the photo is gone', async () => {
  const { request, store, posts, photos } = setup()
  const id = randomUUID(), path = admin + '/' + id
  assert.equal((await request(base + '/submissions', 'POST', form(id))).status, 201)
  assert.equal((await request(path, 'PATCH', { status: 'declined' })).status, 200)
  const removeRow = store.delete
  store.delete = () => { throw Error('row delete unavailable') }
  assert.equal((await request(path, 'DELETE', {})).status, 503)
  assert.equal(photos.size, 0)
  assert.equal(posts.size, 1)
  assert.equal((await request(path)).data.deleting, true)
  assert.equal((await request(base + '/images/' + id)).status, 404)
  assert.deepEqual((await request(base + '/posts')).data.posts, [])
  store.delete = removeRow
  assert.equal((await request(path, 'DELETE', {})).data.deleted, true)
  assert.equal((await request(path)).status, 404)
  assert.equal((await request(path + '/preview')).status, 404)
  assert.equal(photos.size + posts.size, 0)
})

function replacement(changes: object, bytes: Buffer) {
  const data = new FormData()
  data.set('changes', JSON.stringify(changes))
  data.set('picture', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'replacement.jpg')
  return data
}

test('moderator can edit all public fields together without altering attribution or placement', async () => {
  const { request, photos, posts } = setup()
  const id = randomUUID(), path = admin + '/' + id
  const newPhoto = await sharp({ create: { width: 48, height: 32, channels: 3, background: 'red' } }).jpeg().toBuffer()
  await request(base + '/submissions', 'POST', form(id))
  const before = posts.get(id)
  const headers = { origin, 'if-match': JSON.stringify(before.updatedAt) }
  const changes = { caption: 'New caption', score: 2, iconId: '🐈‍⬛' }
  const result = await request(path, 'PATCH', replacement(changes, newPhoto), headers)
  assert.equal(result.status, 200)
  assert.equal(result.data.status, 'pending')
  assert.equal((await request(base + '/images/' + id)).status, 404)
  assert.equal(photos.size, 1)
  assert.ok(!photos.has(before.imageKey))
  const details = (await request(path)).data
  for (const row of [details, result.data]) {
    assert.equal(row.imageKey, undefined)
    assert.equal(row.retiredImageKey, undefined)
    assert.equal(row.digest, undefined)
    assert.equal(row.createdAt, before.createdAt)
  }
  assert.equal(result.data.submittedIp, undefined)
  assert.equal(details.submittedIp, before.submittedIp)
  assert.equal((await sharp((await request(path + '/preview')).data).metadata()).width, 48)
  assert.equal((await request(path, 'PATCH', { score: 5 }, headers)).status, 409)
  assert.equal((await request(path, 'PATCH', { status: 'accepted', position: 1 })).status, 200)
  const post = (await request(base + '/posts')).data.posts[0]
  assert.deepEqual(post, { ...changes, picture: base + '/images/' + id + '?v=' + details.imageVersion })
  assert.equal((await sharp((await request(post.picture)).data).metadata()).width, 48)
  const update = await request(path, 'PATCH', replacement({ iconId: 'sarah-icon', score: 4 }, image), { origin })
  assert.equal(update.status, 200)
  assert.equal(update.data.position, 1)
  assert.equal(update.data.caption, changes.caption)
  assert.notEqual(update.data.imageVersion, details.imageVersion)
  assert.equal(photos.size, 1)
  assert.equal((await request(path, 'PATCH', { score: 1, iconId: 'couch' })).status, 200)
  assert.equal((await request(base + '/submissions', 'POST', form(id))).status, 201)
  assert.equal((await request(path)).data.iconId, 'couch')
  assert.equal((await request(path, 'DELETE')).status, 200)
  assert.equal(photos.size + posts.size, 0)
})

test('rejected or conflicting photo edits preserve the existing image and post', async () => {
  const { request, store, photos, posts } = setup()
  const id = randomUUID(), path = admin + '/' + id
  await request(base + '/submissions', 'POST', form(id))
  const before = posts.get(id)
  for (const changes of [{ score: 6 }, { score: 1.5 }, { iconId: 'xx' }, { iconId: '🐈🐈' }, { imageKey: 'bogus' }]) {
    assert.equal((await request(path, 'PATCH', replacement(changes, image), { origin })).status, 400)
  }
  assert.equal((await request(path, 'PATCH', replacement({}, image))).status, 403)
  assert.equal((await request(path, 'PATCH', replacement({}, image), { origin, authorization: basic('beta') })).status, 401)
  assert.equal((await request(path, 'PATCH', replacement({ status: 'accepted' }, Buffer.alloc(4)), { origin })).status, 415)
  assert.equal((await request(path, 'PATCH', replacement({}, Buffer.alloc(2097153)), { origin })).status, 413)
  const twice = replacement({}, image)
  twice.append('picture', new Blob(['no']))
  assert.equal((await request(path, 'PATCH', twice, { origin })).status, 400)
  store.update = () => { throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' }) }
  assert.equal((await request(path, 'PATCH', replacement({ status: 'accepted' }, image), { origin })).status, 409)
  assert.deepEqual(posts.get(id), before)
  assert.deepEqual([...photos.keys()], [before.imageKey])
})

test('a lost database response keeps the committed photo and interrupted cleanup is retried', async () => {
  const { request, store, photos, posts } = setup()
  const id = randomUUID(), path = admin + '/' + id
  await request(base + '/submissions', 'POST', form(id))
  const original = posts.get(id).imageKey
  const update = store.update, remove = store.remove
  store.update = (...args) => { update(...args); throw Error('lost response') }
  store.remove = () => { throw Error('cleanup interrupted') }
  assert.equal((await request(path, 'PATCH', replacement({}, image), { origin })).status, 503)
  const current = posts.get(id)
  assert.notEqual(current.imageKey, original)
  assert.equal(current.retiredImageKey, original)
  assert.ok(photos.has(current.imageKey))
  store.update = update
  store.remove = remove
  assert.equal((await request(path, 'PATCH', { caption: 'Updated' })).status, 200)
  assert.deepEqual([...photos.keys()], [current.imageKey])
})
