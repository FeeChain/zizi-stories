'use strict';
/* The page's only way out to the network. On Android every request goes through the native
   layer, which holds the key. In a desktop browser only copy-and-paste mode is available. */
const ZBridge = (() => {
  const native = typeof window !== 'undefined' ? window.ZiziAndroid : undefined;
  const waiting = new Map();
  let sequence = Date.now() % 1e12;

  if (typeof window !== 'undefined') {
    window.ziziNative = result => {
      const job = waiting.get(String(result && result.requestId));
      if (!job) return;
      waiting.delete(String(result.requestId));
      clearTimeout(job.timer);
      if (result.ok) job.resolve(result); else job.reject(Error(result.error || '请求没有成功。'));
    };
  }

  function call(start) {
    return new Promise((resolve, reject) => {
      const id = String(++sequence);
      const timer = setTimeout(() => { waiting.delete(id); reject(Error('等太久了，请再试一次。')); }, 330000);
      waiting.set(id, {resolve, reject, timer});
      start(id);
    });
  }

  async function body(url) {
    const response = await fetch(url, {cache: 'no-store'});
    if (!response.ok) throw Error('读取返回内容失败。');
    return response;
  }

  return {
    available: !!native,
    keyInfo() {
      if (!native) return {text: null, image: null, policy: 'saved'};
      try { return JSON.parse(native.keyInfo()); } catch { return {text: null, image: null}; }
    },
    originFor(base) {
      if (native) return native.originFor(String(base || ''));
      try { return new URL(base).origin; } catch { return ''; }
    },
    setKey(slot, base, key) {
      if (!native) return '在手机 App 里才能保存 Key。';
      return native.setKey(slot, String(base || ''), String(key || ''));
    },
    deleteKey(slot) { if (native) native.deleteKey(slot); },
    async request({slot, url, auth, headers, body: payload}) {
      if (!native) throw Error('浏览器里不能直接调用 AI，请用「复制粘贴」方式，或在手机 App 里使用。');
      const result = await call(id => native.request(id, slot, url, auth, JSON.stringify(headers || {}), JSON.stringify(payload)));
      return {status: result.status, text: await (await body(result.url)).text()};
    },
    async download(url) {
      if (!native) throw Error('浏览器里不能下载图片。');
      const result = await call(id => native.download(id, url));
      return (await body(result.url)).blob();
    },
    copy(text) {
      if (native) { native.copyText(text); return Promise.resolve(true); }
      return navigator.clipboard ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
    },
    saveFile(filename, text) {
      if (native) { native.saveFile(filename, text); return; }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    },
  };
})();
if (typeof module !== 'undefined') module.exports = ZBridge;
