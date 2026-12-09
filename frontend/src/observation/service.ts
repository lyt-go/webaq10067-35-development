import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { OBS_DOCUMENTS, documentByDocId } from './documents'
import {
  attributionViolations,
  buildRequirements,
  evaluateClaim,
} from './evaluation'
import { clearObservationRecords, readObservations, subscribeObservations } from './record-store'
import {
  appendAudit,
  loadRetestFile,
  nextClaimId,
  persist,
  resetRetestFile,
} from './retest-store'
import type {
  BrowserObservation,
  ClaimVerdict,
  ChecklistItem,
  ObsActionResult,
  PaintChecklist,
  RetestClaim,
} from './types'

/**
 * 观测对照与复测领取的应用服务：
 * - 真实观测只来自探针写入的记录，服务本身不伪造任何浏览器观测；
 * - 领取绑定唯一文档 docId，补充证据严格同文档，跨文档（如同名的第二张图册）一律拦截；
 * - 领取 / 证据齐备 / 完成 / 失效 / 新轮次都会把偏移结果回写到绘制事件的复测清单。
 */

export interface ReopenResult extends ObsActionResult {
  verdict?: ClaimVerdict
}

export interface ObsSnapshot {
  records: BrowserObservation[]
  claims: RetestClaim[]
  checklists: Record<string, PaintChecklist>
  audit: ReturnType<typeof loadRetestFile>['audit']
  settings: { ttlMs: number }
  paintRows: EntryRow[]
  verdicts: Record<string, ClaimVerdict>
  violations: string[]
}

type ChangeListener = () => void
const changeListeners = new Set<ChangeListener>()

export function onChange(listener: ChangeListener): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

function notifyChange(): void {
  changeListeners.forEach((listener) => {
    try {
      listener()
    } catch {
      /* ignore */
    }
  })
}

function kindLabel(record: BrowserObservation): string {
  switch (record.kind) {
    case 'shift':
      return '布局偏移'
    case 'paint':
      return '首绘'
    case 'element-paint':
      return '位置绘制'
    case 'mutation':
      return 'DOM 变化'
    case 'session':
      return '会话状态'
    default:
      return record.kind
  }
}

function pickPaintRow(paintRows: EntryRow[], preferredId?: number | string): EntryRow | null {
  if (preferredId !== undefined && preferredId !== '') {
    const byId = paintRows.find((row) => Number(row.id) === Number(preferredId))
    if (byId) return byId
  }
  const fcp = paintRows.find((row) => String(row['事件类型'] ?? '') === 'FCP')
  return fcp ?? paintRows[0] ?? null
}

/** 把复测清单镜像到 paint 模块行的“复测清单”字段（JSON 字符串），供统一数据层/导出/外部核对。 */
function mirrorChecklistToPaintRow(checklist: PaintChecklist): void {
  const paintRows = listRows('paint')
  const index = paintRows.findIndex((row) => Number(row.id) === checklist.paintRowId)
  if (index < 0) return
  const compact = checklist.items.map((item) => ({
    位置: item.position,
    文档: item.docName,
    偏移记录: item.shiftObservationId,
    偏移分数: item.shiftScore,
    归因: item.shiftTrigger,
    绘制记录: item.paintObservationId,
    状态: item.status === 'matched' ? '已对照' : '待证据',
  }))
  const updated: EntryRow = { ...paintRows[index], 复测清单: JSON.stringify(compact) }
  const next = [...paintRows]
  next[index] = updated
  saveRows('paint', next)
}

/** 按领取当前的证据重算并落盘对应绘制事件的复测清单。 */
export function syncChecklistForClaim(claim: RetestClaim): PaintChecklist {
  const file = loadRetestFile()
  const records = readObservations()
  const verdict = evaluateClaim(claim, records)
  const key = String(claim.paintRowId)
  const previous = file.checklists[key]
  const items: ChecklistItem[] = previous ? [...previous.items] : []
  const now = Date.now()

  for (const req of verdict.requirements) {
    const shiftId = req.shiftIds[0] ?? null
    const paintId = req.paintIds[0] ?? null
    const shift = records.find((item) => item.id === shiftId) ?? null
    const paint = records.find((item) => item.id === paintId) ?? null
    const item: ChecklistItem = {
      position: req.position,
      slot: req.slot,
      docId: claim.docId,
      docName: claim.docName,
      shiftObservationId: shiftId,
      shiftScore: shift?.score ?? null,
      shiftTrigger: shift?.trigger ?? null,
      shiftHadRecentInput: shift?.hadRecentInput ?? null,
      shiftAt: shift?.wallTime ?? null,
      paintObservationId: paintId,
      paintAt: paint?.wallTime ?? null,
      status: shiftId && paintId ? 'matched' : 'pending',
      updatedAt: now,
    }
    const existingIndex = items.findIndex(
      (candidate) => candidate.docId === claim.docId && candidate.position === req.position,
    )
    if (existingIndex >= 0) items[existingIndex] = item
    else items.push(item)
  }

  const checklist: PaintChecklist = {
    paintRowId: claim.paintRowId,
    paintRegNo: claim.paintRegNo,
    items,
    updatedAt: now,
  }
  file.checklists[key] = checklist
  persist()
  mirrorChecklistToPaintRow(checklist)
  return checklist
}

/** 惰性处理：超过资格有效期的 active 领取翻为 expired；记录原图册后台事件。 */
function refreshDerivedState(): void {
  const file = loadRetestFile()
  const records = readObservations()
  const now = Date.now()
  let changed = false

  for (const claim of file.claims) {
    if (claim.status === 'active' && now >= claim.expiresAt) {
      claim.status = 'expired'
      claim.history.push({ at: now, type: 'expire', message: '复测资格超过有效期，旧轮不可继续完成先前对照' })
      appendAudit('claim-expired', `${claim.id}（第 ${claim.round} 轮）旧轮复测资格已失效`, {
        claimId: claim.id,
        docId: claim.docId,
      })
      changed = true
    }
    if (!claim.backgroundedAt) {
      const hidden = records
        .filter(
          (record) =>
            record.docId === claim.docId &&
            record.kind === 'session' &&
            record.visibility === 'hidden' &&
            record.wallClock >= claim.claimedAt - 1000,
        )
        .sort((a, b) => b.wallClock - a.wallClock)[0]
      if (hidden) {
        claim.backgroundedAt = hidden.wallClock
        claim.history.push({
          at: hidden.wallClock,
          type: 'background',
          message: `原文档 ${claim.docName} 切到后台（${hidden.wallTime}），证据收集以回到原文档后的真实观测为准`,
        })
        appendAudit('doc-background', `${claim.docName} 切到后台，领取 ${claim.id} 暂停在线证据收集`, {
          claimId: claim.id,
          docId: claim.docId,
        })
        changed = true
      }
    }
  }
  if (changed) persist()
}

export function getSnapshot(): ObsSnapshot {
  refreshDerivedState()
  const file = loadRetestFile()
  const records = readObservations()
  const verdicts: Record<string, ClaimVerdict> = {}
  for (const claim of file.claims) verdicts[claim.id] = evaluateClaim(claim, records)
  // 注意：存储层的 claims/audit/checklists 会被原地 unshift / 改键。
  // 这里返回浅拷贝的集合，保证 Vue computed 能按引用变化失效并刷新视图，
  // 而不是拿着同一个被原地修改的数组/对象缓存旧结果。
  return {
    records,
    claims: [...file.claims],
    checklists: { ...file.checklists },
    audit: [...file.audit],
    settings: { ...file.settings },
    paintRows: [...listRows('paint')],
    verdicts,
    violations: attributionViolations(records),
  }
}

export function getClaim(id: string): RetestClaim | undefined {
  return loadRetestFile().claims.find((claim) => claim.id === id)
}

export function listPaintRows(): EntryRow[] {
  return listRows('paint')
}

export function claimShift(input: {
  observationId: string
  paintRowId?: number | string
  retester?: string
  ttlMs?: number
}): ObsActionResult {
  const records = readObservations()
  const observation = records.find((record) => record.id === input.observationId)
  if (!observation) {
    return { ok: false, message: '找不到该真实观测记录，请先在对应图册页面完成一次真实观测' }
  }
  if (observation.kind !== 'shift') {
    return { ok: false, message: '只有真实浏览器 layout-shift 偏移记录可以领取复测，绘制/会话记录不能充当偏移' }
  }
  const doc = documentByDocId(observation.docId)
  if (!doc) return { ok: false, message: `未知文档标识 ${observation.docId}，拒绝归属` }

  const file = loadRetestFile()
  const duplicated = file.claims.find(
    (claim) => claim.claimedShiftId === observation.id && claim.status === 'active',
  )
  if (duplicated) {
    return {
      ok: true,
      message: `该笔偏移已被领取为 ${duplicated.id}（第 ${duplicated.round} 轮），可直接重开原领取`,
      claim: duplicated,
    }
  }

  const paintRow = pickPaintRow(listRows('paint'), input.paintRowId)
  if (!paintRow) {
    return { ok: false, message: '绘制事件模块中没有可回写的绘制事件，请先登记绘制事件' }
  }

  const retester = (input.retester ?? '').trim() || '复测员'
  const ttlMs = input.ttlMs && input.ttlMs > 0 ? input.ttlMs : file.settings.ttlMs
  const now = Date.now()
  const id = nextClaimId()
  const requirements = buildRequirements(observation.docId, records)
  const evidenceIds = Array.from(
    new Set([observation.id, ...requirements.flatMap((req) => [...req.shiftIds, ...req.paintIds])]),
  )
  const position = observation.position ?? doc.positions[0]?.position ?? '未命名位置'
  const paintRegNo = String(paintRow['登记编号'] ?? '')
  const paintTitle = `${String(paintRow['事件类型'] ?? '')} ${String(paintRow['涉及元素'] ?? '')}`.trim()

  const claim: RetestClaim = {
    id,
    round: 1,
    parentClaimId: null,
    paintRowId: Number(paintRow.id),
    paintRegNo,
    paintTitle,
    docId: observation.docId,
    docName: doc.name,
    position,
    retester,
    status: 'active',
    createdAt: now,
    claimedAt: now,
    expiresAt: now + ttlMs,
    claimedShiftId: observation.id,
    evidenceIds,
    requirements,
    backgroundedAt: null,
    completedAt: null,
    supersededBy: null,
    reopenCount: 0,
    history: [
      {
        at: now,
        type: 'claim',
        message: `${retester} 领取 ${doc.name}「${position}」第一笔确实观察到的偏移 ${observation.id}（真实分数 ${observation.score ?? '-'}，归因 ${observation.trigger}），回写目标绘制事件 ${paintRegNo}`,
      },
    ],
  }
  file.claims.unshift(claim)
  appendAudit('claim', `领取复测 ${id}：${doc.name} / ${position} / 偏移 ${observation.id}`, {
    claimId: id,
    docId: observation.docId,
  })
  persist()
  syncChecklistForClaim(claim)
  notifyChange()
  return {
    ok: true,
    message: `已领取 ${id}（第 1 轮，复测人 ${retester}），偏移结果已回写绘制事件 ${paintRegNo} 的复测清单`,
    claim,
  }
}

export function reopenClaim(id: string): ReopenResult {
  const file = loadRetestFile()
  const claim = file.claims.find((item) => item.id === id)
  if (!claim) return { ok: false, message: `没有找到领取单 ${id}` }

  const records = readObservations()
  const now = Date.now()
  if (claim.status === 'active' && now >= claim.expiresAt) {
    claim.status = 'expired'
    claim.history.push({ at: now, type: 'expire', message: '重开时确认旧轮复测资格已经失效' })
    appendAudit('claim-expired', `${id} 重开时确认旧轮资格失效`, { claimId: id, docId: claim.docId })
  }
  claim.reopenCount += 1
  claim.history.push({ at: now, type: 'reopen', message: `重开原领取 ${id}：按 ${claim.docName} 的当前真实证据重新核对先前对照` })
  claim.requirements = buildRequirements(claim.docId, records)
  persist()

  const verdict = evaluateClaim(claim, records, now)
  notifyChange()
  if (verdict.expired) {
    return { ok: true, message: `${id} 旧轮（第 ${claim.round} 轮）复测资格已失效，可按已取得的原证据启动一次新检查`, claim, verdict }
  }
  if (verdict.completeable) {
    return { ok: true, message: `${id} 原文档证据已齐备，当前仍可完成先前对照`, claim, verdict }
  }
  const missingText = verdict.missing
    .map((item) => `${item.position}${item.reason === 'shift' ? '缺偏移' : '缺绘制证据'}`)
    .join('、')
  return { ok: true, message: `${id} 尚不能完成对照，缺少：${missingText}；请回到${claim.docName}取得剩余位置的真实绘制证据`, claim, verdict }
}

export function completeClaim(id: string): ObsActionResult {
  const file = loadRetestFile()
  const claim = file.claims.find((item) => item.id === id)
  if (!claim) return { ok: false, message: `没有找到领取单 ${id}` }
  if (claim.status === 'completed') return { ok: false, message: `${id} 先前对照已经完成，无需重复完成` }

  const records = readObservations()
  const verdict = evaluateClaim(claim, records)
  const now = Date.now()
  if (claim.status === 'expired' || verdict.expired) {
    claim.status = 'expired'
    persist()
    return { ok: false, message: `${id} 旧轮复测资格已经失效，不能续办；请按取得的原证据启动一次新检查` }
  }
  if (!verdict.completeable) {
    const missingText = verdict.missing
      .map((item) => `${item.position}${item.reason === 'shift' ? '缺真实偏移' : '缺真实绘制证据'}`)
      .join('、')
    return { ok: false, message: `证据未齐，不能完成先前对照：${missingText}（跨文档证据不得补充）` }
  }

  claim.status = 'completed'
  claim.completedAt = now
  claim.requirements = verdict.requirements.map((req) => ({ ...req, status: 'matched' as const }))
  claim.history.push({
    at: now,
    type: 'complete',
    message: `完成先前对照：${claim.docName} 全部 ${claim.requirements.length} 个同名位置均有同文档真实偏移与绘制证据，结果回写 ${claim.paintRegNo}`,
  })
  appendAudit('claim-complete', `${id} 完成 ${claim.docName} 的偏移×绘制对照并回写 ${claim.paintRegNo}`, {
    claimId: id,
    docId: claim.docId,
  })
  persist()
  syncChecklistForClaim(claim)
  notifyChange()
  return { ok: true, message: `${id} 先前对照已完成，偏移与绘制对照结果已回写 ${claim.paintRegNo} 复测清单` }
}

/** 运维/复测台操作：主动判定旧轮资格到期（也可由 TTL 自然到期触发）。 */
export function expireClaim(id: string): ObsActionResult {
  const file = loadRetestFile()
  const claim = file.claims.find((item) => item.id === id)
  if (!claim) return { ok: false, message: `没有找到领取单 ${id}` }
  if (claim.status === 'completed') return { ok: false, message: '已完成的领取不能标记失效' }
  const now = Date.now()
  claim.status = 'expired'
  claim.expiresAt = Math.min(claim.expiresAt, now - 1)
  claim.history.push({ at: now, type: 'expire', message: '复测台判定本轮复测资格失效（原浏览器后台/超时）' })
  appendAudit('claim-expire-force', `${id} 被判定旧轮复测资格失效`, { claimId: id, docId: claim.docId })
  persist()
  notifyChange()
  return { ok: true, message: `${id} 旧轮资格已失效，可以按原证据启动新检查`, claim }
}

/**
 * 旧轮失效后，按取得的“原图册原证据”启动一次新检查（新轮次）。
 * 新领取严格继承旧领取绑定的 docId 与已采纳的同文档证据，绝不带入第二张图册等其它文档证据。
 */
export function startNewRound(oldId: string): ObsActionResult {
  const file = loadRetestFile()
  const old = file.claims.find((item) => item.id === oldId)
  if (!old) return { ok: false, message: `没有找到原领取 ${oldId}` }
  if (old.status === 'completed') return { ok: false, message: `${oldId} 的对照已完成，不需要启动新检查` }

  const existing = file.claims.find((item) => item.parentClaimId === old.id)
  if (existing) {
    return { ok: true, message: `已按原证据启动过新检查 ${existing.id}（第 ${existing.round} 轮），请重开该领取`, claim: existing }
  }
  const now = Date.now()
  if (old.status !== 'expired' && now < old.expiresAt) {
    return { ok: false, message: `${old.id} 旧轮资格仍在有效期内，若原证据已齐可直接完成先前对照，无需启动新检查` }
  }

  const records = readObservations()
  const carriedEvidenceIds = old.evidenceIds.filter((evidenceId) => {
    const record = records.find((item) => item.id === evidenceId)
    return !record || record.docId === old.docId
  })
  const newId = nextClaimId()
  const ttlMs = file.settings.ttlMs
  const fresh: RetestClaim = {
    id: newId,
    round: old.round + 1,
    parentClaimId: old.id,
    paintRowId: old.paintRowId,
    paintRegNo: old.paintRegNo,
    paintTitle: old.paintTitle,
    docId: old.docId,
    docName: old.docName,
    position: old.position,
    retester: old.retester,
    status: 'active',
    createdAt: now,
    claimedAt: now,
    expiresAt: now + ttlMs,
    claimedShiftId: old.claimedShiftId,
    evidenceIds: Array.from(new Set([old.claimedShiftId, ...carriedEvidenceIds])),
    requirements: buildRequirements(old.docId, records),
    backgroundedAt: old.backgroundedAt,
    completedAt: null,
    supersededBy: null,
    reopenCount: 0,
    history: [
      {
        at: now,
        type: 'new-round',
        message: `旧轮 ${old.id} 复测资格失效；按原图册「${old.docName}」已取得的原证据（含第一笔偏移 ${old.claimedShiftId}）启动第 ${old.round + 1} 轮新检查，不引入其它文档证据`,
      },
    ],
  }
  old.status = 'expired'
  old.supersededBy = newId
  old.history.push({ at: now, type: 'superseded', message: `旧轮资格失效，由新检查 ${newId}（第 ${fresh.round} 轮）接续` })

  file.claims.unshift(fresh)
  appendAudit('new-round', `按原证据启动新检查 ${newId}，接续失效旧轮 ${old.id}`, {
    claimId: newId,
    docId: old.docId,
  })
  persist()
  syncChecklistForClaim(fresh)
  notifyChange()
  return { ok: true, message: `已按${old.docName}的原证据启动新检查 ${newId}（第 ${fresh.round} 轮）`, claim: fresh }
}

/** 向领取补充一条观测证据；跨文档（如用第二张图册首绘补充原图册）一律拒绝并留痕。 */
export function supplementClaim(claimId: string, observationId: string): ObsActionResult {
  const file = loadRetestFile()
  const claim = file.claims.find((item) => item.id === claimId)
  if (!claim) return { ok: false, message: `没有找到领取单 ${claimId}` }
  const records = readObservations()
  const observation = records.find((item) => item.id === observationId)
  if (!observation) return { ok: false, message: '要补充的观测记录不存在，请先刷新观测' }
  if (claim.status === 'completed') return { ok: false, message: `${claimId} 已完成对照，不能再补充证据` }

  const now = Date.now()
  if (observation.docId !== claim.docId) {
    const message =
      `跨文档证据拦截：${observation.docName}（${observation.docId}）的${kindLabel(observation)}` +
      `不能补充到 ${claim.id} 对${claim.docName}（${claim.docId}）的复测——同一次复核并发遇到两个文档，` +
      `即使位置同名（${observation.position ?? claim.position}），也不能用第二张图册的首绘/绘制补充原图册的领取`
    claim.history.push({ at: now, type: 'supplement-rejected', message })
    appendAudit('supplement-rejected', message, { claimId, docId: observation.docId })
    persist()
    notifyChange()
    return { ok: false, message, claim }
  }

  if (claim.evidenceIds.includes(observation.id)) {
    return { ok: true, message: `证据 ${observation.id} 已在 ${claim.id} 清单中`, claim }
  }
  claim.evidenceIds.push(observation.id)
  claim.history.push({
    at: now,
    type: 'supplement-accepted',
    message: `采纳同文档证据 ${observation.id}（${kindLabel(observation)} / ${observation.position ?? '-'}）`,
  })
  appendAudit('supplement-accepted', `${claim.id} 采纳同文档证据 ${observation.id}`, {
    claimId,
    docId: claim.docId,
  })
  claim.requirements = buildRequirements(claim.docId, records)
  persist()
  syncChecklistForClaim(claim)
  notifyChange()
  return { ok: true, message: `已把${observation.docName}的${kindLabel(observation)} ${observation.id} 补充进 ${claim.id}`, claim }
}

export function setTtlMs(ttlMs: number): ObsActionResult {
  if (!ttlMs || ttlMs < 5_000) return { ok: false, message: '资格有效期不能短于 5 秒' }
  const file = loadRetestFile()
  file.settings.ttlMs = ttlMs
  persist()
  appendAudit('settings', `复测资格有效期调整为 ${Math.round(ttlMs / 1000)} 秒`)
  notifyChange()
  return { ok: true, message: `复测资格有效期已设为 ${Math.round(ttlMs / 1000)} 秒` }
}

/** 手动把某个绘制事件关联的所有领取结果重新回写一遍。 */
export function writeBackPaintRow(paintRowId: number | string): ObsActionResult {
  const paintRow = listRows('paint').find((row) => Number(row.id) === Number(paintRowId))
  if (!paintRow) return { ok: false, message: `没有找到绘制事件 ${paintRowId}` }
  const file = loadRetestFile()
  const linked = file.claims.filter((claim) => Number(claim.paintRowId) === Number(paintRowId))
  if (!linked.length) {
    return { ok: false, message: `绘制事件 ${String(paintRow['登记编号'] ?? paintRowId)} 还没有复测领取，暂无可回写的偏移结果` }
  }
  let checklist: PaintChecklist | null = null
  for (const claim of linked) checklist = syncChecklistForClaim(claim)
  notifyChange()
  return { ok: true, message: `已把 ${linked.length} 个领取的真实偏移对照结果回写到 ${String(paintRow['登记编号'] ?? paintRowId)} 复测清单` }
}

export function resetObservationWorkspace(): ObsActionResult {
  const removedRecords = clearObservationRecords()
  resetRetestFile()
  const paintRows = listRows('paint')
  const stripped = paintRows.map((row) => {
    const next: EntryRow = { ...row }
    delete next['复测清单']
    return next
  })
  saveRows('paint', stripped)
  appendAudit('reset', `观测工作台已重置：清除 ${removedRecords} 条真实观测与全部领取/清单`)
  notifyChange()
  return { ok: true, message: `观测数据已重置（清除 ${removedRecords} 条探针观测）` }
}

export interface PerfObsApi {
  version: number
  documents: typeof OBS_DOCUMENTS
  records: () => BrowserObservation[]
  snapshot: () => ObsSnapshot
  claims: () => RetestClaim[]
  claimShift: typeof claimShift
  reopenClaim: typeof reopenClaim
  completeClaim: typeof completeClaim
  expireClaim: typeof expireClaim
  startNewRound: typeof startNewRound
  supplementClaim: typeof supplementClaim
  setTtlMs: typeof setTtlMs
  writeBackPaintRow: typeof writeBackPaintRow
  resetWorkspace: typeof resetObservationWorkspace
  subscribe: (listener: ChangeListener) => () => void
}

let installed = false
export function installWindowApi(): PerfObsApi {
  const api: PerfObsApi = {
    version: 1,
    documents: OBS_DOCUMENTS,
    records: readObservations,
    snapshot: getSnapshot,
    claims: () => loadRetestFile().claims,
    claimShift,
    reopenClaim,
    completeClaim,
    expireClaim,
    startNewRound,
    supplementClaim,
    setTtlMs,
    writeBackPaintRow,
    resetWorkspace: resetObservationWorkspace,
    subscribe: onChange,
  }
  if (typeof window !== 'undefined') {
    ;(window as Window & { __PERF_OBS__?: PerfObsApi }).__PERF_OBS__ = api
    if (!installed) {
      installed = true
      // 探针记录来自其它标签页时，也触发工作台刷新。
      subscribeObservations(() => notifyChange())
    }
  }
  return api
}
