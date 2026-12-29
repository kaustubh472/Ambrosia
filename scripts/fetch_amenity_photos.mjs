// Download reviewed online photos once. Normal artwork builds use local assets only.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(await fs.readFile(path.join(root, 'src/data/amenity-artwork.json'), 'utf8'))
for (const [id, photo] of Object.entries(manifest.photos)) {
  const target = path.join(root, 'public', photo.src)
  await fs.mkdir(path.dirname(target), { recursive: true })
  const response = await fetch(photo.downloadUrl, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.pexels.com/' } })
  if (!response.ok) throw Error(`${id}: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const conversion = spawnSync('python', ['-c', 'import sys,io; from PIL import Image,ImageOps; image=ImageOps.exif_transpose(Image.open(io.BytesIO(sys.stdin.buffer.read()))).convert("RGB"); image.save(sys.argv[1],quality=90,method=5)', target], { input: bytes })
  if (conversion.status !== 0) throw Error(`${id}: ${conversion.stderr}`)
  console.log(`Saved ${id}`)
}
