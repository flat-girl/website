const { randomUUID, createHash } = require('node:crypto')
const { isIP } = require('node:net')
const sharp = require('sharp')
const auth = require('./admin-auth.cjs')
const maxImage = 2 * 1024 * 1024
const statuses = ['pending', 'accepted', 'declined']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const json = (statusCode, value) => ({ statusCode, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(value) })
class Invalid extends Error {
  constructor(status) { super(); this.status = status }
}
function check(ok, status = 400) { if (!ok) throw new Invalid(status) }
function body(event, limit) {
  check(typeof event.body === 'string')
  const bytes = Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')
  check(bytes.length <= limit, 413)
  return bytes
}

function sourceIp(event, trustedEdge) {
  if (!trustedEdge) return event.requestContext.http.sourceIp
  const address = event.headers['cloudfront-viewer-address'] || ''
  const ip = address.slice(0, address.lastIndexOf(':')).replace(/^\[|\]$/g, '')
  return isIP(ip) ? ip : undefined
}

async function decode(file) {
  check(['image/webp', 'image/jpeg'].includes(file.type), 415)
  check(file.size > 0 && file.size <= maxImage, 413)
  const bytes = Buffer.from(await file.arrayBuffer())
  try {
    const image = sharp(bytes, { limitInputPixels: 2048 ** 2, failOn: 'warning' })
    const info = await image.metadata()
    check('image/' + info.format === file.type && (info.pages || 1) === 1, 415)
    check(info.width <= 2048 && info.height <= 2048, 413)
    const output = await image.rotate().webp({ quality: 88 }).toBuffer()
    check(output.length <= maxImage, 413)
    return output
  } catch (error) {
    if (error instanceof Invalid) throw error
    throw new Invalid(415)
  }
}

function createHandler({ workspace, store, secret, valid, verify, now = () => new Date().toISOString() }) {
  async function submit(event, trustedEdge) {
    const { origin, 'content-type': type } = event.headers
    const local = workspace === 'beta' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
    check(local || origin === (workspace === 'beta' ? 'https://beta.flatgirl.net' : 'https://flatgirl.net'), 403)
    check(local || trustedEdge, 403)
    check(/^multipart\/form-data;/i.test(type), 415)
    const bytes = body(event, maxImage + 16384)
    const data = await new Response(bytes, { headers: { 'content-type': type } }).formData().catch(() => null)
    check(data && [...data.keys()].sort().join(',') === 'caption,iconId,picture,requestId,score,turnstileToken')
    const { caption, iconId, score, picture, turnstileToken, requestId: id } = Object.fromEntries(data)
    check(typeof id === 'string' && uuid.test(id) && picture instanceof File)
    check(typeof score === 'string' && /^[1-5]$/.test(score) && valid({ caption, iconId, score: Number(score) }))
    check(typeof turnstileToken === 'string' && turnstileToken.length > 0 && turnstileToken.length <= 2048)
    const submittedIp = sourceIp(event, trustedEdge)
    check(isIP(submittedIp), 400)
    const separateWidget = local && event.headers['x-flatspace-widget'] === 'local'
    const result = await verify(turnstileToken, separateWidget)
    check(result.success === true && result.hostname === new URL(origin).hostname && result.action === 'flatspace_submit', 403)
    const photo = await decode(picture)
    const digest = createHash('sha256').update(photo).update(JSON.stringify([caption, iconId, score])).digest('hex')
    const receipt = () => json(201, { status: 'pending' })
    const previous = await store.get(id)
    if (previous) {
      check(previous.digest === digest, 409)
      return receipt()
    }
    // Concurrent retries each write a different key. Only the winning row owns a photo.
    const imageKey = 'photos/' + randomUUID() + '.webp'
    const createdAt = now()
    await store.save(imageKey, photo)
    try {
      await store.insert({ id, imageKey, caption, iconId, score: Number(score), digest,
        createdAt, updatedAt: createdAt, submittedIp, status: 'pending' })
    } catch (error) {
      const saved = await store.get(id)
      if (saved?.imageKey !== imageKey) await store.remove(imageKey)
      if (!saved) throw error
      check(saved.digest === digest, 409)
    }
    return receipt()
  }

  async function image(entry) {
    const data = await store.photo(entry.imageKey)
    return { statusCode: 200, headers: { ...headers, 'content-type': 'image/webp' },
      isBase64Encoded: true, body: data.toString('base64') }
  }

  async function patch(event, entry, multipart) {
    const bytes = body(event, 16384 + (multipart ? maxImage : 0))
    let text, picture
    if (multipart) {
      const form = await new Response(bytes, { headers: { 'content-type': event.headers['content-type'] } })
        .formData().catch(() => null)
      check(form && [...form.keys()].sort().join(',') === 'changes,picture')
      text = form.get('changes')
      picture = form.get('picture')
      check(picture instanceof File && typeof text === 'string' && Buffer.byteLength(text) <= 16384)
    } else text = bytes.toString('utf8')
    let changes
    try { changes = JSON.parse(text) } catch { throw new Invalid(400) }
    check(changes && typeof changes === 'object' && !Array.isArray(changes))
    const keys = Object.keys(changes)
    check((picture || keys.length) && keys.every(k => ['status', 'caption', 'score', 'iconId', 'position'].includes(k)))
    check(valid({ ...entry, ...changes }))
    if ('status' in changes) {
      check(statuses.includes(changes.status))
      check(!(entry.status === 'declined' && changes.status === 'accepted'), 409)
    }
    if (changes.position !== undefined && changes.position !== null) {
      check((changes.status ?? entry.status) === 'accepted' && Number.isSafeInteger(changes.position) && changes.position >= 0)
    }
    if (changes.status && changes.status !== 'accepted') changes.position = null
    check(!entry.deleting, 409)
    // Retry interrupted cleanup before replacing its only reference.
    // Never delay an urgent takedown on private object cleanup.
    if (entry.retiredImageKey && (picture || changes.status !== 'declined')) {
      await store.remove(entry.retiredImageKey)
      changes.retiredImageKey = null
    }
    changes.updatedAt = new Date(Math.max(Date.parse(now()), Date.parse(entry.updatedAt) + 1)).toISOString()
    if (!picture) return store.update(entry.id, changes, entry)

    const photo = await decode(picture)
    const imageKey = 'photos/' + randomUUID() + '.webp'
    await store.save(imageKey, photo)
    // Publish the photo and its edits together. Keep the old key private until
    // removal succeeds so a later edit or hard delete can finish cleanup.
    let updated
    try {
      updated = await store.update(entry.id, { ...changes, imageKey, imageVersion: randomUUID(), retiredImageKey: entry.imageKey }, entry)
    } catch (error) {
      const current = await store.get(entry.id)
      if (current?.imageKey !== imageKey) {
        await store.remove(imageKey)
        throw error
      }
      updated = current
    }
    await store.remove(entry.imageKey)
    return updated
  }

  async function moderate(event, method, path) {
    const { authorization, origin, 'sec-fetch-site': site } = event.headers
    check(authorization && auth.valid(authorization, await secret('/flat-girl/admin/authorization-sha256')), 401)
    const prefix = '/api/flatspace-admin/' + workspace + '/submissions'
    const query = event.queryStringParameters || {}
    if (path === prefix && method === 'GET') {
      const status = query.status ?? 'pending'
      check(statuses.includes(status))
      const rows = await store.list(status)
      const submissions = rows.map(({ id, status, caption, score, iconId, position, createdAt, updatedAt }) =>
        ({ id, status, caption, score, iconId, position, createdAt, updatedAt }))
      return json(200, { workspace, submissions })
    }
    check(path.startsWith(prefix + '/'), 404)
    const preview = path.endsWith('/preview')
    const id = path.slice(prefix.length + 1, preview ? -8 : undefined)
    check(uuid.test(id) && (!preview || method === 'GET'), 404)
    const entry = await store.get(id)
    check(entry, 404)
    if (method === 'GET') {
      if (preview) return image(entry)
      const { imageKey, retiredImageKey, digest, ...details } = entry
      return json(200, { workspace, ...details })
    }
    const type = event.headers['content-type'] || ''
    const multipart = method === 'PATCH' && /^multipart\/form-data;/i.test(type)
    check(origin === 'https://admin.flatgirl.net' && (!site || site === 'same-origin')
      && (multipart || /^application\/json(?:;|$)/i.test(type)), 403)
    const expected = event.headers['if-match']
    if (expected !== undefined) check(expected === JSON.stringify(entry.updatedAt), 409)
    if (method === 'DELETE') {
      await store.update(id, { status: 'declined', position: null, updatedAt: now(), deleting: true }, entry)
      if (entry.retiredImageKey) await store.remove(entry.retiredImageKey)
      await store.remove(entry.imageKey)
      await store.delete(id)
      return json(200, { workspace, deleted: true })
    }
    check(method === 'PATCH', 405)
    const updated = await patch(event, entry, multipart)
    const { imageKey, retiredImageKey, digest, submittedIp, ...saved } = updated
    return json(200, { workspace, ...saved })
  }

  return async event => {
    try {
      const path = event.rawPath
      const method = event.requestContext.http.method
      if (path.startsWith('/api/flatspace-admin/')) return await moderate(event, method, path)
      if (workspace === 'beta') {
        const credentials = event.headers.authorization
        check(credentials && auth.valid(credentials, await secret('/flat-girl/beta/authorization-sha256')), 401)
      }
      if (method === 'POST' && path === '/api/flatspace/submissions') {
        const edge = event.headers['x-flatspace-origin']
        const trusted = !!edge && edge === await secret('/flat-girl/flatspace/' + workspace + '/origin')
        return await submit(event, trusted)
      }
      check(method === 'GET', 405)
      if (path === '/api/flatspace/posts') {
        const limit = event.queryStringParameters?.limit
        check(limit === undefined || /^[1-9]\d{0,3}$/.test(limit))
        const rows = await store.list('accepted')
        rows.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)
          || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        return json(200, { posts: rows.slice(0, limit ? Number(limit) : undefined).map(({ id, caption, iconId, score, imageVersion }) =>
          ({ picture: '/api/flatspace/images/' + id + (imageVersion ? '?v=' + imageVersion : ''), caption, iconId, score })) })
      }
      const id = path.split('/').pop()
      check(path === '/api/flatspace/images/' + id && uuid.test(id), 404)
      const entry = await store.get(id)
      check(entry?.status === 'accepted', 404)
      return await image(entry)
    } catch (error) {
      const status = error instanceof Invalid ? error.status : error.name === 'ConditionalCheckFailedException' ? 409 : 503
      if (status === 503) console.error('Flatspace request failed', event.requestContext.requestId)
      return json(status, { error: status === 503 ? 'Service unavailable' : 'Request rejected' })
    }
  }
}
exports.createHandler = createHandler
let service
exports.handler = event => {
  service ||= createHandler(require('./flatspace-aws.cjs').dependencies())
  return service(event)
}
