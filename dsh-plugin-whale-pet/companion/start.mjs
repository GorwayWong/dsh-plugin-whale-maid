#!/usr/bin/env node
import { macExecutable } from './mac-binary.mjs'
import { spawn } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const windows = process.platform === 'win32'
const native = process.platform === 'darwin'
const binary = native
  ? await macExecutable(fileURLToPath(new URL('../', import.meta.url)))
  : process.env.ELECTRON_BIN || 'electron'
const preferred = args.find((arg) => /^--host-pid=\d+$/.test(arg))?.slice(11)
if (windows || (native && !preferred)) {
  const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'whale-pet')
  let active
  for (const file of await readdir(dir).catch(() => [])) {
    const match = /^companion-(\d+)\.json$/.exec(file)
    if (!match || (preferred && match[1] !== preferred)) continue
    try {
      const { port, token } = JSON.parse(
        await readFile(join(dir, file), 'utf8'),
      )
      if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        !/^[a-f0-9]{64}$/.test(token)
      )
        continue
      if (windows) {
        const response = await fetch('http://127.0.0.1:' + port + '/launch', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token },
          redirect: 'error',
          signal: AbortSignal.timeout(22000),
        })
        if (response.ok) process.exit(0)
        continue
      }
      const page = await fetch(
        'http://127.0.0.1:' + port + '/native/' + token + '/index.html',
        {
          redirect: 'error',
          signal: AbortSignal.timeout(1000),
        },
      )
      await page.body?.cancel()
      if (page.ok) {
        active = match[1]
        break
      }
    } catch {
      /* Ignore stale Host discovery files. */
    }
  }
  if (!active) {
    console.error('请先在 Host 启用本机桌面伙伴事件流。')
    process.exit(1)
  }
  args.push('--host-pid=' + active)
}
if (!native) args.unshift(fileURLToPath(new URL('./main.mjs', import.meta.url)))
const child = spawn(binary, args, { stdio: 'inherit' })
child.on('error', () => {
  console.error(
    native
      ? '请先在 macOS 构建桌面伙伴插件。'
      : '请安装 Electron 或指定 ELECTRON_BIN。',
  )
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
