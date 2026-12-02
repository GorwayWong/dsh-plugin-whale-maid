#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const entry = fileURLToPath(new URL('./main.mjs', import.meta.url))
const electron = process.env.ELECTRON_BIN || 'electron'
const child = spawn(electron, [entry, ...process.argv.slice(2)], {
  stdio: 'inherit',
})
child.on('error', () => {
  console.error(
    '请安装 Electron 并让 electron 位于 PATH，或指定 ELECTRON_BIN。',
  )
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
