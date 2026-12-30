import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readConfig } from './config.mjs'
import { apply, clone, head, loadStack, pinned } from './patches.mjs'
import { prepareBrand } from './prepare-brand.mjs'
import { entry, fingerprint, git, json, logged, managedDir, run, sha256, unsignedSettings, windows } from './process.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const packageArgs = ['run', 'package:desktop:win:x64:unsigned']
const digest = value => typeof value === 'string' && /^[0-9a-f]{40}$/u.test(value)
const installerName = name => typeof name === 'string' && /^[a-z0-9._-]+-win-x64-unsigned\.exe$/iu.test(name)
const configName = /^config-[a-z0-9]+$/iu
const distroName = /^distro-[a-z0-9]+$/iu
const kitNotices = ['NOTICE', 'LICENSE', 'LICENSES/Apache-2.0.txt']

function outputPath(base, filename, filePattern, parentPattern) {
  if (filename === undefined) return false
  const parent = typeof filename === 'string' && dirname(filename)
  const valid = parent && filePattern(basename(filename))
    && (parentPattern ? dirname(parent) === base && parentPattern.test(basename(parent)) : parent === base)
  if (!valid) throw new Error('Build state contains an invalid output path. Choose a fresh --work directory.')
  return entry(parent, 'directory') && entry(filename, 'file')
}

function readState(file, patchCount) {
  const state = entry(file, 'file') ? JSON.parse(readFileSync(file, 'utf8')) : {}
  if (!state || typeof state !== 'object' || Array.isArray(state)
    || (state.patchDigest !== undefined && (!digest(state.commit) || !digest(state.tree)
      || !Number.isInteger(state.applied) || state.applied < 0 || state.applied > patchCount))) {
    throw new Error('Build state is invalid. Choose a fresh --work directory.')
  }
  return state
}

export function packagingEnv(configPath) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:DSH_DISTRO_CONFIG|DSH_PACKAGING_(?:PRESET|CONFIG_DIR)|DSH_DESKTOP_DISTRO_.*)$/iu.test(key)))
  if (windows) {
    // Upstream reads these keys from a plain object, whose lookup is case-sensitive.
    for (const canonical of ['ProgramFiles(x86)', 'ProgramFiles', 'SystemRoot']) {
      const inherited = Object.keys(env).find(key => key.toLowerCase() === canonical.toLowerCase())
      if (inherited && inherited !== canonical) {
        env[canonical] = env[inherited]
        delete env[inherited]
      }
    }
  }
  return { ...env, DSH_DISTRO_CONFIG: configPath, DSH_DISTRO_KIT_ROOT: root,
    COREPACK_DEFAULT_TO_LATEST: '0', COREPACK_ENABLE_AUTO_PIN: '0' }
}

export function install(cwd, log) {
  run('pnpm', ['install', '--frozen-lockfile'], { cwd, log, env: packagingEnv('') })
}

function installers(folder) {
  return new Map(entry(folder, 'directory') ? readdirSync(folder, { withFileTypes: true })
    .filter(file => file.isFile() && installerName(file.name)).map(file => {
      const path = join(folder, file.name)
      const { mtimeMs, ctimeMs, size } = statSync(path)
      return [path, { mtimeMs, ctimeMs, size }]
    }) : [])
}

export async function collectInstaller(output, state, tag, source) {
  const publish = mkdtempSync(join(output, 'distro-'))
  const filename = basename(state.packaged)
  copyFileSync(state.packaged, join(publish, filename))
  const sha = await sha256(join(publish, filename))
  writeFileSync(join(publish, 'SHA256SUMS.txt'), sha + '  ' + filename + '\n')
  copyFileSync(join(root, 'LICENSE'), join(publish, 'LICENSE'))
  copyFileSync(join(root, 'NOTICE'), join(publish, 'NOTICE'))
  const licenses = join(publish, 'LICENSES')
  mkdirSync(licenses)
  copyFileSync(join(root, 'LICENSES', 'Apache-2.0.txt'), join(licenses, 'Apache-2.0.txt'))
  copyFileSync(join(source, 'LICENSE'), join(licenses, 'DeepSeek-Harness-MIT.txt'))
  copyFileSync(join(source, 'THIRD_PARTY_NOTICES.md'), join(licenses, 'THIRD_PARTY_NOTICES.md'))
  json(join(publish, 'build.json'), { tag, commit: state.commit, installer: filename, sha256: sha })
  return join(publish, filename)
}

export async function build({ upstream = pinned.tag, config = 'distro.json', work, through = 'package' }) {
  if (!['patches', 'preflight', 'package'].includes(through)) throw new Error('Use --through patches, preflight, or package.')
  if (through !== 'patches' && !(windows && process.arch === 'x64')) {
    throw new Error('This kit packages and runs desktop preflight on Windows x64. Use --through patches on this host.')
  }
  const stack = loadStack(upstream)
  const input = through === 'patches' ? undefined : readConfig(resolve(config))
  if (input?.config.updateFeed && typeof input.config.updateFeed === 'object') {
    throw new Error('config.updateFeed — a custom automatic-update feed needs the upstream signed packaging workflow. Use off for an unsigned installer.')
  }
  mkdirSync(work, { recursive: true })
  const folder = managedDir(managedDir(work, '.dsh-kit'), upstream)
  const source = join(folder, 'source')
  const stateFile = join(folder, 'state.json')
  const lock = join(folder, 'build.lock')
  try { writeFileSync(lock, String(process.pid), { flag: 'wx' }) }
  catch (error) {
    if (error.code !== 'EEXIST') throw error
    throw new Error('Build already open or interrupted. If the recorded PID is gone, remove ' + lock + ' and retry.')
  }

  try {
    const state = readState(stateFile, stack.patches.length)
    const save = () => json(stateFile, state)
    const step = (name, action) => {
      const start = Date.now()
      console.log(name + '…')
      const logFile = join(mkdtempSync(join(managedDir(folder, 'logs'), name + '-')), 'run.log')
      try { logged(logFile, action) }
      catch (error) { throw new Error(name + ' failed. Open ' + logFile + ', fix the error, and run the same command again.\n' + error.message) }
      state.seconds = { ...state.seconds, [name]: Math.round((Date.now() - start) / 1000) }
      save()
      console.log(name + ' done (' + state.seconds[name] + ' s)')
    }

    if (!entry(source, 'directory')) {
      if (state.commit) throw new Error('Build source is missing. Use a fresh --work directory.')
      state.downloading = true
      save()
      step('download', log => clone(upstream, source, log))
    }
    if ((!state.downloading && !state.commit && !state.seconds?.download)
      || !entry(join(source, '.git'), 'directory')) {
      throw new Error('Source is outside the recorded kit build. Choose a fresh --work directory.')
    }
    const gitDir = join(source, '.git')
    for (const name of ['config', 'index', 'HEAD', 'commondir']) {
      if (name === 'commondir' && entry(join(gitDir, name), 'file')) throw new Error('Use a standalone kit checkout.')
      entry(join(gitDir, name), 'file')
    }
    const commit = head(source)
    if (commit !== stack.manifest.upstream_commit) throw new Error('Upstream commit mismatch. Use a fresh --work directory and confirm the patch manifest.')
    const patchDigest = await fingerprint([stack.manifestPath, ...stack.patches])
    if (state.patchDigest && state.patchDigest !== patchDigest) {
      throw new Error('Patches changed. Choose a fresh --work directory to apply the new stack.')
    }

    const currentTree = () => git(['write-tree'], { cwd: source })
    if (!state.patchDigest) {
      if (git(['status', '--porcelain'], { cwd: source })) {
        throw new Error('The shallow checkout already has edits. Choose a fresh --work directory.')
      }
      Object.assign(state, { commit, patchDigest, applied: 0, tree: currentTree() })
      delete state.downloading
      save()
    }
    if (state.pending) {
      const file = stack.patches[state.applied]
      if (!file || basename(file) !== state.pending) throw new Error('Interrupted patch state is invalid. Choose a fresh --work directory.')
      if (currentTree() !== state.tree) {
        try { git(['apply', '--reverse', '--check', '--index', '--', file], { cwd: source }) }
        catch { throw new Error('Interrupted patch state could not be recovered. Choose a fresh --work directory.') }
        state.applied++
        state.tree = currentTree()
      }
      delete state.pending
      save()
    }
    if (currentTree() !== state.tree || git(['diff', '--name-only'], { cwd: source })) {
      throw new Error('Tracked files in the build checkout changed. Choose a fresh --work directory.')
    }
    if (state.applied < stack.patches.length) {
      step('patches', log => {
        for (const file of stack.patches.slice(state.applied)) {
          state.pending = basename(file)
          save()
          const result = apply(file, source)
          writeFileSync(log, basename(file) + '\n' + result.detail + '\n')
          if (!result.ok) throw new Error('Could not apply ' + basename(file))
          state.applied++
          state.tree = currentTree()
          delete state.pending
          save()
        }
      })
    }
    console.log('Patches ready (' + state.applied + '/' + stack.patches.length + ')')
    if (through === 'patches') return source
    const desktop = managedDir(managedDir(source, 'apps'), 'desktop')
    const platform = managedDir(managedDir(managedDir(desktop, '.desktop-build'), 'targets'), 'win-x64')
    const packageOutput = join(platform, 'unsigned-artifacts')
    entry(packageOutput, 'directory')
    entry(join(source, 'node_modules'), 'directory')
    unsignedSettings(source)

    if (!state.installed || !existsSync(join(source, 'node_modules', '.modules.yaml'))) {
      step('dependencies', log => install(source, log))
      state.installed = true
      save()
    }

    const { config: data, inputs } = input
    const bundleFiles = (data.preinstalledBundles ?? []).flatMap(({ tarballs }) =>
      readdirSync(tarballs).filter(name => /\.(?:tgz|tar\.gz)$/iu.test(name)).sort().map(name => {
        const path = join(tarballs, name)
        if (!entry(path, 'file')) throw new Error('Bundle archive is missing: ' + path)
        return path
      }))
    const key = await fingerprint([...inputs, ...bundleFiles, join(root, 'lib', 'prepare-brand.mjs'),
      ...kitNotices.map(name => join(root, name)),
      ...['client.js', 'index.js', 'cordis.patch.yml', 'package.json'].map(name => join(root, 'packages', 'brand-bundle', name))],
    JSON.stringify(data))
    if (state.configKey !== key || !outputPath(folder, state.prepared, name => name === 'distro.json', configName)) {
      state.prepared = prepareBrand(data, folder, { clientBrand: stack.manifest.patches.some(patch => patch.id === 'client-branding') })
      state.configKey = key
      delete state.checked
      delete state.packaged
      delete state.collected
      save()
    }
    const env = packagingEnv(state.prepared)
    if (!state.checked) {
      step('preflight', log => run('pnpm', [...packageArgs, '--check'], { cwd: source, log, env }))
      state.checked = true
      save()
    }
    if (through === 'preflight') {
      console.log('Desktop preflight passed.')
      return source
    }

    if (!outputPath(packageOutput, state.packaged, installerName)) {
      const before = installers(packageOutput)
      step('package', log => run('pnpm', packageArgs, { cwd: source, log, env }))
      const created = [...installers(packageOutput)].filter(([path, value]) =>
        JSON.stringify(before.get(path)) !== JSON.stringify(value))
      if (created.length !== 1) {
        throw new Error('Expected one new Windows installer, found ' + created.length
          + '. See the package log and the upstream unsigned-artifacts directory.')
      }
      state.packaged = created[0][0]
      save()
    }
    const output = managedDir(work, 'dist')
    const latest = join(output, 'latest.json')
    if (entry(latest, 'file') && !distroName.test(JSON.parse(readFileSync(latest, 'utf8'))?.build ?? '')) {
      throw new Error('Invalid dist/latest.json. Choose a fresh --work directory.')
    }
    const collected = outputPath(output, state.collected, installerName, distroName)
    const publish = collected ? dirname(state.collected) : ''
    const notices = ['NOTICE', 'LICENSE', 'LICENSES/Apache-2.0.txt',
      'LICENSES/DeepSeek-Harness-MIT.txt', 'LICENSES/DSH-THIRD-PARTY-NOTICES.md']
    if (!collected || !entry(join(publish, 'LICENSES'), 'directory')
      || notices.some(name => !entry(join(publish, name), 'file'))) {
      state.collected = await collectInstaller(output, state, upstream, source)
      save()
    }
    // Write the index last so an interrupted copy never becomes the current artifact.
    json(latest, { build: basename(dirname(state.collected)) })
    console.log('Installer: ' + state.collected)
    return state.collected
  } finally { unlinkSync(lock) }
}
