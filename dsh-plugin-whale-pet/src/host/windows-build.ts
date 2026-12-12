import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const binary = 'whale-pet-win.exe'

async function hasFile(path: string) {
  return stat(path).then(file => file.isFile() && file.size > 0, () => false)
}

export async function compileWindowsPet(source: string, output: string) {
  const { SystemRoot, windir, SystemDrive, WHALE_PET_CSC } = process.env
  const candidates = new Set<string>()
  if (WHALE_PET_CSC && isAbsolute(WHALE_PET_CSC)) candidates.add(WHALE_PET_CSC)
  for (const root of [SystemRoot, windir, (SystemDrive || 'C:') + '\\Windows']) {
    if (!root || !isAbsolute(root)) continue
    for (const framework of ['Framework64', 'Framework'])
      candidates.add(join(root, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe'))
  }
  let lastError: unknown
  for (const compiler of candidates) {
    if (!await hasFile(compiler)) continue
    try {
      await promisify(execFile)(compiler, ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
        '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll', '/out:' + resolve(output), resolve(source)],
      { windowsHide: true })
      return
    } catch (error) { lastError = error }
  }
  throw lastError ?? new Error('未找到 .NET Framework 4.x 编译器。可安装含 Windows 桌面伙伴的构建，或用 WHALE_PET_CSC 指定兼容 csc.exe 的绝对路径。')
}

export async function windowsExecutable(root: string) {
  const shipped = join(root, 'lib', binary)
  const source = join(root, 'companion', 'WindowsPet.cs')
  const bundled = await hasFile(shipped)
  if (bundled && !await hasFile(source)) return shipped
  // Launch a versioned copy so a running desktop never locks the build target.
  const hash = createHash('sha256').update(await readFile(bundled ? shipped : source)).digest('hex').slice(0, 24)
  const { LOCALAPPDATA, DSH_HOME } = process.env
  const local = LOCALAPPDATA && isAbsolute(LOCALAPPDATA) ? LOCALAPPDATA : join(homedir(), 'AppData', 'Local')
  const profile = DSH_HOME && isAbsolute(DSH_HOME) ? DSH_HOME : join(homedir(), '.dsh')
  const locations = [join(local, 'DSH', 'whale-pet', hash), join(profile, 'whale-pet', 'bin', hash)]
  for (const cache of locations) {
    const target = join(cache, binary)
    if (await hasFile(target)) return target
  }

  let lastError: unknown
  for (const cache of locations) {
    let staging: string
    try {
      await mkdir(cache, { recursive: true })
      staging = await mkdtemp(join(cache, 'build-'))
    } catch (error) { lastError = error; continue }
    try {
      const output = join(staging, binary), target = join(cache, binary)
      if (bundled) await copyFile(shipped, output)
      else await compileWindowsPet(source, output)
      try { await rename(output, target) } catch (error) {
        // A concurrent Host may already be running the published executable.
        if (!await hasFile(target)) { lastError = error; continue }
      }
      return target
    } finally { await rm(staging, { recursive: true, force: true }) }
  }
  if (bundled) return shipped
  throw new Error('无法写入 Windows 桌面伙伴缓存目录。', { cause: lastError })
}
