import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// One command for the demo: build, start the shared room, open a free public tunnel, print the link.
// Uses an SSH tunnel via serveo.net (this network blocks Cloudflare's edge).
// Claim the short name once: add ~/.ssh/serveo_ed25519.pub at console.serveo.net,
// then the link becomes https://amh.serveo.net permanently.
const PORT = process.env.PORT ?? '5180'
const KEY = path.join(os.homedir(), '.ssh', 'serveo_ed25519')
const NAME = process.env.ROOM_NAME ?? 'amh.serveo.net'
const forward = fs.existsSync(KEY) ? `${NAME}:80:127.0.0.1:${PORT}` : `80:127.0.0.1:${PORT}`
const sshArgs = ['-o', 'StrictHostKeyChecking=no', '-o', 'ServerAliveInterval=30', '-R', forward, 'serveo.net']
if (fs.existsSync(KEY)) sshArgs.unshift('-i', KEY)
console.log('Building the app…')
const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' })
if (build.status !== 0) process.exit(1)

const server = spawn(process.execPath, ['scripts/shared-server.mjs'], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PORT } })
const tunnel = spawn('ssh', sshArgs, { stdio: ['ignore', 'pipe', 'pipe'] })
let printed = false
async function announce(url) {
  if (printed) return
  printed = true
  const lan = Object.values(os.networkInterfaces()).flat().find(net => net?.family === 'IPv4' && !net.internal)?.address
  console.log('\n────────────────────────────────────────────────────')
  console.log('  PUBLIC BOOKING LINK — share this on WhatsApp etc.:')
  console.log('\n  ' + url)
  if (lan) console.log(`\n  On the same Wi-Fi it is also: http://${lan}:${PORT}`)
  console.log('\n  Bookings save on this Mac (shared/amh-shared.json).')
  console.log('  Keep this window open — Ctrl+C closes the link.')
  console.log('────────────────────────────────────────────────────')
  fs.mkdirSync('.cache', { recursive: true })
  fs.writeFileSync('.cache/share-link.txt', url)
  try {
    const alias = 'amhplot' + Date.now().toString(36).slice(-4)
    const res = await fetch(`https://v.gd/create.php?format=simple&url=${encodeURIComponent(url)}&shorturl=${alias}`, { signal: AbortSignal.timeout(20000) })
    const short = (await res.text()).trim()
    if (short.startsWith('https://')) {
      console.log('\n  Short link: ' + short)
      fs.appendFileSync('.cache/share-link.txt', '\n' + short)
    }
  } catch { /* shortener unreachable — the long link still works */ }
}
function scan(chunk) {
  const text = chunk.toString()
  const match = text.match(/https:\/\/[^\s]*serveousercontent\.com/i)
  if (match) void announce(match[0])
  const custom = text.match(/Forwarding HTTP traffic from (https:\/\/amh\.serveo\.net)/i)
  if (custom) void announce(custom[1])
}
tunnel.stdout.on('data', scan)
tunnel.stderr.on('data', scan)
tunnel.on('exit', () => { server.kill(); console.log('Tunnel closed. The public link is offline.'); process.exit(0) })
server.on('exit', () => { tunnel.kill('SIGINT'); process.exit(0) })
process.on('SIGINT', () => { tunnel.kill('SIGINT'); server.kill(); process.exit(0) })
process.on('exit', () => { try { tunnel.kill(); server.kill() } catch { /* already gone */ } })