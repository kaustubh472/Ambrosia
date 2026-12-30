import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import * as store from '../server/shared-store.mjs'

// Standalone server: serves the built app (dist/) and the shared-room API on one port.
// Run with: node scripts/shared-server.mjs   (PORT env overrides the port)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const port = Number(process.env.PORT ?? 5180)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.csv': 'text/csv', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
function readJson(req) {
  return new Promise(resolve => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { resolve({}) } })
  })
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname.startsWith('/api/amh/')) {
    const route = url.pathname.slice('/api/amh'.length)
    void (async () => {
      const body = req.method === 'POST' ? await readJson(req) : undefined
      const handled = store && route === '/state' ? [200, store.publicState()]
        : route === '/book' ? (() => { const result = store.book(body); return [result.error ? 409 : 200, result] })()
        : route === '/transition' ? (() => { const result = store.transition(body); return [result.error ? (result.needsPin ? 401 : 409) : 200, result] })()
        : route === '/verify' ? (() => { const result = store.verify(body); return [result.error ? (result.needsPin ? 401 : 400) : 200, result] })()
        : route === '/edit' ? (() => { const result = store.edit(body); return [result.error ? (result.needsPin ? 401 : 400) : 200, result] })()
        : null
      if (!handled) { res.statusCode = 404; res.end('{}'); return }
      res.statusCode = handled[0]
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(handled[1]))
    })()
    return
  }
  let file = path.join(dist, decodeURIComponent(url.pathname))
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  if (!fs.existsSync(file)) { res.statusCode = 404; res.end('Build the app first: npm run build'); return }
  res.setHeader('content-type', types[path.extname(file).toLowerCase()] ?? 'application/octet-stream')
  fs.createReadStream(file).pipe(res)
})
server.listen(port, '0.0.0.0', () => {
  const lan = Object.values(os.networkInterfaces()).flat().find(net => net?.family === 'IPv4' && !net.internal)?.address ?? '127.0.0.1'
  console.log(`Shared room running.\n  On this Mac:   http://localhost:${port}\n  Other devices: http://${lan}:${port}\n  Bookings file: ${process.env.AMH_SHARED_FILE ?? path.join(root, 'shared', 'amh-shared.json')}`)
})