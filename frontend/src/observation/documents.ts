import type { ObsDocument } from './types'

/** 任务约定的移动浏览器视口：生产图册在 375×812 下首绘。 */
export const MOBILE_VIEWPORT = { width: 375, height: 812 } as const

/**
 * 本次复核涉及的三个文档。
 *
 * 生产图册与第二张图册拥有“同名位置”（顶部横幅位 / 封面横幅位 / 路线卡片位），
 * 但 docId 不同：同一次复核并发遇到两个文档时，证据严格按文档隔离，
 * 不能用第二张图册的首绘补充原图册的领取。
 *
 * 注意：frontend/obs-probe.js 与 atlas-page.js 内有同一份位置清单镜像，
 * 修改位置名称时两处必须同步。
 */
export const OBS_DOCUMENTS: ObsDocument[] = [
  {
    docId: 'atlas-primary',
    name: '生产图册',
    path: '/atlas.html',
    role: '原图册 · 生产',
    description:
      '375×812 浏览器首次绘制后，迟到的本地横幅按无近期输入时序插入同名位置，产生真实布局偏移；回到该文档可取得剩余位置的真实绘制证据。',
    positions: [
      { position: '顶部横幅位', slot: 'banner-top' },
      { position: '封面横幅位', slot: 'banner-cover' },
      { position: '路线卡片位', slot: 'route-card' },
    ],
    mobileViewport: MOBILE_VIEWPORT,
  },
  {
    docId: 'atlas-second',
    name: '第二张图册',
    path: '/atlas-2.html',
    role: '并发文档 · 第二张',
    description:
      '同一次复核并发打开的第二张图册，存在同名位置的真实偏移；它的首绘与绘制证据属于另一文档，不能补充原图册的旧领取。',
    positions: [
      { position: '顶部横幅位', slot: 'banner-top' },
      { position: '封面横幅位', slot: 'banner-cover' },
      { position: '路线卡片位', slot: 'route-card' },
    ],
    mobileViewport: MOBILE_VIEWPORT,
  },
  {
    docId: 'desk-profile',
    name: '沿线剖面',
    path: '/desk.html',
    role: '对照文档 · 沿线剖面',
    description:
      '直接打开沿线剖面不会产生无近期输入的移动；只有点击「查看沿线剖面」按钮后才渲染北坡 / 山脊 / 东谷三段路线，变化归为点击后的实际观察。',
    positions: [{ position: '沿线剖面位', slot: 'profile' }],
    mobileViewport: MOBILE_VIEWPORT,
  },
]

const DOCUMENT_MAP = new Map(OBS_DOCUMENTS.map((doc) => [doc.docId, doc]))

export function documentByDocId(docId: string | null | undefined): ObsDocument | undefined {
  if (!docId) return undefined
  return DOCUMENT_MAP.get(docId)
}

export function positionSlug(position: string): string {
  return position.replace(/[\s·/\\:：，,。.()（）]+/g, '-').replace(/^-+|-+$/g, '') || 'position'
}

/** 单轮复测资格默认有效期：给场景操作留出时间，同时可用面板/接口主动使旧轮失效。 */
export const DEFAULT_CLAIM_TTL_MS = 30_000

export const TTL_PRESETS: { label: string; ms: number }[] = [
  { label: '20 秒', ms: 20_000 },
  { label: '30 秒', ms: 30_000 },
  { label: '2 分钟', ms: 120_000 },
  { label: '10 分钟', ms: 600_000 },
]
