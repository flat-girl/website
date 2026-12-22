import {
  flatspaceIcons, validFlatspaceDetails, type FlatspaceEntry, type FlatspacePost,
} from '#shared/utils/flatspace'

async function request(path: string, signal: AbortSignal, init?: RequestInit) {
  const result = await fetch(path, {
    ...init, signal, redirect: 'error', credentials: 'same-origin', cache: 'no-store',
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

export async function submitFlatspacePost(
  entry: FlatspaceEntry, photo: Blob, requestId: string, turnstileToken: string, signal: AbortSignal, query = '',
) {
  const body = new FormData()
  body.set('picture', photo, photo.type === 'image/webp' ? 'photo.webp' : 'photo.jpg')
  body.set('caption', entry.caption)
  body.set('iconId', entry.iconId)
  body.set('score', String(entry.score))
  body.set('turnstileToken', turnstileToken)
  body.set('requestId', requestId)
  const receipt = await request('/api/flatspace/submissions' + (query ? '?' + query : ''), signal, { method: 'POST', body })
  if ((await receipt.json())?.status !== 'pending') throw new Error('Missing pending receipt')
}
