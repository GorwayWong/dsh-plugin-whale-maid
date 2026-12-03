export const imageProviders = {
  openai: {
    endpoint: 'https://api.openai.com/v1',
    name: 'OpenAI · GPT Image', model: 'gpt-image-1.5', env: 'OPENAI_API_KEY',
    keys: 'https://platform.openai.com/api-keys', docs: 'https://developers.openai.com/api/docs/guides/image-generation',
  },
  gemini: {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/',
    name: 'Google · Nano Banana', model: 'gemini-3.1-flash-image', env: 'GEMINI_API_KEY',
    keys: 'https://aistudio.google.com/apikey', docs: 'https://ai.google.dev/gemini-api/docs/image-generation',
  },
  doubao: {
    endpoint: 'https://ark.cn-beijing.volces.com/api/v3/images/generations',
    name: '豆包 · Seedream', model: 'doubao-seedream-5-0-lite-260128', env: 'ARK_API_KEY',
    keys: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey', docs: 'https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh',
  },
  qwen: {
    endpoint: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
    name: '千问 · Qwen Image（北京）', model: 'qwen-image-2.0-pro', env: 'DASHSCOPE_API_KEY',
    keys: 'https://bailian.console.aliyun.com/?tab=model#/api-key', docs: 'https://help.aliyun.com/zh/model-studio/qwen-image-edit-api',
  },
} as const
export type ImageProvider = keyof typeof imageProviders
export function isImageProvider(id: unknown): id is ImageProvider {
  return typeof id === 'string' && Object.hasOwn(imageProviders, id)
}

export interface ImageDestination {
  service: string
  host: string
  model: string
  revision: number
}
