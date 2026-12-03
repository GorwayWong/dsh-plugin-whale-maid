import { expect, it } from 'vitest'
import { loadImageSettings, type ImageCredentialStore } from '../src/host/image-settings'

it('重启保留两家凭据，改地址不能沿用其他地址的密钥', async () => {
  let record: Awaited<ReturnType<ImageCredentialStore['readRecord']>>
  const store: ImageCredentialStore = {
    readRecord: async () => record,
    modifyRecord: async (_, update) => (record = await update(record)),
  }
  const first = await loadImageSettings(store)
  await first.save('openai', 'https://one.example/v1', 'abcd-fixture-1234', 'image')
  await first.save('doubao', '', 'test-doubao-5678', 'seedream')
  const second = await loadImageSettings(store)
  expect(second.active()).toMatchObject({provider:'doubao', model:'seedream'})
  expect(second.previews().openai).toEqual({baseURL:'https://one.example/v1',model:'image',keyHint:'abcd****1234'})
  expect(second.draft('openai','https://one.example/v1','').key).toBe('abcd-fixture-1234')
  await expect(second.save('openai','https://two.example/v1','','image')).rejects.toThrow('请同时填写')
  await second.save('openai','https://one.example/v1','','one-off',false)
  expect(second.forProvider('openai').model).toBe('one-off')
  expect(second.active().provider).toBe('doubao')
  await first.forget('openai')
  await second.refresh()
  expect(second.previews().openai).toBeUndefined()
  expect(second.active().key).toBe('test-doubao-5678')
})
