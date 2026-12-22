import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { flatspacePosts } from '../../../web/shared/flatspaceSamples'
import type { Detail, Status } from '../../shared/flatspace'
import type { Action } from './moderation'

export function demoQueue() {
  const photos = new Map<string, string | File>()
  const records = new Map<string, Detail>()
  const states: Status[] = ['pending', 'pending', 'pending', 'accepted', 'accepted', 'declined']
  states.forEach((status, i) => {
    const { picture, ...post } = flatspacePosts[i % flatspacePosts.length]!
    const id = crypto.randomUUID()
    const createdAt = new Date(Date.UTC(2026, 11, 21, 12, i * 15)).toISOString()
    photos.set(id, picture)
    records.set(id, { id, ...post, status, createdAt, updatedAt: createdAt, submittedIp: '192.0.2.' + (i + 1) })
  })

  const json = (data: object) => Response.json({ workspace: 'beta', ...data })
  const summary = ({ submittedIp, deleting, ...rest }: Detail) => rest
  return async (action: Action) => {
    if ('status' in action) return json({ submissions: [...records.values()].filter(r => r.status === action.status).map(summary) })
    const row = records.get(action.id)
    if (!row) return new Response(null, { status: 404 })
    if (action.method === 'GET') {
      if (!action.preview) return json(row)
      const source = photos.get(row.id)!
      if (typeof source !== 'string') return new Response(source)
      const photo = await readFile(resolve('../web/app/assets/flatspace', source))
      return new Response(new Uint8Array(photo), { headers: { 'content-type': 'image/webp' } })
    }
    if (action.expected && action.expected !== JSON.stringify(row.updatedAt)) return new Response(null, { status: 409 })
    if (action.method === 'DELETE') {
      photos.delete(row.id)
      records.delete(row.id)
      return json({ deleted: true })
    }
    const { status = row.status, position, caption } = action.changes
    if (row.status === 'declined' && status === 'accepted') return new Response(null, { status: 409 })
    if (position != null && status !== 'accepted') return new Response(null, { status: 400 })
    if (caption !== undefined) row.caption = caption
    if (action.changes.score !== undefined) row.score = action.changes.score
    if (action.changes.iconId !== undefined) row.iconId = action.changes.iconId
    if (action.picture) photos.set(row.id, action.picture)
    row.status = status
    if (status !== 'accepted' || position === null) delete row.position
    else if (position !== undefined) row.position = position
    row.updatedAt = new Date().toISOString()
    return json(summary(row))
  }
}
