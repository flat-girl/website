import type { IncomingMessage, ServerResponse } from 'node:http'

export async function flatspaceProxy(req: IncomingMessage, res: ServerResponse) {
  const reject = (status: number) => {
    res.writeHead(status, { 'cache-control': 'no-store' })
    res.end()
  }
  const target = process.env.FLAT_GIRL_FLATSPACE_TARGET ?? 'beta'
  const path = req.url ?? ''
  const host = req.headers.host ?? ''
  // Nitro dev forwards the peer over a Unix socket. Reject chains and non-loopback clients.
  const peer = req.socket.remoteAddress ?? (req.socket.localAddress == null ? req.headers['x-forwarded-for'] : undefined)
  if (typeof peer !== 'string' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)
    || !/^(localhost|127\.0\.0\.1):\d+$/.test(host)
    || (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    || (req.headers.origin && req.headers.origin !== 'http://' + host)) return reject(403)
  const post = req.method === 'POST' && path === '/api/flatspace/submissions'
  const read = req.method === 'GET' && /^\/api\/flatspace\/(posts(\?limit=5)?|images\/[a-f0-9-]{36}(\?v=[a-f0-9-]{36})?)$/.test(path)
  if (!read && !post) return reject(404)
  if (post && (target !== 'beta' || !req.headers.origin)) return reject(403)
  const upstream = target === 'beta' ? 'https://uc47q57oka.execute-api.us-east-1.amazonaws.com'
    : target === 'production' ? process.env.FLATSPACE_PRODUCTION_API : undefined
  if (!upstream || !/^https:\/\/[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com$/.test(upstream)) return reject(503)
  const headers: Record<string, string> = {}
  if (target === 'beta') {
    const credential = process.env.FLATSPACE_BETA_CREDENTIAL
    if (!credential) return reject(503)
    headers.authorization = 'Basic ' + Buffer.from(credential).toString('base64')
  }
  try {
    let body: Uint8Array<ArrayBuffer> | undefined
    if (post) {
      headers.origin = 'http://' + host
      if (process.env.FLAT_GIRL_FLATSPACE_SITE_KEY) headers['x-flatspace-widget'] = 'local'
      headers['content-type'] = req.headers['content-type'] ?? ''
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 2 * 1024 * 1024 + 16384) return reject(413)
        chunks.push(chunk)
      }
      body = new Uint8Array(Buffer.concat(chunks))
    }
    const result = await fetch(upstream + path, { method: req.method, headers, body,
      redirect: 'error', signal: AbortSignal.timeout(23000) })
    const bytes = Buffer.from(await result.arrayBuffer())
    res.writeHead(result.status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-type': result.headers.get('content-type') ?? 'application/octet-stream' })
    res.end(bytes)
  } catch { reject(502) }
}
