import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const flags = ['-fobjc-arc', '-O2', '-arch', 'arm64', '-arch', 'x86_64',
  '-mmacosx-version-min=12.0', '-framework', 'Cocoa', '-framework', 'WebKit', '-framework', 'CoreGraphics']

export async function compileMacPet(source, target) {
  await run('/usr/bin/xcrun', ['clang', ...flags, source, '-o', target], {timeout:60000})
}

async function executable(file) {
  return access(file, constants.X_OK).then(() => true, () => false)
}

// A package built on Windows may include only the Objective-C source.
// Never write into the installation directory or trigger a developer-tools installer.
export async function macExecutable(root, cacheRoot = join(homedir(), 'Library', 'Caches', 'DSH', 'whale-pet')) {
  const shipped = join(root, 'lib', 'whale-pet-mac')
  if (await executable(shipped)) return shipped
  const source = join(root, 'companion', 'mac.m')
  const bundled = await access(shipped).then(() => true, () => false)
  const hash = createHash('sha256').update(bundled ? 'binary' : flags.join(' '))
    .update(await readFile(bundled ? shipped : source)).digest('hex').slice(0, 24)
  const cache = join(cacheRoot, hash)
  const target = join(cache, 'whale-pet-mac')
  if (await executable(target)) return target
  if (!bundled) await run('/usr/bin/xcode-select', ['-p'], {timeout:3000}).catch(() => {
    throw Error('缺少 Mac 原生程序，请安装双平台包或 Xcode 命令行工具。')
  })
  await mkdir(cache, {recursive:true, mode:0o700})
  const staging = await mkdtemp(join(cache, 'build-'))
  const output = join(staging, 'whale-pet-mac')
  try {
    if (bundled) await copyFile(shipped, output)
    else await compileMacPet(source, output)
    await chmod(output, 0o755)
    await rename(output, target)
    return target
  } finally {
    await rm(staging, {recursive:true, force:true})
  }
}
