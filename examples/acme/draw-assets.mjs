import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const root = fileURLToPath(new URL('./assets/', import.meta.url))
function output(name, contents) {
  const file = join(root, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, contents)
}

function chunk(type, data) {
  const name = Buffer.from(type)
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])))
  return Buffer.concat([prefix, name, data, checksum])
}

function png(width, height, icon = false, dark = false) {
  const stride = width * 3 + 1
  const pixels = Buffer.alloc(stride * height)
  const size = Math.min(width, height)
  const paper = icon ? [23, 37, 62] : dark ? [18, 32, 52] : [230, 244, 243]
  const accent = dark || icon ? [109, 221, 198] : [18, 116, 109]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x - width / 2) / size
      const v = (y - height / 2) / size
      const left = Math.abs(u + v * .52 + .145) < .047
      const right = Math.abs(u - v * .52 - .145) < .047
      const bar = Math.abs(u) < .16 && Math.abs(v - .09) < .038
      const color = (bar || ((left || right) && v > -.24 && v < .25)) ? accent : paper
      pixels.set(color, y * stride + 1 + x * 3)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

output('resources/icon-macos.png', png(512, 512, true))
output('resources/icon-windows.png', png(256, 256, true))
const tray = png(32, 32, true)
const icon = Buffer.alloc(22)
icon.writeUInt16LE(1, 2)
icon.writeUInt16LE(1, 4)
icon[6] = 32
icon[7] = 32
icon.writeUInt16LE(1, 10)
icon.writeUInt16LE(24, 12)
icon.writeUInt32LE(tray.length, 14)
icon.writeUInt32LE(icon.length, 18)
output('resources/tray-windows.ico', Buffer.concat([icon, tray]))
for (const [suffix, scale] of [['', 1], ['-2x', 2]]) {
  output('installer/assets/brand' + suffix + '.png', png(600 * scale, 196 * scale))
  output('installer/assets/brand-dark' + suffix + '.png', png(600 * scale, 196 * scale, false, true))
}
output('installer/assets/uninstaller-sidebar.png', png(164, 314, false, true))
writeFileSync(new URL('./login-plugin/icon.svg', import.meta.url), [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">',
  '  <rect x="4" y="4" width="40" height="40" rx="12" fill="#17253e"/>',
  '  <circle cx="29" cy="20" r="6" fill="none" stroke="#6dddc6" stroke-width="3"/>',
  '  <path d="m25 24-9 9h-4v-4l9-9" fill="none" stroke="#6dddc6" stroke-width="3" stroke-linejoin="round"/>',
  '</svg>',
  '',
].join('\n'))
