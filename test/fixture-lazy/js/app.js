// 延后卷回归：首屏不等延后卷，各种引用方式在文件到达后都要拿到正确内容
import { dep } from './dep.js';
const r = { dep };
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const imgOk = (el) => new Promise((res) => {
  if (!el) return res('MISSING');
  const done = () => (el.complete && el.naturalWidth ? res(el.naturalWidth) : null);
  if (done() !== null) return;
  el.addEventListener('load', () => res(el.naturalWidth));
  el.addEventListener('error', () => res('ERR'));
  setTimeout(() => res('TIMEOUT'), 8000);
});
r.css = getComputedStyle(document.getElementById('h1')).color;
r.cssBg = /blob:/.test(getComputedStyle(document.getElementById('bg')).backgroundImage);
// 运行时插入（立即建好、立即插入）
document.body.insertAdjacentHTML('beforeend', '<img id="ins" src="img/inserted-e.png" alt="">');
// 记下这些引用发生时文件是否还在路上（挂起标记 / 未完成），确认回归真的走到了延后路径
r.pendingAtStart = !!document.querySelector('[data-tpkp-src]');
// Vue 式：模板先建好，过一会儿再克隆插入
const tpl = document.createElement('template');
tpl.innerHTML = '<img class="tc" src="img/template-f.png" alt="">';
// 运行时属性赋值
const im = new Image(); im.id = 'set'; im.src = 'img/g.png'; document.body.append(im);
const im2 = document.createElement('img'); im2.id = 'attr'; im2.setAttribute('src', 'img/h.png'); document.body.append(im2);
try { r.fetchLazy = (await (await fetch('img/c.png')).arrayBuffer()).byteLength; } catch (e) { r.fetchLazy = 'ERR:' + e.message; }
r.xhrLazy = await new Promise((res) => {
  const x = new XMLHttpRequest();
  x.open('GET', 'img/d.png'); x.responseType = 'arraybuffer';
  x.onload = () => res(x.response ? x.response.byteLength : 'EMPTY'); x.onerror = () => res('ERR');
  x.send();
});
await wait(200);
document.body.append(tpl.content.cloneNode(true));
// 懒加载路由：动态 import（模块的静态依赖一个在延后卷、一个在首屏）+ JS 插入路由样式（url() 指向另一个延后卷）。
// 写成 Vite 8 / rolldown 的产物形态（入口按根路径引用、反引号）：与 Vite 产物一样不被再打包，路由模块保持独立
try { r.route = (await import(`./route.js`)).route; } catch (e) { r.route = 'ERR:' + e.message; }
const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = 'css/route.css';
await new Promise((res) => { link.onload = res; link.onerror = res; document.head.append(link); setTimeout(res, 8000); });
const probe = document.createElement('div'); probe.id = 'route'; document.body.append(probe);
r.routeCss = getComputedStyle(probe).color;
r.routeBg = /blob:/.test(getComputedStyle(probe).backgroundImage);
for (const id of ['a', 's', 'ins', 'set', 'attr']) r['img_' + id] = await imgOk(document.getElementById(id));
r.img_tc = await imgOk(document.querySelector('.tc'));
r.marks = document.querySelectorAll('[data-tpkp-src],[data-tpkp-srcset]').length;
window.__lazyResults = r;
