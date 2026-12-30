import os from 'node:os'
import * as store from './shared-store.mjs'

// Middleware for the Vite dev server: serves the shared-room API and prints the link to open on other devices.
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const net of list ?? [])
      if (net.family === 'IPv4' && !net.internal) return net.address
  return '127.0.0.1'
}
export function printShareLinks(port = 5180) {
  const lan = lanAddress()
  console.log('')
  console.log('  ┌──────────────────────────────────────────────────────────┐')
  console.log(`  │  Open on other devices (same Wi-Fi):                     │`)
  console.log(`  │  → http://${lan}:${port}`.padEnd(61) + '│')
  console.log('  │  All bookings save on this machine in shared/amh-shared.json')
  console.log('  └──────────────────────────────────────────────────────────┘')
  return `http://${lan}:${port}`
}
async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { return {} }
}
function respond(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(payload))
}
export function handleRoomApi(pathname, body) {
  if (pathname === '/state') return [200, store.publicState()]
  if (pathname === '/book') { const result = store.book(body); return [result.error ? 409 : 200, result] }
  if (pathname === '/transition') { const result = store.transition(body); return [result.error ? (result.needsPin ? 401 : 409) : 200, result] }
  if (pathname === '/verify') { const result = store.verify(body); return [result.error ? (result.needsPin ? 401 : 400) : 200, result] }
  if (pathname === '/edit') { const result = store.edit(body); return [result.error ? (result.needsPin ? 401 : 400) : 200, result] }
  return null
}
export function sharedRoomPlugin() {
  if (process.env.AMH_ROOM_OFF) return { name: 'amh-shared-room-off' }
  return {
    name: 'amh-shared-room',
    configureServer(server) {
      server.middlewares.use('/api/amh', (req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0]
        if (!['/state', '/book', '/transition', '/verify', '/edit'].includes(pathname)) return next()
        void (async () => {
          const body = req.method === 'POST' ? await readJson(req) : undefined
          const handled = handleRoomApi(pathname, body)
          if (handled) respond(res, handled[0], handled[1])
          else next()
        })()
      })
      const originalListen = server.listen.bind(server)
      server.listen = (...args) => {
        const options = typeof args[0] === 'object' && args[0] !== null ? args[0] : {}
        printShareLinks(typeof args[0] === 'number' ? args[0] : options.port ?? 5173)
        return originalListen(...args)
      }
    },
  }
}