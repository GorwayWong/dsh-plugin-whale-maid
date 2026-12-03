#!/usr/bin/env node
export {}
const [cmd, arg] = process.argv.slice(2)
try {
  switch (cmd) {
    case 'list_animation_skills': {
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
    default:
      throw Error('使用 list_animation_skills <DSH Web 地址>。在 Skill 工坊导入或生成动作。')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : '工坊执行失败')
  process.exitCode = 1
}
