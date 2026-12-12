import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import { root } from './forge'

type Result = { png?: Uint8Array; invalid?: boolean; empty?: number }
let worker: Worker | undefined
let idle: NodeJS.Timeout | undefined
let queue = Promise.resolve()
let uploads = 0

// Serialize full-resolution decodes so simultaneous imports cannot each
// allocate their own decoder and pixel buffers. Release the worker after a burst.
function processOne(bytes: Buffer, frames?: number) {
  clearTimeout(idle)
  const current = worker ??= new Worker(join(root, 'companion', 'image-worker.cjs'), {execArgv: []})
  return new Promise<Result>((resolve, reject) => {
    const timeout = setTimeout(() => fail(Error('图片转换超时')), 15000)
    function cleanup() {
      clearTimeout(timeout)
      current.off('error', fail)
      current.off('exit', exited)
      current.off('message', done)
    }
    function fail(error: Error) {
      cleanup()
      worker = undefined
      void current.terminate()
      reject(error)
    }
    function exited() { fail(Error('图片处理进程已退出')) }
    function done(result: Result) {
      cleanup()
      current.unref()
      idle = setTimeout(() => {
        worker = undefined
        void current.terminate()
      }, 3000)
      idle.unref()
      if (result.invalid) reject(Error('无法读取动画，请检查图片是否完整'))
      else resolve(result)
    }
    current.once('error', fail)
    current.once('exit', exited)
    current.once('message', done)
    current.ref()
    try { current.postMessage({ bytes, frames }) }
    catch (e) { fail(e as Error) }
  })
}

export function processStrip(bytes: Buffer, frames?: number) {
  if (frames && uploads >= 3) return Promise.reject(Error('正在处理其他动画，请稍后重试'))
  if (frames) uploads++
  const task = queue.then(() => processOne(bytes, frames))
  queue = task.then(() => {}, () => {})
  return task.finally(() => { if (frames) uploads-- })
}
