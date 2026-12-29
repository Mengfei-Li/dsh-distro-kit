import { copyFile, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

// The example imports only a synthetic fixture. The desktop stages the output before publishing it.
export default async function migrate({ importFrom, destination }) {
  const source = join(importFrom, 'acme-example.txt')
  const item = await stat(source).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!item?.isFile()) return
  await mkdir(destination)
  await copyFile(source, join(destination, 'acme-example.txt'))
}
