// 加载耗时对比（模拟读链延迟）：在真实 TapeKit 沙盒（查看器 frame.html）里打开 test/out-bench 下各站点，
// 外壳按「每读一个文件 = 2 轮多节点核对 + 字节 / 带宽」延迟应答，测首屏出现与全部图片到齐的时间。
//
//   node scripts/loadtime.mjs                          # 缺省 rtt=600ms、bw=200KB/s（公共节点实测量级）
//   RTT=800 BW=100 node scripts/loadtime.mjs
//   BENCH_DIR=/path/to/out-bench node scripts/loadtime.mjs   # 测另一份产物（例如旧版本打包的）
//   SITES=media,vite-react node scripts/loadtime.mjs
//
// 计时起点是沙盒就绪（hp-ready）：名字解析、读清单等对新旧产物相同的固定开销不计在内。

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RTT = Number(process.env.RTT || 600), BW = Number(process.env.BW || 200);
const BENCH = path.resolve(process.env.BENCH_DIR || path.join(ROOT, 'test/out-bench'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const chrome = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
if (!chrome) { console.error('找不到 Chrome，请设置 CHROME'); process.exit(2); }

const sites = (process.env.SITES ? process.env.SITES.split(',') : fs.readdirSync(BENCH)).filter((n) => fs.existsSync(path.join(BENCH, n, 'tpack-manifest.json')));
const simPort = await freePort(), cdpPort = await freePort();
const sim = spawn(process.execPath, [path.join(ROOT, 'test/shell-sim/server.mjs')], { env: { ...process.env, PORT: String(simPort), BENCH_DIR: BENCH }, stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-loadtime-'));
const ch = spawn(chrome, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, '--window-size=1000,700', 'about:blank'], { stdio: 'ignore' });
ch.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
process.on('exit', () => { try { ch.kill(); } catch {} try { sim.kill(); } catch {} });

let tabs;
for (let i = 0; i < 100 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); } catch { await sleep(200); } }
for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${simPort}/preview.html`); break; } catch { await sleep(100); } }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const wait = new Map(); let frames = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  if (m.method === 'Target.attachedToTarget' && m.params.targetInfo.type === 'iframe') frames.push(m.params.sessionId);
});
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++seq; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
const evalIn = async (expr, sessionId) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true }, sessionId)).result?.result?.value;
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await send('Page.enable');

// 沙盒里：首屏 = loader 换上站点页面（加载提示移除、标题换成站点的）；图片 = 页面上所有 <img>（含还挂着的）都已解码
const PROBE = `JSON.stringify({ now: Date.now(), shown: document.title !== 'tape' && !!document.body && document.body.children.length > 0 && !document.getElementById('tpk-loading'),
  imgs: document.querySelectorAll('img[src], img[data-tpkp-src]').length,
  done: [...document.images].filter((i) => i.complete && i.naturalWidth > 0).length })`;

const rows = [];
for (const site of sites) {
  frames = [];
  await send('Page.navigate', { url: `http://127.0.0.1:${simPort}/preview.html?site=${site}&rtt=${RTT}&bw=${BW}` });
  let s = null;
  for (let i = 0; i < 200 && !s; i++) { s = frames[frames.length - 1]; if (!s) await sleep(25); }
  await send('Runtime.enable', {}, s);
  let t0 = 0, shown = null, imgs = null, last = null;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (!t0) t0 = (await evalIn('window.__preview && window.__preview.t0 || 0')) || 0;
    const v = await evalIn(PROBE, s);
    const p = v && JSON.parse(v);
    if (p && t0) {
      last = p;
      if (p.shown && shown == null) shown = p.now - t0;
      if (shown != null && (p.imgs === 0 || p.done >= p.imgs)) { imgs = p.imgs ? p.now - t0 : null; break; }
    }
    await sleep(20);
  }
  const needs = await evalIn('window.__preview && window.__preview.needs ? window.__preview.needs.length : null');
  rows.push({ site, shown, imgs, nImg: last?.imgs ?? 0, needs });
  console.log(`${site.padEnd(16)} 首屏 ${shown == null ? '超时' : (shown / 1000).toFixed(2) + 's'}  图片 ${imgs == null ? (last?.imgs ? '超时' : '—') : (imgs / 1000).toFixed(2) + 's'}（${last?.imgs ?? 0} 张）  现读 ${needs ?? '?'} 个文件`);
}
fs.writeFileSync(path.join(BENCH, 'loadtime.json'), JSON.stringify({ rtt: RTT, bw: BW, rows }, null, 2));
ch.kill(); sim.kill();
process.exit(0);
