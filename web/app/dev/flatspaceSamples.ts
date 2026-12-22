import { flatspacePosts } from '#shared/flatspaceSamples'
const assets = import.meta.glob<string>('../assets/flatspace/*.webp', { eager: true, import: 'default' })
export const samples = flatspacePosts.map(post => ({ ...post, picture: assets['../assets/flatspace/' + post.picture]! }))
