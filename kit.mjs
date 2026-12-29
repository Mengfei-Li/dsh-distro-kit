#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readdirSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { build } from './lib/build.mjs'
import { readConfig } from './lib/config.mjs'
import { compareTags, follow, latestTag, pinned } from './lib/patches.mjs'
import { entry, execute, gitResult, upstream, windows } from './lib/process.mjs'

const root = fileURLToPath(new URL('./', import.meta.url))
const usage = [
  'node kit.mjs init [--work DIR]',
  'node kit.mjs check [--work DIR]',
  'node kit.mjs doctor [--work DIR]',
  'node kit.mjs apply [--upstream TAG] [--work DIR]',
  'node kit.mjs build [--upstream TAG] [--config FILE] [--work DIR] [--through patches|preflight|package]',
  'node kit.mjs follow --to TAG [--from TAG] [--work DIR] [--apply-only]',
  'node kit.mjs verify [--config FILE] [--work DIR] [--installer EXE] [--seven-zip PATH]',
  'node kit.mjs validate --config FILE',
  'node kit.mjs latest',
].join('\n')

const commands = {
  init: ['work'], check: ['work'], doctor: ['work'], apply: ['upstream', 'work'],
  build: ['upstream', 'config', 'work', 'through'],
  follow: ['from', 'to', 'work', 'apply-only'], verify: ['config', 'work', 'installer', 'seven-zip'],
  validate: ['config'], latest: [],
}

function init(work) {
  const config = join(work, 'distro.json')
  const assets = join(work, 'assets')
  if (entry(config, 'file') || entry(assets, 'directory')) {
    throw new Error('distro.json or assets already exists. Choose an empty --work directory.')
  }
  mkdirSync(work, { recursive: true })
  mkdirSync(assets)
  const exampleAssets = join(root, 'examples', 'acme', 'assets')
  for (const name of readdirSync(exampleAssets)) {
    cpSync(join(exampleAssets, name), join(assets, name), { recursive: true, force: false, errorOnExist: true })
  }
  const starter = {
    $comment: 'Replace the example names and images before publishing. See docs/config.md. Keep updateFeed off until your HTTPS feed is ready.',
    appId: 'org.example.acme.desktop', dataName: 'acme-desktop', cliName: 'acme',
    productName: 'Acme Desktop', displayName: 'Acme Desktop', companyName: 'Acme Example',
    protocolScheme: 'acme-desktop', artifactPrefix: 'acme-desktop', assetDir: 'assets',
    brand: { logo: 'assets/resources/icon-windows.png', name: 'Acme Desktop' },
    welcomeGate: 'none', disableOfficialReporting: true,
    updateFeed: 'off', mandatoryUpdatePolicy: 'off',
  }
  writeFileSync(config, JSON.stringify(starter, null, 2) + '\n', { flag: 'wx' })
  console.log('Created ' + config + ' and assets/. Edit the settings, then run build.')
}

async function doctor(work) {
  let ok = true
  const check = (ready, name, message) => {
    console.log((ready ? '[OK] ' : '[FIX] ') + name + ' — ' + message)
    ok &&= ready
  }
  const [major, minor, patch] = process.versions.node.split('.').map(Number)
  check((major === 24 && (minor > 22 || (minor === 22 && patch >= 3)))
      || (major >= 26 && (major > 26 || minor > 13 || (minor === 13 && patch >= 1))),
    'Node.js', process.version + '; use Node 24.22.3+ on the 24.x line or 26.13.1+ from https://nodejs.org/')
  const deps = [
    ['git', '--version', 'Git', 'Install from https://git-scm.com/downloads and reopen the terminal.'],
    ['pnpm', '--version', 'pnpm', 'Install with npm install -g pnpm@11.28.5 and reopen the terminal.'],
    ['tar', '--version', 'tar', 'Install tar, or use the Windows system tar in System32.'],
  ]
  if (windows) deps.push(['pwsh', '--version', 'PowerShell 7', 'Run winget install --id Microsoft.PowerShell and reopen the terminal.'])
  for (const [tool, arg, label, tip] of deps) {
    const result = execute(tool, [arg], { timeout: 20000 })
    const version = result.output.trim().split('\n')[0]
    const valid = tool === 'pnpm' ? result.ok && version.trim() === '11.28.5' : result.ok
    check(valid, label, valid ? version : tip)
  }
  let disk = work
  while (!existsSync(disk) && dirname(disk) !== disk) disk = dirname(disk)
  const { bavail, bsize } = statfsSync(disk)
  const gib = bavail * bsize / (1024 ** 3)
  check(gib >= 15, 'Free disk', gib.toFixed(1) + ' GiB available in ' + work + '; allow at least 15 GiB for a build.')
  const ref = 'refs/tags/' + pinned.tag
  const git = gitResult(['ls-remote', '--exit-code', upstream, ref, ref + '^{}'], { timeout: 20000 })
  const refs = new Map(git.output.trim().split(/\r?\n/u).map(line => line.split('\t').reverse()))
  const matches = git.ok && (refs.get(ref + '^{}') ?? refs.get(ref)) === pinned.commit
  check(matches, 'GitHub', matches ? 'Upstream tag matches the pinned commit.'
    : 'Check GitHub access, proxy settings, or whether the upstream tag moved.')
  try {
    const response = await fetch('https://registry.npmjs.org/pnpm', { method: 'HEAD', signal: AbortSignal.timeout(12000) })
    check(response.ok, 'npm registry', response.ok ? 'Reachable.' : 'HTTP ' + response.status + '; check registry access.')
  } catch { check(false, 'npm registry', 'Check network or proxy access to registry.npmjs.org.') }
  if (windows) {
    const sdk = execute('dotnet', ['--list-sdks'], { timeout: 15000 })
    const selectedSdk = sdk.output.split(/\r?\n/u).find(line => /^10\.\d+\.\d+\s/u.test(line))
    check(Boolean(sdk.ok && selectedSdk), '.NET SDK', selectedSdk?.split(' ')[0]
      ?? 'Install the x64 .NET 10 SDK from https://dotnet.microsoft.com/download/dotnet/10.0 and reopen the terminal.')
    const toolsRoot = process.env['ProgramFiles(x86)']
    const vswhere = toolsRoot && join(toolsRoot, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
    const found = vswhere && execute(vswhere, ['-latest', '-products', '*', '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { timeout: 15000 })
    check(Boolean(found?.ok && found.output.trim()), 'Visual Studio C++', found?.output.trim()
      || 'Install Visual Studio Build Tools and select Desktop development with C++.')
    const longPaths = execute('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'LongPathsEnabled'])
    const enabled = /0x1\s*$/mu.test(longPaths.output)
    console.log((enabled ? '[OK] ' : '[NOTE] ') + 'Windows long paths — '
      + (enabled ? 'Enabled.' : 'Disabled. Enable Win32 long paths or use a short --work path.'))
  }
  if (!ok) process.exitCode = 1
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (!command || command === '--help' || command === 'help' || args.includes('--help')) {
    console.log(usage)
    return
  }
  if (!Object.hasOwn(commands, command)) throw new Error('Unknown command. Run node kit.mjs --help.')
  const options = Object.fromEntries(commands[command].map(key =>
    [key, { type: key === 'apply-only' ? 'boolean' : 'string' }]))
  const { values } = parseArgs({ args, options, strict: true })
  const work = resolve(values.work ?? '.')
  const config = resolve(values.config ?? join(work, 'distro.json'))
  switch (command) {
    case 'init': return init(work)
    case 'check':
    case 'doctor': return doctor(work)
    case 'apply': return build({ upstream: values.upstream, work, through: 'patches' })
    case 'build': return build({ ...values, work, config })
    case 'follow':
      if (!await follow({ from: values.from, to: values.to, work, applyOnly: values['apply-only'] })) process.exitCode = 1
      return
    case 'verify': {
      const { verify } = await import('./lib/verify.mjs')
      return verify({ work, config, installer: values.installer, sevenZip: values['seven-zip'] })
    }
    case 'validate':
      readConfig(config)
      console.log('Config valid: ' + config)
      return
    case 'latest': {
      const tag = latestTag()
      if (tag && compareTags(tag, pinned.tag) > 0) console.log(tag)
    }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
