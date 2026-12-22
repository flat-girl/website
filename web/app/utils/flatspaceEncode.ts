import { flatspaceUploadLimit } from '../../shared/utils/flatspace'

export async function encodeFlatspacePhoto(canvas: HTMLCanvasElement | OffscreenCanvas,
  image: ImageBitmap | HTMLImageElement, width: number, height: number) {
  const scale = Math.min(1, 2048 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('Cannot prepare photo')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.9, 0.75, 0.55]) {
      const blob = 'convertToBlob' in canvas
        ? await canvas.convertToBlob({ type, quality })
        : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
      if (blob?.type !== type) break
      if (blob.size <= flatspaceUploadLimit) return blob
    }
  }
  throw new Error('Cannot prepare photo')
}

export async function prepareFlatspacePhoto(source: Blob) {
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    let worker: Worker | undefined
    try {
      worker = new Worker(new URL('../workers/flatspace.ts', import.meta.url), { type: 'module' })
      const encoded = await new Promise<Blob | null>((resolve, reject) => {
        worker!.onmessage = event => resolve(event.data)
        worker!.onerror = reject
        worker!.postMessage(source)
      })
      if (encoded) return encoded
    } catch { /* The main-thread canvas also supports browsers without worker decoding. */ }
    finally { worker?.terminate() }
  }
  const image = new Image()
  image.src = URL.createObjectURL(source)
  try {
    await image.decode()
    return await encodeFlatspacePhoto(document.createElement('canvas'), image, image.naturalWidth, image.naturalHeight)
  } finally { URL.revokeObjectURL(image.src) }
}
