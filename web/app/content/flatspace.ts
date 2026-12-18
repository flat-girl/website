import couch from '~/assets/flatspace/couch_time.webp'
import holidays from '~/assets/flatspace/flat_girl_holiday.webp'
import blackCat from '~/assets/flatspace/black_cat_approved.webp'
import type { FlatspacePost } from '~/utils/flatspace'

// The feed arrives in display order. Both surfaces preserve that order.
export const flatspacePosts: readonly FlatspacePost[] = [
  { picture: couch, caption: "She's part of the family now", iconId: 'dog', score: 4 },
  { picture: holidays, caption: 'Queen ready for the holidays', iconId: 'christmas-tree', score: 5 },
  { picture: blackCat, caption: 'Black cat approved', iconId: 'black-cat', score: 5 },
]

const landingLimit = 2
export const landingPosts = flatspacePosts.slice(0, landingLimit)

export const profile = {
  name: 'Flat Girl',
  quote: '“i’m down for whatever”',
  mood: 'horizontal',
  location: 'Living Room, USA',
  details: [
    ['Status', 'Seeing the ceiling'],
    ['Body type', 'Two-dimensional'],
    ['Occupation', 'Throw blanket'],
    ['Here for', 'Couch surfing'],
  ],
  about: 'i used to be in a commercial. now i’m in a bunch of people’s houses. if you have a picture of us together pls put it on my wall!!',
  meet: 'whoever keeps folding me into thirds. i just wanna talk.',
  bulletin: 'Please stop tagging me in photos of standing desks.',
  friends: ['The Couch', 'Mittens', 'Short Stack', 'Razr', 'Lava Lamp', 'Beef', 'Lil Slice', 'Channel 3'],
}
