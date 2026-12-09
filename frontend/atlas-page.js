/*
 * atlas-page.js —— 生产图册 / 第二张图册的页面行为。
 *
 * 真实场景：页面首绘完成后，“迟到的本地横幅”由定时器在无任何用户输入的情况下
 * 注入到三个同名位置插槽，撑开布局并推动后续节点，浏览器因此产生真实
 * LayoutShift（obs-probe.js 负责采集与归因）。
 *
 * 页面上的重放按钮只会在点击后重新注入横幅，这些变化由探针归因为 click。
 */
(function () {
  'use strict'

  const docId = document.body.dataset.obsDoc || 'atlas-primary'
  const isSecond = docId === 'atlas-second'

  const PAGE_CONFIG = {
    'atlas-primary': {
      title: '生产图册 · 北岭图集',
      heading: '生产图册',
      kicker: 'PRODUCTION ATLAS · 375 × 812',
      subtitle: '北岭步道图集 · 首绘后迟到本地横幅观察',
      tag: '原图册 / atlas-primary',
      bannerPrefix: '生产图册本地横幅',
    },
    'atlas-second': {
      title: '第二张图册 · 北岭图集',
      heading: '第二张图册',
      kicker: 'SECOND ATLAS · 375 × 812',
      subtitle: '同一次复核并发文档 · 同名位置偏移观察',
      tag: '并发文档 / atlas-second',
      bannerPrefix: '第二张图册本地横幅',
    },
  }
  const config = PAGE_CONFIG[docId] || PAGE_CONFIG['atlas-primary']

  document.title = config.title
  const heading = document.querySelector('[data-role="heading"]')
  if (heading) heading.textContent = config.heading
  const kicker = document.querySelector('[data-role="kicker"]')
  if (kicker) kicker.textContent = config.kicker
  const subtitle = document.querySelector('[data-role="subtitle"]')
  if (subtitle) subtitle.textContent = config.subtitle
  const tag = document.querySelector('[data-role="doc-tag"]')
  if (tag) tag.textContent = config.tag

  // 与 obs-probe.js / src/observation/documents.ts 的位置清单一致。
  const POSITIONS = [
    {
      slot: 'banner-top',
      position: '顶部横幅位',
      delayDefault: 800,
      delayFast: 250,
      text: '迟到的顶部公告横幅在首绘之后才到达，占用顶部横幅位。',
      meta: '本地内容 · 定时器注入 · 无近期输入',
    },
    {
      slot: 'banner-cover',
      position: '封面横幅位',
      delayDefault: 2000,
      delayFast: 700,
      text: '封面区块的本地推荐横幅延迟到达，推动封面与路线列表。',
      meta: '本地内容 · 定时器注入 · 无近期输入',
    },
    {
      slot: 'route-card',
      position: '路线卡片位',
      delayDefault: 3200,
      delayFast: 1200,
      text: '路线列表顶部插入本地路线卡片，三个观察段整体下移。',
      meta: '本地内容 · 定时器注入 · 无近期输入',
    },
  ]

  const params = new URLSearchParams(location.search)
  const fast = params.get('fast') === '1'
  const autoSchedule = params.get('auto') !== '0'
  const delayOverride = Number(params.get('delay'))
  const delayFor = (item) => {
    if (Number.isFinite(delayOverride) && delayOverride > 0) return delayOverride + POSITIONS.indexOf(item) * 900
    return fast ? item.delayFast : item.delayDefault
  }

  const statusEl = document.querySelector('#obs-status')
  const injected = new Set()
  const scheduledTimers = []

  function setStatus(text, state) {
    if (statusEl) {
      statusEl.textContent = text
      if (state) statusEl.dataset.state = state
    }
  }

  function bannerMarkup(item, round) {
    const banner = document.createElement('div')
    banner.className = 'local-banner obs-track'
    banner.setAttribute('data-position', item.position)
    banner.setAttribute('data-slot', item.slot)
    banner.setAttribute('elementtiming', `obs-slot:${item.slot}`)
    banner.dataset.injectedAt = String(Date.now())
    if (round > 1) banner.dataset.round = String(round)
    const tag = document.createElement('span')
    tag.className = 'banner-tag'
    tag.textContent = '本地横幅'
    const body = document.createElement('span')
    body.className = 'banner-text'
    body.textContent = `${config.bannerPrefix} · ${item.position}：${item.text}`
    const meta = document.createElement('span')
    meta.className = 'banner-meta'
    meta.textContent = item.meta + (round > 1 ? ` · 第 ${round} 次重放` : '')
    body.appendChild(document.createElement('br'))
    body.appendChild(meta)
    banner.append(tag, body)
    return banner
  }

  function inject(item, round = 1) {
    const slot = document.querySelector(`[data-slot="${item.slot}"]`)
    if (!slot) return null
    // 重放时先移除旧横幅，再注入新节点，保证产生新一轮真实偏移。
    const existing = slot.querySelector('.local-banner')
    if (existing) existing.remove()
    const banner = bannerMarkup(item, round)
    slot.appendChild(banner)
    injected.add(item.slot)
    setStatus(`已在「${item.position}」注入迟到本地横幅，等待浏览器 LayoutShift / Element Timing 观测…`)
    if (injected.size >= POSITIONS.length) {
      document.body.dataset.obsComplete = 'true'
      setStatus('三个同名位置的迟到横幅均已完成真实绘制，观测记录已写入本机存储。', 'complete')
    }
    return banner
  }

  function scheduleAll() {
    if (!autoSchedule) {
      setStatus('自动时序已关闭（?auto=0），可点击下方按钮或调用 __ATLAS_PAGE__.injectAll() 触发。')
      return
    }
    POSITIONS.forEach((item) => {
      const timer = window.setTimeout(() => inject(item, 1), delayFor(item))
      scheduledTimers.push(timer)
    })
    setStatus(fast ? '快速时序：等待迟到横幅依次到达（约 1.2 秒）…' : '首绘完成，等待迟到的本地横幅（约 3.2 秒）…')
  }

  function replaySlot(slotName) {
    const item = POSITIONS.find((candidate) => candidate.slot === slotName)
    if (!item) return
    const slot = document.querySelector(`[data-slot="${slotName}"]`)
    const old = slot?.querySelector('.local-banner')
    const round = Number(old?.dataset.round || 1) + 1
    // 先在点击任务中移除旧横幅：下一帧内容上移，产生带点击归因的真实偏移。
    if (old) old.remove()
    // 隔一个任务再注入新横幅：再次推动后续内容，产生第二笔点击归因偏移。
    window.setTimeout(() => inject(item, round), 220)
  }

  function replayAll() {
    // 先统一移除现有横幅（向上偏移），再错开重新注入（向下偏移），
    // 让“点按钮后才发生的变化”在浏览器里产生可观测的真实 LayoutShift。
    POSITIONS.forEach((item) => {
      const slot = document.querySelector(`[data-slot="${item.slot}"]`)
      const old = slot?.querySelector('.local-banner')
      if (old) old.remove()
    })
    POSITIONS.forEach((item, index) => {
      window.setTimeout(() => inject(item, 2), 260 + index * 320)
    })
  }

  document.querySelectorAll('[data-obs-control]').forEach((button) => {
    button.addEventListener('click', () => {
      const control = button.getAttribute('data-obs-control')
      if (control === 'replay-all') replayAll()
      if (control === 'replay-top') replaySlot('banner-top')
      if (control === 'replay-cover') replaySlot('banner-cover')
      if (control === 'replay-route') replaySlot('route-card')
    })
  })

  // 路由条目（北岭步道三段），与沿线剖面的三段命名呼应但属于图册自身内容。
  const routeList = document.querySelector('#route-items')
  if (routeList && !routeList.children.length) {
    const segments = [
      ['北坡段', '116 至 238 米', '林线上升，图册首条观察路线'],
      ['山脊段', '238 至 351 米', '视野开阔，同名横幅位置对照点'],
      ['东谷段', '351 至 127 米', '下坡收尾，路线卡片位所在'],
    ]
    for (const [name, range, note] of segments) {
      const li = document.createElement('li')
      li.innerHTML = `${name} <span class="seg-meta">${range} · ${note}</span>`
      routeList.appendChild(li)
    }
  }

  scheduleAll()

  window.__ATLAS_PAGE__ = {
    docId,
    positions: POSITIONS.map((item) => ({ position: item.position, slot: item.slot })),
    inject: (slot) => {
      const item = POSITIONS.find((candidate) => candidate.slot === slot)
      return item ? inject(item, 1) : null
    },
    injectAll: () => POSITIONS.forEach((item) => inject(item, 1)),
    replaySlot,
    replayAll,
    cancelScheduled: () => scheduledTimers.forEach((timer) => clearTimeout(timer)),
  }
})()
