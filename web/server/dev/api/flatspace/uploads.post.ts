import { checkMockRequest, reserveUpload } from '#server/dev/flatspace-mock'
import { flatspaceUploadLimit } from '#shared/utils/flatspace'

export default defineEventHandler(async event => {
  checkMockRequest(event)
  const body = await readBody(event)
  if (body?.turnstileToken !== 'XXXX.DUMMY.TOKEN.XXXX') throw createError({ statusCode: 403 })
  const { bytes, contentType } = body
  if (Object.keys(body).length !== 3 || !Number.isInteger(bytes) || bytes < 1
    || !['image/webp', 'image/jpeg'].includes(contentType)) throw createError({ statusCode: 400 })
  if (bytes > flatspaceUploadLimit) throw createError({ statusCode: 413 })
  setResponseStatus(event, 201)
  return reserveUpload(bytes, contentType)
})
