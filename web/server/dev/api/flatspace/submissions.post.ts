import { validFlatspaceDetails, flatspaceUploadLimit } from '#shared/utils/flatspace'
import { flatspaceProxy } from '../../../../scripts/flatspace-proxy'

export default defineEventHandler(async event => {
  if (useRuntimeConfig(event).public.flatspaceTarget !== 'mock') return flatspaceProxy(event.node.req, event.node.res)
  const size = Number(getHeader(event, 'content-length'))
  if (!(size > 0 && size <= flatspaceUploadLimit + 16384)) throw createError({ statusCode: 413 })
  const data = await readFormData(event)
  if ([...data.keys()].sort().join(',') !== 'caption,iconId,picture,requestId,score,turnstileToken') throw createError({ statusCode: 400 })
  const { turnstileToken, picture, caption, iconId, score, requestId } = Object.fromEntries(data)
  if (turnstileToken !== 'XXXX.DUMMY.TOKEN.XXXX') throw createError({ statusCode: 403 })
  if (!(picture instanceof File) || typeof score !== 'string' || !/^[1-5]$/.test(score)
    || typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)
    || !validFlatspaceDetails({ caption, iconId, score: Number(score) })) throw createError({ statusCode: 400 })
  if (picture.size > flatspaceUploadLimit) throw createError({ statusCode: 413 })
  const bytes = Buffer.from(await picture.slice(0, 12).arrayBuffer())
  if (!(picture.type === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8) === 'WEBP')
    && !(picture.type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216)) throw createError({ statusCode: 415 })
  await new Promise(resolve => setTimeout(resolve, 400))
  if (getQuery(event).scenario === 'submit-error') throw createError({ statusCode: 503 })
  setResponseStatus(event, 201)
  return { status: 'pending' }
})
