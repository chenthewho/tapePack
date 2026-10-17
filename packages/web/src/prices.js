// 原生币实时美元价（BNB / OKB / ETH）。页面上所有美元金额、服务费的封顶 $2 与免费门槛 $0.20 都按它折算。
// 来源 CoinGecko 公共接口（允许浏览器跨域），5 分钟内复用；取不到时退回 chains.mjs 的快照价，
// 并标记为「非实时」——此时服务费不收（快照可能偏差数倍：2026-10 OKB 快照 $20、实际 $116）。

import { chainByKey, nativeUsdOf } from '@tapepack/core/src/chains.mjs';

const IDS = { bnb: 'binancecoin', xlayer: 'okb', base: 'ethereum' };
const URL = 'https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=' + Object.values(IDS).join(',');
const TTL = 5 * 60_000;
let live = null, at = 0, pending = null;
const listeners = new Set();

/** 拉取（或复用）实时价；失败时保留上次的实时价 */
export function refreshPrices() {
  if (live && Date.now() - at < TTL) return Promise.resolve(live);
  if (!pending) {
    pending = fetch(URL, { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined })
      .then((r) => r.json())
      .then((j) => {
        const m = {};
        for (const [k, id] of Object.entries(IDS)) { const v = Number(j?.[id]?.usd); if (v > 0) m[k] = v; }
        if (Object.keys(m).length) { live = m; at = Date.now(); listeners.forEach((f) => f(live)); }
        return live;
      })
      .catch(() => live)
      .finally(() => { pending = null; });
  }
  return pending;
}
/** 当前可用的价格：实时优先，否则快照 */
export const priceOf = (key) => live?.[key] ?? nativeUsdOf(chainByKey(key));
/** 这条链的价格是否为实时价 */
export const priceIsLive = (key) => !!live?.[key];
/** 实时价更新时回调（页面据此重算显示） */
export const onPrices = (f) => { listeners.add(f); return () => listeners.delete(f); };
