/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  readonly VITE_APP_NAME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface Window {
  /** 真实偏移观测 / 复测领取工作台暴露的调试与自动化接口。 */
  __PERF_OBS__?: unknown
  /** 图册探针页面暴露的控制句柄。 */
  __OBS_PROBE__?: unknown
  __ATLAS_PAGE__?: unknown
}
