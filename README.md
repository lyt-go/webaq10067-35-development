# 性能剖析分析台

登记性能剖析剖面，核对操作前后的资源传输时间序列及脚本加载差异。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 剖析剖面 | `profile` | 剖析剖面 | 剖面名称、采集时刻、页面URL |
| 资源捆包 | `bundle` | 资源捆包 | 捆包名称、文件数量、总体积 |
| 拆包分片 | `chunk` | 拆包分片 | 分片编号、所属捆包、分片尺寸 |
| 加载时序 | `waterfall` | 加载时序 | 请求编号、资源路径、耗时毫秒 |
| 脚本开销 | `scriptcost` | 脚本开销 | 脚本路径、解析耗时、执行耗时 |
| 布局偏移 | `layout` | 布局偏移 | 偏移分数、触发元素、记录时刻 |
| 绘制事件 | `paint` | 绘制事件 | 事件类型、涉及元素、发生时刻 |
| 缓存策略 | `cache` | 缓存策略 | 资源路径、缓存命中、过期策略 |
| 预加载项 | `prefetch` | 预加载项 | 目标路径、预载策略、触发时机 |
| 字体加载 | `font` | 字体加载 | 字体名称、文件格式、加载耗时 |
| 图片加载 | `image` | 图片加载 | 图片路径、原始尺寸、压缩比 |
| 三方脚本 | `thirdparty` | 三方脚本 | 脚本来源、注入方式、加载后果 |
| DOM节点 | `dom` | DOM节点 | 节点标签、子节点数、渲染时刻 |
| 懒加载项 | `lazy` | 懒加载项 | 组件路径、可见阈值、触发滚动 |
| 摇树结果 | `tree` | 摇树结果 | 入口模块、移除导出、回收体积 |
| 性能报告 | `report` | 性能报告 | 报告标题、覆盖版本、生成时刻 |
| 性能基线 | `baseline` | 性能基线 | 基线版本、测量指标、基线数值 |
| 对比分析 | `compare` | 对比分析 | 基准剖面、目标剖面、差异比率 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `perf-profile-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 真实偏移 × 绘制对照与复测领取

布局偏移模块除手工登记分数外，新增了“真实浏览器观测视图”：

- 入口：左侧导航「偏移绘制对照」（路由 `/observation`），并内嵌在
  `/layout`（布局偏移）与 `/paint`（绘制事件）页面顶部的同一控制台
  `src/components/ObservationConsole.vue`；领域逻辑在 `src/observation/`。
- 观测文档（同源静态页，建议视口 375×812）：
  - `atlas.html` —— **生产图册**：首绘后迟到的本地横幅按无近期输入时序注入
    「顶部横幅位 / 封面横幅位 / 路线卡片位」三个同名位置，产生真实 LayoutShift；
    `?fast=1` 可缩短时序，页面按钮可重放（点击归因）。
  - `atlas-2.html`（别名 `atlas2.html`）—— **第二张图册**：同名位置的独立文档
    （`docId=atlas-second`），用于并发复核时的文档隔离校验。
  - `desk.html` —— **沿线剖面**对照文档：直接打开不产生自动偏移，只有点击
    「查看沿线剖面」后才懒加载 `profile.js` 渲染北坡/山脊/东谷三段。
- 探针 `obs-probe.js` 用原生 `PerformanceObserver` 采集 `layout-shift`
  （分数、`hadRecentInput`、sources 矩形）、`paint`（FP/FCP）、`element`
  （Element Timing），并用 `MutationObserver` 与双 `requestAnimationFrame`
  帧确认补充位置绘制证据；每条记录都带归因 `auto`（无近期输入）/ `click`（点按钮后）
  / `input`（其它近期输入）与点击标记，绝不把手工分数当作浏览器观测。
- 数据键：每条观测一个 `perf-profile-desk:obs-rec:<id>`（多标签并发追加互不覆盖）；
  领取单 / 复测清单 / 审计在 `perf-profile-desk:retest-v1`；偏移对照结果同时以
  `复测清单` JSON 字段回写到 `perf-profile-desk:entries` 中对应的绘制事件行。
- 复核规则（`src/observation/service.ts` 状态机）：
  - 领取把一笔真实偏移绑定到某个绘制事件，清单按「文档 + 同名位置」展开，
    证据严格按 `docId` 隔离；用第二张图册的首绘/绘制补充生产图册领取会被拦截并留审计。
  - 重开原领取时实时判定：证据齐备且资格有效 → 可「完成先前对照」；
    超过资格有效期（默认 30 秒，控制台可调，也可主动判定到期）→ 旧轮失效，
    「按取得的原证据启动一次新检查」生成 `round+1` 新领取，只继承原文档证据。
  - 控制台暴露 `window.__PERF_OBS__`（`claimShift / reopenClaim / completeClaim /
    expireClaim / startNewRound / supplementClaim / snapshot / resetWorkspace` 等）
    供自动化核对。
