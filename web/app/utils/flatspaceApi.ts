import {
  flatspaceIcons, flatspaceUploadLimit, validFlatspaceDetails, type FlatspaceEntry, type FlatspacePost,
} from '#shared/utils/flatspace'

async function request(path: string, signal: AbortSignal, init?: RequestInit) {
  const result = await fetch(path, {
    ...init, signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
  })
  if (!result.ok) throw new Error('Flatspace request failed')
  return result
}

export async function readFlatspacePosts(limit: number | undefined, signal: AbortSignal, query = '') {
  const params = new URLSearchParams(query)
  if (limit) params.set('limit', String(limit))
  const response = await request('/api/flatspace/posts' + (params.size ? '?' + params : ''), signal)
  const { posts } = await response.json()
  if (!Array.isArray(posts) || (limit && posts.length > limit) || !posts.every(post =>
    validFlatspaceDetails(post, flatspaceIcons) && typeof post.picture === 'string' && /^\/(?!\/)/.test(post.picture))) {
    throw new Error('Invalid Flatspace feed')
  }
  return posts as FlatspacePost[]
}

// Use the color-managed preview pixels. Never send the original file or its metadata.
async function preparePhoto(picture: string) {
  const image = new Image()
  image.src = picture
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Cannot prepare photo')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  for (const quality of [0.9, 0.75, 0.55]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob?.type !== 'image/webp') break
    if (blob.size <= flatspaceUploadLimit) return blob
  }
  // Browsers without WebP encoding return PNG from toBlob.
  const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.7))
  if (!jpeg || jpeg.type !== 'image/jpeg' || jpeg.size > flatspaceUploadLimit) throw new Error('Cannot prepare photo')
  return jpeg
}

export async function submitFlatspacePost(
  post: FlatspaceEntry & { picture: string }, turnstileToken: string, signal: AbortSignal, query = '',
) {
  const { picture, ...entry } = post
  const image = await preparePhoto(picture)
  const postJson = (path: string, data: object) => request(path, signal, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  })
  const grant = await postJson('/api/flatspace/uploads', {
    turnstileToken, contentType: image.type, bytes: image.size,
  })
  const { uploadId, uploadUrl } = await grant.json()
  if (typeof uploadId !== 'string' || !/^[a-z0-9-]+$/i.test(uploadId)
    || uploadUrl !== '/api/flatspace/uploads/' + uploadId) throw new Error('Invalid upload URL')
  await request(uploadUrl, signal, { method: 'PUT', body: image })
  const receipt = await postJson('/api/flatspace/submissions' + (query ? '?' + query : ''), { uploadId, ...entry })
  if ((await receipt.json())?.status !== 'pending') throw new Error('Missing pending receipt')
}
