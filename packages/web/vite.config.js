import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  // 图片编码 Worker 打成单个经典脚本（iife）：网页版在主线程 fetch 它的文本、从 blob 地址启动（见 src/images.js）。
  // 不能用 ES 模块：TapeKit 沙箱是不透明来源，从 blob 地址起「模块」Worker 会被当成跨源请求拒绝，经典 Worker 可以（同 esbuild）
  worker: { format: 'iife' },
  build: {
    target: 'es2020',
    // 超过 500 KB 的只有 WalletConnect（Reown AppKit）那一块（约 850 KB）：它是按需加载的，
    // 只有用户选 WalletConnect 时才下载，首屏不受影响；拆小也要一起加载，没有收益。
    // 阈值放到 900 KB 只为容纳它——首屏代码（index-*.js，约 480 KB）超标时仍会告警。
    chunkSizeWarningLimit: 900,
  },
});
