import { flatspaceProxy } from '../../../../../scripts/flatspace-proxy'

export default defineEventHandler(event => flatspaceProxy(event.node.req, event.node.res))
