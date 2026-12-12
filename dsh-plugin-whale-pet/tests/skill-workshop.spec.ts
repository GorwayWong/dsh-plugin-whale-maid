import { mkdtemp, readFile, unlink, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { builtins, propose, workshopSkill } from '../src/core/model'
import { apply } from '../src/host/dsh-adapter'
import { ActionRouter } from '../src/core/runtime'
import { PackManager } from '../src/core/packs'
import { assets, importSkillStrip, skillPackId } from '../src/forge/forge'

it('作画动作由工坊 Skill 触发，保持 13 个内置动作', () => {
  const router = new ActionRouter()
  expect(builtins).toHaveLength(13)
  expect(router.skillAction(workshopSkill)).toBe('skill_paint')
  expect(router.route({
    sessionId: 'review', eventType: 'tool', status: 'start', toolName: workshopSkill,
  })).toBe('thinking')
})

it('审阅 Skill 导入原画、保留上次有效包，并在缺原画时播放像素版', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'skill-animation-'))
  const name = 'code-review'
  const id = skillPackId(name)
  const spec = propose(id, [], '审阅代码')
  const binding = { pluginId: id, tools: [], skills: [name] }
  const bytes = await readFile(join(assets, 'original', 'search_files.png'))
  const manager = new PackManager(directory)
  try {
    await importSkillStrip(spec, binding, bytes, directory)
    await manager.reload()
    const entry = manager.entries.get(id)!
    expect(entry.pack.original).toBe(true)
    expect((await entry.load()).equals(bytes)).toBe(true)
    const router = new ActionRouter([entry.binding])
    expect(router.skillAction(name)).toBe('custom_plugin:' + id)
    expect(router.route({
      eventType: 'tool', status: 'start', sessionId: 'review', toolName: name,
    })).toBe('thinking')
    await expect(importSkillStrip(spec, binding, Buffer.from('invalid'), directory)).rejects.toThrow()
    await manager.reload()
    expect(manager.entries.get(id)?.hash).toBe(entry.hash)
    const folder = join(directory, id)
    const original = (await readdir(folder)).find(file => file.startsWith('original-'))!
    await unlink(join(folder, original))
    await manager.reload()
    const pixel = manager.entries.get(id)!
    expect(pixel.pack.original).toBe(false)
    expect((await pixel.load()).readUInt32BE(20)).toBe(64)
    expect((await pixel.load()).readUInt32BE(16)).toBe(64 * spec.frames)
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
})


it('工坊在无图像服务时按准确 Skill 回退，配置服务后同时发布原图与像素图', { timeout: 30000 }, async () => {
  const home = await mkdtemp(join(tmpdir(), 'workshop-host-'))
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('DSH_CLIENT_VERSION', '')
  vi.stubEnv('OPENAI_API_KEY', '')
  const name = 'code-review', id = skillPackId(name)
  const spec = JSON.stringify(propose(id, [], '代码审阅'))
  type ToolCall = (args: Record<string, unknown>, ex: object) => Promise<string>
  const calls = new Map<string, ToolCall>()
  const ex = {agent:{session:{id:'workshop'}}, callId:'image-build', signal:new AbortController().signal}
  const ask = vi.fn().mockResolvedValue({answers:[{id:'generate', selected:['仅本次使用 API']}]})
  const routes = new Map<string,(req:Request)=>Promise<Response>>()
  const listeners = new Map<string, (...args: unknown[]) => unknown>()
  const services = {
    connection:{fetch:{register:(r:{path:string;fetch:(req:Request)=>Promise<Response>}) => routes.set(r.path,r.fetch)}},
    agents:{list:()=>[ex.agent]},
    userQuestions:{ask}, workingDirectory:{ensure:async () => home},
    skills: { list: async () => [{ name, description: '审阅' }], register: () => () => {} },
    tools: { register: (t: { name: string; execute: ToolCall }) => calls.set(t.name, t.execute) },
  }
  const ctx = {
    ...services,
    on: (name: string, fn: (...args: unknown[]) => unknown) => listeners.set(name, fn),
    get: (service: keyof typeof services) => services[service],
    inject: (names: string[], fn: (s: unknown) => void) => { if (names[0] in services) fn(ctx) },
    effect: (fn: () => unknown) => fn(),
  }
  const bytes = await readFile(join(assets, 'original/write_docs.png'))
  const network = vi.fn(async () => Response.json({data: [{b64_json: bytes.toString('base64')}]}))
  vi.stubGlobal('fetch', network)
  let close: (() => Promise<void>) | undefined
  try {
    close = await (apply(ctx as unknown as Parameters<typeof apply>[0]) as unknown as Promise<() => Promise<void>>)
    const state = async () => (await routes.get('/api/whale-pet/state')!(new Request('http://localhost/api/whale-pet/state'))).json()
    const session = ex.agent.session
    const sessionEvent = listeners.get('session/event')!
    const question = { ...ex, name:'ask_user_question', callId:'timed-question' }
    sessionEvent(session, {type:'turn/start', data:{}})
    await listeners.get('tools/execute')!(question, async () => {})
    expect((await state()).notice?.kind).toBe('question')
    listeners.get('tools/result')!(question, {isError:false, value:{pending:true}})
    const mail=(await state()).inbox.pending[0]
    const resolveMail=async()=> (await routes.get('/api/whale-pet/action')!(new Request('http://localhost/api/whale-pet/action',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'resolve-mail',id:mail.id}),
    }))).json()
    expect(await resolveMail()).toEqual({session:'workshop',expired:false})
    sessionEvent(session, {type:'turn/end', data:{reason:{kind:'completed'}}})
    expect((await state()).notice?.kind).toBe('question')
    sessionEvent(session, {type:'user/message', data:{source:{kind:'user-question-reply', callId:question.callId}}})
    expect(await resolveMail()).toEqual({expired:true})
    expect((await state()).notice).toBeNull()
    // New work immediately after the reply cancels the previous turn's pending success.
    sessionEvent(session, {type:'turn/start', data:{}})
    const cancelled = new AbortController()
    const cancelledQuestion = {...question, callId:'cancelled-question', signal:cancelled.signal}
    await listeners.get('tools/execute')!(cancelledQuestion, async () => {})
    cancelled.abort()
    listeners.get('tools/result')!(cancelledQuestion, {isError:true})
    expect((await state()).notice).toBeNull()
    const build = (data: Record<string, unknown>) => calls.get('build_skill_sprite_pack')!({ skill_name: name, ...data }, ex)
    expect(await build({})).toContain('具备图像生成能力')
    const candidateResult = await build({ spec, png_base64: bytes.toString('base64') })
    expect(candidateResult).toContain('候选动画')
    expect(await build({})).toContain('当前没有')
    const action = async (data:Record<string,unknown>) => {
      const response = await routes.get('/api/whale-pet/action')!(new Request('http://localhost/api/whale-pet/action',
        {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,...data})}))
      expect(response.status).toBe(200)
      return response.json()
    }
    const initial = await action({op:'versions'})
    expect(initial.current).toBeUndefined()
    expect((await action({op:'apply',token:initial.candidates[0].token,revision:initial.revision})).done).toBe(true)
    expect(await build({})).toContain('已使用该 Skill 的已有专属动画')
    expect(network).not.toHaveBeenCalled()
    vi.stubEnv('OPENAI_API_KEY', 'fixture')
    expect(await build({ spec })).toContain('已有专属动画')
    expect(ask).not.toHaveBeenCalled()
    await writeFile(join(home,'native.png'), bytes)
    expect(await build({ spec, png_path:'native.png' })).toContain('候选动画')
    await expect(build({spec,png_path:join(assets,'original/write_docs.png')})).rejects.toThrow('工作目录')
    const useApi = () => calls.get('request_skill_sprite_api')!({skill_name:name,spec},ex)
    ask.mockImplementationOnce(async () => {
      expect((await state()).notice?.kind).toBe('approval')
      return {answers:[{id:'generate',selected:['保留分镜']}]}
    })
    expect(await useApi()).toContain('没有调用')
    expect((await state()).notice).toBeNull()
    ask.mockRejectedValueOnce(Error('NO_PROVIDER'))
    expect(await useApi()).toContain('未收到')
    ask.mockImplementationOnce(async () => {
      vi.stubEnv('OPENAI_IMAGE_MODEL','changed')
      return {answers:[{id:'generate',selected:['仅本次使用 API']}]}
    })
    expect(await useApi()).toContain('重新确认')
    expect(network).not.toHaveBeenCalled()
    vi.stubEnv('OPENAI_IMAGE_MODEL','')
    const apiResult = await useApi()
    expect(apiResult).toContain('候选动画')
    const review = await action({op:'versions'})
    const generated = review.candidates.find((v:{token:string}) => apiResult.endsWith(v.token))
    expect(generated.generationPrompt).toContain(JSON.parse(spec).story)
    expect(review.current.pack.origin).toBe('codex')
    await action({op:'apply',token:generated.token,revision:review.revision})
    const request = ask.mock.lastCall![0]
    expect(request.agent).toBe(ex.agent)
    expect(request.questions[0].detail).toContain('api.openai.com')
    expect(request.questions[0].detail).toContain(JSON.parse(spec).story)
    expect(request.questions[0].detail).not.toContain('fixture')
    const userPrompt = '穿黄色雨衣，拿红笔圈出问题。'.repeat(150)
    vi.stubEnv('ARK_API_KEY','')
    const doubao = () => calls.get('request_skill_sprite_api')!({skill_name:name,spec,provider:'doubao',user_prompt:userPrompt,appearance_override:true},ex)
    expect(await doubao()).toContain('配置豆包')
    const before = network.mock.calls.length
    vi.stubEnv('ARK_API_KEY','doubao-fixture')
    const doubaoResult = await doubao()
    expect(doubaoResult).toContain('候选动画')
    expect(network.mock.calls.length).toBe(before+1)
    const [url, init] = network.mock.lastCall as unknown as [string,RequestInit]
    expect(url).toContain('volces.com')
    const sent = JSON.parse(String(init.body)).prompt
    expect(sent).toContain(userPrompt)
    expect(sent).not.toContain('exact costume')
    const recorded = (await action({op:'versions'})).candidates.find((v:{token:string}) => doubaoResult.endsWith(v.token))
    expect(recorded.generationPrompt).toBe(sent)
    expect(recorded.userPrompt).toBe(userPrompt)
    expect(ask.mock.lastCall![0].questions[0].detail).toContain('豆包')
    network.mockClear()
    const manager = new PackManager(join(home, 'whale-pet/custom-packs'))
    await manager.reload()
    const entry = manager.entries.get(id)!
    expect(entry.pack.origin).toBe('api')
    expect(await entry.load()).toEqual(bytes)
    const folder = join(manager.directory, id)
    const files = await readdir(folder)
    await unlink(join(folder, files.find(f => f.startsWith('original-'))!))
    await manager.reload()
    expect((await manager.entries.get(id)!.load()).readUInt32BE(20)).toBe(64)
    network.mockRejectedValueOnce(Error('unavailable'))
    expect(await useApi()).toContain('已恢复已有专属动画')
    network.mockImplementation(async () => new Response(null, {status:503}))
    expect(await useApi()).toContain('HTTP 503')
    expect(await useApi()).toContain('已暂停请求')
    const asked = ask.mock.calls.length
    expect(await useApi()).toContain('暂时停用')
    expect(ask).toHaveBeenCalledTimes(asked)
    expect(network).toHaveBeenCalledTimes(3)
    // A local import stays available while the upstream circuit is open.
    expect(await build({ spec, png_base64: bytes.toString('base64') })).toContain('候选动画')
    const durationsMs = [80,130,220,400]
    const upload = await action({op:'upload-animation',fps:5,durationsMs,png_base64:bytes.toString('base64')})
    const staged = await action({op:'versions'})
    expect(staged.current.pack.origin).toBe('api')
    expect(staged.candidates).toContainEqual(expect.objectContaining({
      token:upload.token,pack:expect.objectContaining({origin:'upload',durationsMs}),
    }))
    const draft = staged.candidates.find((item:{token:string})=>item.token===upload.token)
    const trial = action({op:'trial-draft',token:upload.token,url:draft.pack.url})
    await vi.waitFor(async()=>expect((await state()).trial).toBeTruthy())
    const snapshot = await state()
    expect(snapshot.action).toMatch(/^custom_plugin:trial:/)
    await action({op:'trial-result',id:snapshot.trial,result:'web'})
    expect((await trial).message).toContain('已显示首帧')
    expect((await action({op:'versions'})).current.pack.origin).toBe('api')
    expect((await action({op:'apply',token:upload.token,revision:staged.revision})).done).toBe(true)
    expect((await action({op:'versions'})).current.pack.durationsMs).toEqual(durationsMs)
    expect(network).toHaveBeenCalledTimes(3)
  } finally {
    await close?.()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(home, { recursive: true, force: true })
  }
})
