import { captionLength, flatspacePickerIcons, isFlatspaceEmoji } from '../../web/shared/utils/flatspace'
export { captionLength, flatspacePickerIcons, flatspaceIcons, flatspaceUploadLimit } from '../../web/shared/utils/flatspace'

export const statuses = ['pending', 'accepted', 'declined'] as const
export type Status = typeof statuses[number]
export interface Submission {
  id: string
  caption: string
  iconId: string
  score: number
  status: Status
  createdAt: string
  updatedAt: string
  position?: number
}
export interface Detail extends Submission {
  submittedIp: string
  deleting?: boolean
}
export interface Changes {
  score?: number
  iconId?: string
  caption?: string
  status?: Status
  position?: number | null
}

export function validIcon(id: string) {
  return Object.hasOwn(flatspacePickerIcons, id) || isFlatspaceEmoji(id)
}

export function validCaption(text: string) {
  return !!text.trim() && captionLength(text) <= 128
}

export function parsePriority(text: string) {
  if (text === '') return null
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) - 1 : undefined
}

export function ordered(rows: Submission[], status: Status) {
  return [...rows].sort((a, b) => {
    if (status === 'declined') return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
    const priority = status === 'accepted' ? (a.position ?? Infinity) - (b.position ?? Infinity) : 0
    return priority || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  })
}

export const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export const base = '/api/flatspace-admin/beta/submissions'
