// 引用图剪枝：从 HTML 页面出发收集所有被引用的文件，未引用者剔除（README、孤儿图片、
// 设计稿、源码目录等）。零依赖、双端（Node/浏览器）。
//
// 保守取向——宁可多留：
//   1) 所有 *.html 都是根（多页站点的每个页面都会被直接访问）；
//   2) HTML：src/href/poster/data/srcset 属性、内联 <style> 的 url()/@import；
//   3) CSS：url() 与 @import 递归；
//   4) JS：全部字符串字面量里出现的路径（覆盖 import/fetch/new Worker/new URL/wasm 实例化），
//      含反引号模板字符串；
//   5) 动态路径（宁多留）：模板字符串里带扩展名的路径片段，${…} 当通配符匹配
//      （`${base}/${id}-1536.webp` → 保留所有 …/…-1536.webp）；拼接用的文件名后缀片段
//      （'-1536.webp'、'.json'，即 fetch(lang + '.json')）→ 保留所有以它结尾的文件；
//   6) 约定保留：根 favicon.ico / robots.txt（浏览器会自动请求，静态扫描看不到）。
// 更隐蔽的动态路径仍可能扫不到——报告里明列剔除项，网页版可勾选保留，CLI 可用 --no-prune 关闭。

const dec = new TextDecoder();

/** 约定文件：即使无静态引用也保留（浏览器自动请求） */
export const KEEP_BY_CONVENTION = new Set(['favicon.ico', 'favicon.png', 'robots.txt', 'manifest.webmanifest', 'site.webmanifest']);

export function pruneUnreferenced(files) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const roots = files.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path);
  const keep = new Set(roots);
  const queue = [...roots];

  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
  const resolve = (ref, fromDir) => {
    if (!ref || /^(data:|blob:|https?:|mailto:|tel:|javascript:|#)/i.test(ref)) return null;
    try {
      const u = new URL(ref, 'https://t.invalid/' + fromDir);
      if (u.origin !== 'https://t.invalid') return null;
      let p = decodeURIComponent(u.pathname).replace(/^\/+/, '').split(/[?#]/)[0];
      if (!p || p.endsWith('/')) p += 'index.html';
      return byPath.has(p) ? p : null; // 只认「确实存在的文件」，避免把外部链接当引用
    } catch { return null; }
  };

  const attrRe = /\b(src|href|poster|data|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  const cssUrlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi;
  const importRe = /@import\s+(?:"([^"]+)"|'([^']+)')/gi;
  const strRe = /(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  // 反引号模板字符串（${…} 内允许一层花括号）
  const tplRe = /`((?:\\[\s\S]|\$\{(?:[^{}]|\{[^{}]*\})*\}|[^`\\$]|\$(?!\{))*)`/g;
  const holeRe = /\$\{(?:[^{}]|\{[^{}]*\})*\}/g;
  const HOLE = '\u0000';
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const EXT_END = /\.[a-z0-9]{1,8}$/i;
  /** 按规则保留所有匹配的文件（动态路径） */
  const keepWhere = (test) => { for (const f of files) if (!keep.has(f.path) && test(f.path)) { keep.add(f.path); queue.push(f.path); } };

  /** 一个字符串片段：完整路径照常解析；拼接用的文件名后缀（-1536.webp / .json）保留所有以它结尾的文件 */
  function strPiece(s, addAnyBase) {
    if (!s || s.length > 512) return;
    addAnyBase(s);
    if (/^[-_.][\w.-]*$/.test(s) && EXT_END.test(s) && s.length >= 4) keepWhere((p) => p.toLowerCase().endsWith(s.toLowerCase()));
  }
  function scanJs(code, addAnyBase) {
    let m;
    strRe.lastIndex = 0;
    while ((m = strRe.exec(code))) strPiece(m[2], addAnyBase);
    tplRe.lastIndex = 0;
    while ((m = tplRe.exec(code))) {
      if (m[1].length > 4096) continue;
      // 模板里常是整段 HTML：按空白 / 引号 / = , ( ) < > 切出路径样的片段
      for (const tok of m[1].replace(holeRe, HOLE).split(/[\s"'`=,()<>]+/)) {
        if (!tok) continue;
        if (!tok.includes(HOLE)) { strPiece(tok, addAnyBase); continue; }
        const clean = tok.split(/[?#]/)[0].replace(/^(\.{1,2}\/)+|^\/+/, '');
        const parts = clean.split(HOLE);
        if (!EXT_END.test(parts[parts.length - 1])) continue; // 没有扩展名的（${url}、${dir}/${name}）太宽，不猜
        const re = new RegExp('(?:^|/)' + parts.map(esc).join('.*') + '$', 'i');
        keepWhere((p) => re.test(p));
      }
    }
  }

  function drainQueue() {
    while (queue.length) {
      const p = queue.pop();
      const f = byPath.get(p);
      if (!f) continue;
      const dir = dirOf(p);
      const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
      const text = () => dec.decode(f.bytes);
      const add = (ref) => { const t = ref && resolve(ref, dir); if (t && !keep.has(t)) { keep.add(t); queue.push(t); } };
      // JS 字符串的基准混杂：import/new URL 相对 JS 文件，fetch/new Worker 相对页面根——两个都试（宁多留）
      const addAnyBase = (ref) => { add(ref); if (ref && !/^(\.{1,2}\/|\/|https?:|data:|blob:|#)/i.test(ref)) { const t = resolve(ref, ''); if (t && !keep.has(t)) { keep.add(t); queue.push(t); } } };

      if (/^html?$/.test(ext)) {
        let m;
        attrRe.lastIndex = 0;
        while ((m = attrRe.exec(text()))) {
          const v = m[2] ?? m[3] ?? '';
          if (m[1].toLowerCase() === 'srcset') v.split(',').forEach((part) => add(part.trim().split(/\s+/)[0]));
          else add(v);
        }
        // 内联 <style> 与内联 <script>：<style> 扫 url()/@import；<script> 按 JS 字符串扫
        for (const re of [cssUrlRe, importRe]) {
          re.lastIndex = 0;
          while ((m = re.exec(text()))) add(m[1] ?? m[2] ?? m[3]);
        }
        const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
        while ((m = scriptRe.exec(text()))) scanJs(m[1], addAnyBase);
      } else if (ext === 'css') {
        let m;
        for (const re of [cssUrlRe, importRe]) {
          re.lastIndex = 0;
          while ((m = re.exec(text()))) add(m[1] ?? m[2] ?? m[3]);
        }
      } else if (/^m?js$/.test(ext)) {
        scanJs(text(), addAnyBase);
      }
    }
  }

  drainQueue();

  // 兜底救援：压缩代码里的正则字面量（如 /["']/）会让字符串配对错位，漏掉真实引用。
  // 被剪文件的「文件名」出现在保留文件的文本里 → 视为被引用（宁多留），并重跑图展开。
  // 收紧条件防误捞：文件名站内唯一（避免 site.js 这类同名碰撞）、长度 ≥8、非文档类。
  const baseCount = new Map();
  for (const f of files) { const b = f.path.split('/').pop(); baseCount.set(b, (baseCount.get(b) || 0) + 1); }
  const DOC_RE = /^(readme|license|changelog|notice|contributing|authors)/i;
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of files) {
      if (keep.has(f.path)) continue;
      const base = f.path.split('/').pop();
      if (base.length < 8 || !/\.[a-z0-9]{1,8}$/i.test(base) || DOC_RE.test(base) || baseCount.get(base) !== 1) continue;
      for (const kp of keep) {
        const kf = byPath.get(kp);
        if (!kf || !/\.(m?js|css|html?)$/i.test(kp)) continue;
        if (kf.bytes.length <= 4 * 1024 * 1024 && dec.decode(kf.bytes).includes(base)) {
          keep.add(f.path); queue.push(f.path); changed = true;
          break;
        }
      }
    }
    drainQueue();
  }

  for (const c of KEEP_BY_CONVENTION) if (byPath.has(c)) keep.add(c);

  const kept = files.filter((f) => keep.has(f.path));
  const dropped = files.filter((f) => !keep.has(f.path)).map((f) => ({ path: f.path, bytes: f.bytes.length }));
  return { kept, dropped, droppedBytes: dropped.reduce((s, d) => s + d.bytes, 0) };
}
