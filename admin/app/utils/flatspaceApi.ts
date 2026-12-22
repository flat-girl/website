import { base, idPattern, statuses, type Changes, type Detail, type Status, type Submission } from '#shared/flatspace'

export class ModerationError extends Error {
  constructor(public status: number) {
    super(({
      400: 'Check the caption, rating, emoji and priority.',
      401: 'Sign in with the admin login and try again.',
      403: 'Access denied. Check the admin origin and permissions.',
      404: 'This submission is no longer available.',
      409: 'The submission changed. Review its latest details.',
      413: 'The update is too large.',
      415: 'The photo could not be processed. Try another image.',
    } as Record<number, string>)[status] ?? 'Could not reach Flatspace. Please try again.')
  }
}

async function request(path: string, signal: AbortSignal, method = 'GET', changes?: Changes, updatedAt?: string, picture?: Blob) {
  const headers = new Headers()
  if (updatedAt) headers.set('If-Match', JSON.stringify(updatedAt))
  let body: string | FormData | undefined
  if (picture) {
    body = new FormData()
    body.set('changes', JSON.stringify(changes))
    body.set('picture', picture, 'replacement.' + (picture.type === 'image/webp' ? 'webp' : 'jpg'))
  } else if (changes) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(changes)
  }
  const res = await fetch(base + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
    headers, body,
  })
  if (!res.ok) throw new ModerationError(res.status)
  const data = await res.json()
  if (data?.workspace !== 'beta') throw new ModerationError(502)
  return data
}

function checked(row: Submission, id?: string) {
  if (!row || !idPattern.test(row.id) || (id && id !== row.id) || !statuses.includes(row.status)
    || typeof row.caption !== 'string' || typeof row.iconId !== 'string'
    || !Number.isInteger(row.score) || row.score < 1 || row.score > 5
    || typeof row.createdAt !== 'string' || typeof row.updatedAt !== 'string'
    || (row.position !== undefined && (!Number.isSafeInteger(row.position) || row.position < 0))) {
    throw new ModerationError(502)
  }
  return row
}

export const moderation = {
  async list(status: Status, signal: AbortSignal): Promise<Submission[]> {
    const { submissions } = await request('?status=' + status, signal)
    if (!Array.isArray(submissions) || submissions.some(row => checked(row).status !== status || 'submittedIp' in row)) {
      throw new ModerationError(502)
    }
    return submissions
  },
  async detail(id: string, signal: AbortSignal): Promise<Detail> {
    const data = await request('/' + id, signal)
    checked(data, id)
    if (typeof data.submittedIp !== 'string') throw new ModerationError(502)
    return data
  },
  async patch(id: string, changes: Changes, signal: AbortSignal, updatedAt: string, picture?: Blob) {
    return checked(await request('/' + id, signal, 'PATCH', changes, updatedAt, picture), id)
  },
  async remove(id: string, signal: AbortSignal, updatedAt: string) {
    const result = await request('/' + id, signal, 'DELETE', {}, updatedAt)
    if (result.deleted !== true) throw new ModerationError(502)
  },
}
