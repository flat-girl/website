import { encodeFlatspacePhoto } from '../utils/flatspaceEncode'

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  let image: ImageBitmap | undefined
  try {
    image = await createImageBitmap(data)
    const canvas = new OffscreenCanvas(1, 1)
    self.postMessage(await encodeFlatspacePhoto(canvas, image, image.width, image.height))
  } catch {
    self.postMessage(null)
  } finally { image?.close() }
}
