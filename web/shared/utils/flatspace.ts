import emojiRegex from 'emoji-regex'

export const flatspacePickerIcons = {
  crown: '👑',
  dog: '🐕',
  cat: '🐈',
  couch: '🛋',
  wind: '🌬️',
  broccoli: '🥦',
  herb: '🌿',
  leaves: '🍃',
  'sarah-icon': null,
} as const

export const flatspaceIcons = {
  ...flatspacePickerIcons,
  'christmas-tree': '🎄',
  'black-cat': '🐈‍⬛',
} as const

// Match the whole value, including joined emoji, flags and skin tones.
export function isFlatspaceEmoji(value: string) {
  return emojiRegex().exec(value)?.[0] === value
}

export interface FlatspacePost {
  picture: string
  caption: string
  iconId: string // Preset key or a single emoji.
  score: 1 | 2 | 3 | 4 | 5
}

export type FlatspaceEntry = Omit<FlatspacePost, 'picture'>

export const flatspaceUploadLimit = 2 * 1024 * 1024

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export function captionLength(text: string) {
  let count = 0
  for (const _ of segmenter.segment(text)) count++
  return count
}

export function validFlatspaceDetails(value: unknown, icons: object = flatspacePickerIcons) {
  if (!value || typeof value !== 'object') return false
  const { caption, score, iconId } = value as Partial<FlatspacePost>
  return typeof caption === 'string' && !!caption.trim() && captionLength(caption) <= 128
    && typeof iconId === 'string' && (Object.hasOwn(icons, iconId) || isFlatspaceEmoji(iconId))
    && typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 5
}
