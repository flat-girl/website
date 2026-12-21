import type { FlatspacePost } from './utils/flatspace'

// The feed arrives in display order. Both surfaces preserve that order.
export const flatspacePosts: readonly FlatspacePost[] = [
  { picture: 'couch_time.webp', caption: "She's part of the family now", iconId: 'dog', score: 4 },
  { picture: 'flat_girl_holiday.webp', caption: 'Queen ready for the holidays', iconId: 'christmas-tree', score: 5 },
  { picture: 'black_cat_approved.webp', caption: 'Black cat approved', iconId: 'black-cat', score: 5 },
]
