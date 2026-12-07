// 增量分层回归样例：延后模块 a1 → b → a2 → util（util 在首屏）。v2 只改 b.js，增量打包后 b 进新的延后卷，
// a1 / a2 留在旧卷 —— 两卷互相静态依赖，a2 自己还有相对 import（loader 曾拿 a2 原文建 blob，./util.js 解析不了）
import { tag } from './util.js';
import('./a1.js').then((m) => { window.__xvol = m.run(); }, (e) => { window.__xvol = 'ERR ' + e.message; })
  .then(() => { document.getElementById('out').textContent = window.__xvol + ' / ' + tag; });
