// 沙盒回归：在真实 TapeKit 沙盒（reference/TapeKit/viewer/frame.html，不透明来源 + CSP）里跑产物，
// 用无头 Chrome（CDP，自动附着沙盒 iframe）检查行为。任何一项失败退出码 1。
//
//   node scripts/sandbox-check.mjs          # 先跑 npm run pack:fixture / pack:single，基准站点需先 node scripts/benchmark.mjs
//   CHROME=/path/to/chrome node scripts/sandbox-check.mjs
//
// 检查项：sim.html 13 项（双文件 / 单文件各 RUNS 次，默认 3）；test/out-bench 下各站点渲染无错误、无 CSP 违规；
// vite-react / vite-vue 首页数据 + 懒加载路由（动态 CSS 与大图；Vue 静态 HTML 字符串里的图片）；tool 站点「计算」后 Worker 取回分片 wasm；
// 延后卷样例（test/fixture-lazy）沙盒（加读链延迟）与真域名直开两种外壳下各种引用方式。

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { pack, baseFromDir } from '../packages/core/src/pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = Number(process.env.RUNS || 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const cands = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const hit = cands.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('找不到 Chrome，请设置 CHROME 环境变量');
  return hit;
}
if (!fs.existsSync(path.join(ROOT, 'reference/TapeKit/viewer/frame.html'))) {
  console.error('缺少 reference/TapeKit（参考外壳），无法做沙盒回归'); process.exit(2);
}

// —— 外壳模拟服务器 + 无头 Chrome ——
const simPort = await freePort(), cdpPort = await freePort();
const sim = spawn(process.execPath, [path.join(ROOT, 'test/shell-sim/server.mjs')], { env: { ...process.env, PORT: String(simPort) }, stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-sandbox-'));
const chrome = spawn(chromePath(), ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });
let cleaned = false;
const cleanup = () => {
  if (cleaned) return; cleaned = true;
  try { chrome.kill(); } catch {} try { sim.kill(); } catch {}
};
// 临时配置目录等 Chrome 退出后再删（退出过程中它还在写文件）
chrome.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
process.on('exit', cleanup);

let tabs;
for (let i = 0; i < 100 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); } catch { await sleep(200); } }
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${simPort}/sim.html`); break; } catch { await sleep(100); } }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const wait = new Map(); let frames = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  if (m.method === 'Target.attachedToTarget' && m.params.targetInfo.type === 'iframe') frames.push(m.params.sessionId);
});
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++seq; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await send('Page.enable');
const evalIn = async (expr, sessionId) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId)).result?.result?.value;
async function open(url) { frames = []; await send('Page.navigate', { url: `http://127.0.0.1:${simPort}${url}` }); }
async function until(fn, ms = 20000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(300); } }
/** 在沙盒 iframe 里求值（取最后附着的那个） */
async function inFrame(expr) {
  const s = await until(async () => frames[frames.length - 1], 10000);
  if (!s) return null;
  await send('Runtime.enable', {}, s);
  return evalIn(expr, s);
}

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? '  ' + detail : ''}`); };

// —— 1) sim.html 13 项：双文件 / 单文件 ——
for (const [label, q] of [['双文件', ''], ['单文件', '?site=site2']]) {
  let pass = 0, last = '';
  for (let i = 0; i < RUNS; i++) {
    await open('/sim.html' + q);
    const v = await until(() => evalIn('window.__verdict === undefined ? null : JSON.stringify({ v: window.__verdict, app: window.__results.app })'), 30000);
    const r = v && JSON.parse(v);
    if (r?.v) pass++; else last = v || 'timeout';
  }
  check(`sim 13 项（${label}）${pass}/${RUNS}`, pass === RUNS, pass === RUNS ? '' : last.slice(0, 200));
}

// —— 2) 基准站点渲染 + 关键交互 ——
const BENCH = path.join(ROOT, 'test/out-bench');
// 增量分层的跨卷延后模块（test/fixture-xvol）：v1 整体打包、v2 只改 b.js 增量打包 → b 进新延后卷，a1 / a2 留旧卷，
// 两卷互相静态依赖（线上 1.2.344 WalletConnect 扫码连接曾因此失败：loader 拿 a2 原文建 blob，./util.js 解析不了）
{
  const O = { lazyTextMin: 0, lazyStoredMin: 0, strategy: 'speed', embedMax: 0 };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-xvol-'));
  await pack(path.join(ROOT, 'test/fixture-xvol/v1'), tmp, O);
  await pack(path.join(ROOT, 'test/fixture-xvol/v2'), path.join(BENCH, 'xvol'), { ...O, base: baseFromDir(tmp) });
  fs.rmSync(tmp, { recursive: true, force: true });
}
// TapePack 网页版自己（packages/web/dist 构建过才测）：预览沙箱存储不可用，不提供扫码连接（曾直接抛 localStorage SecurityError）
const WEB_DIST = path.join(ROOT, 'packages/web/dist');
const hasWeb = fs.existsSync(path.join(WEB_DIST, 'index.html'));
if (hasWeb) await pack(WEB_DIST, path.join(BENCH, 'web'), {});
const sites = fs.existsSync(BENCH) ? fs.readdirSync(BENCH).filter((n) => fs.existsSync(path.join(BENCH, n, 'tpack-manifest.json'))) : [];
if (!sites.length) console.log('（test/out-bench 为空：先运行 node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs）');
for (const site of sites) {
  // 延后卷样例加读链延迟：首屏卷内嵌、延后卷晚到，站点代码跑在「文件还没到」的窗口里
  await open(`/preview.html?site=${site}${site.startsWith('lazy') ? '&rtt=400' : ''}`);
  const st = await until(async () => { const v = await evalIn('JSON.stringify(window.__preview || null)'); const p = v && JSON.parse(v); return p && (p.rendered || p.error) ? p : null; }, 30000);
  check(`渲染 ${site}`, !!st?.rendered && !st.error && !st.csp.length, st ? (st.error || (st.csp.length ? 'CSP: ' + st.csp.join(',') : st.title)) : 'timeout');
  if (site.startsWith('vite-react')) {
    const r = await inFrame(`(async () => {
      const q = (s) => document.querySelector(s);
      for (let i = 0; i < 40 && !/40/.test(q('#count')?.textContent || ''); i++) await new Promise((r) => setTimeout(r, 250));
      const home = q('#count')?.textContent;
      history.pushState(null, '', location.origin + '/gallery'); dispatchEvent(new PopStateEvent('popstate'));
      for (let i = 0; i < 40 && !(q('#hero')?.naturalWidth); i++) await new Promise((r) => setTimeout(r, 250));
      const img = q('#hero');
      return JSON.stringify({ home, hero: img?.naturalWidth, radius: img && getComputedStyle(img).borderRadius });
    })()`);
    const v = r && JSON.parse(r);
    check(`${site} 数据 + 懒加载路由`, !!v && /40/.test(v.home) && v.hero > 0 && v.radius === '12px', r || 'no frame');
  }
  if (site.startsWith('vite-vue')) {
    const r = await inFrame(`(async () => {
      const q = (s) => document.querySelector(s);
      const go = async (p, sel) => { history.pushState(null, '', location.origin + p); dispatchEvent(new PopStateEvent('popstate'));
        for (let i = 0; i < 40 && !(q(sel)?.naturalWidth); i++) await new Promise((r) => setTimeout(r, 250)); };
      for (let i = 0; i < 40 && !/40/.test(q('#count')?.textContent || ''); i++) await new Promise((r) => setTimeout(r, 250));
      const home = q('#count')?.textContent, color = q('h1') && getComputedStyle(q('h1')).color;
      await go('/about', '#static-img');
      const staticImg = q('#static-img')?.naturalWidth;
      await go('/gallery', '#hero');
      const img = q('#hero');
      return JSON.stringify({ home, color, staticImg, hero: img?.naturalWidth, radius: img && getComputedStyle(img).borderRadius });
    })()`);
    const v = r && JSON.parse(r);
    check(`${site} 数据 + scoped 样式 + 静态 HTML 图片 + 懒加载路由`, !!v && /40/.test(v.home) && v.color === 'rgb(1, 2, 3)' && v.staticImg > 0 && v.hero > 0 && v.radius === '12px', r || 'no frame');
  }
  if (site.startsWith('lazy')) {
    const r = await inFrame(`(async () => {
      for (let i = 0; i < 80 && !window.__lazyResults; i++) await new Promise((r) => setTimeout(r, 250));
      return JSON.stringify(window.__lazyResults || null);
    })()`);
    const v = r && JSON.parse(r);
    const imgs = v && ['a', 's', 'ins', 'set', 'attr', 'tc'].every((k) => v['img_' + k] === 1);
    check(`${site} 延后卷：img / srcset / 插入 / 模板克隆 / 赋值 / fetch / XHR / 懒加载模块 / 路由样式`, !!v && imgs && v.css === 'rgb(1, 2, 3)' && v.cssBg && v.fetchLazy === 70 && v.xhrLazy === 70
      && v.route === 'shared-ok+dep-ok+meta-ok' && v.routeCss === 'rgb(4, 5, 6)' && v.routeBg && v.marks === 0
      && (site !== 'lazy-embed' || v.pendingAtStart), r || 'no frame');
  }
  if (site === 'tool') {
    const r = await inFrame(`(async () => {
      const q = (s) => document.querySelector(s);
      for (let i = 0; i < 40 && !q('#go'); i++) await new Promise((r) => setTimeout(r, 250));
      q('#go').click();
      for (let i = 0; i < 80 && !/"ok":true/.test(q('#out').textContent); i++) await new Promise((r) => setTimeout(r, 250));
      return q('#out').textContent;
    })()`);
    check('tool Worker 取回分片 wasm', /"bytes":9449529.*"ok":true/.test(r || ''), (r || 'no frame').slice(0, 80));
  }
}

// —— 3) 真域名直开（与 SW 网关 / 扩展同类：页面在真实来源下，fetch 直接打到服务器）——
for (const site of ['lazy', 'lazy-embed'].filter((n) => sites.includes(n))) {
  await open(`/p/${site}/index.html`);
  const r = await until(() => evalIn('JSON.stringify(window.__lazyResults || null)').then((v) => (v && v !== 'null' ? v : null)), 30000);
  const v = r && JSON.parse(r);
  const imgs = v && ['a', 's', 'ins', 'set', 'attr', 'tc'].every((k) => v['img_' + k] === 1);
  check(`直开 ${site} 延后卷全部引用`, !!v && imgs && v.fetchLazy === 70 && v.xhrLazy === 70 && v.route === 'shared-ok+dep-ok+meta-ok' && v.routeCss === 'rgb(4, 5, 6)' && v.marks === 0, r || 'timeout');
}

// —— 增量分层跨卷延后模块：沙盒与直开两种外壳都要拿到 v2 的 b、a2 里的 ./util.js 照常解析 ——
for (const [label, url] of [['沙盒', '/preview.html?site=xvol&rtt=200'], ['直开', '/p/xvol/index.html']]) {
  await open(url);
  const get = () => (label === '沙盒' ? inFrame('String(window.__xvol || "")') : evalIn('String(window.__xvol || "")'));
  const r = await until(() => get().then((v) => v || null), 30000);
  check(`${label} xvol 增量分层跨卷延后模块`, r === 'a1+b2+a2u', r || 'timeout');
}

// —— TapePack 网页版在预览沙箱里：点「连接钱包」不出现扫码连接、改为提示，且没有 localStorage 报错 ——
if (hasWeb) {
  await open('/preview.html?site=web');
  await until(async () => { const v = await evalIn('JSON.stringify(window.__preview || null)'); const p = v && JSON.parse(v); return p && (p.rendered || p.error) ? p : null; }, 60000);
  const r = await inFrame(`(async () => {
    const vis = (e) => !!(e.offsetParent || e.getClientRects().length);
    for (let i = 0; i < 40 && ![...document.querySelectorAll('button')].some((b) => vis(b) && b.textContent.trim() === '连接钱包'); i++) await new Promise((r) => setTimeout(r, 250));
    const btn = [...document.querySelectorAll('button')].find((b) => vis(b) && b.textContent.trim() === '连接钱包');
    if (!btn) return JSON.stringify({ err: 'no connect button' });
    btn.click(); await new Promise((r) => setTimeout(r, 1200));
    return JSON.stringify({ sandboxed: self.origin === 'null', wc: [...document.querySelectorAll('button')].filter((b) => vis(b) && /WalletConnect/.test(b.textContent)).length,
      note: [...document.querySelectorAll('[role=note]')].some((n) => vis(n) && /扫码连接/.test(n.textContent)) });
  })()`);
  const v = r && JSON.parse(r);
  check('网页版在预览沙箱里不提供扫码连接（改为提示）', !!v && v.sandboxed && v.wc === 0 && v.note, r || 'no frame');
}

// —— 4) 网关偶发 5xx：每个卷第一次请求失败，加载器应等一会儿重试、页面照常完整 ——
if (sites.includes('lazy')) {
  await open('/flaky/lazy/index.html');
  const r = await until(() => evalIn('JSON.stringify(window.__lazyResults || null)').then((v) => (v && v !== 'null' ? v : null)), 40000);
  const v = r && JSON.parse(r);
  check('直开 lazy 卷首次 500 后重试成功', !!v && v.fetchLazy === 70 && v.xhrLazy === 70 && v.route === 'shared-ok+dep-ok+meta-ok' && v.marks === 0, r || 'timeout');
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `\n沙盒回归：${failed.length} 项失败` : `\n沙盒回归：全部 ${results.length} 项通过`);
cleanup();
await new Promise((r) => { if (chrome.exitCode !== null) r(); else { chrome.once('exit', r); setTimeout(r, 3000); } });
process.exit(failed.length ? 1 : 0);
