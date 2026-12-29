import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { readConfig } from '../lib/config.mjs'
import { build, collectInstaller } from '../lib/build.mjs'
import { compareTags, loadStack, pinned, validTag } from '../lib/patches.mjs'
import { prepareBrand } from '../lib/prepare-brand.mjs'
import { entry, execute, json, windows } from '../lib/process.mjs'
import { readAsar, verify } from '../lib/verify.mjs'

function temporary(t) {
  const work = mkdtempSync(join(process.env.DISTRO_KIT_TEST_TMP ?? tmpdir(), 'distro-kit-test-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  return work
}

test('config points to example art and is valid strict JSON', () => {
  const file = fileURLToPath(new URL('../examples/acme/distro.json', import.meta.url))
  const { config, inputs } = readConfig(file)
  assert.equal(config.appId, 'org.example.acme.desktop')
  assert.equal(config.disableOfficialReporting, true)
  assert.equal(inputs.length, 11)
  assert.ok(config.assetDir.endsWith('assets'))
  assert.equal(config.productVersion, '2.0.0')
  assert.equal(config.shortcutName, 'Acme Workspace')
  assert.ok(inputs.includes(config.importFrom.module))
  assert.equal('$comment' in config, false)
})

test('init creates a usable starter once and preserves existing files', t => {
  const work = temporary(t)
  const config = join(work, 'distro.json')
  const cli = fileURLToPath(new URL('../kit.mjs', import.meta.url))
  const init = () => execute(process.execPath, [cli, 'init', '--work', work])
  assert.equal(init().ok, true)
  assert.equal(readConfig(config).config.disableOfficialReporting, true)
  const before = readFileSync(config, 'utf8')
  const next = init()
  assert.equal(next.ok, false)
  assert.match(next.detail, /already exists/u)
  assert.equal(readFileSync(config, 'utf8'), before)
})

test('config failures identify the invalid field', t => {
  const file = join(temporary(t), 'distro.json')
  const invalid = [
    ['{"unknown":true}', /config\.unknown/u],
    ['{"updateFeed":{"baseUrl":"http://example.org","channel":"stable"}}', /config\.updateFeed\.baseUrl/u],
    ['{"welcomeGate":"none","welcomeGate":"official"}', /welcomeGate.*duplicate/u],
    ['{"dataName":"con"}', /config\.dataName/u],
    ['{"productName":"DeepSeek Harness"}', /config\.productName/u],
    ['{"displayName":"Acme $INSTDIR"}', /config\.displayName/u],
    ['{"protocolScheme":"https"}', /config\.protocolScheme/u],
    ['{"shortcutName":"DeepSeek Harness"}', /config\.shortcutName/u],
    ['{"productVersion":"2.00.0"}', /config\.productVersion/u],
    ['{"productVersion":"65536.0.0"}', /config\.productVersion/u],
    ['{"importFrom":{"source":"relative","module":"import.mjs"}}', /config\.importFrom\.source/u],
    ['{"importFrom":{"source":"${HOME}/legacy","module":"missing.mjs"}}', /config\.importFrom\.module/u],
    ['{"brand":{"logo":"missing.png"}}', /config\.brand\.logo/u],
    ['{"brand":{"logo":"../outside.png"}}', /config\.brand\.logo/u],
    ['{"assetDir":"assets:stream"}', /config\.assetDir/u],
    ['{"importFrom":{"source":"${HOME}/legacy","module":"../outside.mjs"}}', /config\.importFrom\.module/u],
    ['{"importFrom":{"source":"${HOME}/legacy","module":"import.mjs","options":{"nested":[{"__proto__":{}}]}}}', /reserved object key/u],
    ['{"preinstalledBundles":[{"name":"@example/test"}]}', /preinstalledBundles\[0\]\.tarballs/u],
  ]
  for (const [source, error] of invalid) {
    writeFileSync(file, source)
    assert.throws(() => readConfig(file), error)
  }
  writeFileSync(file, '{}')
  assert.deepEqual(readConfig(file).config, {})
})

test('brand preparation stages the bundle and keeps configured disables', t => {
  const dir = temporary(t)
  const { config } = readConfig(fileURLToPath(new URL('../examples/acme/distro.json', import.meta.url)))
  config.disabledEntries = ['example-entry', 'ui-brand-official']
  const prepared = JSON.parse(readFileSync(prepareBrand(config, dir, { clientBrand: true }), 'utf8'))
  assert.deepEqual(prepared.clientBrand, { name: 'Acme Desktop', slogan: 'Your workspace' })
  assert.deepEqual(prepared.importFrom, config.importFrom)
  assert.deepEqual(prepared.disabledEntries, ['example-entry', 'ui-brand-official'])
  assert.equal(prepared.preinstalledBundles.at(-1).name, '@dsh-distro-kit/brand-bundle')
  assert.equal('brand' in prepared, false)
})

test('supported tags are validated and versions sort numerically', () => {
  assert.throws(() => validTag('refs/heads/main'), /desktop tag/u)
  assert.ok(compareTags('dsh-v0.10.0', 'dsh-v0.9.1') > 0)
  assert.ok(compareTags('dsh-v0.4.0-rc.12', 'dsh-v0.4.0-rc.2') > 0)
  assert.ok(compareTags('dsh-v0.4.0', 'dsh-v0.4.0-rc.12') > 0)
  const current = loadStack(pinned.tag)
  assert.equal(current.manifest.upstream_commit, pinned.commit)
  assert.ok(current.patches.length > 0)
})

test('config cannot follow a linked directory outside its input folder', t => {
  const fixture = temporary(t)
  const configDir = join(fixture, 'config')
  const outside = join(fixture, 'outside')
  mkdirSync(configDir)
  mkdirSync(outside)
  symlinkSync(outside, join(configDir, 'linked'), 'junction')
  const file = join(configDir, 'distro.json')
  writeFileSync(file, '{"assetDir":"linked"}')
  assert.throws(() => readConfig(file), /keep this input inside/u)
})

test('apply rejects redirected build paths and pre-existing unmanaged checkouts', async t => {
  const fixture = temporary(t)
  const work = join(fixture, 'work')
  const outside = join(fixture, 'outside')
  mkdirSync(work)
  mkdirSync(outside)
  const marker = join(outside, 'keep.txt')
  writeFileSync(marker, 'keep')
  symlinkSync(outside, join(work, '.dsh-kit'), 'junction')
  await assert.rejects(build({ work, through: 'patches' }), /ordinary directory/u)
  assert.equal(readFileSync(marker, 'utf8'), 'keep')
  const another = join(fixture, 'another')
  mkdirSync(join(another, '.dsh-kit', pinned.tag, 'source', '.git'), { recursive: true })
  await assert.rejects(build({ work: another, through: 'patches' }), /outside the recorded kit build/u)
})

test('JSON updates preserve a pre-existing temp file and reject linked destinations', t => {
  const fixture = temporary(t)
  const output = join(fixture, 'state.json')
  const unrelated = output + '.tmp'
  writeFileSync(unrelated, 'keep')
  json(output, { done: true })
  assert.equal(readFileSync(unrelated, 'utf8'), 'keep')
  const folder = join(fixture, 'folder')
  symlinkSync(fixture, folder, 'junction')
  assert.throws(() => entry(folder, 'directory'), /ordinary directory/u)
})

test('verify identifies missing and invalid build indexes before extraction', { skip: !windows }, async t => {
  const work = temporary(t)
  const config = join(work, 'distro.json')
  writeFileSync(config, '{}')
  await assert.rejects(verify({ work, config }), /No build index found/u)
  mkdirSync(join(work, 'dist'))
  writeFileSync(join(work, 'dist', 'latest.json'), '{"build":"../outside"}')
  await assert.rejects(verify({ work, config }), /Invalid dist\/latest\.json/u)
})

test('installer collection keeps the notice paths and checksum together', async t => {
  const work = temporary(t)
  const packageFile = join(work, 'example-win-x64-unsigned.exe')
  const output = join(work, 'dist')
  mkdirSync(output)
  writeFileSync(packageFile, 'fixture')
  writeFileSync(join(work, 'LICENSE'), 'upstream MIT')
  writeFileSync(join(work, 'THIRD_PARTY_NOTICES.md'), 'upstream notices')
  const published = await collectInstaller(output, { packaged: packageFile, commit: pinned.commit }, pinned.tag, work)
  const dir = dirname(published)
  const build = JSON.parse(readFileSync(join(dir, 'build.json'), 'utf8'))
  assert.equal(readFileSync(published, 'utf8'), 'fixture')
  assert.equal(readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8'), build.sha256 + '  ' + build.installer + '\n')
  for (const name of ['Apache-2.0.txt', 'DeepSeek-Harness-MIT.txt', 'DSH-THIRD-PARTY-NOTICES.md']) {
    assert.ok(readFileSync(join(dir, 'NOTICE'), 'utf8').includes('LICENSES/' + name))
    assert.ok(readFileSync(join(dir, 'LICENSES', name), 'utf8').length)
  }
})

test('installer inspection reads a packed ASAR entry and rejects truncated entries', t => {
  const file = join(temporary(t), 'app.asar')
  const data = Buffer.from('{"name":"acme-desktop"}')
  const header = Buffer.from(JSON.stringify({ files: { 'package.json': { size: data.length, offset: '0' } } }))
  const prefix = Buffer.alloc(16)
  prefix.writeUInt32LE(4, 0)
  prefix.writeUInt32LE(header.length + 8, 4)
  prefix.writeUInt32LE(header.length + 4, 8)
  prefix.writeUInt32LE(header.length, 12)
  writeFileSync(file, Buffer.concat([prefix, header, data]))
  assert.equal(readAsar(file, ['package.json']).get('package.json'), data.toString())
  writeFileSync(file, Buffer.concat([prefix, header, data.subarray(0, 1)]))
  assert.throws(() => readAsar(file, ['package.json']), /size/u)
})
