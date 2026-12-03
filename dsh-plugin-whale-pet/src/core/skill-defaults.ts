import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import catalog from '../../assets/skill-defaults/catalog.json'
import { checkSpec } from './model'
import { digest, root, skillPackId } from '../forge/forge'

const entries = new Map(catalog.flatMap(entry => entry.skills.map(name =>
  [skillPackId(name), {name, entry}] as const)))

export async function repositoryPack(id: string) {
  const match = entries.get(id)
  if (!match) return undefined
  const {name, entry} = match
  const spec = checkSpec({...entry, id})
  const bytes = await readFile(join(root, entry.sheet))
  if (bytes.readUInt32BE(16) !== spec.frames * bytes.readUInt32BE(20)) throw Error('仓库动画尺寸无效')
  const hash = digest(Buffer.concat([Buffer.from(JSON.stringify(spec)), bytes]))
  const binding = {pluginId:id, skills:[name], tools:[]}
  const url = 'api/whale-pet/version-sheet?' + new URLSearchParams({id,token:'default',revision:hash})
  return {pack:{...spec, origin:'codex' as const, original:true, url}, bytes, binding, hash}
}
