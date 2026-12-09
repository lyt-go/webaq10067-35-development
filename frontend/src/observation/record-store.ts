import type { BrowserObservation } from './types'

/**
 * 真实观测记录存储。
 *
 * 探针页面（atlas.html / atlas-2.html / desk.html）与工作台同源，每条观测
 * 以独立 localStorage 键写入（perf-profile-desk:obs-rec:<id>）。这样两个图册
 * 标签页并发上报时不会发生“整表读-改-写”互相覆盖。工作台只读这组键。
 */
export const RECORD_PREFIX = 'perf-profile-desk:obs-rec:'
export const RECORD_CHANNEL = 'perf-profile-desk:obs-channel-v1'

export function readObservations(): BrowserObservation[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const result: BrowserObservation[] = []
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (!key || !key.startsWith(RECORD_PREFIX)) continue
      const raw = window.localStorage.getItem(key)
      if (!raw) continue
      try {
        result.push(JSON.parse(raw) as BrowserObservation)
      } catch {
        // 跳过损坏的单条记录
      }
    }
  } catch {
    return result
  }
  return result.sort((a, b) => a.wallClock - b.wallClock || a.startTime - b.startTime)
}

export function clearObservationRecords(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0
  const keys: string[] = []
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i)
    if (key && key.startsWith(RECORD_PREFIX)) keys.push(key)
  }
  for (const key of keys) window.localStorage.removeItem(key)
  notifyRecordChange()
  return keys.length
}

type Listener = () => void
const listeners = new Set<Listener>()

function notifyRecordChange(): void {
  listeners.forEach((fn) => {
    try {
      fn()
    } catch {
      /* 监听者异常不影响存储 */
    }
  })
}

let channel: BroadcastChannel | null = null
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(RECORD_CHANNEL)
    channel.onmessage = () => notifyRecordChange()
  }
} catch {
  channel = null
}

/** 订阅其它标签页写入的观测（storage 事件 + BroadcastChannel + 同页手动通知）。 */
export function subscribeObservations(listener: Listener): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key.startsWith(RECORD_PREFIX)) notifyRecordChange()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
