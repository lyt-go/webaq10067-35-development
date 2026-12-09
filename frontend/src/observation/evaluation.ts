import { documentByDocId } from './documents'
import type {
  BrowserObservation,
  ClaimRequirement,
  ClaimVerdict,
  RetestClaim,
  TriggerSource,
} from './types'

/** 严格按文档 + 同名位置取真实证据；跨文档的同名记录永远不会进入这里。 */
export function evidenceForPosition(
  docId: string,
  position: string,
  records: BrowserObservation[],
): { shifts: BrowserObservation[]; paints: BrowserObservation[] } {
  const sameDoc = records.filter((record) => record.docId === docId)
  const shifts = sameDoc
    .filter((record) => record.kind === 'shift' && record.position === position)
    .sort((a, b) => a.wallClock - b.wallClock)
  const paints = sameDoc
    .filter((record) => record.kind === 'element-paint' && record.position === position)
    .sort((a, b) => a.wallClock - b.wallClock)
  return { shifts, paints }
}

/** 文档级首绘（FCP / FP），只作为该文档首绘基线展示，不能替代位置级绘制证据。 */
export function documentFirstPaint(docId: string, records: BrowserObservation[]): BrowserObservation | null {
  const paints = records
    .filter(
      (record) =>
        record.docId === docId &&
        record.kind === 'paint' &&
        (record.paintName === 'first-contentful-paint' || record.paintName === 'first-paint'),
    )
    .sort((a, b) => a.startTime - b.startTime)
  return paints[0] ?? null
}

export function buildRequirements(docId: string, records: BrowserObservation[]): ClaimRequirement[] {
  const doc = documentByDocId(docId)
  const positions = doc?.positions ?? [{ position: '未知位置', slot: null }]
  return positions.map(({ position, slot }) => {
    const { shifts, paints } = evidenceForPosition(docId, position, records)
    const status: ClaimRequirement['status'] =
      shifts.length > 0 && paints.length > 0
        ? 'ready'
        : shifts.length > 0
          ? 'missing-paint'
          : 'missing-shift'
    return {
      position,
      slot,
      shiftIds: shifts.map((item) => item.id),
      paintIds: paints.map((item) => item.id),
      status,
    }
  })
}

/** 重新计算领取的对照完成度与资格状态（不写存储）。 */
export function evaluateClaim(claim: RetestClaim, records: BrowserObservation[], now: number = Date.now()): ClaimVerdict {
  const requirements = claim.requirements.length
    ? claim.requirements.map((req) => {
        const fresh = buildRequirements(claim.docId, records).find(
          (item) => item.position === req.position,
        )
        if (!fresh) return req
        return { ...req, shiftIds: fresh.shiftIds, paintIds: fresh.paintIds, status: fresh.status }
      })
    : buildRequirements(claim.docId, records)

  const expired = claim.status === 'expired' || now >= claim.expiresAt
  const missing: ClaimVerdict['missing'] = []
  for (const req of requirements) {
    if (!req.shiftIds.length) missing.push({ position: req.position, reason: 'shift' })
    else if (!req.paintIds.length) missing.push({ position: req.position, reason: 'paint' })
  }
  const completeable = claim.status === 'active' && !expired && missing.length === 0
  return { claim, expired, completeable, requirements, missing, now }
}

export function triggerLabel(trigger: TriggerSource, hadRecentInput: boolean | null): string {
  if (trigger === 'click') return '点按钮后发生'
  if (trigger === 'auto') return hadRecentInput ? '无点击定时器触发' : '无近期输入 · 自动'
  return '近期输入后发生'
}

export function formatClock(isoOrMs: string | number | null | undefined): string {
  if (isoOrMs === null || isoOrMs === undefined || isoOrMs === '') return '-'
  if (typeof isoOrMs === 'number') {
    const d = new Date(isoOrMs)
    return Number.isNaN(d.getTime()) ? String(isoOrMs) : d.toLocaleString('zh-CN', { hour12: false })
  }
  const d = new Date(isoOrMs)
  return Number.isNaN(d.getTime()) ? isoOrMs : d.toLocaleString('zh-CN', { hour12: false })
}

/**
 * 归因一致性核对：真实自动偏移必须带着 hadRecentInput=false；
 * 标记为点击的变化必须能在记录上找到点击标记。返回违规说明（空数组 = 全部归因可追溯）。
 */
export function attributionViolations(records: BrowserObservation[]): string[] {
  const issues: string[] = []
  for (const record of records) {
    if (record.kind === 'shift' && record.trigger === 'auto' && record.hadRecentInput === true) {
      issues.push(`偏移 ${record.id} 标记为无近期输入，但浏览器报告 hadRecentInput=true`)
    }
    if (record.trigger === 'click' && !record.clickMarker) {
      issues.push(`记录 ${record.id} 标记为按钮触发，但缺少点击标记`)
    }
  }
  return issues
}
