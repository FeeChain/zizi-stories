'use strict';
/* Everything stays on the phone: the word library, the asset library, books and settings. */
const ZStore = ((E) => {
  const STORES = ['items', 'stories', 'assets', 'settings'];
  const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  const ID = /^[A-Za-z0-9_-]{1,64}$/;
  const SIZES = ['large', 'medium', 'small'];
  const PLACES = ['hk', 'gz'];

  /* What each app starts with: where the stories happen (ZPrompt.PLACES) and the AI services that work
     there (the matching ZProviders presets). One key covers text and pictures in both. */
  const START = {
    // Gemini draws transparent stickers.
    hk: {place: 'hk',
      text: {preset: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest'},
      image: {preset: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-nano-banana-3', size: '1024x1024'}},
    // Gemini is not offered in mainland China; Qwen is, without a VPN. Qwen's best models.
    gz: {place: 'gz',
      text: {preset: 'qwen', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-max'},
      image: {preset: 'qwen', base: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-image-3.0-pro', size: '1024x1024'}},
  };
  const defaults = edition => ({
    id: 'main',
    // Public build placeholder: 'once' | 'session' join 'saved' when the app is shared with other families.
    keyPolicy: 'saved',
    ...(START[edition] || START.hk),
    // script: the characters the child reads. Version 1 is simplified only; 'hant' (traditional) is kept
    // as a placeholder for later and is not offered in the app.
    make: {script: 'hans', targetMode: 'random', count: 2, pages: 6, themeMode: 'random', theme: '', textMode: 'auto', imageMode: 'auto'},
    reader: {textPosition: 'below'},
  });
  const DEFAULTS = defaults(E && E.id);

  function memory() {
    const data = Object.fromEntries(STORES.map(s => [s, new Map()]));
    const copy = v => v == null ? v : JSON.parse(JSON.stringify(v));
    return {
      async all(store) { return [...data[store].values()].map(copy); },
      async get(store, id) { return copy(data[store].get(id)); },
      async put(store, value) { data[store].set(value.id, copy(value)); },
      async del(store, id) { data[store].delete(id); },
    };
  }

  function indexed(name = 'zizi-stories') {
    let opening;
    const open = () => opening || (opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        for (const store of STORES) if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, {keyPath: 'id'});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(Error('手机未能打开存储空间。'));
    }));
    async function run(store, mode, action) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = action(tx.objectStore(store));
        tx.oncomplete = () => resolve(request && request.result);
        tx.onerror = tx.onabort = () => reject(Error(mode === 'readwrite' ? '手机空间不足，没有保存成功。' : '读取失败。'));
      });
    }
    /* Every record of a store. One Chromium cannot read back (a large book whose file was lost, as
       when the phone dies while saving) is left out and counted, instead of failing the lot: that
       made the whole app look empty, words and pictures included. */
    const unreadable = {};
    async function all(store) {
      try {
        const out = await run(store, 'readonly', s => s.getAll());
        unreadable[store] = 0;
        return out;
      } catch (error) {
        const keys = await run(store, 'readonly', s => s.getAllKeys());
        const out = [];
        for (const key of keys) {
          try { const value = await run(store, 'readonly', s => s.get(key)); if (value) out.push(value); }
          catch { /* counted below */ }
        }
        unreadable[store] = keys.length - out.length;
        return out;
      }
    }
    return {
      all,
      unreadable: () => ({...unreadable}),
      get: (store, id) => run(store, 'readonly', s => s.get(id)),
      put: (store, value) => run(store, 'readwrite', s => s.put(value)),
      del: (store, id) => run(store, 'readwrite', s => s.delete(id)),
    };
  }

  function makeId(prefix) {
    const random = typeof crypto !== 'undefined' && crypto.getRandomValues
      ? [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(36).padStart(2, '0')).join('')
      : Math.random().toString(36).slice(2, 14);
    return `${prefix}_${Date.now().toString(36)}${random}`.slice(0, 40);
  }

  function merge(base, extra) {
    const out = {...base};
    for (const [key, value] of Object.entries(extra || {})) {
      out[key] = value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object' ? merge(base[key], value) : value;
    }
    return out;
  }

  function create(backend) {
    const now = () => new Date().toISOString();
    const api = {
      async items() { return (await backend.all('items')).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); },
      async addItems(texts, level) {
        const existing = new Map((await backend.all('items')).map(item => [item.text, item]));
        const added = [], already = [];
        // After every word already there, even one added this same millisecond.
        const start = Math.max(Date.now(), ...[...existing.values()].map(item => Date.parse(item.createdAt) + 1 || 0));
        for (const text of texts) {
          if (existing.has(text)) { already.push(existing.get(text)); continue; }
          // One millisecond apart so a batch keeps the order it was typed in.
          const item = {id: makeId('w'), text, level, createdAt: new Date(start + added.length).toISOString()};
          await backend.put('items', item);
          existing.set(text, item);
          added.push(item);
        }
        return {added, already};
      },
      async setLevel(id, level) {
        const item = await backend.get('items', id);
        if (!item) return null;
        item.level = level; item.movedAt = now();
        await backend.put('items', item);
        return item;
      },
      removeItem: id => backend.del('items', id),

      async stories() { return (await backend.all('stories')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
      story: id => backend.get('stories', id),
      putStory: story => backend.put('stories', story),
      removeStory: id => backend.del('stories', id),

      async assets() { return (await backend.all('assets')).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); },
      asset: id => backend.get('assets', id),
      putAsset: asset => backend.put('assets', asset),
      removeAsset: id => backend.del('assets', id),

      /* How many records the last read of each store had to leave out (see indexed). */
      unreadable: () => backend.unreadable ? backend.unreadable() : {},

      async settings() {
        const out = merge(DEFAULTS, await backend.get('settings', 'main'));
        if (!PLACES.includes(out.place)) out.place = DEFAULTS.place;
        return out;
      },
      async saveSettings(settings) { await backend.put('settings', {...settings, id: 'main'}); },

      async exportAll() {
        return {
          format: 'zizi-stories-backup', version: 1, exportedAt: now(),
          items: await backend.all('items'), assets: await backend.all('assets'),
          stories: await backend.all('stories'), settings: await backend.get('settings', 'main') || null,
        };
      },
      /* Merges a backup into the phone. Anything malformed is skipped, never half-written. */
      async importAll(raw) {
        if (!raw || raw.format !== 'zizi-stories-backup' || raw.version !== 1) throw Error('这不是字字故事的备份文件。');
        const clean = validate(raw);
        if (!clean.items.length && !clean.assets.length && !clean.stories.length) throw Error('备份文件里没有能用的内容。');
        // A word already in the library under another id stays as it is, so nothing appears twice.
        const have = new Map((await backend.all('items')).map(i => [i.text, i.id]));
        clean.items = clean.items.filter(i => !have.has(i.text) || have.get(i.text) === i.id);
        for (const item of clean.items) await backend.put('items', item);
        for (const asset of clean.assets) await backend.put('assets', asset);
        for (const story of clean.stories) await backend.put('stories', story);
        if (clean.settings) await backend.put('settings', clean.settings);
        return {items: clean.items.length, assets: clean.assets.length, stories: clean.stories.length};
      },
    };
    return api;
  }

  const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
  const img = v => typeof v === 'string' && IMAGE.test(v) ? v : null;

  /* Where the text model staged a sticker (ZPrompt.parseStage), kept only if it makes sense. */
  function spotOf(raw) {
    const within = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
    if (!raw || !within(raw.x, 0, 1) || !within(raw.bottom, 0, 1.5) || !within(raw.height, 0.01, 1)) return null;
    return {x: raw.x, bottom: raw.bottom, height: raw.height, air: raw.air === true, size: SIZES.includes(raw.size) ? raw.size : null};
  }

  function validate(raw) {
    const list = v => Array.isArray(v) ? v : [];
    const items = list(raw.items).filter(i => i && ID.test(i.id) && /^\p{Script=Han}{1,12}$/u.test(i.text) && ['learning', 'known'].includes(i.level))
      .map(i => ({id: i.id, text: i.text, level: i.level, createdAt: str(i.createdAt, 40) || new Date().toISOString(), ...(i.movedAt ? {movedAt: str(i.movedAt, 40)} : {})}));
    const assets = list(raw.assets).filter(a => a && ID.test(a.id) && ['bg', 'sticker'].includes(a.kind))
      .map(a => ({id: a.id, kind: a.kind, name: str(a.name, 20) || '未命名', prompt: str(a.prompt, 300), style: a.style == null ? null : str(a.style, 40), image: img(a.image), createdAt: str(a.createdAt, 40) || new Date().toISOString(), ...(a.source ? {source: str(a.source, 20)} : {}), ...(SIZES.includes(a.size) ? {size: a.size} : {})}));
    const stories = list(raw.stories).filter(s => s && ID.test(s.id) && Array.isArray(s.pages)).map(s => ({
      id: s.id, title: str(s.title, 40), createdAt: str(s.createdAt, 40) || new Date().toISOString(), theme: str(s.theme, 60),
      targets: list(s.targets).filter(t => typeof t === 'string').map(t => t.slice(0, 12)), borrowed: list(s.borrowed).filter(t => typeof t === 'string').map(t => t.slice(0, 2)),
      style: null,
      pages: s.pages.slice(0, 12).map(p => ({
        lines: list(p && p.lines).filter(l => typeof l === 'string').map(l => l.slice(0, 60)).slice(0, 6),
        bg: p && typeof p.bg === 'string' && ID.test(p.bg) ? p.bg : null,
        stickers: list(p && p.stickers).filter(x => x && typeof x.asset === 'string' && ID.test(x.asset)).slice(0, 3)
          .map(x => ({asset: x.asset, at: ['left', 'center', 'right'].includes(x.at) ? x.at : 'center', size: SIZES.includes(x.size) ? x.size : null, ...(x.high === true ? {high: true} : {}), ...(spotOf(x.spot) ? {spot: spotOf(x.spot)} : {})})),
        picture: img(p && p.picture),
      })),
    }));
    const settings = raw.settings && typeof raw.settings === 'object' ? merge(DEFAULTS, {
      place: PLACES.includes(raw.settings.place) ? raw.settings.place : 'hk', // older backups: Hong Kong
      text: pick(raw.settings.text, ['preset', 'base', 'model']), image: pick(raw.settings.image, ['preset', 'base', 'model', 'size']),
      make: pick(raw.settings.make, ['script', 'targetMode', 'themeMode', 'theme', 'textMode', 'imageMode', 'count', 'pages']), reader: pick(raw.settings.reader, ['textPosition']),
    }) : null;
    return {items, assets, stories, settings};
  }

  function pick(source, keys) {
    const out = {};
    if (source && typeof source === 'object') for (const key of keys) {
      if (typeof source[key] === 'string') out[key] = source[key].slice(0, 300);
      else if (Number.isInteger(source[key]) && source[key] >= 0 && source[key] <= 12) out[key] = source[key];
    }
    return out;
  }

  return {DEFAULTS, START, PLACES, defaults, IMAGE, memory, indexed, create, makeId, merge};
})(typeof ZEdition !== 'undefined' ? ZEdition : null);
if (typeof module !== 'undefined') module.exports = ZStore;
