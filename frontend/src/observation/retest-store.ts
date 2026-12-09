import { DEFAULT_CLAIM_TTL_MS } from './documents'
import type { AuditEvent, RetestFile, RetestClaim, PaintChecklist } from './types'

/**
 * 复测领取 / 复测清单 / 审计轨迹的持久化（工作台侧唯一写者）。
 * 与探针写入的逐条观测键分开，避免跨页面互相覆盖。
 */
const RETEST_KEY = 'perf-profile-desk:retest-v1'

const FALLBACK_FILE: RetestFile = {
  version: 1,
  seq: 0,
  settings: { ttlMs: DEFAULT_CLAIM_TTL_MS },
  claims: [],
  checklists: {},
  audit: [],
}

let cache: RetestFile | null = null

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function loadRetestFile(): RetestFile {
  if (cache) return cache
  if (typeof window === 'undefined' || !window.localStorage) {
    cache = clone(FALLBACK_FILE)
    return cache
  }
  const raw = window.localStorage.getItem(RETEST_KEY)
  if (!raw) {
    cache = clone(FALLBACK_FILE)
    persist()
    return cache
  }
  try {
    const parsed = JSON.parse(raw) as Partial<RetestFile>
    cache = {
      version: 1,
      seq: Number(parsed.seq) || 0,
      settings: { ttlMs: Number(parsed.settings?.ttlMs) || DEFAULT_CLAIM_TTL_MS },
      claims: Array.isArray(parsed.claims) ? (parsed.claims as RetestClaim[]) : [],
      checklists: (parsed.checklists as Record<string, PaintChecklist>) ?? {},
      audit: Array.isArray(parsed.audit) ? (parsed.audit as AuditEvent[]) : [],
    }
  } catch {
    cache = clone(FALLBACK_FILE)
    persist()
  }
  return cache
}

export function persist(): void {
  if (!cache || typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(RETEST_KEY, JSON.stringify(cache))
}

export function resetRetestFile(): RetestFile {
  cache = clone(FALLBACK_FILE)
  persist()
  return cache
}

export function retestStorageKey(): string {
  return RETEST_KEY
}

let auditSeq = 0
export function appendAudit(type: string, message: string, extra?: { claimId?: string | null; docId?: string | null }): AuditEvent {
  const file = loadRetestFile()
  auditSeq += 1
  const event: AuditEvent = {
    id: `audit-${Date.now().toString(36)}-${file.seq}-${auditSeq}`,
    at: Date.now(),
    type,
    message,
    claimId: extra?.claimId ?? null,
    docId: extra?.docId ?? null,
  }
  file.audit.unshift(event)
  if (file.audit.length > 200) file.audit.splice(200)
  persist()
  return event
}

export function nextClaimId(): string {
  const file = loadRetestFile()
  file.seq += 1
  persist()
  return `CLAIM-${String(file.seq).padStart(4, '0')}`
}
