// Apple's adaptive PQ profiles carry a lookup table for SDR display. Some
// browsers show the encoded samples directly, even on an sRGB canvas.
export async function flatspacePreview(file: File): Promise<Blob> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return file
  const header = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer())
  const tags = new TextDecoder('latin1').decode(header)
  if (file.type === 'image/png' ? !tags.includes('iCCP') : !tags.includes('hdgm')) return file

  const { Profile, Transform, eIntent } = await import('jscolorengine')
  const profile = new Profile()
  profile.loadBinary(header, null, true)
  if (!profile.loaded || !profile.name.startsWith('Display P3 Primaries; PQ (Adaptive Gain Curve')) return file

  // Decode unconverted samples so the embedded transform runs exactly once.
  const bitmap = await createImageBitmap(file, { colorSpaceConversion: 'none' })
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })
  try {
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const transform = new Transform({ dataFormat: 'int8', buildLut: true })
  transform.create(profile, '*sRGB', eIntent.relative)
  pixels.data.set(transform.array(pixels.data, true, true, true))
  ctx.putImageData(pixels, 0, 0)
  return new Promise(resolve => canvas.toBlob(blob => resolve(blob ?? file), 'image/png'))
}
