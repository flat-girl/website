import { checkMockRequest, getUpload } from '#server/dev/flatspace-mock'
import { validFlatspaceDetails } from '#shared/utils/flatspace'

export default defineEventHandler(async event => {
  checkMockRequest(event)
  const body = await readBody(event)
  if (!validFlatspaceDetails(body) || Object.keys(body).length !== 4 || typeof body.uploadId !== 'string') {
    throw createError({ statusCode: 400 })
  }

  // Leave time to exercise cancellation and duplicate submits on localhost.
  await new Promise(resolve => setTimeout(resolve, 400))
  if (event.node.res.destroyed) return
  const { uploadId, caption, iconId, score } = body
  const upload = getUpload(uploadId)
  if (!upload.image || upload.pending) throw createError({ statusCode: 409 })
  if (getQuery(event).scenario === 'submit-error') throw createError({ statusCode: 503 })
  upload.pending = { caption, iconId, score }
  setResponseStatus(event, 201)
  return { status: 'pending' }
})
