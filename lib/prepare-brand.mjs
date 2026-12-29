import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { logoMime } from './config.mjs'
import { run } from './process.mjs'

const source = fileURLToPath(new URL('../packages/brand-bundle/', import.meta.url))
const bundle = '@dsh-distro-kit/brand-bundle'
const image = path => 'data:image/' + logoMime(path) + ';base64,' + readFileSync(path).toString('base64')

export function prepareBrand(config, output, { clientBrand = false } = {}) {
  const { brand, ...derived } = config
  mkdirSync(output, { recursive: true })
  const staging = mkdtempSync(join(output, 'config-'))
  if (brand) {
    const data = { name: brand.name ?? config.displayName ?? config.productName ?? 'DSH',
      slogan: brand.slogan, logo: image(brand.logo) }
    if (brand.logoDark) data.logoDark = image(brand.logoDark)
    if (clientBrand) derived.clientBrand = { name: data.name, slogan: data.slogan }
    const packageDir = join(staging, 'package')
    const tarballs = join(staging, 'tarballs')
    mkdirSync(packageDir)
    mkdirSync(tarballs)
    for (const file of ['package.json', 'index.js', 'cordis.patch.yml']) {
      copyFileSync(join(source, file), join(packageDir, file))
    }
    const client = readFileSync(join(source, 'client.js'), 'utf8')
    writeFileSync(join(packageDir, 'client.js'), client.replace('/* brand data */ null', () => JSON.stringify(data)))
    run('tar', ['-czf', 'tarballs/brand-bundle-1.0.0.tgz', 'package'], { cwd: staging })
    derived.disabledEntries = [...new Set([...(derived.disabledEntries ?? []), 'ui-brand-official'])]
    derived.preinstalledBundles = [...(derived.preinstalledBundles ?? []), { name: bundle, tarballs }]
  }
  const prepared = join(staging, 'distro.json')
  writeFileSync(prepared, JSON.stringify(derived, null, 2) + '\n')
  return prepared
}
