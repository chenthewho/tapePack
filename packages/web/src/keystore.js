// 临时操作员钱包的钥匙存取（审计 #1：不再明文落盘）。
// - 加密：AES-GCM，密钥是 WebCrypto 生成的「不可导出」CryptoKey，只存在本站 IndexedDB 里——
//   脚本能用它解密，但拿不到密钥本身；localStorage 里只有密文（复制浏览器数据目录 / 看 localStorage 都还原不出私钥）。
// - 为什么还要落盘：上传中途关页面时，临时钱包里可能留有余额，下次打开要能找回。
// - 退款成功即删除（onchain.refundOperator 调 clear）；IndexedDB / WebCrypto 不可用时退回只存内存（关页面即丢，余额小）。
// - 兼容：旧版本留下的明文钥匙（0x…）读取后立即改存为密文。

const PREFIX = 'tapepack:op:';
const DB = 'tapepack-keystore', STORE = 'keys', KEY_ID = 'op-wrap';
const mem = new Map();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = (db, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
  t.oncomplete = () => res(req?.result);
  t.onerror = () => rej(t.error);
});

let wrapKeyP = null;
/** 取（或首次生成）不可导出的 AES-GCM 密钥 */
function wrapKey() {
  if (!wrapKeyP) {
    wrapKeyP = (async () => {
      const db = await idb();
      let k = await tx(db, 'readonly', (s) => s.get(KEY_ID));
      if (!k) {
        k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        await tx(db, 'readwrite', (s) => s.put(k, KEY_ID));
      }
      return k;
    })().catch((e) => { wrapKeyP = null; throw e; });
  }
  return wrapKeyP;
}

async function encrypt(pk) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(), new TextEncoder().encode(pk)));
  return JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) });
}
async function decrypt(text) {
  const { iv, ct } = JSON.parse(text);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await wrapKey(), unb64(ct)));
}

export const keys = {
  async load(cid) {
    let raw = null;
    try { raw = localStorage.getItem(PREFIX + cid); } catch {}
    if (!raw) return mem.get(cid) || null;
    if (/^0x[0-9a-f]{64}$/i.test(raw)) { await keys.save(cid, raw); return raw; } // 旧版明文 → 改存密文
    try { return await decrypt(raw); } catch { return mem.get(cid) || null; } // 解不开（密钥被清）：只能放弃
  },
  async save(cid, pk) {
    mem.set(cid, pk);
    try { localStorage.setItem(PREFIX + cid, await encrypt(pk)); }
    catch { try { localStorage.removeItem(PREFIX + cid); } catch {} } // 加密不可用：只留内存，绝不明文落盘
  },
  async clear(cid) {
    mem.delete(cid);
    try { localStorage.removeItem(PREFIX + cid); } catch {}
  },
};
