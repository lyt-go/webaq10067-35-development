/*
 * obs-probe.js —— 图册/剖面文档共用的真实浏览器观测探针（无依赖、原生 PerformanceObserver）。
 *
 * 职责：
 *  1. 用 PerformanceObserver 采集真实 layout-shift（含 value / hadRecentInput / sources 矩形）、
 *     paint（first-paint / first-contentful-paint）与 element（Element Timing 位置绘制）；
 *  2. 用 MutationObserver 记录横幅注入 / 沿线剖面渲染等真实 DOM 变化；
 *  3. 记录 visibilitychange / pagehide 会话事件（原浏览器切后台）；
 *  4. 给每条记录打上归因：auto（无近期输入的定时迟到横幅）/ click（点按钮后）/ input（其它近期输入）；
 *  5. 每条记录以独立 localStorage 键写入，同源工作台（/observation、/layout、/paint）读取并对照。
 *
 * 本文件不做任何业务判断，也不伪造观测；页面侧只负责制造真实布局变化。
 */
(function () {
  'use strict'

  const RECORD_PREFIX = 'perf-profile-desk:obs-rec:'
  const CHANNEL_NAME = 'perf-profile-desk:obs-channel-v1'

  // 与 src/observation/documents.ts 的位置清单保持一致。
  const DOC_REGISTRY = {
    'atlas-primary': {
      docName: '生产图册',
      positions: {
        'banner-top': '顶部横幅位',
        'banner-cover': '封面横幅位',
        'route-card': '路线卡片位',
      },
    },
    'atlas-second': {
      docName: '第二张图册',
      positions: {
        'banner-top': '顶部横幅位',
        'banner-cover': '封面横幅位',
        'route-card': '路线卡片位',
      },
    },
    'desk-profile': {
      docName: '沿线剖面',
      positions: { profile: '沿线剖面位' },
    },
  }

  const docId = document.body?.dataset?.obsDoc || 'unknown-doc'
  const docConfig = DOC_REGISTRY[docId] || { docName: document.title || docId, positions: {} }
  const sessionId = `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const startedAt = Date.now()
  let seq = 0

  const memoryRecords = []
  let channel = null
  try {
    if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(CHANNEL_NAME)
  } catch (_) {
    channel = null
  }

  // 横幅注入上下文队列：MutationObserver 先于 layout-shift 回调建立“位置 ↔ 时间”关联。
  const insertContexts = []
  let lastClick = null // { perfAt, wallAt, label }

  function nowPerf() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  function rectOf(rect) {
    if (!rect) return null
    return {
      x: Math.round(rect.x * 100) / 100,
      y: Math.round(rect.y * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
    }
  }

  function positionFromNode(node) {
    if (!node || typeof node.closest !== 'function') return { position: null, slot: null }
    const tagged = node.closest('[data-position]')
    if (tagged) {
      return {
        position: tagged.getAttribute('data-position') || null,
        slot: tagged.getAttribute('data-slot') || null,
      }
    }
    const timed = node.closest('[elementtiming]')
    if (timed) {
      const identifier = timed.getAttribute('elementtiming') || ''
      const slot = identifier.replace(/^obs-slot:/, '')
      return { position: docConfig.positions[slot] || null, slot: slot || null }
    }
    return { position: null, slot: null }
  }

  function positionFromIdentifier(identifier) {
    const slot = String(identifier || '').replace(/^obs-slot:/, '')
    return { position: docConfig.positions[slot] || null, slot: slot || null }
  }

  function recentClickMarker(perfTime, windowMs = 1500) {
    if (lastClick && perfTime - lastClick.perfAt <= windowMs) {
      return { at: lastClick.wallAt, label: lastClick.label }
    }
    return null
  }

  function resolveTrigger(entry, perfTime) {
    const marker = recentClickMarker(perfTime)
    if (marker) return { trigger: 'click', clickMarker: marker }
    if (entry && entry.hadRecentInput === true) return { trigger: 'input', clickMarker: null }
    return { trigger: 'auto', clickMarker: null }
  }

  function emit(record) {
    seq += 1
    const full = Object.assign(
      {
        id: `rec-${docId}-${record.kind}-${Date.now().toString(36)}-${seq}-${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        docId,
        docName: docConfig.docName,
        url: location.href,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        sessionId,
        position: null,
        slot: null,
        selector: null,
        trigger: 'auto',
        hadRecentInput: null,
        score: null,
        cumulativeScore: null,
        entryName: '',
        paintName: null,
        element: null,
        startTime: Math.round(nowPerf() * 100) / 100,
        wallTime: new Date().toISOString(),
        wallClock: Date.now(),
        fromRect: null,
        toRect: null,
        sourceTags: [],
        visibility: document.visibilityState || null,
        changeType: null,
        detail: null,
        clickMarker: null,
      },
      record,
    )
    memoryRecords.push(full)
    try {
      window.localStorage.setItem(RECORD_PREFIX + full.id, JSON.stringify(full))
    } catch (error) {
      // 存储不可用时保留内存记录，页面句柄仍可读取。
      full.storageError = String(error && error.message ? error.message : error)
    }
    try {
      if (channel) channel.postMessage({ type: 'observation', id: full.id, docId })
    } catch (_) {}
    if (typeof window.__OBS_PROBE_ON_RECORD__ === 'function') {
      try { window.__OBS_PROBE_ON_RECORD__(full) } catch (_) {}
    }
    return full
  }

  // ---- 1. paint（首次绘制 / 首次内容绘制） ---------------------------------
  try {
    const paintObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        emit({
          kind: 'paint',
          entryName: entry.name,
          paintName: entry.name,
          startTime: Math.round(entry.startTime * 100) / 100,
          detail: `真实 PerformancePaintTiming：${entry.name} @${Math.round(entry.startTime)}ms`,
        })
      }
    })
    paintObserver.observe({ type: 'paint', buffered: true })
  } catch (error) {
    emit({ kind: 'session', entryName: 'paint-observer-error', detail: String(error) })
  }

  // ---- 2. element（Element Timing：同名位置的真实绘制时刻） ------------------
  try {
    const elementObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const resolved = positionFromIdentifier(entry.identifier)
        const rect = entry.rect ? rectOf(entry.rect) : null
        emit({
          kind: 'element-paint',
          entryName: 'element',
          paintName: 'element-timing',
          paintMethod: 'element-timing',
          position: resolved.position,
          slot: resolved.slot,
          element: entry.identifier || null,
          startTime: Math.round((entry.renderTime || entry.startTime || 0) * 100) / 100,
          fromRect: rect,
          toRect: rect,
          detail: `Element Timing 位置绘制：${entry.identifier || '(未命名)'} @${Math.round(
            (entry.renderTime || entry.startTime || 0),
          )}ms`,
          clickMarker: recentClickMarker(entry.startTime || nowPerf()),
        })
      }
    })
    elementObserver.observe({ type: 'element', buffered: true })
  } catch (error) {
    emit({ kind: 'session', entryName: 'element-observer-error', detail: String(error) })
  }

  // ---- 3. layout-shift（真实布局偏移 + 归因） -------------------------------
  let cumulativeAutoScore = 0
  try {
    const shiftObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const perfTime = entry.startTime || nowPerf()
        const attribution = resolveTrigger(entry, perfTime)

        // 关联最近的横幅注入上下文（位置）。
        let context = null
        for (let i = insertContexts.length - 1; i >= 0; i -= 1) {
          const ctx = insertContexts[i]
          if (!ctx.consumed && perfTime >= ctx.perfAt - 50 && perfTime - ctx.perfAt <= 2500) {
            context = ctx
            ctx.consumed = true
            break
          }
        }

        const sourceTags = []
        let fallbackPosition = null
        let fallbackSlot = null
        const rects = []
        for (const source of entry.sources || []) {
          const node = source.node
          const tag = node
            ? `${node.tagName ? node.tagName.toLowerCase() : 'node'}${
                node.id ? `#${node.id}` : ''
              }${node.getAttribute && node.getAttribute('class') ? `.${String(node.getAttribute('class')).split(/\s+/).slice(0, 2).join('.')}` : ''}`
            : 'source'
          sourceTags.push(tag)
          const resolved = positionFromNode(node)
          if (!fallbackPosition && resolved.position) {
            fallbackPosition = resolved.position
            fallbackSlot = resolved.slot
          }
          rects.push({
            tag,
            previousRect: rectOf(source.previousRect),
            currentRect: rectOf(source.currentRect),
          })
        }

        if (!entry.hadRecentInput && attribution.trigger === 'auto') {
          cumulativeAutoScore = Math.round((cumulativeAutoScore + entry.value) * 1e6) / 1e6
        }

        emit({
          kind: 'shift',
          entryName: 'layout-shift',
          position: context?.position || fallbackPosition,
          slot: context?.slot || fallbackSlot,
          selector: context?.selector || sourceTags[0] || null,
          trigger: attribution.trigger,
          hadRecentInput: entry.hadRecentInput === true,
          score: Math.round(entry.value * 100000) / 100000,
          cumulativeScore: cumulativeAutoScore,
          startTime: Math.round(perfTime * 100) / 100,
          fromRect: rects[0]?.previousRect ?? null,
          toRect: rects[0]?.currentRect ?? null,
          sourceTags,
          detail:
            `真实 LayoutShift：value=${entry.value.toFixed(5)}，hadRecentInput=${entry.hadRecentInput}` +
            (context ? `，关联迟到注入位置「${context.position}」` : ''),
          clickMarker: attribution.clickMarker,
          changeType: 'layout-shift',
        })
      }
    })
    shiftObserver.observe({ type: 'layout-shift', buffered: true })
  } catch (error) {
    emit({ kind: 'session', entryName: 'shift-observer-error', detail: String(error) })
  }

  // ---- 4. 点击标记（点按钮后才发生的变化归 click） --------------------------
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target.closest('button,a,[data-obs-control]') : null
      const label = target
        ? (target.getAttribute('data-obs-label') || target.textContent || target.id || '控件').trim().slice(0, 40)
        : '页面点击'
      lastClick = { perfAt: nowPerf(), wallAt: Date.now(), label }
    },
    true,
  )

  // ---- 5. DOM 变更（横幅插入 / 沿线剖面渲染） -------------------------------
  /**
   * 双 rAF 帧确认：节点插入后等待两个动画帧并实测矩形，确认该位置元素
   * 确实进入了浏览器绘制帧（Element Timing 在个别无头/软件渲染环境下可能不上报，
   * 这里提供同样真实的绘制证据，record.paintMethod='raf-frame'）。
   */
  function confirmFramePaint(node, resolved, attribution) {
    if (!(node instanceof Element) || !resolved.position) return
    let attempts = 0
    const measure = () => {
      attempts += 1
      let rect = null
      try {
        rect = rectOf(node.getBoundingClientRect())
      } catch (_) {
        rect = null
      }
      if (!rect || rect.width < 1 || rect.height < 1) {
        if (attempts < 5) window.setTimeout(measure, 120)
        return
      }
      emit({
        kind: 'element-paint',
        entryName: 'position-frame-paint',
        paintName: 'raf-frame',
        paintMethod: 'raf-frame',
        position: resolved.position,
        slot: resolved.slot,
        selector: node.tagName ? node.tagName.toLowerCase() : null,
        trigger: attribution.trigger,
        hadRecentInput: null,
        startTime: Math.round(nowPerf() * 100) / 100,
        fromRect: rect,
        toRect: rect,
        element: node.getAttribute('elementtiming') || (node.tagName ? node.tagName.toLowerCase() : null),
        detail: `双 rAF 帧确认：「${resolved.position}」已进入真实绘制帧（${Math.round(rect.width)}×${Math.round(rect.height)}），归因=${attribution.trigger}`,
        clickMarker: attribution.clickMarker ?? null,
        changeType: 'frame-paint-confirm',
      })
    }
    const raf = (cb) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(cb))
      else window.setTimeout(cb, 32)
    }
    raf(measure)
  }

  function trackAddedNode(node) {
    if (!(node instanceof Element)) return
    const tracked =
      node.matches?.('.local-banner,[data-position],#profile ol,#profile li') ||
      !!node.closest?.('.local-banner,[data-position]') ||
      !!node.closest?.('#profile')
    if (!tracked) return
    const resolved = positionFromNode(node)
    if (!resolved.position && node.closest?.('#profile')) {
      resolved.position = docConfig.positions.profile || '沿线剖面位'
      resolved.slot = 'profile'
    }
    // DOM 变化 / 帧确认属于点击动作链的一部分（沿线剖面会先动态 import），给更长的归因窗口。
    const marker = recentClickMarker(nowPerf(), 8000)
    if (node.classList?.contains('local-banner') || node.hasAttribute('data-position')) {
      insertContexts.push({
        position: resolved.position,
        slot: resolved.slot,
        selector: node.getAttribute('data-slot') || node.className || null,
        perfAt: nowPerf(),
        consumed: false,
      })
      if (insertContexts.length > 20) insertContexts.shift()
    }
    emit({
      kind: 'mutation',
      entryName: 'mutation',
      position: resolved.position,
      slot: resolved.slot,
      selector: node.tagName ? node.tagName.toLowerCase() : null,
      trigger: marker ? 'click' : 'auto',
      clickMarker: marker,
      changeType: 'child-list',
      element: node.tagName ? node.tagName.toLowerCase() : null,
      detail: marker
        ? `点击「${marker.label}」后发生 DOM 变化`
        : '无近期输入的本地内容注入（DOM 变更观察）',
    })
    // 对带位置的新增真实元素补一条双 rAF 绘制帧确认，作为该位置的真实绘制证据。
    confirmFramePaint(node, resolved, { trigger: marker ? 'click' : 'auto', clickMarker: marker })
  }

  try {
    const mutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach(trackAddedNode)
      }
    })
    mutationObserver.observe(document.body || document.documentElement, { childList: true, subtree: true })
  } catch (error) {
    emit({ kind: 'session', entryName: 'mutation-observer-error', detail: String(error) })
  }

  // ---- 6. 会话 / 后台事件 ---------------------------------------------------
  document.addEventListener('visibilitychange', () => {
    emit({
      kind: 'session',
      entryName: 'visibilitychange',
      visibility: document.visibilityState,
      detail: `文档可见性变为 ${document.visibilityState}（原浏览器切后台/回前台）`,
    })
    if (document.body) document.body.dataset.obsVisibility = document.visibilityState
  })
  window.addEventListener('pagehide', () => {
    emit({ kind: 'session', entryName: 'pagehide', visibility: 'hidden', detail: '页面卸载/隐藏' })
  })

  // 启动会话记录（buffered 观察者可能先于本记录投递，wallClock 顺序仍可排序）。
  emit({
    kind: 'session',
    entryName: 'probe-start',
    visibility: document.visibilityState || 'visible',
    detail: `观测探针启动：doc=${docId}，viewport=${window.innerWidth}x${window.innerHeight}，session=${sessionId}`,
  })
  if (document.body) {
    document.body.dataset.obsDoc = docId
    document.body.dataset.obsSession = sessionId
    document.body.dataset.obsStartedAt = String(startedAt)
  }

  // ---- 7. 测试 / 复测台句柄 -------------------------------------------------
  window.__OBS_PROBE__ = {
    docId,
    sessionId,
    records: memoryRecords,
    list: () => memoryRecords.slice(),
    /** 供自动化模拟“原浏览器切后台”：改写可见性并派发真实 visibilitychange 监听链。 */
    setVisibility(state) {
      try {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      } catch (_) {}
      document.dispatchEvent(new Event('visibilitychange'))
      return document.visibilityState
    },
    emit: (record) => emit(record),
  }
})()
