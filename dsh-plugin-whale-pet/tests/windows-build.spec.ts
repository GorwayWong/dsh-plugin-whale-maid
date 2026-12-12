import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { compileWindowsPet, windowsExecutable } from '../src/host/windows-build'

const execute = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile: execute }))
vi.mock('node:os', async importActual => ({ ...await importActual<typeof import('node:os')>(), homedir: vi.fn() }))

let root: string
async function put(path: string, text: string) {
  await mkdir(dirname(path), { recursive:true })
  await writeFile(path, text)
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'whale-win-build-'))
  vi.mocked(homedir).mockReturnValue(join(root, 'user'))
  vi.stubEnv('LOCALAPPDATA', undefined)
  vi.stubEnv('DSH_HOME', join(root, 'profile'))
  vi.stubEnv('SystemRoot', undefined)
  vi.stubEnv('windir', join(root, 'Windows'))
  vi.stubEnv('SystemDrive', 'Q:')
  vi.stubEnv('WHALE_PET_CSC', undefined)
  execute.mockReset()
  execute.mockImplementation((path:string, args:string[], _:unknown, done:(error?:Error)=>void) => {
    if (path.includes('Framework64')) return done(Error('compiler unavailable'))
    const output = args.find(arg => arg.startsWith('/out:'))!.slice(5)
    void writeFile(output, 'compiled fixture').then(() => done(), done)
  })
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, {recursive:true, force:true})
})

it('构建时传给 .NET Framework csc 的路径使用本机绝对路径', async () => {
  const compiler = join(root, 'csc.exe')
  await put(compiler, 'fixture')
  vi.stubEnv('WHALE_PET_CSC', compiler)
  const target = join(root, 'test.exe')
  await compileWindowsPet('companion/WindowsPet.cs', target)
  expect(execute.mock.calls[0][1].slice(-2)).toEqual(['/out:' + target, resolve('companion', 'WindowsPet.cs')])
})

it('本地开发运行独立副本，重新构建后不会再选中旧版', async () => {
  const shipped=join(root,'lib','whale-pet-win.exe')
  await put(join(root,'companion','WindowsPet.cs'),'code')
  await put(shipped,'first')
  const first=await windowsExecutable(root)
  expect(first).not.toBe(shipped)
  await put(shipped,'second')
  const second=await windowsExecutable(root)
  expect(second).not.toBe(first)
  expect(await readFile(second,'utf8')).toBe('second')
  expect(execute).not.toHaveBeenCalled()
})

it('随包程序可直接使用，即使没有源文件或编译器', async () => {
  const shipped = join(root,'lib','whale-pet-win.exe')
  await put(shipped, 'shipped')
  expect(await windowsExecutable(root)).toBe(shipped)
  expect(execute).not.toHaveBeenCalled()
})

it('缺少环境变量时从 windir 找编译器，64 位失败后用 32 位，后续启动复用缓存', async () => {
  const source = join(root, 'companion', 'WindowsPet.cs')
  await put(source, 'revision 1')
  const compilers = ['Framework64','Framework'].map(dir => join(root,'Windows','Microsoft.NET',dir,'v4.0.30319','csc.exe'))
  for (const path of compilers) await put(path, 'fixture')
  const target = await windowsExecutable(root)
  expect(target.startsWith(join(root, 'user', 'AppData', 'Local'))).toBe(true)
  expect(await readFile(target, 'utf8')).toBe('compiled fixture')
  expect(await windowsExecutable(root)).toBe(target)
  expect(execute.mock.calls.map(([path]) => path)).toEqual(compilers)
  await put(source, 'revision 2')
  expect(await windowsExecutable(root)).not.toBe(target)
})

it('本地应用目录不能写时改用 DSH 用户目录，已缓存时无需编译器', async () => {
  const local = join(root, 'not-a-directory'), compiler = join(root, 'custom compiler', 'csc.exe')
  await put(local, 'file')
  await put(compiler, 'fixture')
  await put(join(root,'companion','WindowsPet.cs'), 'source')
  vi.stubEnv('LOCALAPPDATA', local)
  vi.stubEnv('WHALE_PET_CSC', compiler)
  const target = await windowsExecutable(root)
  expect(target.startsWith(join(root, 'profile', 'whale-pet', 'bin'))).toBe(true)
  await rm(compiler)
  expect(await windowsExecutable(root)).toBe(target)
  expect(execute).toHaveBeenCalledTimes(1)
})

it('所有编译器都缺失时给出可操作的诊断', async () => {
  await put(join(root,'companion','WindowsPet.cs'), 'source')
  await expect(windowsExecutable(root)).rejects.toThrow('WHALE_PET_CSC')
  expect(execute).not.toHaveBeenCalled()
})
