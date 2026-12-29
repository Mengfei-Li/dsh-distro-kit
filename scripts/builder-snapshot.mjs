import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const appRoot = resolve('apps/desktop')
const fromDesktop = file => import(pathToFileURL(resolve(appRoot, 'scripts', file)).href)
const { loadDesktopPackageEnvironment, validateDesktopPackageEnvironment } = await fromDesktop('desktop-package-environment.mjs')
const { createElectronBuilderConfig } = await fromDesktop('electron-builder-config.mjs')
const { resolveWindowsPackageSettings } = await fromDesktop('windows-package-settings.mjs')
const { desktopElectronBuilderEnvironment, withoutDesktopUploadCredentials, withoutWindowsSigningEnvironment } =
  await fromDesktop('package-target.ts')
const options = { unsigned: true }
const selected = loadDesktopPackageEnvironment('win32', process.env, appRoot, options)
// The public packaging example leaves these origins blank. The comparison is
// local and deterministic with the same inert values on both sides.
for (const key of ['DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN', 'DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN']) {
  if (!selected[key]) selected[key] = 'https://updates.example.invalid'
}
validateDesktopPackageEnvironment(selected, { platform: 'win32', arch: 'x64' }, options)
const buildEnv = withoutWindowsSigningEnvironment(withoutDesktopUploadCredentials(
  desktopElectronBuilderEnvironment(selected, true)))
const builder = desktopElectronBuilderEnvironment({
  ...buildEnv,
  DSH_DESKTOP_TARGET_PLATFORM: 'win32',
  DSH_DESKTOP_TARGET_ARCH: 'x64',
  DSH_DESKTOP_MACOS_SKIP_NOTARIZATION: '0',
}, true)
builder.ELECTRON_BUILDER_COMPRESSION_LEVEL = String(resolveWindowsPackageSettings(selected).compressionLevel)
console.log(JSON.stringify(createElectronBuilderConfig(builder, 'win32', 'x64'), null, 2))
