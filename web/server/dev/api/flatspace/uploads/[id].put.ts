import { checkMockRequest, getUpload } from '#server/dev/flatspace-mock'

export default defineEventHandler(async event => {
  if (!import.meta.dev) throw createError({ statusCode: 404 })
  const upload = getUpload(getRouterParam(event, 'id'))
  checkMockRequest(event, upload.contentType, upload.bytes)
  const image = await readRawBody(event, false)
  if (upload.image) throw createError({ statusCode: 409 })
  if (!image || image.length !== upload.bytes) throw createError({ statusCode: 400 })
  // M2 will decode and re-encode independently. The mock checks the declared format.
  const matches = upload.contentType === 'image/webp'
    ? image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
    : image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
  if (!matches) throw createError({ statusCode: 415 })
  upload.image = image
  return sendNoContent(event)
})
