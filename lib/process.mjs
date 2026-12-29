import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, createReadStream, lstatSync, mkdirSync, openSync, closeSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const upstream = 'https://github.com/deepseek-ai/deepseek-harness.git'
export const tagPattern = /^dsh-v\d+\.\d+\.\d+(?:-[a-z0-9]+(?:\.[a-z0-9]+)*)?$/u
export const windows = process.platform === 'win32'

export function entry(path, kind) {
  let info
  try { info = lstatSync(path) }
  catch (error) { if (error.code === 'ENOENT') return false; throw error }
  if (kind === 'directory' ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) {
    throw new Error('Expected an ordinary ' + kind + ' at ' + path + '. Links are not allowed in kit-managed paths.')
  }
  return true
}

export function managedDir(parent, name) {
  const path = join(parent, name)
  if (!entry(path, 'directory')) {
    try { mkdirSync(path) }
    catch (error) { if (error.code !== 'EEXIST') throw error }
    entry(path, 'directory')
  }
  return path
}

export function unsignedSettings(source) {
  const file = join(source, 'apps', 'desktop', '.env.windows')
  if (!entry(file, 'file')) {
    const example = file + '.example'
    if (!entry(example, 'file')) throw new Error('This tag has no Windows packaging example. Review its packaging guide.')
    copyFileSync(example, file, constants.COPYFILE_EXCL)
  }
}

export function execute(command, args, options = {}) {
  const { log, timeout, cwd, env } = options
  const stdio = log ? ['ignore', log, log] : ['ignore', 'pipe', 'pipe']
  const batch = windows && command === 'pnpm'
  // Only fixed, token-checked arguments go through cmd.exe to run the PNPM shim.
  if (batch && args.some(arg => !/^[a-zA-Z0-9@.:/_=-]+$/u.test(arg))) throw new Error('Invalid pnpm argument')
  const result = batch
    ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', 'pnpm', ...args], { cwd, env, timeout, stdio, windowsHide: true, encoding: 'utf8' })
    : spawnSync(command, args, { cwd, env, timeout, stdio, windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  return { ok: !result.error && result.status === 0, output: result.stdout ?? '', detail: (result.error?.message ?? result.stderr ?? '').trim() }
}

export function run(command, args, options = {}) {
  const result = execute(command, args, options)
  if (!result.ok) throw new Error(command + ' ' + args[0] + ' failed' + (result.detail ? '\n' + result.detail : ''))
  return result.output.trim()
}

export function git(args, options = {}) {
  const result = gitResult(args, options)
  if (!result.ok) throw new Error('git ' + args[0] + ' failed' + (result.detail ? '\n' + result.detail : ''))
  return result.output.trim()
}

export function gitResult(args, options = {}) {
  const env = Object.fromEntries(Object.entries({ ...process.env, ...options.env }).filter(([key]) =>
    !/^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|PREFIX|IMPLICIT_WORK_TREE|SHALLOW_FILE|NAMESPACE|CONFIG|CONFIG_PARAMETERS|CONFIG_COUNT)$/iu.test(key)))
  return execute('git', ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', '-c', 'advice.detachedHead=false',
    '-c', 'core.hooksPath=/dev/null', '-c', 'submodule.recurse=false', ...args],
  { ...options, env: { ...env, GIT_TERMINAL_PROMPT: '0' } })
}

export function logged(file, task) {
  mkdirSync(dirname(file), { recursive: true })
  const log = openSync(file, 'wx')
  try { return task(log) } finally { closeSync(log) }
}

export function json(file, value) {
  entry(file, 'file')
  const scratch = file + '.' + randomUUID() + '.tmp'
  writeFileSync(scratch, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
  try { renameSync(scratch, file) }
  catch (error) { unlinkSync(scratch); throw error }
}

export async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export async function fingerprint(files, extra = '') {
  const hash = createHash('sha256').update(extra)
  for (const file of files) hash.update(await sha256(file))
  return hash.digest('hex')
}
