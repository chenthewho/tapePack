import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  build: {
    target: 'es2020',
    // 超过 500 KB 的只有 WalletConnect（Reown AppKit）那一块（约 850 KB）：它是按需加载的，
    // 只有用户选 WalletConnect 时才下载，首屏不受影响；拆小也要一起加载，没有收益。
    // 阈值放到 900 KB 只为容纳它——首屏代码（index-*.js，约 480 KB）超标时仍会告警。
    chunkSizeWarningLimit: 900,
  },
});
