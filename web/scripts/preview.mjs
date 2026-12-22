import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import sirv from 'sirv'
import { flatspaceProxy } from './flatspace-proxy.ts'

const root = '.output/public'
const target = process.env.FLAT_GIRL_FLATSPACE_TARGET || 'beta'
const built = readFileSync(root + '/index.html', 'utf8').match(/flatspaceTarget:"([^"]+)"/)?.[1]
if (built !== (target === 'production' ? 'production-preview' : target)) {
  throw Error('Flatspace preview target differs from the generated site. Regenerate with the selected target.')
}
const serve = sirv(root, { dev: true })
const port = Number(process.env.FLAT_GIRL_TEST_PORT || 3000)
createServer((req, res) => {
  if (req.url.startsWith('/api/flatspace/')) return flatspaceProxy(req, res)
  serve(req, res)
}).listen(port, '127.0.0.1', () => console.log('Flatspace ' + target + ' preview http://127.0.0.1:' + port))
