<template>
  <section class="page observation-page" data-testid="observation-page">
    <header class="page-head">
      <div>
        <h2>真实偏移 × 绘制对照</h2>
        <p class="page-desc">
          对照 375×812 下生产图册迟到本地横幅造成的真实浏览器布局偏移与绘制证据；
          领取复测、跨文档证据隔离、旧轮失效后按原证据启动新检查，结果回写绘制事件复测清单。
        </p>
      </div>
      <div class="page-actions">
        <a class="btn primary" href="/atlas.html" target="_blank" rel="noopener" data-testid="header-open-atlas">
          打开生产图册
        </a>
        <a class="btn" href="/atlas-2.html" target="_blank" rel="noopener" data-testid="header-open-atlas-2">
          打开第二张图册
        </a>
        <a class="btn ghost" href="/desk.html" target="_blank" rel="noopener" data-testid="header-open-desk">
          打开沿线剖面
        </a>
      </div>
    </header>

    <ObservationConsole />

    <footer class="page-foot">
      <span>观测记录保存在同源浏览器 localStorage；无近期输入与点按钮后的变化均按实际观测归因</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import ObservationConsole from '@/components/ObservationConsole.vue'
</script>
