export const flatspacePickerIcons = {
  crown: { emoji: '👑', label: 'crowns' },
  cat: { emoji: '🐈', label: 'cats' },
  couch: { emoji: '🛋', label: 'couches' },
  queen: { emoji: '♛', label: 'queens' },
  wind: { emoji: '🌬️', label: 'gusts' },
  broccoli: { emoji: '🥦', label: 'broccoli florets' },
  herb: { emoji: '🌿', label: 'sprigs' },
  leaves: { emoji: '🍃', label: 'leaves' },
  'sarah-icon': { emoji: null, label: 'Flat Girls' },
} as const

// The three supplied posts have custom ratings outside the submission picker.
export const flatspaceIcons = {
  ...flatspacePickerIcons,
  dog: { emoji: '🐕', label: 'dogs' },
  'christmas-tree': { emoji: '🎄', label: 'Christmas trees' },
  'black-cat': { emoji: '🐈‍⬛', label: 'black cats' },
} as const

export interface FlatspacePost {
  picture: string
  caption: string
  iconId: keyof typeof flatspaceIcons
  score: 1 | 2 | 3 | 4 | 5
}
