import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entry, git, gitResult, json, logged, managedDir, run, tagPattern, unsignedSettings, upstream } from './process.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
export const pinned = JSON.parse(readFileSync(join(root, 'upstream.json'), 'utf8'))

export function validTag(tag) {
  if (!tag || !tagPattern.test(tag)) throw new Error('Use a desktop tag such as dsh-v0.4.0-rc.2.')
  return tag
}

export function loadStack(tag) {
  validTag(tag)
  const folder = join(root, 'patches', tag.slice(5))
  const manifestPath = join(folder, 'manifest.json')
  if (!existsSync(manifestPath)) throw new Error('No patch set for ' + tag + '. Use a supported tag or run follow first.')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest.upstream_tag !== tag || !/^[0-9a-f]{40}$/u.test(manifest.upstream_commit)
    || (tag === pinned.tag && manifest.upstream_commit !== pinned.commit)
    || !Array.isArray(manifest.patches) || !manifest.patches.length) {
    throw new Error('Invalid patch manifest: ' + manifestPath)
  }
  const patches = manifest.patches.map((entry, i) => {
    if (entry.order !== i + 1 || !/^\d{4}-[a-z0-9][a-z0-9.-]*\.patch$/u.test(entry.file)) {
      throw new Error('Invalid patch name or order at patches[' + i + '] in ' + manifestPath)
    }
    return resolve(folder, entry.file)
  })
  if (new Set(patches).size !== patches.length || patches.some(file => !existsSync(file))) {
    throw new Error('Missing or duplicate patch named in ' + manifestPath)
  }
  return { manifestPath, manifest, patches }
}

export function clone(tag, source, log) {
  if (entry(source, 'directory')) throw new Error('Source already exists. Choose a fresh --work directory.')
  const incoming = mkdtempSync(join(dirname(source), 'download-'))
  const checkout = join(incoming, 'source')
  git(['clone', '--template=', '--depth', '1', '--single-branch', '--branch', tag, '--', upstream, checkout],
    { log, timeout: 10 * 60 * 1000 })
  if (entry(source, 'directory')) throw new Error('Source already exists. Choose a fresh --work directory.')
  renameSync(checkout, source)
}

export function head(source) {
  return git(['rev-parse', 'HEAD'], { cwd: source })
}

export function apply(file, source) {
  // Git checks the index and worktree together and leaves both intact on an apply conflict.
  return gitResult(['apply', '--index', '--whitespace=nowarn', '--', file], { cwd: source })
}

export function snapshot(source) {
  const helper = join(root, 'scripts', 'builder-snapshot.mjs')
  return run(process.execPath, ['--import', 'tsx/esm', helper], { cwd: source,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^DSH_/iu.test(key))) })
}

export function compareTags(a, b) {
  const split = tag => tag.slice(5).split('-')
  const [aCore, aPre] = split(a)
  const [bCore, bPre] = split(b)
  for (let i = 0; i < 3; i++) {
    const delta = Number(aCore.split('.')[i]) - Number(bCore.split('.')[i])
    if (delta) return delta
  }
  if (aPre === bPre) return 0
  if (!aPre || !bPre) return aPre ? -1 : 1
  const aItems = aPre.split('.')
  const bItems = bPre.split('.')
  for (let i = 0; i < Math.max(aItems.length, bItems.length); i++) {
    const aItem = aItems[i]
    const bItem = bItems[i]
    if (aItem === bItem) continue
    if (!aItem || !bItem) return aItem ? 1 : -1
    const aNumber = /^\d+$/u.test(aItem)
    const bNumber = /^\d+$/u.test(bItem)
    if (aNumber && bNumber) return Number(aItem) - Number(bItem)
    if (aNumber !== bNumber) return aNumber ? -1 : 1
    return aItem < bItem ? -1 : 1
  }
  return 0
}

export function latestTag() {
  return git(['ls-remote', '--tags', '--refs', upstream], { timeout: 60000 })
    .split('\n').map(line => line.trim().split('refs/tags/')[1])
    .filter(tag => tag && tagPattern.test(tag)).sort(compareTags).at(-1)
}

export function follow({ from = pinned.tag, to, work, applyOnly = false }) {
  const target = validTag(to)
  const { manifest, patches } = loadStack(from)
  mkdirSync(work, { recursive: true })
  const parent = managedDir(managedDir(managedDir(work, '.dsh-kit'), 'follow'), target)
  const folder = mkdtempSync(join(parent, 'run-'))
  const source = join(folder, 'source')
  const reportPath = join(folder, 'report.json')
  const report = { from, to: target, patches: [], defaultEquivalence: { status: 'pending' } }
  try {
    logged(join(folder, 'clone.log'), log => clone(target, source, log))
    report.commit = head(source)
    for (const file of patches) {
      const result = apply(file, source)
      report.patches.push({ file: basename(file), status: result.ok ? 'applied' : 'conflict',
        ...(result.ok ? {} : { diagnostic: result.detail }) })
      console.log((result.ok ? 'Applied  ' : 'Conflict ') + basename(file))
    }
    if (report.patches.some(item => item.status === 'conflict')) {
      report.defaultEquivalence = { status: 'skipped', reason: 'Resolve patch conflicts before comparing defaults.' }
      return false
    }
    if (applyOnly) {
      report.defaultEquivalence = { status: 'skipped', reason: '--apply-only selected.' }
    } else {
      try {
        unsignedSettings(source)
        const tree = git(['write-tree'], { cwd: source })
        const dependencyInputs = git(['diff', '--cached', '--name-only'], { cwd: source })
          .split('\n').some(file => /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/u.test(file))
        const deps = name => logged(join(folder, name + '.log'), log =>
          run('pnpm', ['install', '--frozen-lockfile'], { cwd: source, log }))
        git(['read-tree', '--reset', '-u', 'HEAD'], { cwd: source })
        let clean
        try {
          deps('upstream-dependencies')
          clean = snapshot(source)
          writeFileSync(join(folder, 'upstream-builder.json'), clean + '\n')
        } finally { git(['read-tree', '--reset', '-u', tree], { cwd: source }) }
        if (dependencyInputs) deps('patched-dependencies')
        const patched = snapshot(source)
        writeFileSync(join(folder, 'patched-builder.json'), patched + '\n')
        report.defaultEquivalence = { status: clean === patched ? 'identical' : 'different' }
      } catch (error) { report.defaultEquivalence = { status: 'unavailable', reason: error.message } }
    }
    const candidate = join(folder, 'candidate')
    mkdirSync(candidate)
    for (const file of patches) copyFileSync(file, join(candidate, basename(file)))
    json(join(candidate, 'manifest.json'), { ...manifest, upstream_tag: target, upstream_commit: report.commit })
    return applyOnly || report.defaultEquivalence.status === 'identical'
  } catch (error) {
    report.error = error.message
    return false
  } finally {
    json(reportPath, report)
    console.log('Follow report: ' + reportPath + ' (' + report.defaultEquivalence.status + ')')
  }
}
