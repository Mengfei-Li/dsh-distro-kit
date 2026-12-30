#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, TextDecoder } from 'node:util'
import { inflateSync } from 'node:zlib'

const author = 'From: dsh-distro-kit contributors <noreply@example.com>'
const upstreamNotices = 'LICENSES/DSH-THIRD-PARTY-NOTICES.md'
const noticesHash = '3d90f72373485bffaf68736251cd18debe4b2cd52e3f03d9320dd5a9450cc61e'
const publicHosts = [
  'dotnet.microsoft.com', 'git-scm.com', 'github.com', 'json-schema.org', 'nodejs.org',
  'registry.npmjs.org', 'visualstudio.microsoft.com', 'www.7-zip.org', 'www.apache.org', 'www.w3.org',
]
const exampleHost = /^(?:[a-z0-9-]+\.)*example\.(?:com|org|net|invalid)$|^(?:localhost|127\.0\.0\.1|\[::1\])$/iu
const signals = [
  ['machine path', /\b[a-z]:[\\/]+[\p{L}\p{N}_.~%-]|(?:^|[^\w:])\/(?:Users|home|mnt\/[a-z]|private\/var|tmp)\/[\p{L}\p{N}_.~%-]|\bfile:\/\/|(?:^|[\s"'(])\\\\[a-z0-9._-]+\\[a-z0-9._-]+/iu],
  ['private network address', /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)\.\d{1,3}\.\d{1,3}\b/u],
  ['private key or access token', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|xox[baprs]-|sk-(?:proj-)?|AKIA)[a-z\d_-]{16,}/iu],
  ['literal credential', /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*["']?\s*[:=]\s*["'][a-z\d._+\/-]{20,}["']/iu],
]

function inspectPng(data) {
  if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('invalid PNG signature')
  const chunks = []
  let header
  for (let offset = 8; offset + 12 <= data.length;) {
    const bytes = data.readUInt32BE(offset)
    const end = offset + bytes + 12
    const type = data.toString('ascii', offset + 4, offset + 8)
    if (end > data.length) break
    const payload = data.subarray(offset + 8, end - 4)
    if (type === 'IHDR' && offset === 8 && bytes === 13) header = payload
    else if (type === 'IDAT' && header) chunks.push(payload)
    else if (type === 'IEND' && bytes === 0 && end === data.length && chunks.length) {
      const compressed = Buffer.concat(chunks)
      const image = inflateSync(compressed, { info: true, maxOutputLength: 32 * 1024 * 1024 })
      if (image.engine.bytesWritten !== compressed.length) throw new Error('extra data in PNG image stream')
      return
    } else {
      throw new Error('PNG contains an unexpected chunk; export the example without metadata')
    }
    offset = end
  }
  throw new Error('invalid PNG or data after IEND')
}

function inspectIco(data) {
  if (data.length < 6 || data.readUInt32LE(0) !== 65536) throw new Error('invalid ICO header')
  const count = data.readUInt16LE(4)
  let start = 6 + count * 16
  if (!count || start > data.length) throw new Error('invalid ICO index')
  const images = Array.from({ length: count }, (_, i) => ({
    size: data.readUInt32LE(14 + i * 16), offset: data.readUInt32LE(18 + i * 16),
  })).sort((a, b) => a.offset - b.offset)
  for (const { size, offset } of images) {
    if (offset !== start || offset + size > data.length) throw new Error('extra data or invalid ICO image offset')
    inspectPng(data.subarray(offset, offset + size))
    start += size
  }
  if (start !== data.length) throw new Error('data after last ICO image')
}

function main() {
  const { values } = parseArgs({ options: {
    forbid: { type: 'string', multiple: true }, 'allow-host': { type: 'string', multiple: true },
    help: { type: 'boolean' },
  } })
  if (values.help) {
    console.log('node scripts/audit.mjs [--forbid TEXT]... [--allow-host HOST]...\n'
      + 'Scan a clean kit checkout. DISTRO_AUDIT_FORBID may contain newline-separated private literals.')
    return
  }
  const forbidden = [...(values.forbid ?? []), ...(process.env.DISTRO_AUDIT_FORBID ?? '').split(/\r?\n/u)]
    .filter(Boolean).map(value => value.toLowerCase())
  const allowed = new Set([...publicHosts, ...(values['allow-host'] ?? []).map(host => host.toLowerCase())])
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const issues = new Set()
  let files = 0
  let images = 0
  const hasPrivateLiteral = value => forbidden.some(term => value.toLowerCase().includes(term))
  const decodeEscapes = value => value.replace(/\x5cu([a-f\d]{4})/giu, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/(?:\x5c[0-3][0-7]{2})+/gu, octets => Buffer.from(octets.slice(1).split('\\')
      .map(octet => parseInt(octet, 8))).toString('utf8'))
  const add = (file, message) => issues.add((hasPrivateLiteral(file) ? '<private path>' : file) + ': ' + message)

  function scanText(file, data) {
    const source = decoder.decode(data)
    if (source.includes('\u0000')) throw new Error('unrecognized binary contents')
    if (file.endsWith('.patch')) {
      const [envelope] = source.split('\n\n', 1)
      const header = envelope.split('\n')
      if (source.includes('\r') || !source.endsWith('\n')) add(file, 'patch must use LF and end with a newline')
      if (header[1] !== author) add(file, 'patch author must use the kit identity')
      if (!/^Date: .+ \+0000$/u.test(header[2] ?? '') || Number.isNaN(Date.parse(header[2]?.slice(6)))) {
        add(file, 'patch date must be in UTC')
      }
      if (/^GIT binary patch$|^Binary files .* differ$/mu.test(source)) add(file, 'binary patch requires separate review')
    }
    const officialSnapshot = file === upstreamNotices
      && createHash('sha256').update(data).digest('hex') === noticesHash
    if (file === upstreamNotices && !officialSnapshot) add(file, 'check the new upstream notices and update their digest')
    for (const [index, line] of source.split('\n').entries()) {
      const problem = reason => add(file + ':' + (index + 1), reason)
      if (hasPrivateLiteral(line) || (forbidden.length > 0 && hasPrivateLiteral(decodeEscapes(line)))) problem('private literal')
      // Recognize a quoted Windows system-root fallback as an OS path. A
      // descendant path or any other machine path on the line stays visible.
      const machinePaths = line.replace(/(['"])C:\\{1,2}Windows\1/giu, '$1$1')
      for (const [reason, pattern] of signals) {
        if (pattern.test(reason === 'machine path' ? machinePaths : line)) problem(reason)
      }
      if (officialSnapshot) continue
      for (const [address] of line.matchAll(/(?<![\w/])[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/giu)) {
        if (address !== 'noreply@example.com') problem('email address')
      }
      for (const [address] of line.matchAll(/\b(?:https?|wss?):\/\/(?:[a-z\d]|\[[a-f\d:.]+\])[^\s"'<>\x60)\]}]*/giu)) {
        try {
          const url = new URL(address)
          if (url.username || url.password || !(allowed.has(url.hostname) || exampleHost.test(url.hostname))) {
            problem('URL needs review')
          }
        } catch { problem('malformed URL') }
      }
    }
  }

  function walk(folder, parent = '') {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (item.name === '.git' && !parent) continue
      const file = parent + item.name
      const path = join(folder, item.name)
      if (hasPrivateLiteral(file)) add(file, 'private literal in path')
      if (item.isDirectory()) { walk(path, file + '/'); continue }
      if (!item.isFile()) { add(file, 'unexpected link or special file'); continue }
      files++
      try {
        const data = readFileSync(path)
        if (file.endsWith('.png') || file.endsWith('.ico')) {
          if (file.endsWith('.png')) inspectPng(data)
          else inspectIco(data)
          images++
        } else scanText(file, data)
      } catch (error) { add(file, error instanceof TypeError ? 'unrecognized binary or non-UTF-8 text' : error.message) }
    }
  }

  walk(fileURLToPath(new URL('../', import.meta.url)))
  for (const issue of issues) console.error(issue)
  console.log('Audited ' + files + ' files (' + images + ' images), ' + issues.size + ' finding(s).')
  if (issues.size) process.exitCode = 1
}

try { main() } catch (error) { console.error(error.message); process.exitCode = 1 }
