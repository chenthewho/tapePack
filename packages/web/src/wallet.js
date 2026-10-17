// 钱包连接：浏览器扩展（EIP-6963 多钱包发现 + 旧式 window.ethereum / okxwallet）与 WalletConnect（手机钱包扫码）。
// 返回统一的连接对象 { provider: EIP-1193, account, name, kind, disconnect() }。

import { CHAINS } from '@tapepack/core/src/chains.mjs';

const injected = [];
const listeners = new Set();
const emit = () => listeners.forEach((f) => f([...injected]));
function add(name, provider, icon = '') {
  if (!provider || injected.some((x) => x.provider === provider)) return;
  injected.push({ name, provider, icon });
  emit();
}

/** 发现浏览器扩展钱包；onChange 会在每次发现新钱包时被调用 */
export function watchInjected(onChange) {
  listeners.add(onChange);
  onChange([...injected]);
  if (listeners.size === 1) {
    window.addEventListener('eip6963:announceProvider', (e) => add(e.detail.info.name, e.detail.provider, e.detail.info.icon));
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    setTimeout(() => {
      if (window.okxwallet) add('OKX Wallet', window.okxwallet);
      if (window.ethereum) add(window.ethereum.isOkxWallet ? 'OKX Wallet' : window.ethereum.isMetaMask ? 'MetaMask' : '浏览器钱包', window.ethereum);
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

// —— WalletConnect ——
const WC_KEY = 'tapepack:wcProjectId';
export function wcProjectId() {
  try { return localStorage.getItem(WC_KEY) || import.meta.env.VITE_WC_PROJECT_ID || ''; } catch { return import.meta.env.VITE_WC_PROJECT_ID || ''; }
}
export function setWcProjectId(id) { try { localStorage.setItem(WC_KEY, String(id).trim()); } catch {} }

let wcProvider = null;
async function wcInit() {
  if (wcProvider) return wcProvider;
  const projectId = wcProjectId();
  if (!projectId) throw new Error('缺少 WalletConnect projectId');
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
  wcProvider = await EthereumProvider.init({
    projectId,
    showQrModal: false, // 二维码自己画（不引入 AppKit 弹窗）
    optionalChains: CHAINS.map((c) => c.chainId),
    rpcMap: Object.fromEntries(CHAINS.map((c) => [c.chainId, c.rpcs[0]])),
    metadata: { name: 'TapePack', description: 'DeWEB 链上前端压缩与上链', url: location.origin, icons: [] },
  });
  return wcProvider;
}
const wcConn = (p) => ({
  provider: p, account: p.accounts[0], kind: 'wc',
  name: p.session?.peer?.metadata?.name || 'WalletConnect',
  disconnect: () => p.disconnect().catch(() => {}),
});

/** 扫码连接：onUri(uri) 收到配对链接（画二维码 / 手机直接打开） */
export async function connectWalletConnect(onUri) {
  const p = await wcInit();
  if (p.session && p.accounts?.length) return wcConn(p);
  p.on('display_uri', onUri);
  try { await p.connect(); } finally { p.removeListener?.('display_uri', onUri); }
  if (!p.accounts?.length) throw new Error('手机钱包没有返回账户');
  return wcConn(p);
}

/** 页面重开时恢复上次的 WalletConnect 会话（不弹任何东西） */
export async function restoreWalletConnect() {
  if (!wcProjectId()) return null;
  try {
    const p = await wcInit();
    return p.session && p.accounts?.length ? wcConn(p) : null;
  } catch { return null; }
}

export async function qrDataUrl(text) {
  const { default: QR } = await import('qrcode');
  return QR.toDataURL(text, { width: 240, margin: 1 });
}
