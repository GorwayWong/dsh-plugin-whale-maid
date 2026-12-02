#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { builtins } from '../core/model'
import {
  anchors,
  assets,
  generatePlaceholders,
  forgePixelMaster,
  forgeAction,
  writePack,
  buildCustom,
  importStrip,
} from './forge'
import { sliceReferenceSheet } from './pixels'
const [cmd, arg, arg2, ...flags] = process.argv.slice(2)
try {
  switch (cmd) {
    case 'scan_installed_extensions': {
      const base = new URL(arg || 'http://127.0.0.1:3000')
      if (
        !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) ||
        !['https:', 'http:'].includes(base.protocol)
      )
        throw Error('请指定本机 DSH Web 地址')
      const headers = new Headers()
      if (process.env.DSH_WEB_TOKEN) {
        const login = new URL('/', base)
        login.searchParams.set('token', process.env.DSH_WEB_TOKEN)
        const auth = await fetch(login, { redirect: 'manual' })
        const cookies = auth.headers.getSetCookie().map((c) => c.split(';')[0])
        if (!cookies.length) throw Error('DSH 未接受启动凭据')
        headers.set('Cookie', cookies.join('; '))
      }
      const response = await fetch(new URL('/api/whale-pet/extensions', base), {
        headers,
        redirect: 'error',
      })
      if (!response.ok) throw Error('DSH 扩展扫描失败 HTTP ' + response.status)
      console.log(JSON.stringify(await response.json(), null, 2))
      break
    }
    case 'slice':
      sliceReferenceSheet(anchors)
      break
    case 'placeholder':
      await generatePlaceholders(arg || join(assets, 'placeholder'))
      break
    case 'forge-master':
      await forgePixelMaster()
      break
    case 'forge-builtin':
      for (const a of builtins)
        await writePack(
          join(assets, 'builtin', a.id),
          a,
          await forgeAction(a),
          'api',
        )
      break
    case 'import-strip':
      await importStrip(arg, arg2)
      break
    case 'build_plugin_sprite_pack':
      await buildCustom(
        JSON.parse(await readFile(arg, 'utf8')),
        JSON.parse(await readFile(arg2, 'utf8')),
        flags.includes('--placeholder'),
      )
      break
    default:
      throw Error(
        '使用 slice | placeholder [目录] | forge-master | forge-builtin | import-strip <动作> <PNG> | build_plugin_sprite_pack <spec.json> <binding.json> [--placeholder]',
      )
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : '工坊执行失败')
  process.exitCode = 1
}
