import { imageProviders, isImageProvider, type ImageProvider } from '../core/image-providers'
import { imageEndpoint, imageKeyHint, type ImageConfig } from '../forge/forge'
import { ImageServiceError } from '../forge/image-service'

type Saved = { provider: ImageProvider; model: string; baseURL: string; key?: string }
type State = { active: ImageProvider; providers: Partial<Record<ImageProvider, Saved>> }
type CredentialRecord = { kind: string; payload?: unknown }
export interface ImageCredentialStore {
  readRecord(key: string): Promise<CredentialRecord | undefined>
  modifyRecord(key: string, update: (current?: CredentialRecord) => Promise<CredentialRecord>): Promise<CredentialRecord | undefined>
}

const recordId = 'whale-pet/image-settings'
function decode(record?: CredentialRecord): State {
  if (!record) {
    const provider = process.env.WHALE_PET_IMAGE_PROVIDER
    return {active:isImageProvider(provider) ? provider : 'openai', providers:{}}
  }
  const state = record.payload as State | undefined
  if (record.kind !== 'grant' || !state || !isImageProvider(state.active) || !state.providers ||
    !Object.entries(state.providers).every(([id, cfg]) => isImageProvider(id) && cfg?.provider === id &&
      typeof cfg.model === 'string' && typeof cfg.baseURL === 'string' &&
      (cfg.key === undefined || typeof cfg.key === 'string')))
    throw new ImageServiceError('无法读取已保存的生图配置。')
  return state
}

export async function loadImageSettings(store?: ImageCredentialStore) {
  let state = decode(await store?.readRecord(recordId))
  function draft(source: State, provider: ImageProvider, url: string, input: string, model: string): Saved {
    const saved = source.providers[provider]
    // Pin an explicitly saved key to the resolved endpoint, including defaults from the launch environment.
    const baseURL = provider === 'openai' ? imageEndpoint(url).href : ''
    const key = input.trim() || (saved?.baseURL === baseURL ? saved.key : undefined)
    if (!key && provider === 'openai' && url && baseURL !== imageEndpoint().href)
      throw new ImageServiceError('更改兼容 API 地址时，请同时填写该地址的密钥。')
    if (!key && !process.env[imageProviders[provider].env])
      throw new ImageServiceError('请粘贴所选服务商的 API Key，或设置对应环境变量。')
    return {provider, model, baseURL:key ? baseURL : '', ...(key ? {key} : {})}
  }
  return {
    async refresh() {
      state = decode(await store?.readRecord(recordId))
    },
    async forget(provider: ImageProvider) {
      if (!store) throw new ImageServiceError('DSH 本地凭据服务不可用。')
      const result = await store.modifyRecord(recordId, async record => {
        const current = decode(record)
        const providers = {...current.providers}
        delete providers[provider]
        return {kind:'grant', payload:{active:current.active, providers}}
      })
      state = decode(result)
    },
    forProvider(provider: ImageProvider): ImageConfig { return state.providers[provider] ?? {provider} },
    active(): ImageConfig { return state.providers[state.active] ?? {provider:state.active} },
    previews() {
      return Object.fromEntries(Object.entries(state.providers).map(([id, cfg]) =>
        [id, {model:cfg.model, baseURL:cfg.baseURL, keyHint:imageKeyHint(cfg)}]))
    },
    draft(provider: ImageProvider, url: string, key: string) { return draft(state, provider, url, key, '') },
    async save(provider: ImageProvider, url: string, key: string, model: string, activate = true) {
      if (!store) throw new ImageServiceError('DSH 本地凭据服务不可用，无法保存密钥。')
      try {
        const result = await store.modifyRecord(recordId, async record => {
          const latest = decode(record)
          const cfg = draft(latest, provider, url, key, model.trim())
          return {kind:'grant', payload:{active:activate ? provider : latest.active, providers:{...latest.providers, [provider]:cfg}}}
        })
        if (!result) throw Error()
        state = decode(result)
        return state.providers[provider]!
      } catch (error) {
        if (error instanceof ImageServiceError) throw error
        throw new ImageServiceError('写入 DSH 本地凭据库失败，请检查凭据库是否可写。')
      }
    },
  }
}
