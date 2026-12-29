import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

export const schema = JSON.parse(readFileSync(new URL('../distro.schema.json', import.meta.url), 'utf8'))
export const assets = [
  'resources/icon-macos.png', 'resources/icon-windows.png', 'resources/tray-windows.ico',
  ...['brand', 'brand-2x', 'brand-dark', 'brand-dark-2x', 'uninstaller-sidebar']
    .map(name => 'installer/assets/' + name + '.png'),
]
export const fail = (path, message) => { throw new Error(path + ' — ' + message) }
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu
const rules = {
  'https-url': value => {
    try {
      if (!/^https:\/\/[^/]/iu.test(value) || /[\s\\]/u.test(value)) return false
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch { return false }
  },
  'https-origin': value => {
    if (!rules['https-url'](value)) return false
    const url = new URL(value)
    return url.pathname === '/' && !url.search && !url.hash
  },
  'https-feed': value => {
    if (!rules['https-url'](value)) return false
    const url = new URL(value)
    return !url.search && !url.hash
  },
  'relative-path': value => !/^[\/\\]|[:<>"|?*]/u.test(value)
    && value.split(/[/\\]/u).every(part => part !== '..' && !/[. ]$/u.test(part === '.' ? '' : part) && !reserved.test(part)),
  'windows-name': value => !/[<>:"/\\|?*$]|[. ]$/u.test(value) && !reserved.test(value),
  'folder-name': value => !reserved.test(value),
  'logo-path': value => rules['relative-path'](value) && /\.(png|webp|jpe?g|svg)$/iu.test(value),
  'protocol-scheme': value => !['dsh-app', 'http', 'https', 'file', 'data', 'javascript'].includes(value),
}

// Only the vocabulary used in distro.schema.json is needed.
function validate(value, rule, path) {
  if (rule.$ref) return validate(value, schema.$defs[rule.$ref.split('/').at(-1)], path)
  if (rule.anyOf) {
    const candidates = rule.anyOf.filter(item => !item.type || typeOf(value) === item.type)
    if (candidates.length === 1) return validate(value, candidates[0], path)
    for (const candidate of candidates) {
      try { validate(value, candidate, path); return } catch { /* try next */ }
    }
    fail(path, 'expected ' + rule.anyOf.map(item => item.enum?.join(' / ') ?? item.type).join(' or '))
  }
  if (rule.type && typeOf(value) !== rule.type) fail(path, 'expected ' + rule.type)
  if (rule.enum && !rule.enum.includes(value)) fail(path, 'choose ' + rule.enum.join(' or '))
  if (typeof value === 'string') {
    if (value !== value.trim() || /[\p{Cc}\p{Cf}]/u.test(value)) fail(path, 'remove surrounding whitespace and control characters')
    if ((rule.minLength ?? 0) > value.length || (rule.maxLength ?? Infinity) < value.length) fail(path, 'invalid text length')
    if (rule.pattern && !new RegExp(rule.pattern, 'u').test(value)) fail(path, 'expected ' + (rule.description ?? rule.pattern))
    const format = rule['x-kit-format']
    if (format && !rules[format](value)) fail(path, 'expected ' + (rule.description ?? format))
  }
  if (Array.isArray(value)) {
    if (value.length < (rule.minItems ?? 0)) fail(path, 'add at least ' + rule.minItems + ' item(s)')
    if (rule.uniqueItems && new Set(value).size !== value.length) fail(path, 'remove duplicates')
    if (rule.items) value.forEach((item, index) => validate(item, rule.items, path + '[' + index + ']'))
  }
  if (object(value)) {
    for (const key of rule.required ?? []) if (!Object.hasOwn(value, key)) fail(path + '.' + key, 'required')
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) fail(path, 'reserved object key')
      if (Object.hasOwn(rule.properties ?? {}, key)) validate(item, rule.properties[key], path + '.' + key)
      else if (rule.additionalProperties === false) fail(path + '.' + key, 'unknown field')
      else if (object(item) || Array.isArray(item)) validate(item, { items: {} }, path + '.' + key)
    }
  }
}

const typeOf = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

function parse(source, filename) {
  let data
  try { data = JSON.parse(source) } catch (error) { fail(filename, 'invalid JSON: ' + error.message) }
  const keys = []
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\[\s\S])*"\s*:|"(?:[^"\\]|\\[\s\S])*"|[{}]/gu)) {
    if (token === '{') keys.push(new Set())
    else if (token === '}') keys.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1))
      if (keys.at(-1).has(key)) fail(filename + '.' + key, 'duplicate field')
      keys.at(-1).add(key)
    }
  }
  return data
}

export function readConfig(filename) {
  const root = realpathSync(dirname(resolve(filename)))
  const source = readFileSync(filename, 'utf8').replace(/^\uFEFF/u, '')
  const { $comment, $schema, ...config } = (() => {
    const data = parse(source, filename)
    validate(data, schema, 'config')
    return data
  })()
  const inputs = [resolve(filename)]
  const localInput = (name, path, directory = false) => {
    let actual
    try {
      actual = realpathSync(resolve(root, path))
      const info = statSync(actual)
      if (directory ? !info.isDirectory() : !info.isFile()) throw new Error()
    } catch { fail(name, (directory ? 'directory' : 'file') + ' missing: ' + path) }
    const local = relative(root, actual)
    if (local === '..' || local.startsWith('..' + sep) || isAbsolute(local)) {
      fail(name, 'keep this input inside the directory containing distro.json')
    }
    if (!directory) inputs.push(actual)
    return actual
  }

  if (config.assetDir) {
    config.assetDir = localInput('config.assetDir', config.assetDir, true)
    for (const asset of assets) localInput('config.assetDir.' + asset, resolve(config.assetDir, asset))
  }
  if (config.brand) {
    for (const name of ['logo', 'logoDark']) {
      if (config.brand[name]) {
        config.brand[name] = localInput('config.brand.' + name, config.brand[name])
        if (!logoMime(config.brand[name])) fail('config.brand.' + name, 'unsupported image type')
      }
    }
  }
  if (config.productVersion && config.productVersion.split('.').some(part => Number(part) > 65535)) {
    fail('config.productVersion', 'version components must be at most 65535')
  }
  if (config.importFrom) {
    if (/^[\\/]{2}[?.][\\/]/u.test(config.importFrom.source) || /[:<>"|?*]/u.test(config.importFrom.source.replace(/^[a-z]:/iu, ''))) {
      fail('config.importFrom.source', 'use an ordinary absolute directory path')
    }
    config.importFrom.module = localInput('config.importFrom.module', config.importFrom.module)
  }
  const bundles = new Set(['@dsh-distro-kit/brand-bundle'])
  for (const [index, bundle] of (config.preinstalledBundles ?? []).entries()) {
    const key = 'config.preinstalledBundles[' + index + ']'
    if (bundles.has(bundle.name)) fail(key + '.name', 'duplicate or reserved bundle name')
    bundles.add(bundle.name)
    bundle.tarballs = localInput(key + '.tarballs', bundle.tarballs, true)
  }
  for (const [path, name] of [
    ['config.productName', config.productName], ['config.displayName', config.displayName],
    ['config.shortcutName', config.shortcutName], ['config.brand.name', config.brand?.name],
  ]) {
    if (name && /deepseek[\s._-]*harness/iu.test(name)) fail(path, 'choose your own product name; see the upstream brand guidelines')
  }
  return { config, inputs }
}

export function logoMime(filename) {
  return { '.png': 'png', '.webp': 'webp', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.svg': 'svg+xml' }[extname(filename).toLowerCase()]
}
