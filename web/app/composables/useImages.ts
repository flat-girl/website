import metadata from '~/generated/images.json'

const pageWidth = 'calc(100vw - 2rem)'
const regularWidth = `min(24rem, ${pageWidth})`
const compactWidth = `min(22rem, ${pageWidth}, 48svh)`
// A 3:4 photo at the midpoint, with at least 6rem of screen height for its controls.
const carouselPhotoWidth = `min(calc((${regularWidth} + ${compactWidth}) / 2), calc(75svh - 4.5rem))`

// Milestone 2 can supply a verified CDN origin while retaining these keys.
export function useImages(origin = ('origin' in metadata ? String(metadata.origin) : '')) {
  const url = (key: string) => `${origin.replace(/\/$/, '')}/${key}`
  return metadata.images.map(image => ({
    id: image.id,
    alt: image.alt,
    src: url(image.display[0]!.key),
    srcset: image.display.map(v => `${url(v.key)} ${v.width}w`).join(', '),
    sizes: carouselPhotoWidth,
    width: image.full.width,
    height: image.full.height,
    full: url(image.full.key),
  }))
}
