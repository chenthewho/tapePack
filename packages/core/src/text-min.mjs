// 纯文本压缩器（零依赖，浏览器/Node 双端）：HTML / SVG 保守压缩。
// 语义安全：保护 script/style/pre/textarea 内容；只动注释与标签间空白。

const enc = new TextEncoder();

export function minifyHtml(text) {
  const keep = [];
  let out = text.replace(/<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (m) => {
    keep.push(m);
    return `\u0000${keep.length - 1}\u0000`;
  });
  out = out
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n\s*\n/g, '\n');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}

export function minifySvg(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ');
}

export function minifyJson(text) {
  return JSON.stringify(JSON.parse(text));
}

export const te = enc;
