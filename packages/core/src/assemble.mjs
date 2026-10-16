// 分组装配（零 Node 依赖，浏览器/Node 双端）：文本/存储分组、loader 渲染。
// 浏览器端（web）与 CLI/MCP（pack.mjs）共用，保证产物格式完全一致。

/** gzip 收益明显、进文本组的扩展名；其余进存储组 */
export const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'xml', 'map', 'webmanifest', 'csv']);

/** 内层结构分组的产物描述；真正编码见 tpk.mjs 的 encodeTpk / encodeTpkGzip */
export function splitGroups(files) {
  const text = [], stored = [];
  for (const f of files) {
    const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase();
    (TEXT_EXT.has(ext) ? text : stored).push(f);
  }
  return { text, stored };
}

/**
 * 渲染 loader index.html。
 * @param {string} template loader-template.html 原文（Node 端 fs 读，web 端 ?raw 导入）
 * @param {object[]} files 站点文件（取 index.html 的 <title>）
 * @param {Array<[string, number]>} groups [[档案名, gzip?], ...]
 * @param {{ embed?: Uint8Array[], minify?: (code: string) => Promise<string>, title?: string }} [opts]
 */
export function renderLoaderHtml(template, files, groups, opts = {}) {
  let tpl = template;
  const idx = files.find((f) => /^(index\.html|index\.htm)$/i.test(f.path));
  const m = idx && new TextDecoder().decode(idx.bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = opts.title || (m ? m[1].trim().slice(0, 120) : '');
  tpl = tpl.replace('<title>...</title>', `<title>${title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</title>`);

  let embed = 'null';
  if (opts.embed && groups.length) {
    const parts = groups.map(([name, gz], i) => JSON.stringify([name, gz, toBase64(opts.embed[i])]));
    embed = '[' + parts.join(',') + ']';
  }
  tpl = tpl.replace(/__TPK_GROUPS__/g, JSON.stringify(groups.length ? groups : [['g0.tpk', 1]]));
  tpl = tpl.replace(/__TPK_EMBED__/g, embed);

  if (!opts.minify) return tpl;
  // 最小化：内联脚本过压缩器，HTML 骨架去过注释/空白
  return opts.minify(tpl);
}

function toBase64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s);
}
