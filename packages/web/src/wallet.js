// 钱包连接：浏览器扩展（EIP-6963 多钱包发现 + 旧式 window.ethereum / okxwallet）与 WalletConnect（手机钱包扫码）。
// 返回统一的连接对象 { provider: EIP-1193, account, name, kind, disconnect() }。

import { CHAINS } from '@tapepack/core/src/chains.mjs';

const injected = [];
const listeners = new Set();
const emit = () => listeners.forEach((f) => f([...injected]));
function add(name, provider, icon = '', legacy = false) {
  if (!provider || injected.some((x) => x.provider === provider)) return;
  // 有钱包按 EIP-6963 报到后，旧式入口一律去掉：window.ethereum / okxwallet 往往是同一扩展的另一个对象
  // （按对象去不了重），而且常被币安、OKX 等抢占并自称 isMetaMask，会多出「OKX Wallet」「MetaMask」两个重复项
  if (!legacy) for (let i = injected.length - 1; i >= 0; i--) if (injected[i].legacy) injected.splice(i, 1);
  injected.push({ name, provider, icon, legacy });
  emit();
}

/** 发现浏览器扩展钱包；onChange 会在每次发现新钱包时被调用 */
export function watchInjected(onChange) {
  listeners.add(onChange);
  onChange([...injected]);
  if (listeners.size === 1) {
    window.addEventListener('eip6963:announceProvider', (e) => add(e.detail.info.name, e.detail.provider, e.detail.info.icon));
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    // 不支持 EIP-6963 的老钱包：没有任何钱包报到时才退回 window.okxwallet / window.ethereum
    setTimeout(() => {
      if (injected.length) return;
      if (window.okxwallet) add('OKX Wallet', window.okxwallet, '', true);
      if (window.ethereum) add(window.ethereum.isOkxWallet ? 'OKX Wallet' : window.ethereum.isMetaMask ? 'MetaMask' : '浏览器钱包', window.ethereum, '', true);
    }, 400);
  }
  return () => listeners.delete(onChange);
}

export async function connectInjected(entry) {
  const [account] = await entry.provider.request({ method: 'eth_requestAccounts' });
  if (!account) throw new Error('钱包没有返回账户');
  return {
    provider: entry.provider, account, name: entry.name, kind: 'injected',
    // 扩展钱包的「断开」只在支持 EIP-2255 的钱包里真正撤销站点权限；其余仅本页忘记
    disconnect: async () => { try { await entry.provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); } catch {} },
  };
}

// —— WalletConnect（Reown AppKit）——
// 与 TapeCode 线上完全同款：AppKit 1.8.24 + ethers 适配器（WalletConnect 2.23.7）、X Layer/BNB/Base、
// 推荐钱包顺序、关掉邮箱/社交登录等附加功能。币安 App 等手机钱包经它扫码连接。
// projectId 只用构建时注入的 VITE_WC_PROJECT_ID（审计 #7：不再允许 localStorage 覆盖，免得被换成第三方项目观测会话）
const SESSION_FLAG = 'tapepack:appkit'; // 连过才在重开页面时恢复，避免无谓加载 AppKit
export function wcProjectId() {
  return import.meta.env.VITE_WC_PROJECT_ID || '';
}

// WalletConnect 钱包库 ID：MetaMask、OKX、币安、Trust、Bitget 等（与 TapeCode 相同）
const FEATURED = [
  'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96',
  '971e689d0a5be527bac79629b4ee9b925e82208e5168b733496a09c0faed0709',
  '8a0ee50d1f22f6651afcae7eb4253e52a3310b90af5daef78a8c4929a9bb99d4',
  '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0',
  '38f5d18bd8522c244bdd70cb4a68e0e718865155811c043f052fb9f1c51de662',
  '20459438007b75f4f4acb98bf29aa3b800550309646d375da5fd4aac6c2a2c66',
];

let kitP = null, nets = null;
function appkit() {
  if (kitP) return kitP;
  kitP = (async () => {
    const projectId = wcProjectId();
    if (!projectId) throw new Error('缺少 WalletConnect projectId');
    const [{ createAppKit }, { EthersAdapter }, { xLayer, bsc, base }] = await Promise.all([
      import('@reown/appkit'), import('@reown/appkit-adapter-ethers'), import('@reown/appkit/networks'),
    ]);
    nets = { 196: xLayer, 56: bsc, 8453: base };
    return createAppKit({
      adapters: [new EthersAdapter()],
      networks: [xLayer, bsc, base],
      defaultNetwork: xLayer,
      projectId,
      metadata: { name: 'TapePack', description: 'DeWEB 链上前端压缩与上链', url: location.origin, icons: [location.origin + '/icon.png'] },
      featuredWalletIds: FEATURED,
      enableCoinbase: false,
      themeMode: 'light',
      themeVariables: { '--w3m-accent': '#2b5bb7' },
      features: { email: false, socials: false, analytics: false, swaps: false, onramp: false, send: false, history: false, receive: false },
    });
  })().catch((e) => { kitP = null; throw e; });
  return kitP;
}
const addrOf = (a) => (a?.isConnected && a.address ? a.address : null);
const pending = (a) => a?.status === 'connecting' || a?.status === 'reconnecting';
/** 等 AppKit 的账户状态稳定（不在连接/重连中），返回地址或 null */
function settled(kit) {
  return new Promise((res) => {
    let un = null;
    const check = () => { const a = kit.getAccount('eip155'); if (pending(a)) return false; un?.(); res(addrOf(a)); return true; };
    if (!check()) un = kit.subscribeAccount(check, 'eip155');
  });
}

// AppKit → 标准 EIP-1193：切链走 kit.switchNetwork；其余请求显式带上当前链（TapeCode 同款）
function appkitConn(kit, account) {
  const provider = {
    async request({ method, params }) {
      if (method === 'eth_chainId') return '0x' + Number(kit.getChainId()).toString(16);
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
      if (method === 'wallet_switchEthereumChain') {
        const n = nets[parseInt(params[0].chainId, 16)];
        if (!n) throw Object.assign(new Error('不支持的链'), { code: 4902 });
        await kit.switchNetwork(n, { throwOnFailure: true });
        return null;
      }
      if (method === 'wallet_addEthereumChain') return null; // 三条链 AppKit 都已内置
      const wp = kit.getWalletProvider();
      if (!wp) throw new Error('钱包连接已断开');
      return wp.request({ method, params }, `eip155:${Number(kit.getChainId())}`);
    },
    on(ev, cb) {
      let last = account.toLowerCase();
      if (ev === 'accountsChanged') kit.subscribeAccount((a) => {
        if (pending(a)) return;
        const x = (addrOf(a) || '').toLowerCase();
        if (x !== last) { last = x; cb(x ? [addrOf(a)] : []); }
      }, 'eip155');
    },
    removeListener() {},
  };
  return {
    provider, account, kind: 'wc', name: kit.getWalletInfo?.('eip155')?.name || 'WalletConnect',
    disconnect: async () => { try { localStorage.removeItem(SESSION_FLAG); } catch {} await kit.disconnect().catch(() => {}); },
  };
}

/** 打开 AppKit 连接窗口（扫码 / 选钱包），连上返回连接对象；用户关窗则抛「已取消」 */
export async function connectWalletConnect() {
  const kit = await appkit();
  await kit.ready?.();
  let addr = await settled(kit);
  if (!addr) {
    addr = await new Promise((res) => {
      let done = false, ua = null, us = null;
      const fin = (v) => { if (done) return; done = true; ua?.(); us?.(); res(v); };
      ua = kit.subscribeAccount((a) => { const x = addrOf(a); if (x && !pending(a)) fin(x); }, 'eip155');
      us = kit.subscribeState((st) => { if (st.open === false) setTimeout(() => fin(addrOf(kit.getAccount('eip155'))), 400); });
      kit.open({ view: 'Connect' });
    });
  }
  if (!addr) throw new Error('已取消连接');
  try { localStorage.setItem(SESSION_FLAG, '1'); } catch {}
  return appkitConn(kit, addr);
}

/** 页面重开时恢复上次的连接（只在之前连过时加载 AppKit，不弹窗） */
/**
 * 扫码连接（WalletConnect / Reown AppKit）能不能用：AppKit 初始化、打开时自己读写 localStorage（没包 try/catch），
 * tape:// 预览沙箱是不透明来源，一读就抛 SecurityError（TAP-10 §8.3 预览模式不能读写持久存储）——
 * 存储不可用时就别让用户走到 AppKit（10-28 有人在沙箱里连点 37 次，每次都是原始英文报错）
 */
export function wcBlocked() {
  try { localStorage.getItem('tpk-probe'); return false; } catch { return true; }
}

export async function restoreWalletConnect() {
  try { if (!localStorage.getItem(SESSION_FLAG) || !wcProjectId()) return null; } catch { return null; }
  try {
    const kit = await appkit();
    await kit.ready?.();
    const addr = await Promise.race([settled(kit), new Promise((r) => setTimeout(() => r(null), 8000))]);
    return addr ? appkitConn(kit, addr) : null;
  } catch { return null; }
}
