import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { propose } from '../src/core/model'
import { ActionRouter } from '../src/core/runtime'
import { PackManager } from '../src/core/packs'
import { assets, importSkillStrip, skillPackId } from '../src/forge/forge'
import { decideVersion, newCandidate, skillVersions, versionSheet } from '../src/host/skill-versions'

it('候选独立预览、过期确认、失败、单步回退及重启后的提示词', { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'workshop-versions-'))
  const id = skillPackId('improve'), dir = join(root,id)
  const binding = {pluginId:id, skills:['improve'], tools:[]}, spec = propose(id, [], '改进')
  const png = await readFile(join(assets,'original/write_docs.png'))
  const versions = () => skillVersions(root,id)
  const stage = async (name:string, fps:number) => {
    const candidate = {...await newCandidate(dir),userPrompt:name.repeat(2200),generationPrompt:'实际提示词 '+name}
    await importSkillStrip({...spec,fps},binding,png,root,'codex',undefined,candidate)
    return candidate.token
  }
  try {
    // A pre-workshop pack has no prompt provenance.
    await importSkillStrip(spec,binding,png,root)
    const legacy = await versions()
    expect(legacy.current?.generationPrompt).toBeUndefined()
    const [b, c] = await Promise.all([stage('B',5),stage('C',3)])
    expect((await versions()).revision).toBe(legacy.revision)
    const preview = (await versions()).candidates.find(v => v.token === b)!
    const query = new URL(preview.pack.url,'https://localhost').searchParams
    expect(await versionSheet(dir,id,b,query.get('revision')!)).toEqual(png)
    expect(await decideVersion(root,id,'apply',b,legacy.revision)).toBe(true)
    expect(await decideVersion(root,id,'apply',c,legacy.revision)).toBe(false)
    const next = await versions()
    expect(next.current?.pack.fps).toBe(5)
    expect(next.previous?.generationPrompt).toBeUndefined()
    const bad = await stage('E',6)
    await writeFile(join(dir,'candidate-'+bad+'.json'), '{')
    expect((await versions()).candidates.map(v => v.token)).toEqual([c])
    await expect(decideVersion(root,id,'apply',bad,next.revision)).rejects.toThrow()
    expect(await decideVersion(root,id,'apply',c,next.revision)).toBe(true)
    const state = await versions()
    expect(state.current?.pack.fps).toBe(3)
    await decideVersion(root,id,'discard',bad,state.revision)
    const d = await stage('D',2)
    expect(await decideVersion(root,id,'discard',d,state.revision)).toBe(true)
    expect((await versions()).revision).toBe(state.revision)
    expect(await decideVersion(root,id,'restore',state.previous!.token,state.revision)).toBe(true)
    const restarted = new PackManager(root)
    await restarted.reload()
    expect(restarted.entries.get(id)?.pack.fps).toBe(5)
    const restored = await versions()
    expect(restored.current?.userPrompt).toBe('B'.repeat(2200))
    expect(restored.current?.generationPrompt).toBe('实际提示词 B')
    expect(restored.previous?.generationPrompt).toBe('实际提示词 C')
    const files = await readdir(dir)
    expect(files.filter(f => f.startsWith('history-'))).toHaveLength(1)
    expect(files.filter(f => f.startsWith('prompt-'))).toHaveLength(2)
  } finally { await rm(root,{recursive:true,force:true}) }
})

it('共享旧包可以单独替换和恢复目标 Skill，其余绑定继续使用原包', { timeout: 30000 }, async () => {
  const root = await mkdtemp(join(tmpdir(),'inherited-workshop-'))
  const id = skillPackId('improve'), shared = 'general-review'
  const png = await readFile(join(assets,'original/write_docs.png'))
  const old = propose(shared,[],'旧动作'), spec = {...old,id,fps:8}
  try {
    await importSkillStrip(old,{pluginId:shared,tools:['review_diff'],skills:['improve','review']},png,root)
    const before = await skillVersions(root,id,shared)
    expect(before.current?.pack.id).toBe(shared)
    const draft = await newCandidate(join(root,id),shared)
    await importSkillStrip(spec,{pluginId:id,tools:[],skills:['improve']},png,root,'codex',undefined,draft)
    expect(await decideVersion(root,id,'apply',draft.token,before.revision,shared)).toBe(true)
    const state = await skillVersions(root,id)
    expect(state.previous?.pack.fps).toBe(old.fps)
    const manager = new PackManager(root)
    await manager.reload()
    const router = new ActionRouter([...manager.entries.values()].map(e=>e.binding))
    expect(router.route({eventType:'tool',sessionId:'s',skillName:'improve',status:'start'})).toBe('custom_plugin:'+id)
    expect(router.skillAction('review')).toBe('custom_plugin:'+shared)
    expect(await decideVersion(root,id,'restore',state.previous!.token,state.revision)).toBe(true)
    await manager.reload()
    expect(manager.entries.get(id)?.pack.fps).toBe(old.fps)
    expect(await manager.entries.get(shared)?.load()).toEqual(png)
  } finally { await rm(root,{recursive:true,force:true}) }
})

it('仓库默认的选择跨重启生效，切换与丢弃候选均保留用户当前版和单份历史', async () => {
  const root = await mkdtemp(join(tmpdir(),'skill-defaults-'))
  const name = 'code-review', id = skillPackId(name), dir = join(root,id)
  const versions = () => skillVersions(root,id)
  const decide = async (op:string,token:string) =>
    decideVersion(root,id,op,token,(await versions()).revision)
  const stage = async (fps:number) => {
    const candidate = await newCandidate(dir)
    const image = await readFile(join(assets,'original/write_docs.png'))
    await importSkillStrip({...propose(id,[],'审阅'),fps},{pluginId:id,skills:[name],tools:[]},
      image,root,'codex',undefined,candidate)
    return candidate.token
  }
  try {
    const initial = await versions()
    expect(initial.current).toBeUndefined()
    expect(initial.repository?.token).toBe('default')
    expect((await skillVersions(root,skillPackId('unlisted'))).repository).toBeUndefined()
    await decide('use-default','default')
    const manager = new PackManager(root)
    await manager.reload()
    const entry = manager.entries.get(id)!
    const expected = await readFile(join(assets,'../examples/skill-animation/code-review.png'))
    expect((await entry.load()).equals(expected)).toBe(true)
    expect(entry.binding.skills).toEqual([name])
    expect(new URL(entry.pack.url,'https://localhost').searchParams.get('v')).toBe(entry.hash)
    expect((await versionSheet(dir,id,'default',entry.hash)).equals(expected)).toBe(true)
    await expect(decide('discard','default')).rejects.toThrow()
    await decide('apply',await stage(3))
    expect((await versions()).previous).toBeFalsy()
    await decide('apply',await stage(5))
    await decide('use-default','default')
    await decide('discard',await stage(7))
    expect((await versions()).user.pack.fps).toBe(5)
    expect((await versions()).previous.pack.fps).toBe(3)
    await decide('use-user','current')
    expect((await versions()).current.pack.fps).toBe(5)
    await decide('use-default','default')
    await decide('apply',await stage(7))
    const last = await versions()
    expect(last.current.pack.fps).toBe(7)
    expect(last.previous.pack.fps).toBe(5)
    await decide('restore',last.previous.token)
    expect((await versions()).current.pack.fps).toBe(5)
    expect((await readdir(dir)).filter(f => f.startsWith('history-'))).toHaveLength(1)
    expect((await versions()).repository).toEqual(initial.repository)
  } finally { await rm(root,{recursive:true,force:true}) }
})
