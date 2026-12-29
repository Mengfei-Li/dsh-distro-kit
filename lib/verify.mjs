import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { readConfig } from './config.mjs'
import { entry, execute, run, sha256, windows } from './process.mjs'

export const reportingEntries = [
  'session-log-deepseek', 'session-telemetry-otel', 'plugin-package-inventory-deepseek', 'command-feedback',
  'desktop-product-telemetry', 'product-analytics', 'message-feedback', 'ui-message-feedback', 'ui-settings-session-log',
]

export function readAsar(file, names) {
  const fd = openSync(file, 'r')
  const total = statSync(file).size
  function read(offset, bytes, limit) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(bytes) || offset < 0 || bytes < 0
      || bytes > limit || offset + bytes > total) throw new Error('Invalid ASAR index or file size')
    const data = Buffer.alloc(bytes)
    if (readSync(fd, data, 0, bytes, offset) !== bytes) throw new Error('Incomplete ASAR file')
    return data
  }
  try {
    const preamble = read(0, 16, 16)
    const content = 8 + preamble.readUInt32LE(4)
    const headerSize = preamble.readUInt32LE(12)
    if (preamble.readUInt32LE(0) !== 4 || content < 16 + headerSize) throw new Error('Invalid ASAR header')
    const index = JSON.parse(read(16, headerSize, 128 * 1024 ** 2).toString('utf8'))
    const result = new Map()
    for (const name of names) {
      const entry = name.split('/').reduce((node, part) => node?.files?.[part], index)
      if (entry && !entry.unpacked && typeof entry.offset === 'string') {
        result.set(name, read(content + Number(entry.offset), entry.size, 1024 ** 2).toString('utf8'))
      }
    }
    return result
  } finally { closeSync(fd) }
}

function sevenZip(executable) {
  const programs = process.env.ProgramFiles
  for (const tool of executable ? [resolve(executable)]
    : [programs && join(programs, '7-Zip', '7z.exe'), '7z', '7zz'].filter(Boolean)) {
    if (execute(tool, ['i']).ok) return tool
  }
  throw new Error('Install 7-Zip from https://www.7-zip.org/ or pass --seven-zip with the path to 7z.exe.')
}

function expect(pass, message) {
  if (!pass) throw new Error('Verification failed — ' + message)
  console.log('[OK] ' + message)
}

function peVersion(file) {
  return JSON.parse(run('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-Item -LiteralPath $env:KIT_PE).VersionInfo | '
    + 'Select-Object ProductName,ProductVersion,FileVersion,CompanyName,LegalCopyright | ConvertTo-Json -Compress'],
  { env: { ...process.env, KIT_PE: file } }))
}

function unpack(tool, installer, scratch) {
  const outer = join(scratch, 'outer')
  const inner = join(scratch, 'app')
  run(tool, ['x', '-y', '-o' + outer, '-ir!app-64.7z', '-ir!app-64.zip', '-ir!app.7z', '--', installer])
  const archives = readdirSync(outer, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile() && /^(?:app-64|app)\.(?:7z|zip)$/u.test(file.name))
  if (archives.length !== 1) throw new Error('Could not find the Windows x64 payload in the NSIS installer.')
  const { parentPath, name } = archives[0]
  run(tool, ['x', '-y', '-o' + inner,
    '-i!*.exe', '-ir!app.asar', '-ir!app-update.yml', '-ir!desktop-import.mjs',
    '-ir!distro-reporting.patch.yml', '-ir!icon.png', '-ir!tray.ico', '--', join(parentPath, name)])
  return inner
}

function updater(config, metadata, resources) {
  const file = join(resources, 'app-update.yml')
  const value = config.updateFeed
  const explicit = Object.keys(config).length > 0
  if (value === 'off' || (value == null && explicit)) {
    expect(!existsSync(file), 'Automatic update feed is absent')
    if (Object.hasOwn(metadata, 'dshDesktopUpdateFeedDisabled')) {
      expect(metadata.dshDesktopUpdateFeedDisabled === true, 'Desktop update feed is disabled')
    }
  } else if (value && typeof value === 'object') {
    const yaml = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const expected = new URL(value.baseUrl)
    expected.pathname = expected.pathname.replace(/\/?$/u, '/') + 'win-x64/'
    const urlLine = /^url:\s*['"]?([^'" \r\n]+)['"]?\s*$/mu.exec(yaml)
    expect(urlLine?.[1]?.replace(/\/?$/u, '/') === expected.href
      && metadata.dshDesktopUpdateChannel === value.channel, 'Automatic update URL and channel match')
  } else {
    console.log('Automatic update feed uses the upstream unsigned preset.')
  }
  const policy = config.mandatoryUpdatePolicy
  if (policy === 'off' || (policy == null && explicit)) {
    expect(!metadata.dshMandatoryUpdatePolicy, 'Mandatory update policy is absent')
  } else if (policy && typeof policy === 'object') {
    const packaged = metadata.dshMandatoryUpdatePolicy
    const allowed = policy.allowedPageOrigins ?? [policy.origin]
    expect(packaged?.origin === new URL(policy.origin).origin
      && JSON.stringify([...new Set(allowed.map(url => new URL(url).origin))].sort())
        === JSON.stringify([...(packaged?.allowedPageOrigins ?? [])].sort()), 'Mandatory update origin and allowed pages match')
  }
}

function checkReporting(config, archive, resources) {
  const names = ['dsh/distro-reporting.patch.yml', 'distro-reporting.patch.yml']
  const want = new Set(config.disabledEntries ?? [])
  if (config.disableOfficialReporting) reportingEntries.forEach(id => want.add(id))
  if (config.brand) want.add('ui-brand-official')
  if (!want.size) return
  const files = readAsar(archive, names)
  const unpacked = names.flatMap(name => [join(resources, 'app.asar.unpacked', name), join(resources, name)])
    .filter(existsSync).map(file => readFileSync(file, 'utf8'))
  const contents = [...files.values(), ...unpacked].join('\n')
  const actual = new Set([...contents.matchAll(/^\s*-\s+id:\s*([a-zA-Z0-9._-]+)\s*\r?\n\s+disabled:\s*true\s*$/gmu)]
    .map(match => match[1]))
  const missing = [...want].filter(id => !actual.has(id))
  expect(!missing.length, missing.length ? 'Reporting/profile entries missing: ' + missing.join(', ')
    : 'Packaged final Profile disables ' + want.size + ' configured entries')
}

export async function verify({ work, config: filename, installer, sevenZip: executable }) {
  if (!windows) throw new Error('Installer verification currently runs on Windows.')
  const { config } = readConfig(filename)
  if (installer) installer = resolve(installer)
  else {
    const dist = join(work, 'dist')
    const latest = join(dist, 'latest.json')
    if (!entry(dist, 'directory') || !entry(latest, 'file')) {
      throw new Error('No build index found. Build an installer first or pass --installer.')
    }
    const { build } = JSON.parse(readFileSync(latest, 'utf8'))
    if (typeof build !== 'string' || !/^distro-[a-zA-Z0-9]+$/u.test(build)) throw new Error('Invalid dist/latest.json build directory.')
    if (!entry(join(dist, build), 'directory') || !entry(join(dist, build, 'build.json'), 'file')) {
      throw new Error('Build files are missing. Build an installer first or pass --installer.')
    }
    const { installer: name, sha256: expected } = JSON.parse(readFileSync(join(dist, build, 'build.json'), 'utf8'))
    if (typeof name !== 'string' || !/^[a-z0-9._-]+-win-x64-unsigned\.exe$/iu.test(name)
      || typeof expected !== 'string' || !/^[a-f0-9]{64}$/u.test(expected)) {
      throw new Error('Invalid installer filename or SHA-256 in build.json.')
    }
    installer = join(dist, build, name)
    if (!entry(installer, 'file')) throw new Error('Installer listed in build.json is missing.')
    expect(await sha256(installer) === expected, 'Installer SHA-256 matches build.json')
  }
  if (!entry(installer, 'file')) throw new Error('Installer file is missing: ' + installer)
  if (config.artifactPrefix) expect(basename(installer).startsWith(config.artifactPrefix + '-'), 'Installer filename prefix matches')
  if (config.productVersion) {
    expect(basename(installer).includes(`-${config.productVersion}-`), 'Installer filename version matches')
    const version = peVersion(installer)
    for (const field of ['ProductVersion', 'FileVersion']) {
      expect(version[field]?.replace(/\.0$/u, '') === config.productVersion || version[field] === config.productVersion,
        'Installer ' + field + ' matches (' + version[field] + ')')
    }
  }
  const tool = sevenZip(executable)
  mkdirSync(work, { recursive: true })
  const scratch = mkdtempSync(join(work, '.verify-'))
  try {
    const payload = unpack(tool, installer, scratch)
    const resources = join(payload, 'resources')
    const archive = join(resources, 'app.asar')
    const pkg = readAsar(archive, ['package.json']).get('package.json')
    if (!pkg) throw new Error('packaged app.asar does not contain package.json')
    const metadata = JSON.parse(pkg)
    const checks = [
      ['appId', config.appId, metadata.dshDesktopAppId],
      ['dataName', config.dataName, metadata.dshDesktopDataName],
      ['displayName', config.displayName, metadata.dshDesktopDisplayName],
      ['productVersion', config.productVersion, metadata.version],
    ]
    if (config.productVersion) expect(typeof metadata.dshDesktopBaseVersion === 'string', 'Bundled DSH version is recorded separately')
    if (config.importFrom) {
      expect(metadata.dshDesktopFirstStartImport?.source === config.importFrom.source, 'First-start import source matches')
      expect(await sha256(join(resources, 'desktop-import.mjs')) === await sha256(config.importFrom.module), 'Packaged first-start import module matches')
    }
    for (const [key, packaged] of [['protocolScheme', 'dshDesktopProtocolScheme'], ['cliName', 'dshDesktopCliName']]) {
      if (Object.hasOwn(metadata, packaged)) checks.push([key, config[key], metadata[packaged]])
    }
    if (config.productName || config.productVersion || config.companyName || config.copyrightLine) {
      const exes = readdirSync(payload).filter(name => /\.exe$/iu.test(name) && !/^uninstall/iu.test(name))
      const app = config.productName ? exes.find(name => name === config.productName + '.exe') : exes[0]
      if (!app || (!config.productName && exes.length !== 1)) throw new Error('Could not identify the application executable.')
      const version = peVersion(join(payload, app))
      checks.push(['productName', config.productName, version.ProductName],
        ['companyName', config.companyName, version.CompanyName],
        ['copyrightLine', config.copyrightLine, version.LegalCopyright])
      if (config.productVersion) {
        for (const field of ['ProductVersion', 'FileVersion']) {
          expect(version[field]?.replace(/\.0$/u, '') === config.productVersion || version[field] === config.productVersion,
            'Application ' + field + ' matches (' + version[field] + ')')
        }
      }
    }
    for (const [key, expected, actual] of checks) {
      if (expected != null) expect(actual === expected, key + ' matches (' + (actual ?? 'missing') + ')')
    }
    if (config.assetDir) {
      expect(await sha256(join(resources, 'icon.png')) === await sha256(join(config.assetDir, 'resources', 'icon-windows.png')),
        'Packaged Windows icon matches')
    }
    checkReporting(config, archive, resources)
    updater(config, metadata, resources)
  } finally {
    // mkdtemp created this exact directory for the current verification.
    rmSync(scratch, { recursive: true, force: true })
  }
}
