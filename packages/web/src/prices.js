// 原生币实时美元价（BNB / OKB / ETH）。页面上所有美元金额、服务费的封顶 $2 与免费门槛 $0.10 都按它折算。
// 先读链上 Chainlink 预言机（走读链节点，不请求第三方网站），读不到的再用交易所行情（core/src/prices.mjs）；5 分钟内复用。
// 都取不到时退回 chains.mjs 的快照价，并标记为「非实时」——此时服务费不收（快照可能偏差数倍：2026-10 OKB 快照 $20、实际 $116）。

import { chainByKey, nativeUsdOf } from '@tapepack/core/src/chains.mjs';
import { fetchPriceQuotes } from '@tapepack/core/src/prices.mjs';

const TTL = 5 * 60_000;
let live = null, sources = {}, at = 0, pending = null;
const listeners = new Set();

/** 拉取（或复用）实时价；失败时保留上次的实时价 */
export function refreshPrices() {
  if (live && Date.now() - at < TTL) return Promise.resolve(live);
  if (!pending) {
    pending = fetchPriceQuotes()
      .then((q) => {
        if (Object.keys(q.prices).length) { live = q.prices; sources = q.sources; at = Date.now(); listeners.forEach((f) => f(live)); }
        return live;
      }, () => live)
      .finally(() => { pending = null; });
  }
  return pending;
}
/** 当前可用的价格：实时优先，否则快照 */
export const priceOf = (key) => live?.[key] ?? nativeUsdOf(chainByKey(key));
/** 这条链的价格是否为实时价 */
export const priceIsLive = (key) => !!live?.[key];
/** 这条链的实时价来源：oracle（Chainlink 链上预言机）/ coingecko / okx / binance */
export const priceSourceOf = (key) => (live?.[key] ? sources[key] : null);
/** 实时价更新时回调（页面据此重算显示） */
export const onPrices = (f) => { listeners.add(f); return () => listeners.delete(f); };
