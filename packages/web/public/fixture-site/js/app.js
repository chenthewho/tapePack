// 模拟 esbuild 产物：依赖已内联，无 import 语句。
const util = (() => 'util-ok')();
const lazy = 'lazy-ok';
const r = {};
r.util = util;
r.lazy = lazy;
r.inlineClassic = window.__inlineClassic === true;
try { r.fetchJson = (await (await fetch('data.json')).json()).v; } catch (e) { r.fetchJson = 'ERR:' + e.message; }
try { r.storedBin = (await (await fetch('img/blob.bin')).arrayBuffer()).byteLength; } catch (e) { r.storedBin = 'ERR:' + e.message; }
r.css = getComputedStyle(document.getElementById('h')).color;
const bg = getComputedStyle(document.getElementById('bgprobe')).backgroundImage;
r.cssBg = bg !== 'none' && /blob:|data:/.test(bg);
const imgOk = (id) => new Promise((res) => {
  const el = document.getElementById(id);
  if (el.complete && el.naturalWidth) res(el.naturalWidth);
  else { el.onload = () => res(el.naturalWidth); el.onerror = () => res('ERR'); setTimeout(() => res('TIMEOUT'), 4000); }
});
r.svgLoaded = await imgOk('logo');
r.pngLoaded = await imgOk('px');
try { localStorage.setItem('x', '1'); r.storage = 'writable'; } catch { r.storage = 'blocked'; }
try { r.parent = String(parent.document.title); } catch { r.parent = 'blocked'; }
r.title = document.title;
r.stayed = true;
window.__siteResults = r;
try { parent.postMessage({ type: 'fixture-results', results: r }, '*'); } catch {}
