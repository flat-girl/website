import type { H3Event } from 'h3'
import type { FlatspaceEntry } from '#shared/utils/flatspace'

interface MockUpload {
  expiry: NodeJS.Timeout
  bytes: number
  contentType: string
  image?: Buffer
  pending?: FlatspaceEntry
}

// Keep at most 64 MiB of images. Neither uploads nor pending entries have a read route.
const uploads = new Map<string, MockUpload>()

export function reserveUpload(bytes: number, contentType: string) {
  if (uploads.size >= 32) {
    const oldest = uploads.keys().next().value!
    clearTimeout(uploads.get(oldest)!.expiry)
    uploads.delete(oldest)
  }
  const uploadId = crypto.randomUUID()
  const expiry = setTimeout(() => uploads.delete(uploadId), 15 * 60 * 1000).unref()
  uploads.set(uploadId, { bytes, contentType, expiry })
  return { uploadId, uploadUrl: '/api/flatspace/uploads/' + uploadId }
}

export function getUpload(id: unknown) {
  const upload = typeof id === 'string' && uploads.get(id)
  if (!upload) throw createError({ statusCode: 404 })
  return upload
}

export function checkMockRequest(event: H3Event, type = 'application/json', maxBytes = 16384) {
  if (!import.meta.dev) throw createError({ statusCode: 404 })
  setHeader(event, 'cache-control', 'no-store')
  if (getHeader(event, 'content-type')?.split(';')[0] !== type) throw createError({ statusCode: 415 })
  const size = Number(getHeader(event, 'content-length'))
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) throw createError({ statusCode: 413 })
}
