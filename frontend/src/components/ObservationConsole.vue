<template>
  <div class="obs-console" data-testid="observation-console">
    <div class="obs-toolbar">
      <div class="obs-toolbar-info">
        <h3>真实浏览器偏移 × 绘制对照</h3>
        <p>
          数据来自图册页面的 <code>PerformanceObserver</code> 真实观测，按文档隔离；
          手工填写的布局偏移分数不会进入对照证据。
        </p>
      </div>
      <div class="obs-toolbar-actions">
        <label class="ttl-picker">
          复测资格有效期
          <select
            data-testid="ttl-select"
            :value="ttlMs"
            @change="onTtlChange(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="preset in TTL_PRESETS" :key="preset.ms" :value="preset.ms">
              {{ preset.label }}
            </option>
          </select>
        </label>
        <button class="btn" type="button" data-testid="refresh-observations" @click="refresh">
          刷新观测
        </button>
        <button class="btn ghost" type="button" data-testid="reset-observations" @click="resetAll">
          清空观测与领取
        </button>
      </div>
    </div>

    <p v-if="message" class="obs-global-message" :class="message.ok ? 'is-ok' : 'is-error'" data-testid="observation-message">
      {{ message.text }}
    </p>

    <!-- 归因口径 -->
    <div class="attribution-legend" data-testid="attribution-legend">
      <span class="attr-badge auto">无近期输入 · 自动</span>
      <span class="attr-badge click">点按钮后发生</span>
      <span class="attr-badge input">其它近期输入</span>
      <span class="attr-badge manual">手工分数（仅登记，不作观测证据）</span>
      <span v-if="violations.length" class="attr-violation" data-testid="attribution-violations">
        归因异常：{{ violations.join('；') }}
      </span>
      <span v-else class="attr-ok" data-testid="attribution-consistent">归因核对一致：每条变化都可追溯到实际观察</span>
    </div>

    <!-- 文档卡片 -->
    <section class="obs-section" aria-label="观测文档">
      <h4>观测文档（同源于本站，观测写入本机存储）</h4>
      <div class="doc-grid">
        <article
          v-for="card in docCards"
          :key="card.doc.docId"
          class="doc-card"
          :data-testid="`doc-card-${card.doc.docId}`"
          :data-doc-id="card.doc.docId"
        >
          <div class="doc-card-head">
            <strong>{{ card.doc.name }}</strong>
            <span class="doc-role">{{ card.doc.role }}</span>
          </div>
          <p class="doc-desc">{{ card.doc.description }}</p>
          <dl class="doc-meta">
            <div><dt>页面</dt><dd><code>{{ card.doc.path }}</code></dd></div>
            <div><dt>视口</dt><dd>{{ card.doc.mobileViewport.width }}×{{ card.doc.mobileViewport.height }}</dd></div>
            <div><dt>真实偏移</dt><dd>{{ card.shiftCount }} 笔</dd></div>
            <div><dt>绘制证据</dt><dd>{{ card.paintCount }} 条</dd></div>
            <div>
              <dt>最近可见性</dt>
              <dd :data-testid="`doc-visibility-${card.doc.docId}`">{{ card.visibilityLabel }}</dd>
            </div>
            <div><dt>最近观测</dt><dd>{{ formatClock(card.lastAt) }}</dd></div>
          </dl>
          <div class="doc-actions">
            <a
              class="btn primary"
              :href="card.doc.path"
              target="_blank"
              rel="noopener"
              :data-testid="`open-doc-${card.doc.docId}`"
            >
              打开{{ card.doc.name }}
            </a>
            <a class="btn" :href="`${card.doc.path}?fast=1`" target="_blank" rel="noopener" :data-testid="`open-doc-fast-${card.doc.docId}`">
              快速时序打开
            </a>
          </div>
        </article>
      </div>
    </section>

    <!-- 真实偏移 × 绘制对照 -->
    <section class="obs-section" aria-label="偏移绘制对照">
      <h4>真实浏览器偏移与绘制对照（按文档 + 同名位置）</h4>
      <div class="table-scroll">
        <table class="data-table obs-table">
          <thead>
            <tr>
              <th>文档</th>
              <th>同名位置</th>
              <th>真实偏移分数</th>
              <th>偏移归因</th>
              <th>偏移时刻</th>
              <th>位置绘制证据</th>
              <th>文档首绘</th>
              <th>对照状态</th>
              <th>复测动作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in comparisonRows"
              :key="row.key"
              :data-testid="`compare-row-${row.doc.docId}-${positionSlug(row.position)}`"
              :data-doc-id="row.doc.docId"
              :data-position="row.position"
            >
              <td>
                <span class="doc-name">{{ row.doc.name }}</span>
                <code class="doc-id">{{ row.doc.docId }}</code>
              </td>
              <td class="position-cell">{{ row.position }}</td>
              <td>
                <span v-if="row.primaryShift" class="score-real" :data-testid="`shift-score-${row.doc.docId}-${positionSlug(row.position)}`">
                  {{ formatScore(row.primaryShift.score) }}
                </span>
                <span v-else class="muted">暂无真实偏移</span>
              </td>
              <td>
                <span
                  v-if="row.primaryShift"
                  class="attr-badge"
                  :class="row.primaryShift.trigger"
                  :data-testid="`shift-trigger-${row.doc.docId}-${positionSlug(row.position)}`"
                >
                  {{ triggerLabel(row.primaryShift.trigger, row.primaryShift.hadRecentInput) }}
                </span>
                <span v-else class="muted">-</span>
              </td>
              <td class="nowrap">{{ row.primaryShift ? formatClock(row.primaryShift.wallTime) : '-' }}</td>
              <td>
                <span v-if="row.primaryPaint" class="paint-real" :data-testid="`paint-evidence-${row.doc.docId}-${positionSlug(row.position)}`">
                  {{ paintLabel(row.primaryPaint) }} @{{ Math.round(row.primaryPaint.startTime) }}ms
                </span>
                <span v-else class="muted">缺位置绘制</span>
              </td>
              <td class="nowrap">{{ row.docFirstPaint ? `${row.docFirstPaint.paintName} @${Math.round(row.docFirstPaint.startTime)}ms` : '-' }}</td>
              <td>
                <span class="compare-status" :class="row.state" :data-testid="`compare-state-${row.doc.docId}-${positionSlug(row.position)}`">
                  {{ stateLabel(row.state) }}
                </span>
              </td>
              <td class="row-actions">
                <button
                  v-if="row.primaryShift"
                  class="link claim-link"
                  type="button"
                  :data-testid="`claim-button-${row.doc.docId}-${positionSlug(row.position)}`"
                  :data-claim-doc="row.doc.docId"
                  :data-claim-position="row.position"
                  @click="openClaimDialog(row)"
                >
                  领取复测
                </button>
                <span v-else class="muted">先观测到偏移再领取</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 同名位置跨文档提示 -->
      <div class="same-name-panel" data-testid="same-name-panel">
        <h5>同名位置 · 两个文档并发（证据不得互借）</h5>
        <div v-for="group in sameNameGroups" :key="group.position" class="same-name-row" :data-position="group.position">
          <strong>「{{ group.position }}」</strong>
          <span v-for="member in group.members" :key="member.docId" class="same-name-chip" :data-doc-id="member.docId">
            {{ member.docName }}：
            <em :class="member.hasShift ? 'has' : 'none'">{{ member.hasShift ? `偏移 ${formatScore(member.score)}` : '暂无偏移' }}</em>
            /
            <em :class="member.hasPaint ? 'has' : 'none'">{{ member.hasPaint ? '有绘制证据' : '缺绘制' }}</em>
          </span>
          <span class="same-name-rule">同名不等于同文档：第二张图册的首绘不能补充生产图册的领取。</span>
        </div>
      </div>
    </section>

    <!-- 复测领取 / 轮次 -->
    <section class="obs-section" aria-label="复测领取">
      <h4>复测领取与轮次（回写到绘制事件复测清单）</h4>
      <p v-if="!claimCards.length" class="empty-hint" data-testid="claims-empty">
        还没有领取单。先在上方对照行点击「领取复测」，把第一笔确实观察到的真实偏移绑定到绘制事件。
      </p>
      <div v-for="card in claimCards" :key="card.claim.id" class="claim-card" :data-testid="`claim-card-${card.claim.id}`">
        <header class="claim-card-head">
          <div>
            <strong :data-testid="`claim-id-${card.claim.id}`">{{ card.claim.id }}</strong>
            <span class="round-badge">第 {{ card.claim.round }} 轮</span>
            <span class="claim-status" :class="card.claim.status" :data-testid="`claim-status-${card.claim.id}`">
              {{ claimStatusText(card.claim, card.verdict) }}
            </span>
          </div>
          <div class="claim-card-actions">
            <button
              class="btn"
              type="button"
              :data-testid="`reopen-claim-${card.claim.id}`"
              @click="toggleClaim(card.claim.id)"
            >
              {{ openClaimId === card.claim.id ? '收起原领取' : '重开原领取' }}
            </button>
            <button
              v-if="card.claim.status !== 'completed'"
              class="btn ghost danger"
              type="button"
              :data-testid="`force-expire-${card.claim.id}`"
              @click="doExpire(card.claim.id)"
            >
              判定资格到期
            </button>
          </div>
        </header>
        <dl class="claim-meta">
          <div><dt>复测人</dt><dd>{{ card.claim.retester }}</dd></div>
          <div><dt>原文档</dt><dd>{{ card.claim.docName }}（{{ card.claim.docId }}）</dd></div>
          <div><dt>领取位置</dt><dd>{{ card.claim.position }}</dd></div>
          <div><dt>回写绘制事件</dt><dd>{{ card.claim.paintRegNo }} · {{ card.claim.paintTitle }}</dd></div>
          <div><dt>首笔偏移</dt><dd><code>{{ card.claim.claimedShiftId }}</code></dd></div>
          <div>
            <dt>资格截止</dt>
            <dd :data-testid="`claim-expires-${card.claim.id}`">
              {{ formatClock(card.claim.expiresAt) }}
              <span v-if="card.claim.status === 'active'" class="countdown">（剩余 {{ countdown(card.claim) }}）</span>
            </dd>
          </div>
          <div v-if="card.claim.supersededBy"><dt>接续新轮</dt><dd>{{ card.claim.supersededBy }}</dd></div>
          <div v-if="card.claim.parentClaimId"><dt>旧轮</dt><dd>{{ card.claim.parentClaimId }}</dd></div>
        </dl>

        <div v-if="openClaimId === card.claim.id" class="claim-detail" :data-testid="`claim-detail-${card.claim.id}`">
          <div
            class="verdict-banner"
            :class="verdictBannerClass(card.claim, card.verdict)"
            :data-testid="`claim-verdict-${card.claim.id}`"
          >
            {{ verdictText(card.claim, card.verdict) }}
          </div>

          <div v-if="feedback[card.claim.id]" class="claim-feedback" :class="feedback[card.claim.id].ok ? 'is-ok' : 'is-error'" :data-testid="`claim-message-${card.claim.id}`">
            {{ feedback[card.claim.id].text }}
          </div>

          <table class="data-table requirement-table">
            <thead>
              <tr><th>清单位置</th><th>真实偏移</th><th>真实绘制证据</th><th>条目状态</th></tr>
            </thead>
            <tbody>
              <tr
                v-for="req in card.verdict.requirements"
                :key="req.position"
                :data-testid="`requirement-${card.claim.id}-${positionSlug(req.position)}`"
                :data-position="req.position"
              >
                <td>{{ req.position }}</td>
                <td>
                  <template v-if="req.shiftIds.length">
                    <code>{{ req.shiftIds[0] }}</code>
                    <span class="muted">（{{ shiftScoreOf(req.shiftIds[0]) }} 分）</span>
                  </template>
                  <span v-else class="missing-text">缺真实偏移</span>
                </td>
                <td>
                  <template v-if="req.paintIds.length">
                    <code>{{ req.paintIds[0] }}</code>
                    <span class="muted">（{{ formatClock(paintTimeOf(req.paintIds[0])) }}）</span>
                  </template>
                  <span v-else class="missing-text">缺剩余位置真实绘制证据</span>
                </td>
                <td>
                  <span class="compare-status" :class="req.shiftIds.length && req.paintIds.length ? 'matched' : 'missing-paint'">
                    {{ req.shiftIds.length && req.paintIds.length ? '证据齐备' : req.shiftIds.length ? '缺绘制' : '缺偏移' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>

          <div class="claim-actions">
            <button
              v-if="card.claim.status === 'active' && card.verdict.completeable"
              class="btn primary"
              type="button"
              :data-testid="`complete-claim-${card.claim.id}`"
              @click="doComplete(card.claim.id)"
            >
              完成先前对照
            </button>
            <button
              v-if="card.claim.status !== 'completed' && card.verdict.expired"
              class="btn primary warn"
              type="button"
              :data-testid="`start-new-round-${card.claim.id}`"
              @click="doNewRound(card.claim.id)"
            >
              按取得的原证据启动一次新检查
            </button>
            <a
              v-if="card.claim.status === 'active' && !card.verdict.completeable && !card.verdict.expired"
              class="btn"
              :href="docPathOf(card.claim.docId)"
              target="_blank"
              rel="noopener"
              :data-testid="`back-to-doc-${card.claim.id}`"
            >
              回到{{ card.claim.docName }}取剩余位置证据
            </a>
          </div>

          <div class="supplement-box">
            <label class="supplement-label" :for="`supplement-select-${card.claim.id}`">
              补充观测证据（严格限定同文档；选择第二张图册记录会被拦截）
            </label>
            <div class="supplement-row">
              <select
                :id="`supplement-select-${card.claim.id}`"
                :data-testid="`supplement-select-${card.claim.id}`"
                v-model="supplementSelection[card.claim.id]"
              >
                <option value="">选择一条真实观测…</option>
                <option v-for="record in supplementOptions" :key="record.id" :value="record.id">
                  [{{ record.docName }}] {{ kindLabel(record.kind) }} · {{ record.position ?? record.entryName }} · {{ record.id }}
                </option>
              </select>
              <button
                class="btn"
                type="button"
                :data-testid="`supplement-button-${card.claim.id}`"
                @click="doSupplement(card.claim.id)"
              >
                补充证据
              </button>
            </div>
          </div>

          <ol class="claim-history" :data-testid="`claim-history-${card.claim.id}`">
            <li v-for="(entry, index) in [...card.claim.history].reverse()" :key="index">
              <time>{{ formatClock(entry.at) }}</time>
              <span>{{ entry.message }}</span>
            </li>
          </ol>
        </div>
      </div>
    </section>

    <!-- 绘制事件复测清单回写 -->
    <section class="obs-section" aria-label="绘制事件复测清单">
      <h4>绘制事件的复测清单（偏移结果回写）</h4>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>绘制事件</th><th>事件类型 / 元素</th><th>复测清单条目</th><th>回写</th></tr>
          </thead>
          <tbody>
            <tr v-for="paint in paintRows" :key="String(paint.id)" :data-testid="`paint-checklist-row-${paint.id}`">
              <td>{{ paint['登记编号'] }}<br /><span class="muted">{{ paint['发生时刻'] }}</span></td>
              <td>{{ paint['事件类型'] }} · {{ paint['涉及元素'] }}</td>
              <td>
                <template v-if="checklistOf(Number(paint.id))">
                  <ul class="checklist-items">
                    <li v-for="item in checklistOf(Number(paint.id))?.items" :key="`${item.docId}-${item.position}`" :data-testid="`checklist-item-${paint.id}-${positionSlug(item.position)}`">
                      <span class="compare-status" :class="item.status === 'matched' ? 'matched' : 'missing-paint'">
                        {{ item.status === 'matched' ? '已对照' : '待证据' }}
                      </span>
                      {{ item.docName }}「{{ item.position }}」
                      · 偏移 <code>{{ item.shiftObservationId ?? '—' }}</code>
                      <template v-if="item.shiftScore !== null">（{{ formatScore(item.shiftScore) }}，{{ triggerLabel(item.shiftTrigger ?? 'auto', item.shiftHadRecentInput) }}）</template>
                      · 绘制 <code>{{ item.paintObservationId ?? '—' }}</code>
                    </li>
                  </ul>
                </template>
                <span v-else class="muted">暂无领取回写；领取真实偏移后自动生成</span>
              </td>
              <td>
                <button class="link" type="button" :data-testid="`writeback-${paint.id}`" @click="doWriteBack(Number(paint.id))">
                  重新回写
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 原始真实观测流 -->
    <section class="obs-section" aria-label="原始观测记录">
      <h4>真实观测记录流（{{ records.length }} 条，最新在前）</h4>
      <div class="table-scroll obs-raw-scroll">
        <table class="data-table obs-table">
          <thead>
            <tr><th>时刻</th><th>文档</th><th>类型</th><th>位置</th><th>分数</th><th>归因</th><th>hadRecentInput</th><th>记录ID</th></tr>
          </thead>
          <tbody>
            <tr v-for="record in recentRecords" :key="record.id" :data-testid="`obs-row-${record.id}`">
              <td class="nowrap">{{ formatClock(record.wallTime) }}</td>
              <td>{{ record.docName }}<br /><code class="doc-id">{{ record.docId }}</code></td>
              <td>{{ kindLabel(record.kind) }}</td>
              <td>{{ record.position ?? '-' }}</td>
              <td>{{ record.score === null ? '-' : formatScore(record.score) }}</td>
              <td><span class="attr-badge" :class="record.trigger">{{ triggerLabel(record.trigger, record.hadRecentInput) }}</span></td>
              <td>{{ record.hadRecentInput === null ? '-' : String(record.hadRecentInput) }}</td>
              <td><code class="record-id">{{ record.id }}</code></td>
            </tr>
            <tr v-if="!recentRecords.length">
              <td colspan="8" class="empty-state">
                还没有真实观测：请以 375×812 打开「生产图册」，等待迟到本地横幅自动出现。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 审计轨迹 -->
    <section class="obs-section" aria-label="复核审计轨迹">
      <h4>复核动作审计（领取 / 跨文档拦截 / 失效 / 新轮 / 完成）</h4>
      <ol v-if="audit.length" class="audit-list" data-testid="audit-list">
        <li v-for="event in audit.slice(0, 30)" :key="event.id" :data-testid="`audit-${event.id}`">
          <time>{{ formatClock(event.at) }}</time>
          <span class="audit-type">{{ event.type }}</span>
          <span>{{ event.message }}</span>
        </li>
      </ol>
      <p v-else class="empty-hint" data-testid="audit-empty">暂无复核动作。</p>
    </section>

    <!-- 领取对话框 -->
    <div v-if="showClaimDialog && claimContext" class="modal-backdrop" data-testid="claim-modal">
      <form class="modal" data-testid="claim-dialog" @submit.prevent="submitClaim">
        <h3>领取真实偏移复测</h3>
        <p class="claim-dialog-context">
          {{ claimContext.docId === 'atlas-primary' ? '生产图册' : claimContext.docId === 'atlas-second' ? '第二张图册' : claimContext.docId }}
          「{{ claimContext.position }}」的真实布局偏移
          <strong>{{ claimContext.score === null ? '' : formatScore(claimContext.score) }}</strong>
          （记录 <code>{{ claimContext.observationId }}</code>）
        </p>
        <label class="create-field">
          <span>回写目标绘制事件（复测清单）</span>
          <select v-model="claimForm.paintRowId" data-testid="claim-paint-select" class="claim-select">
            <option v-for="paint in paintRows" :key="String(paint.id)" :value="Number(paint.id)">
              #{{ paint.id }} {{ paint['登记编号'] }} · {{ paint['事件类型'] }} · {{ paint['涉及元素'] }}（{{ paint.status }}）
            </option>
          </select>
        </label>
        <label class="create-field">
          <span>复测人</span>
          <input v-model="claimForm.retester" data-testid="claim-retester" placeholder="复测人姓名" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="claim-cancel" @click="showClaimDialog = false">取消</button>
          <button class="btn primary" type="submit" data-testid="confirm-claim">确认领取并回写清单</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { OBS_DOCUMENTS, TTL_PRESETS, positionSlug } from '@/observation/documents'
import { evidenceForPosition, evaluateClaim, formatClock, triggerLabel } from '@/observation/evaluation'
import { subscribeObservations } from '@/observation/record-store'
import {
  claimShift,
  completeClaim,
  expireClaim,
  getSnapshot,
  installWindowApi,
  onChange,
  reopenClaim,
  resetObservationWorkspace,
  setTtlMs,
  startNewRound,
  supplementClaim,
  writeBackPaintRow,
  type ObsSnapshot,
} from '@/observation/service'
import type { BrowserObservation, ClaimVerdict, RetestClaim } from '@/observation/types'

const props = defineProps<{ embedded?: boolean; focusModule?: 'layout' | 'paint' }>()
void props

const snapshot = ref<ObsSnapshot | null>(null)
const now = ref(Date.now())
const message = ref<{ ok: boolean; text: string } | null>(null)
const showClaimDialog = ref(false)
const claimContext = ref<{ observationId: string; docId: string; position: string; score: number | null } | null>(null)
const claimForm = ref<{ paintRowId: number | string; retester: string }>({ paintRowId: '', retester: '复测员' })
const openClaimId = ref<string | null>(null)
const supplementSelection = ref<Record<string, string>>({})
const feedback = ref<Record<string, { ok: boolean; text: string }>>({})

let tickTimer: number | undefined
let unsubscribeChange: (() => void) | undefined
let unsubscribeRecords: (() => void) | undefined

function refresh(): void {
  snapshot.value = getSnapshot()
}

function flash(ok: boolean, text: string): void {
  message.value = { ok, text }
}

function setClaimFeedback(id: string, ok: boolean, text: string): void {
  feedback.value = { ...feedback.value, [id]: { ok, text } }
}

const records = computed<BrowserObservation[]>(() => snapshot.value?.records ?? [])
const claims = computed<RetestClaim[]>(() => snapshot.value?.claims ?? [])
const verdicts = computed<Record<string, ClaimVerdict>>(() => snapshot.value?.verdicts ?? {})
const paintRows = computed(() => snapshot.value?.paintRows ?? [])
const checklists = computed(() => snapshot.value?.checklists ?? {})
const audit = computed(() => snapshot.value?.audit ?? [])
const violations = computed(() => snapshot.value?.violations ?? [])
const ttlMs = computed(() => snapshot.value?.settings.ttlMs ?? 30_000)

function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-'
  return Number(value).toFixed(4)
}

function kindLabel(kind: BrowserObservation['kind']): string {
  switch (kind) {
    case 'shift': return '布局偏移'
    case 'paint': return '首绘'
    case 'element-paint': return '位置绘制'
    case 'mutation': return 'DOM变化'
    case 'session': return '会话'
    default: return kind
  }
}

function paintLabel(record: BrowserObservation): string {
  if (record.paintMethod === 'raf-frame') return 'rAF帧确认绘制'
  if (record.paintMethod === 'element-timing' || record.paintName === 'element-timing') return 'Element Timing绘制'
  if (record.kind === 'paint') return record.paintName ?? '首绘'
  return record.paintName ?? '位置绘制'
}

const docCards = computed(() =>
  OBS_DOCUMENTS.map((doc) => {
    const docRecords = records.value.filter((record) => record.docId === doc.docId)
    const shifts = docRecords.filter((record) => record.kind === 'shift')
    const paints = docRecords.filter((record) => record.kind === 'paint' || record.kind === 'element-paint')
    const sessions = docRecords.filter((record) => record.kind === 'session')
    const latestSession = sessions.sort((a, b) => b.wallClock - a.wallClock)[0]
    const latest = docRecords.sort((a, b) => b.wallClock - a.wallClock)[0]
    const hiddenCount = sessions.filter((record) => record.visibility === 'hidden').length
    return {
      doc,
      shiftCount: shifts.length,
      paintCount: paints.length,
      lastAt: latest?.wallClock ?? null,
      visibilityLabel: latestSession
        ? `${latestSession.visibility === 'hidden' ? '后台/隐藏' : '可见'}${hiddenCount ? `（后台事件 ${hiddenCount}）` : ''}`
        : '尚无会话',
    }
  }),
)

interface ComparisonRow {
  key: string
  doc: (typeof OBS_DOCUMENTS)[number]
  position: string
  primaryShift: BrowserObservation | null
  primaryPaint: BrowserObservation | null
  docFirstPaint: BrowserObservation | null
  state: 'matched' | 'missing-paint' | 'missing-shift' | 'empty'
}

const comparisonRows = computed<ComparisonRow[]>(() => {
  const rows: ComparisonRow[] = []
  for (const doc of OBS_DOCUMENTS) {
    const docFirstPaint =
      records.value
        .filter(
          (record) =>
            record.docId === doc.docId &&
            record.kind === 'paint' &&
            (record.paintName === 'first-contentful-paint' || record.paintName === 'first-paint'),
        )
        .sort((a, b) => a.startTime - b.startTime)[0] ?? null
    for (const positionInfo of doc.positions) {
      const { shifts, paints } = evidenceForPosition(doc.docId, positionInfo.position, records.value)
      const primaryShift = shifts[0] ?? null
      const primaryPaint = paints[0] ?? null
      const state: ComparisonRow['state'] = primaryShift
        ? primaryPaint
          ? 'matched'
          : 'missing-paint'
        : 'missing-shift'
      rows.push({
        key: `${doc.docId}-${positionInfo.slot}`,
        doc,
        position: positionInfo.position,
        primaryShift,
        primaryPaint,
        docFirstPaint,
        state: primaryShift ? state : 'empty',
      })
    }
  }
  return rows
})

function stateLabel(state: ComparisonRow['state']): string {
  switch (state) {
    case 'matched': return '偏移与绘制已对照'
    case 'missing-paint': return '有偏移 · 缺位置绘制'
    case 'missing-shift': return '有绘制 · 缺真实偏移'
    default: return '暂无观测'
  }
}

const sameNameGroups = computed(() => {
  const names = new Set<string>()
  for (const doc of OBS_DOCUMENTS) for (const pos of doc.positions) names.add(pos.position)
  return [...names]
    .map((position) => {
      const members = OBS_DOCUMENTS.filter((doc) => doc.positions.some((pos) => pos.position === position)).map((doc) => {
        const row = comparisonRows.value.find((item) => item.doc.docId === doc.docId && item.position === position)
        return {
          docId: doc.docId,
          docName: doc.name,
          hasShift: Boolean(row?.primaryShift),
          hasPaint: Boolean(row?.primaryPaint),
          score: row?.primaryShift?.score ?? null,
        }
      })
      return { position, members }
    })
    .filter((group) => group.members.length > 1)
})

const claimCards = computed(() => {
  const snap = snapshot.value
  if (!snap) return []
  const nowMs = now.value
  return snap.claims.map((claim) => ({
    claim,
    verdict: snap.verdicts[claim.id] ?? evaluateClaim(claim, snap.records, nowMs),
  }))
})

const openClaim = computed(() => claimCards.value.find((card) => card.claim.id === openClaimId.value) ?? null)
void openClaim

const supplementOptions = computed(() =>
  records.value
    .filter((record) => ['shift', 'paint', 'element-paint', 'mutation'].includes(record.kind))
    .slice()
    .sort((a, b) => b.wallClock - a.wallClock)
    .slice(0, 60),
)

const recentRecords = computed(() => records.value.slice(-40).reverse())

function checklistOf(paintRowId: number) {
  return checklists.value[String(paintRowId)] ?? null
}

function shiftScoreOf(id: string): string {
  return formatScore(records.value.find((record) => record.id === id)?.score ?? null)
}

function paintTimeOf(id: string): number | string | null {
  const record = records.value.find((item) => item.id === id)
  return record ? record.wallTime : null
}

function docPathOf(docId: string): string {
  return OBS_DOCUMENTS.find((doc) => doc.docId === docId)?.path ?? '/observation'
}

function countdown(claim: RetestClaim): string {
  const remain = claim.expiresAt - now.value
  if (remain <= 0) return '已到期'
  const seconds = Math.ceil(remain / 1000)
  if (seconds >= 60) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
  return `${seconds} 秒`
}

function claimStatusText(claim: RetestClaim, verdict: ClaimVerdict): string {
  if (claim.status === 'completed') return '已完成对照'
  if (claim.status === 'expired' || verdict.expired) return '旧轮资格已失效'
  if (verdict.completeable) return '可完成先前对照'
  return '收集中 · 待原文档证据'
}

function verdictBannerClass(claim: RetestClaim, verdict: ClaimVerdict): string {
  if (claim.status === 'completed') return 'done'
  if (claim.status === 'expired' || verdict.expired) return 'expired'
  if (verdict.completeable) return 'ready'
  return 'waiting'
}

function verdictText(claim: RetestClaim, verdict: ClaimVerdict): string {
  if (claim.status === 'completed') {
    return `第 ${claim.round} 轮先前对照已完成：同文档全部位置的真实偏移与绘制证据已对照并回写 ${claim.paintRegNo}。`
  }
  if (claim.status === 'expired' || verdict.expired) {
    return `重开结果：第 ${claim.round} 轮原领取的复测资格已经失效，当前不能续办旧对照。请按已取得的原图册原证据启动一次新检查（新轮会继承首笔偏移与同文档证据，不会带入第二张图册证据）。`
  }
  if (verdict.completeable) {
    return `重开结果：回到${claim.docName}后已取得剩余位置的真实绘制证据，当前仍可完成先前对照，点击下方按钮完成并回写复测清单。`
  }
  const missing = verdict.missing
    .map((item) => `${item.position}（${item.reason === 'shift' ? '缺偏移' : '缺绘制证据'}）`)
    .join('、')
  return `重开结果：旧轮资格仍有效，但先前对照尚未齐备，缺少：${missing}。请回到${claim.docName}继续取得真实证据；跨文档同名记录不能补充。`
}

function openClaimDialog(row: ComparisonRow): void {
  if (!row.primaryShift) return
  claimContext.value = {
    observationId: row.primaryShift.id,
    docId: row.doc.docId,
    position: row.position,
    score: row.primaryShift.score,
  }
  const preferred = paintRows.value.find((paint) => String(paint['事件类型']) === 'FCP') ?? paintRows.value[0]
  claimForm.value = { paintRowId: preferred ? Number(preferred.id) : '', retester: '复测员' }
  showClaimDialog.value = true
}

function submitClaim(): void {
  if (!claimContext.value) return
  const result = claimShift({
    observationId: claimContext.value.observationId,
    paintRowId: claimForm.value.paintRowId,
    retester: claimForm.value.retester,
  })
  flash(result.ok, result.message)
  if (result.ok && result.claim) {
    showClaimDialog.value = false
    openClaimId.value = result.claim.id
    setClaimFeedback(result.claim.id, true, result.message)
  }
  refresh()
}

function toggleClaim(id: string): void {
  if (openClaimId.value === id) {
    openClaimId.value = null
    return
  }
  const result = reopenClaim(id)
  openClaimId.value = id
  setClaimFeedback(id, result.ok, result.message)
  flash(result.ok, result.message)
  refresh()
}

function doComplete(id: string): void {
  const result = completeClaim(id)
  setClaimFeedback(id, result.ok, result.message)
  flash(result.ok, result.message)
  refresh()
}

function doExpire(id: string): void {
  const result = expireClaim(id)
  setClaimFeedback(id, result.ok, result.message)
  flash(result.ok, result.message)
  refresh()
}

function doNewRound(id: string): void {
  const result = startNewRound(id)
  flash(result.ok, result.message)
  if (result.ok && result.claim) {
    openClaimId.value = result.claim.id
    setClaimFeedback(result.claim.id, true, result.message)
  } else {
    setClaimFeedback(id, false, result.message)
  }
  refresh()
}

function doSupplement(id: string): void {
  const observationId = supplementSelection.value[id]
  if (!observationId) {
    setClaimFeedback(id, false, '请先在下拉框选择一条要补充的真实观测记录')
    return
  }
  const result = supplementClaim(id, observationId)
  setClaimFeedback(id, result.ok, result.message)
  flash(result.ok, result.message)
  refresh()
}

function doWriteBack(paintRowId: number): void {
  const result = writeBackPaintRow(paintRowId)
  flash(result.ok, result.message)
  refresh()
}

function onTtlChange(value: string): void {
  const result = setTtlMs(Number(value))
  flash(result.ok, result.message)
  refresh()
}

function resetAll(): void {
  const result = resetObservationWorkspace()
  openClaimId.value = null
  supplementSelection.value = {}
  feedback.value = {}
  flash(result.ok, result.message)
  refresh()
}

onMounted(() => {
  installWindowApi()
  refresh()
  tickTimer = window.setInterval(() => {
    now.value = Date.now()
    refresh()
  }, 1000)
  unsubscribeChange = onChange(() => refresh())
  unsubscribeRecords = subscribeObservations(() => refresh())
})

onUnmounted(() => {
  if (tickTimer !== undefined) window.clearInterval(tickTimer)
  unsubscribeChange?.()
  unsubscribeRecords?.()
})
</script>

<style scoped>
.obs-console { display: flex; flex-direction: column; gap: 16px; }
.obs-toolbar {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 14px 16px;
}
.obs-toolbar h3 { margin: 0 0 4px; font-size: 16px; color: #163e32; }
.obs-toolbar p { margin: 0; font-size: 12px; color: #50665e; line-height: 1.6; max-width: 640px; }
.obs-toolbar-actions { display: flex; align-items: flex-end; gap: 8px; flex-wrap: wrap; }
.ttl-picker { font-size: 12px; color: #50665e; display: flex; flex-direction: column; gap: 4px; }
.ttl-picker select, .claim-select, .supplement-row select {
  font: inherit; font-size: 13px; border: 1px solid #9eafa4; border-radius: 6px; padding: 7px 8px; background: #fff; min-width: 150px;
}
.obs-global-message { margin: 0; padding: 10px 14px; border-radius: 8px; font-size: 13px; line-height: 1.6; }
.obs-global-message.is-ok { background: #dce9cc; color: #163e32; border: 1px solid #b9d2a8; }
.obs-global-message.is-error { background: #fdecea; color: #b42318; border: 1px solid #f3b8b2; }
.attribution-legend { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.attr-badge { display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; border: 1px solid transparent; }
.attr-badge.auto { background: #e6ede7; color: #163e32; border-color: #b9d2c4; }
.attr-badge.click { background: #e8f0fe; color: #174ea6; border-color: #b9d2f5; }
.attr-badge.input { background: #f3f0e7; color: #7a5b12; border-color: #e0d3a8; }
.attr-badge.manual { background: #f1f3f5; color: #52606d; border-color: #d8dee6; }
.attr-ok { font-size: 12px; color: #2f6b3f; }
.attr-violation { font-size: 12px; color: #b42318; font-weight: 600; }
.obs-section {
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 16px;
}
.obs-section h4 { margin: 0 0 12px; font-size: 15px; color: #163e32; }
.obs-section h5 { margin: 0 0 8px; font-size: 13px; color: #344e40; }
.doc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
.doc-card { border: 1px solid #d8e2db; border-radius: 10px; padding: 12px 14px; background: #fafcf9; display: flex; flex-direction: column; gap: 8px; }
.doc-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.doc-card-head strong { font-size: 15px; color: #163e32; }
.doc-role { font-size: 11px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.doc-desc { margin: 0; font-size: 12px; color: #50665e; line-height: 1.6; }
.doc-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin: 0; font-size: 12px; }
.doc-meta dt { color: #7a8c83; }
.doc-meta dd { margin: 0; color: #192e27; word-break: break-all; }
.doc-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
.doc-actions .btn { min-height: 36px; font-size: 12px; padding: 6px 10px; text-decoration: none; display: inline-flex; align-items: center; }
.obs-table code, .doc-id, .record-id { font-size: 11px; color: #416052; word-break: break-all; }
.doc-name { font-weight: 600; color: #163e32; display: block; }
.position-cell { font-weight: 600; white-space: nowrap; }
.nowrap { white-space: nowrap; }
.muted { color: #7a8c83; font-size: 12px; }
.score-real { font-family: "IBM Plex Mono", monospace; font-weight: 700; color: #b45309; font-size: 14px; }
.paint-real { font-size: 12px; color: #174ea6; }
.compare-status { display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.compare-status.matched { background: #dce9cc; color: #1d5c33; }
.compare-status.missing-paint, .compare-status.missing-shift { background: #fdf0d5; color: #8a5a00; }
.compare-status.pending { background: #eef2f7; color: #475569; }
.same-name-panel { margin-top: 12px; border-top: 1px dashed #cfdbd5; padding-top: 12px; display: flex; flex-direction: column; gap: 8px; }
.same-name-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; }
.same-name-chip { background: #f4f7f4; border: 1px solid #d8e2db; border-radius: 8px; padding: 4px 8px; }
.same-name-chip em { font-style: normal; }
.same-name-chip em.has { color: #1d5c33; font-weight: 600; }
.same-name-chip em.none { color: #b42318; }
.same-name-rule { color: #8a5a00; font-size: 11px; }
.empty-hint { margin: 0; font-size: 13px; color: #50665e; background: #f4f7f4; border-radius: 8px; padding: 12px; }
.claim-card { border: 1px solid #d8e2db; border-radius: 12px; padding: 14px; margin-bottom: 12px; background: #fcfdfb; }
.claim-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.claim-card-head strong { font-size: 15px; color: #163e32; margin-right: 8px; }
.round-badge { font-size: 11px; background: #173c32; color: #fff; border-radius: 999px; padding: 2px 9px; margin-right: 8px; }
.claim-status { font-size: 12px; font-weight: 600; padding: 2px 10px; border-radius: 999px; }
.claim-status.active { background: #e8f0fe; color: #174ea6; }
.claim-status.completed { background: #dce9cc; color: #1d5c33; }
.claim-status.expired { background: #fdecea; color: #b42318; }
.claim-card-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.claim-card-actions .btn { min-height: 34px; font-size: 12px; padding: 5px 10px; }
.btn.danger { color: #b42318; border-color: #f3b8b2; }
.btn.warn { background: #b45309; border-color: #b45309; color: #fff; }
.claim-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 14px; margin: 10px 0 0; font-size: 12px; }
.claim-meta dt { color: #7a8c83; }
.claim-meta dd { margin: 0; color: #192e27; word-break: break-all; }
.countdown { color: #8a5a00; }
.claim-detail { margin-top: 12px; border-top: 1px dashed #cfdbd5; padding-top: 12px; display: flex; flex-direction: column; gap: 10px; }
.verdict-banner { border-radius: 8px; padding: 10px 12px; font-size: 13px; line-height: 1.7; }
.verdict-banner.ready { background: #dce9cc; color: #1d5c33; border: 1px solid #b9d2a8; }
.verdict-banner.done { background: #e6f4ea; color: #1d5c33; border: 1px solid #b7dfc2; }
.verdict-banner.expired { background: #fdecea; color: #9b1c12; border: 1px solid #f3b8b2; }
.verdict-banner.waiting { background: #eef4fb; color: #174ea6; border: 1px solid #c3d8f5; }
.claim-feedback { border-radius: 8px; padding: 8px 12px; font-size: 12px; line-height: 1.6; }
.claim-feedback.is-ok { background: #dce9cc; color: #163e32; }
.claim-feedback.is-error { background: #fdecea; color: #b42318; }
.requirement-table { font-size: 12px; }
.missing-text { color: #b42318; }
.claim-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.claim-actions .btn { text-decoration: none; display: inline-flex; align-items: center; }
.supplement-box { background: #f4f7f4; border: 1px solid #d8e2db; border-radius: 8px; padding: 10px 12px; }
.supplement-label { display: block; font-size: 12px; color: #50665e; margin-bottom: 6px; }
.supplement-row { display: flex; gap: 8px; flex-wrap: wrap; }
.supplement-row select { flex: 1; min-width: 220px; }
.claim-history { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.claim-history li { display: grid; grid-template-columns: 150px 1fr; gap: 8px; font-size: 12px; line-height: 1.6; border-bottom: 1px dashed #e2e8e4; padding-bottom: 6px; }
.claim-history time { color: #7a8c83; white-space: nowrap; }
.checklist-items { margin: 0; padding-left: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.obs-raw-scroll { max-height: 360px; overflow-y: auto; }
.audit-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; }
.audit-list li { display: grid; grid-template-columns: 150px 110px 1fr; gap: 8px; font-size: 12px; line-height: 1.6; border-bottom: 1px dashed #e2e8e4; padding-bottom: 6px; }
.audit-list time { color: #7a8c83; white-space: nowrap; }
.audit-type { color: #175849; font-family: monospace; font-size: 11px; }
.claim-dialog-context { font-size: 13px; line-height: 1.7; color: #344e40; background: #f4f7f4; border-radius: 8px; padding: 10px; }
.claim-select { width: 100%; margin-bottom: 10px; }
@media (max-width: 720px) {
  .claim-history li, .audit-list li { grid-template-columns: 1fr; gap: 2px; }
  .obs-toolbar { flex-direction: column; }
}
</style>
