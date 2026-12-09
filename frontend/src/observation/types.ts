/**
 * 真实浏览器偏移 × 绘制对照 / 复测领取 领域模型。
 *
 * 所有“真实观测”都来自图册页面里的 PerformanceObserver（layout-shift / paint /
 * element）与 DOM 变更观察，按文档（docId）严格隔离；手工录入的布局偏移分数
 * （layout 模块的 EntryRow）永远是 manual 来源，不会被当作浏览器观测证据。
 */

/** 变化归因：auto = 无近期输入（迟到本地横幅定时器）；click = 点按钮后才发生；input = 其他近期输入。 */
export type TriggerSource = 'auto' | 'click' | 'input'

export type ObservationKind = 'shift' | 'paint' | 'element-paint' | 'mutation' | 'session'

export interface ObservationRect {
  x: number
  y: number
  width: number
  height: number
}

/** 图册探针写入 localStorage 的一条真实观测记录（每个记录一个键，避免多标签并发追加互相覆盖）。 */
export interface BrowserObservation {
  id: string
  kind: ObservationKind
  docId: string
  docName: string
  url: string
  viewport: { width: number; height: number }
  sessionId: string
  /** 同名位置，例如“顶部横幅位”；跨图册同名但 docId 不同。 */
  position: string | null
  slot: string | null
  selector: string | null
  trigger: TriggerSource
  /** LayoutShiftEntry.hadRecentInput 原样保留，用于归因核对。 */
  hadRecentInput: boolean | null
  /** LayoutShiftEntry.value（真实 CLS 分量）。 */
  score: number | null
  cumulativeScore: number | null
  entryName: string
  paintName: string | null
  /** 位置绘制证据的采集方式：Element Timing API 或双 rAF 帧确认（真实绘制帧 + 实测矩形）。 */
  paintMethod?: 'element-timing' | 'raf-frame' | null
  element: string | null
  /** performance.now() 时间轴。 */
  startTime: number
  wallTime: string
  wallClock: number
  fromRect: ObservationRect | null
  toRect: ObservationRect | null
  sourceTags: string[]
  visibility: 'visible' | 'hidden' | null
  changeType: string | null
  detail: string | null
  clickMarker: { at: number; label: string } | null
}

export interface DocPosition {
  position: string
  slot: string
}

export interface ObsDocument {
  docId: string
  name: string
  /** 相对于站点根的页面路径。 */
  path: string
  role: string
  description: string
  positions: DocPosition[]
  mobileViewport: { width: number; height: number }
}

export type ClaimStatus = 'active' | 'completed' | 'expired'

export type RequirementStatus =
  | 'missing-shift'
  | 'missing-paint'
  | 'ready'
  | 'matched'

/** 领取后按“文档 + 同名位置”展开的复测清单条目。 */
export interface ClaimRequirement {
  position: string
  slot: string | null
  shiftIds: string[]
  paintIds: string[]
  status: RequirementStatus
}

export interface ClaimHistoryEntry {
  at: number
  type: string
  message: string
}

/** 一轮复测领取（旧轮失效后按原证据启动的新检查 = round+1 并挂 parentClaimId）。 */
export interface RetestClaim {
  id: string
  round: number
  parentClaimId: string | null
  /** 回写目标：paint 模块 EntryRow.id（绘制事件的复测清单）。 */
  paintRowId: number
  paintRegNo: string
  paintTitle: string
  /** 领取绑定的原图册文档；任何补充证据都必须同 docId。 */
  docId: string
  docName: string
  position: string
  retester: string
  status: ClaimStatus
  createdAt: number
  claimedAt: number
  /** 复测资格到期时间（claimedAt + ttlMs）。 */
  expiresAt: number
  /** 第一笔确实观察到的偏移记录 id（原证据，跨轮携带）。 */
  claimedShiftId: string
  /** 已采纳的同文档观测证据 id。 */
  evidenceIds: string[]
  requirements: ClaimRequirement[]
  backgroundedAt: number | null
  completedAt: number | null
  supersededBy: string | null
  reopenCount: number
  history: ClaimHistoryEntry[]
}

export interface ChecklistItem {
  position: string
  slot: string | null
  docId: string
  docName: string
  shiftObservationId: string | null
  shiftScore: number | null
  shiftTrigger: TriggerSource | null
  shiftHadRecentInput: boolean | null
  shiftAt: string | null
  paintObservationId: string | null
  paintAt: string | null
  status: 'pending' | 'matched'
  updatedAt: number
}

/** 回写到绘制事件行的复测清单（同时镜像 JSON 到 paint 行的“复测清单”字段）。 */
export interface PaintChecklist {
  paintRowId: number
  paintRegNo: string
  items: ChecklistItem[]
  updatedAt: number
}

export interface AuditEvent {
  id: string
  at: number
  type: string
  message: string
  claimId: string | null
  docId: string | null
}

export interface RetestSettings {
  /** 单轮复测资格有效期（毫秒）。 */
  ttlMs: number
}

export interface RetestFile {
  version: number
  seq: number
  settings: RetestSettings
  claims: RetestClaim[]
  checklists: Record<string, PaintChecklist>
  audit: AuditEvent[]
}

export interface ClaimVerdict {
  claim: RetestClaim
  expired: boolean
  completeable: boolean
  requirements: ClaimRequirement[]
  missing: { position: string; reason: 'shift' | 'paint' }[]
  now: number
}

export type ObsActionResult = { ok: boolean; message: string; claim?: RetestClaim }
