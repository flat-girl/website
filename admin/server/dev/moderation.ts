import type { IncomingMessage, ServerResponse } from 'node:http'
import { base, idPattern, statuses, validCaption, validIcon, flatspaceUploadLimit, type Changes, type Status } from '../../shared/flatspace'

const origin = 'https://uc47q57oka.execute-api.us-east-1.amazonaws.com'
export type Action =
  | { method: 'GET', status: Status }
  | { method: 'GET', id: string, preview: boolean }
  | { method: 'PATCH' | 'DELETE', id: string, changes: Changes, picture?: File, expected?: string }

function parseRead(url: string): Action | undefined {
  for (const status of statuses) {
    if (url === base + '?status=' + status) return { method: 'GET', status }
  }
  url = url.replace(/(\/preview)\?v=\d{1,16}$/, '$1')
  const preview = url.endsWith('/preview')
  const id = url.slice(base.length + 1, preview ? -8 : undefined)
  if (url.startsWith(base + '/') && idPattern.test(id)) return { method: 'GET', id, preview }
}

function validChanges(value: Changes, method: string, hasPicture: boolean) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const fields = Object.keys(value)
  if (method === 'DELETE') return fields.length === 0
  return (hasPicture || fields.length > 0) && fields.every(key => {
    if (key === 'score') return typeof value.score === 'number' && Number.isInteger(value.score) && value.score >= 1 && value.score <= 5
    if (key === 'iconId') return typeof value.iconId === 'string' && validIcon(value.iconId)
    if (key === 'caption') return typeof value.caption === 'string' && validCaption(value.caption)
    if (key === 'status') return value.status && statuses.includes(value.status)
    return key === 'position' && (value.position === null ||
      (typeof value.position === 'number' && Number.isSafeInteger(value.position) && value.position >= 0))
  })
}

export async function moderate(req: IncomingMessage, res: ServerResponse, demo?: (action: Action) => Promise<Response>) {
  const reply = (code: number, data?: Buffer, type = 'application/json') => {
    if (code === 401) res.setHeader('www-authenticate', 'Basic realm="Flatspace local beta"')
    res.writeHead(code, { 'cache-control': 'no-store', 'content-type': type, 'x-content-type-options': 'nosniff' })
    res.end(data)
  }
  const { method, headers, url = '' } = req
  // Nitro development can forward the loopback peer over a Unix socket.
  const peer = req.socket.remoteAddress ?? (req.socket.localAddress == null ? headers['x-forwarded-for'] : undefined)
  const host = headers.host ?? ''
  const local = 'http://' + host
  if (typeof peer !== 'string' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)
    || !/^(localhost|127\.0\.0\.1):\d+$/.test(host)
    || (headers.origin && headers.origin !== local)
    || (headers['sec-fetch-site'] && !['none', 'same-origin'].includes(headers['sec-fetch-site']))) return reply(403)

  let action: Action | undefined
  const upstream: Record<string, string> = {}
  let body: Uint8Array<ArrayBuffer> | undefined
  if (method === 'GET') action = parseRead(url)
  if (method === 'PATCH' || method === 'DELETE') {
    const id = url.slice(base.length + 1)
    if (!url.startsWith(base + '/') || !idPattern.test(id)) return reply(404)
    const type = headers['content-type'] ?? ''
    const multipart = method === 'PATCH' && /^multipart\/form-data;/i.test(type)
    if (headers.origin !== local || (!multipart && !/^application\/json(?:;|$)/i.test(type))) return reply(403)
    const expected = headers['if-match']
    if (expected) upstream['if-match'] = expected
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 16384 + (multipart ? flatspaceUploadLimit : 0)) return reply(413)
      chunks.push(chunk)
    }
    body = new Uint8Array(Buffer.concat(chunks))
    try {
      const data = multipart ? await new Response(body, { headers: { 'content-type': type } }).formData() : null
      const text = data ? data.get('changes') : new TextDecoder().decode(body)
      if (typeof text !== 'string' || Buffer.byteLength(text) > 16384) return reply(400)
      let picture: File | undefined
      if (data) {
        const file = data.get('picture')
        if ([...data.keys()].sort().join(',') !== 'changes,picture' || !(file instanceof File)) return reply(400)
        if (!file.size || file.size > flatspaceUploadLimit) return reply(413)
        if (!['image/jpeg', 'image/webp'].includes(file.type)) return reply(415)
        picture = file
      }
      const changes = JSON.parse(text)
      if (!validChanges(changes, method, multipart)) return reply(400)
      action = { method, id, changes, picture, expected }
    } catch { return reply(400) }
    upstream.origin = 'https://admin.flatgirl.net'
    upstream['content-type'] = type
  }
  if (!action) return reply(404)
  if (!demo) {
    const auth = headers.authorization
    if (!auth || !/^Basic [A-Za-z0-9+/]+=*$/.test(auth)) return reply(401)
    upstream.authorization = auth
  }
  try {
    const result = demo ? await demo(action) : await fetch(origin + url, {
      method, headers: upstream, body, redirect: 'error', signal: AbortSignal.timeout(23000),
    })
    if (!result.ok) return reply(result.status)
    const type = 'preview' in action && action.preview ? 'image/webp' : 'application/json'
    const returned = result.headers.get('content-type')?.split(';')[0]
    if (returned !== type && !(demo && type === 'image/webp' && returned === 'image/jpeg')) return reply(502)
    reply(result.status, Buffer.from(await result.arrayBuffer()), returned)
  } catch { reply(502) }
}
