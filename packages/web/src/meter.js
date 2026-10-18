// 使用统计（TapeMeter，方案见 TapeMater 仓库 docs/PROPOSAL.md §9）：回答「用户卡在付费漏斗的哪一步、在什么环境」。
// 只记事件名和少量分类属性：不记文件名、文件内容、钱包地址、交易哈希，没有 cookie、没有持久访客 ID。
// SDK 随网站打包上链；数据发到 tapemeter.meowoo.site。浏览器开启 DNT / GPC 时 SDK 什么都不发。
// 本地开发（vite dev）默认不上报，要调试时在 .env.local 写 VITE_TM_ENDPOINT=http://127.0.0.1:8787/e；?e2e=1 自动化也不上报。
import './vendor/tapemeter.js';

const SITE = '1.2.344.tape';
const endpoint = import.meta.env.VITE_TM_ENDPOINT || undefined;
let on = false;
try { on = (!import.meta.env.DEV || !!endpoint) && !new URLSearchParams(location.search).get('e2e'); } catch {}
if (on) window.tm?.init({ site: SITE, endpoint });

export function track(name, props) {
  if (!on) return;
  try { window.tm?.(name, props); } catch {}
}

/** 错误原因：截短，并抹掉其中的地址 / 哈希（钱包报错里常带账户地址） */
export function reasonOf(e) {
  return String(e?.shortMessage || e?.message || e || '').replace(/0x[0-9a-fA-F]{8,}/g, '0x…').slice(0, 64);
}

/** 耗时分档，方便按档聚合（原始毫秒值每个都不同，聚合不出分布） */
export function msBucket(ms) {
  const s = ms / 1000;
  return s < 1 ? '<1s' : s < 3 ? '1-3s' : s < 10 ? '3-10s' : s < 20 ? '10-20s' : s < 40 ? '20-40s' : '>40s';
}

/** 美元金额分档 */
export function usdBucket(usd) {
  if (!(usd > 0)) return '0';
  return usd < 0.1 ? '<0.1' : usd < 0.5 ? '0.1-0.5' : usd < 1 ? '0.5-1' : usd < 2 ? '1-2' : '>=2';
}
