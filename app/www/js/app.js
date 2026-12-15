'use strict';
/* Screens. Every value that came from the library, the AI or a backup is escaped before it
   reaches innerHTML. */
(() => {
  const H = ZHan, P = ZPrompt, Pr = ZProviders, G = ZGenerate, C = ZCompose, St = ZStore, B = ZBridge, E = ZEdition;
  const VERSION = '0.2.0'; // android/bump_version.py keeps this equal to the app version.
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  const state = {
    tab: 'shelf', store: null, settings: St.DEFAULTS, items: [], stories: [], assets: [], keys: {text: null, image: null},
    level: 'learning', artKind: 'sticker', importTarget: null, sheetDone: null,
    make: {picked: new Set(), busy: false, log: [], failure: null, paste: null, draft: null},
    reader: null,
  };

  /* ---------- helpers ---------- */
  const items = level => state.items.filter(item => item.level === level);
  const date = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}月${d.getDate()}日`; };
  const bar = (title, extra = '') => `<header class="bar"><h1>${esc(title)}</h1>${extra}</header>`;
  const note = text => `<p class="note">${esc(text)}</p>`;
  const empty = (title, text) => `<section class="empty"><h2>${esc(title)}</h2><p>${esc(text)}</p></section>`;
  // The script the child reads; the text and the 万能字 follow it. Version 1: simplified only, whatever
  // an earlier build may have saved; traditional comes back with its own setting later.
  const script = () => 'hans';
  // Where the stories happen: the app's own place unless the parent changed it in 「设置」.
  const place = () => state.settings.place || 'hk';
  const textLang = () => script() === 'hans' ? 'zh-Hans' : 'zh-HK';
  const seg = (path, options, value, number = false) => `<div class="seg">${options.map(([v, label]) =>
    `<button data-action="set" data-path="${esc(path)}" data-value="${esc(v)}"${number ? ' data-number="1"' : ''} class="${String(v) === String(value) ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;
  const select = (path, options, value, number = false) => `<select class="field" data-setting="${esc(path)}"${number ? ' data-number="1"' : ''}>${options.map(([v, label]) =>
    `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;

  let toastTimer;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function openSheet(html, done = null) {
    const sheet = $('#sheet');
    sheet.innerHTML = `<div class="sheet-body">${html}</div>`;
    state.sheetDone = done;
    if (!sheet.open) sheet.showModal();
  }
  function closeSheet(result = false) {
    const sheet = $('#sheet');
    if (sheet.open) sheet.close();
    const done = state.sheetDone;
    state.sheetDone = null;
    if (done) done(result);
  }
  function ask(text, ok = '确定', danger = false) {
    return new Promise(resolve => openSheet(`<p class="sheet-text">${esc(text)}</p><div class="row"><button data-action="sheet-cancel">取消</button><button class="${danger ? 'danger' : 'primary'}" data-action="sheet-ok">${esc(ok)}</button></div>`, resolve));
  }

  async function reload() {
    const [itemList, stories, assets, settings] = await Promise.all([state.store.items(), state.store.stories(), state.store.assets(), state.store.settings()]);
    Object.assign(state, {items: itemList, stories, assets, settings});
    state.keys = B.keyInfo();
  }

  const origin = base => B.originFor(base);
  function textProblem() {
    const t = state.settings.text;
    if (!B.available) return '浏览器里只能用「复制粘贴」。装到手机上就能自动生成。';
    if (!state.keys.text) return '还没有填写文字 AI 的 Key，去「设置」填一下。';
    if (state.keys.text !== origin(t.base)) return '「设置」里的服务地址改过了，需要重新填写 Key。';
    if (!String(t.model || '').trim()) return '还没有填写文字 AI 的模型名。';
    return '';
  }
  function imageProblem() {
    const t = state.settings.image;
    if (!B.available) return '浏览器里不能自动画图，新素材之后在「素材」里导入图片。';
    if (!state.keys.image) return '还没有填写图片 AI 的 Key，新素材会先空着，之后在「素材」里补图。';
    if (state.keys.image !== origin(t.base)) return '图片 AI 的地址改过了，需要重新填写 Key。';
    if (!String(t.model || '').trim()) return '还没有填写图片 AI 的模型名。';
    return '';
  }

  /* ---------- screens ---------- */
  function viewShelf() {
    const books = state.stories;
    if (!books.length) return bar('书架') + empty('还没有书', state.items.length ? '去「编故事」编第一本吧。' : '先去「字库」加几个孩子认识的字，再去「编故事」。');
    return bar('书架') + `<section class="shelf">${books.map(book => {
      const cover = (book.pages.find(p => p.picture) || {}).picture;
      return `<article class="book">
        <button class="book-open" data-action="open-book" data-id="${esc(book.id)}">
          ${cover ? `<img src="${esc(cover)}" alt="">` : '<span class="book-blank"></span>'}
          <span class="book-title">${esc(book.title || '没有书名')}</span>
          <span class="book-meta">${book.pages.length} 页 · ${esc(date(book.createdAt))}</span>
        </button>
        <button class="more" data-action="book-menu" data-id="${esc(book.id)}" aria-label="更多">⋯</button>
      </article>`;
    }).join('')}</section>`;
  }

  function viewMake() {
    if (state.make.draft && !state.make.busy) return viewDraft();
    if (state.make.paste) return viewPaste();
    if (!state.items.length) return bar('编故事') + empty('字库是空的', '先去「字库」加几个孩子认识的字。');
    const m = state.settings.make, learning = items('learning');
    let targets;
    if (m.targetMode === 'pick') {
      targets = learning.length
        ? `<div class="chips small">${learning.map(i => `<button class="chip ${state.make.picked.has(i.text) ? 'on' : ''}" data-action="toggle-pick" data-text="${esc(i.text)}">${esc(i.text)}</button>`).join('')}</div>`
        : note('「正在学的」里还没有字。');
    } else if (m.targetMode === 'random') {
      targets = `<label class="inline">随机挑 ${select('make.count', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], m.count, true)} 个「正在学的」字</label>` +
        (learning.length ? '' : note('「正在学的」里还没有字，这次就不指定了。'));
    } else targets = note('不指定，只用字库里的字随便编。');
    const textNote = m.textMode === 'auto' && textProblem() ? note(textProblem()) : '';
    const imageNote = m.imageMode === 'auto' && imageProblem() ? note(imageProblem()) : '';
    return bar('编故事') + `
      <section class="card"><h2>这次要练的字</h2>${seg('make.targetMode', [['random', '随机'], ['pick', '自己挑'], ['none', '不指定']], m.targetMode)}${targets}</section>
      <section class="card"><h2>主题</h2>${seg('make.themeMode', [['random', '随机'], ['custom', '自己写']], m.themeMode)}
        ${m.themeMode === 'custom' ? `<input class="field" data-setting="make.theme" value="${esc(m.theme)}" placeholder="${place() === 'gz' ? '比如：坐地铁去动物园' : '比如：坐港铁去海洋公园'}" maxlength="60">` : ''}</section>
      <section class="card"><h2>页数</h2>${seg('make.pages', [[4, '4'], [5, '5'], [6, '6'], [7, '7'], [8, '8']], m.pages, true)}</section>
      <section class="card"><h2>文字</h2>${seg('make.textMode', [['auto', '自动生成'], ['paste', '复制粘贴']], m.textMode)}${textNote}</section>
      <section class="card"><h2>新素材的图</h2>${seg('make.imageMode', [['auto', '自动生成'], ['later', '之后自己补']], m.imageMode)}${imageNote}</section>
      <button class="primary big" data-action="make"${state.make.busy ? ' disabled' : ''}>${state.make.busy ? '正在编……' : '编一本'}</button>
      ${viewLog()}`;
  }

  /* The text alone, to approve before any picture is drawn. */
  function viewDraft() {
    const {story, report, options} = state.make.draft;
    const plan = G.planAssets(story, state.assets, St.makeId);
    const byId = new Map([...state.assets, ...plan.newAssets].map(a => [a.id, a]));
    const fresh = new Set(plan.newAssets.map(a => a.id));
    const name = id => `${byId.get(id).name}${fresh.has(id) ? '（新）' : ''}`;
    const pages = plan.pages.map((page, i) => {
      const parts = [page.bg && `背景：${name(page.bg)}`, page.stickers.length && `贴图：${page.stickers.map(s => name(s.asset)).join('、')}`].filter(Boolean);
      return `<li><p class="draft-line" lang="${textLang()}">${page.lines.map(esc).join('')}</p>${parts.length ? `<p class="hint">${esc(parts.join('　'))}</p>` : ''}</li>`;
    }).join('');
    const draws = options.imageMode === 'auto' && !imageProblem();
    const waiting = G.waiting(plan, state.assets), count = plan.newAssets.length + waiting.length;
    const names = list => list.map(a => a.name).join('、');
    const which = [plan.newAssets.length && `新的：${names(plan.newAssets)}`, waiting.length && `素材库里还没有图的：${names(waiting)}`].filter(Boolean).join('；');
    const notes = [];
    if (report.borrowed && report.borrowed.length) notes.push(`用到了万能字：${report.borrowed.join('、')}`);
    notes.push(!count ? '图都可以用已有的素材拼，不用新画。'
      : draws ? `要画 ${count} 张图（${which}）。`
      : `有 ${count} 张图还没有（${which}），先空着，之后在「素材」里补图。`);
    return bar('编故事') + `
      <section class="card draft"><h2>「${esc(story.title)}」</h2>
        <ol class="draft-pages">${pages}</ol>
        ${notes.map(n => `<p class="hint">${esc(n)}</p>`).join('')}
        <div class="row"><button data-action="draft-drop">不要了</button><button data-action="draft-again">换一稿</button>
          <button class="primary" data-action="draft-use">${draws && count ? '就用这个，开始画图' : '就用这个'}</button></div>
      </section>${viewLog()}`;
  }

  function problemList(problems) {
    return `<ul class="problems">${P.problemLines(problems).map(line => `<li>${esc(line)}</li>`).join('')}</ul>`;
  }

  function viewLog() {
    const {log, failure, busy} = state.make;
    if (!log.length && !failure) return '';
    let out = `<section class="log">${log.map(line => `<p>${esc(line)}</p>`).join('')}</section>`;
    if (failure && !busy) {
      out += `<section class="card warn"><h2>还差一点</h2>${problemList(failure.result.report.problems)}
        <div class="row"><button class="primary" data-action="retry">再试一次</button>${failure.result.story ? '<button data-action="use-anyway">仍然用这一稿</button>' : ''}</div></section>`;
    }
    return out;
  }

  function viewPaste() {
    const paste = state.make.paste;
    let result = '';
    if (paste.report) {
      const looseOk = paste.loose && paste.loose.ok;
      result = `<section class="card warn"><h2>这一稿还不行</h2>${problemList(paste.report.problems)}
        <div class="stack">
          <button class="primary" data-action="paste-repair">复制修改意见，发回给 AI</button>
          ${looseOk ? `<button data-action="paste-loose">就用这一稿（用到了万能字：${esc(paste.loose.borrowed.join('、'))}）</button>` : ''}
          ${paste.story ? '<button data-action="paste-anyway">仍然使用</button>' : ''}
        </div></section>`;
    }
    return bar('复制粘贴', '<button class="quiet" data-action="paste-cancel">取消</button>') + `
      <section class="card"><h2>1. 复制这段话</h2>
        <p class="hint">发给任意一个 AI 聊天 app，比如 Gemini、豆包、Kimi、DeepSeek。</p>
        <button class="primary" data-action="paste-copy">复制</button>
        <details><summary>看看内容</summary><pre class="prompt">${esc(paste.prompt)}</pre></details></section>
      <section class="card"><h2>2. 把 AI 的回答整个粘贴到这里</h2>
        <textarea id="paste-input" class="field" rows="7" placeholder="长按，粘贴">${esc(paste.input)}</textarea>
        <button class="primary" data-action="paste-check">检查</button></section>
      ${result}${viewLog()}`;
  }

  function viewWords() {
    const level = state.level, list = items(level);
    const inLibrary = new Set(state.items.map(i => i.text));
    const other = level === 'learning' ? '认识的' : '正在学的';
    return bar('字库') + `
      <div class="seg wide">
        <button data-action="level" data-value="learning" class="${level === 'learning' ? 'on' : ''}">正在学的 · ${items('learning').length}</button>
        <button data-action="level" data-value="known" class="${level === 'known' ? 'on' : ''}">认识的 · ${items('known').length}</button>
      </div>
      <section class="card">
        <textarea id="new-words" class="field" rows="2" placeholder="一次可以加很多，用空格隔开，比如：山 水 公园"></textarea>
        <button class="primary" data-action="add-words">加到「${level === 'learning' ? '正在学的' : '认识的'}」</button>
      </section>
      ${list.length ? `<section class="chips">${list.map(i => `<button class="chip" data-action="word-menu" data-id="${esc(i.id)}">${esc(i.text)}</button>`).join('')}</section>`
        : note(level === 'learning' ? '这里放孩子正在学、还不太熟的字和词。' : '这里放孩子已经认识的字和词。')}
      <details class="card reference">
        <summary>万能字参考名单</summary>
        <p class="hint">这些字在书里最常出现。孩子认识了哪个，就照常加进字库。实在编不出来的时候，书里也可能临时用到它们。灰色的是字库里已经有的。</p>
        <p class="wanneng" lang="${textLang()}">${H.wanneng(script()).map(ch => `<span class="${inLibrary.has(ch) ? 'have' : ''}">${esc(ch)}</span>`).join('')}</p>
      </details>
      <p class="hint center">点一个字，可以挪到「${other}」或者删掉。</p>`;
  }

  function viewArt() {
    const kind = state.artKind;
    const list = state.assets.filter(a => a.kind === kind);
    const pending = list.filter(a => !a.image), done = list.filter(a => a.image);
    const canDraw = !imageProblem();
    const count = k => state.assets.filter(a => a.kind === k).length;
    return bar('素材', '<button class="quiet" data-action="art-new">新建</button>') + `
      <div class="seg wide">
        <button data-action="art-kind" data-value="sticker" class="${kind === 'sticker' ? 'on' : ''}">角色和物品 · ${count('sticker')}</button>
        <button data-action="art-kind" data-value="bg" class="${kind === 'bg' ? 'on' : ''}">背景 · ${count('bg')}</button>
      </div>
      ${pending.length ? `<h2 class="section">待补图</h2>${pending.map(a => `
        <section class="card pending">
          <h3>${esc(a.name)}</h3><p class="hint">${esc(a.prompt)}</p>
          <div class="row wrap">
            <button data-action="art-copy" data-id="${esc(a.id)}">复制描述</button>
            <button data-action="art-import" data-id="${esc(a.id)}">导入图片</button>
            ${canDraw ? `<button class="primary" data-action="art-draw" data-id="${esc(a.id)}">生成</button>` : ''}
          </div>
        </section>`).join('')}` : ''}
      ${done.length ? `<section class="tiles ${kind}">${done.map(a => `<button class="tile" data-action="art-open" data-id="${esc(a.id)}"><img src="${esc(a.image)}" alt=""><span>${esc(a.name)}</span></button>`).join('')}</section>`
        : pending.length ? '' : note(kind === 'sticker' ? '还没有角色和物品。编故事时会自动新建，也可以点右上角「新建」。' : '还没有背景。编故事时会自动新建，也可以点右上角「新建」。')}`;
  }

  function keyBlock(slot) {
    const saved = state.keys[slot], here = origin(state.settings[slot].base);
    let status;
    if (!B.available) status = '在手机 App 里才能保存 Key。';
    else if (!saved) status = '还没有填写。';
    else if (saved === here) status = `已保存，只会发给 ${saved}`;
    else status = `已保存的 Key 是给 ${saved} 的，和上面的地址不一样，请重新填写。`;
    return `<p class="key-status${saved && saved === here ? ' ok' : ''}">Key：${esc(status)}</p>` + (B.available ? `
      <div class="key-row"><input class="field" id="key-${slot}" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${saved ? '换一个 Key' : '粘贴 Key'}">
        <button data-action="save-key" data-slot="${slot}">保存</button></div>
      ${saved ? `<button class="quiet danger" data-action="delete-key" data-slot="${slot}">删除 Key</button>` : ''}` : '');
  }

  function viewSettings() {
    const t = state.settings.text, im = state.settings.image;
    return bar('设置') + `
      <section class="card"><h2>故事发生在</h2>${seg('place', St.PLACES.map(id => [id, P.PLACES[id].name]), place())}
        <p class="hint">故事和背景图按这个地方来写、来画。在内地用，「文字 AI」和「图片 AI」都选「通义千问」，不用翻墙。</p></section>
      <section class="card"><h2>文字 AI</h2>
        <label class="field-label">服务${select('text.preset', Pr.TEXT_PRESETS.map(p => [p.id, p.name]), t.preset)}</label>
        <label class="field-label">地址<input class="field" data-setting="text.base" value="${esc(t.base)}" inputmode="url" autocapitalize="off" spellcheck="false"></label>
        <label class="field-label">模型<input class="field" data-setting="text.model" value="${esc(t.model)}" placeholder="在服务商控制台里查看模型名" autocapitalize="off" spellcheck="false"></label>
        ${keyBlock('text')}
      </section>
      <section class="card"><h2>图片 AI</h2>
        <p class="hint">给新的角色、物品和背景画图。不填也可以，之后在「素材」里自己导入图片。</p>
        <label class="field-label">服务${select('image.preset', Pr.IMAGE_PRESETS.map(p => [p.id, p.name]), im.preset)}</label>
        <label class="field-label">地址<input class="field" data-setting="image.base" value="${esc(im.base)}" inputmode="url" autocapitalize="off" spellcheck="false"></label>
        <label class="field-label">模型<input class="field" data-setting="image.model" value="${esc(im.model)}" placeholder="在服务商控制台里查看模型名" autocapitalize="off" spellcheck="false"></label>
        ${['gemini', 'dashscope'].includes(Pr.preset(Pr.IMAGE_PRESETS, im.preset).protocol) ? '' : `<label class="field-label">尺寸${select('image.size', [['1024x1024', '1024×1024'], ['1536x1024', '1536×1024'], ['2048x2048', '2048×2048']], im.size)}</label>`}
        ${keyBlock('image')}
      </section>
      <section class="card"><h2>阅读</h2><p class="hint">字放在图片的</p>${seg('reader.textPosition', [['below', '下面'], ['above', '上面']], state.settings.reader.textPosition)}</section>
      <section class="card"><h2>备份</h2>
        <p class="hint">卸载 App 会删掉手机里的字库、素材和书。换手机或重装之前，先导出一份。</p>
        <div class="row"><button data-action="export">导出备份</button><button data-action="import">从备份恢复</button></div>
      </section>
      <p class="about">${esc(E.name)} ${VERSION}<br>Key 加密保存在这台手机里，只会发给你填写的服务地址。</p>`;
  }

  const VIEWS = {shelf: viewShelf, make: viewMake, words: viewWords, art: viewArt, settings: viewSettings};

  function render() {
    $('#view').innerHTML = VIEWS[state.tab]();
    for (const button of document.querySelectorAll('#tabs button')) button.classList.toggle('on', button.dataset.tab === state.tab);
    renderReader();
  }

  function go(tab) {
    state.tab = tab;
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- reader ---------- */
  function openReader(book, extra = {}) {
    state.reader = {book, page: 0, ...extra};
    renderReader();
  }
  function closeReader() {
    state.reader = null;
    renderReader();
  }
  /* One big type size for the whole book, set by its typical line. A line that would need small
     type is split after its comma; one that still does not fit wraps, but never inside a word from
     the library (人民广场), and the type never goes below a comfortable size. */
  const landscape = window.matchMedia('(orientation: landscape) and (min-aspect-ratio: 4/3)');
  function fitBook(book) {
    const wide = landscape.matches;
    const room = (Math.min(window.innerWidth, 900) - 40) * (wide ? 0.44 : 1);
    // Side by side, the height is what runs out: the page with the most lines must fit beside the picture.
    const tallest = Math.max(1, ...book.pages.map(page => page.lines.length));
    const largest = wide ? Math.max(22, Math.min(52, (window.innerHeight - 170) / (tallest * 1.5))) : 54, smallest = Math.min(34, largest);
    const fit = n => Math.min(largest, Math.floor(room / (n * 1.12)));
    // Size for the typical line (80th percentile) ...
    const lengths = book.pages.flatMap(page => page.lines.map(line => [...line].length)).sort((a, b) => a - b);
    const size = Math.max(smallest, fit(Math.max(1, lengths[Math.floor((lengths.length - 1) * 0.8)] || 1)));
    // ... then split what does not fit at that size after its comma; anything still too long wraps between words.
    const fits = line => [...line].length * 1.12 * size <= room;
    const split = line => fits(line) ? [line] : line.split(/(?<=[，、；,])/).filter(Boolean);
    const voc = H.vocab(state.items);
    const pages = book.pages.map(page => page.lines.flatMap(split)
      .map(line => H.segment(line, voc).map(t => t.kind === 'word' ? `<span class="w">${esc(t.text)}</span>` : esc(t.text)).join('')));
    return {pages, size, width: window.innerWidth, height: window.innerHeight};
  }

  function renderReader() {
    const el = $('#reader'), r = state.reader;
    document.body.classList.toggle('reading', !!r);
    if (!r) { el.hidden = true; el.innerHTML = ''; return; }
    const page = r.book.pages[r.page], above = state.settings.reader.textPosition === 'above';
    if (!r.fit || r.fit.width !== window.innerWidth || r.fit.height !== window.innerHeight) r.fit = fitBook(r.book);
    const lines = `<div class="lines" lang="${textLang()}">${r.fit.pages[r.page].map(line => `<p>${line}</p>`).join('')}</div>`;
    const picture = page.picture ? `<figure class="picture"><img src="${esc(page.picture)}" alt=""></figure>` : '';
    let preview = '';
    if (r.preview) {
      const notes = [];
      if (r.book.borrowed && r.book.borrowed.length) notes.push(`用到了万能字：${r.book.borrowed.join('、')}`);
      if (r.pending && r.pending.length) notes.push(`有 ${r.pending.length} 个新素材还没有图，保存后可以在「素材」里补`);
      preview = `<div class="preview-bar">${notes.length ? `<p class="hint">${esc(notes.join(' · '))}</p>` : ''}
        <div class="row"><button data-action="preview-discard">不要了</button><button data-action="preview-again">再来一本</button><button class="primary" data-action="preview-save">保存</button></div></div>`;
    }
    el.innerHTML = `<div class="reader${above ? ' text-above' : ''}">
      <header class="reader-bar"><button class="quiet" data-action="reader-close" aria-label="关闭">✕</button>
        <span class="reader-title">${esc(r.book.title)}</span><span class="reader-count">${r.page + 1} / ${r.book.pages.length}</span></header>
      <div class="reader-page">${above ? lines + picture : picture + lines}</div>
      <nav class="reader-nav"><button data-action="reader-prev"${r.page === 0 ? ' disabled' : ''}>上一页</button><button data-action="reader-next"${r.page === r.book.pages.length - 1 ? ' disabled' : ''}>下一页</button></nav>
      ${preview}</div>`;
    const box = el.querySelector('.reader-page'), text = el.querySelector('.lines');
    text.style.setProperty('--size', `${r.fit.size}px`);
    el.hidden = false;
    // The book's size is an estimate: if this page still overflows (many lines, wrapped words), step it down.
    const shrink = () => {
      let size = r.fit.size;
      while (box.scrollHeight > box.clientHeight + 1 && size > 20) text.style.setProperty('--size', `${size -= 2}px`);
    };
    shrink();
    const img = el.querySelector('.picture img');
    if (img && !img.complete) img.addEventListener('load', shrink, {once: true});
  }
  function turn(step) {
    const r = state.reader;
    if (!r) return;
    const next = Math.min(r.book.pages.length - 1, Math.max(0, r.page + step));
    if (next !== r.page) { r.page = next; renderReader(); }
  }

  /* ---------- pictures ---------- */
  async function composeFrom(page, byId) {
    const bg = page.bg && byId.get(page.bg) && byId.get(page.bg).image || null;
    // The sticker's own size (set when it was made, or by the parent in 素材) wins over what one page said.
    const stickers = page.stickers.map(s => {
      const asset = byId.get(s.asset);
      return {image: asset && asset.image, at: s.at, size: asset && asset.size || s.size, high: Boolean(s.high), spot: s.spot || null};
    }).filter(s => s.image);
    if (!bg && !stickers.length) return null;
    return C.page(bg, stickers);
  }

  /* Run work on each item, at most limit at a time (the native side runs three requests at once). */
  async function eachLimited(list, limit, work) {
    let next = 0;
    await Promise.all(Array.from({length: Math.min(limit, list.length)}, async () => {
      while (next < list.length) { const i = next++; await work(list[i], i); }
    }));
  }

  /* The text model looks at the page's background and the stickers and says where each one stands
     and how tall it is (ZPrompt.stage); the answer is kept as page.stickers[i].spot. Stickers that
     have no picture yet are left out and get staged when they do. Throws when the model cannot see
     pictures or answers nonsense; the page then keeps what it had. */
  async function stagePage(page, byId) {
    const bg = page.bg && byId.get(page.bg);
    const shown = page.stickers.filter(s => byId.get(s.asset) && byId.get(s.asset).image);
    if (!bg || !bg.image || !shown.length) return;
    const back = await C.thumbnail(bg.image, 768);
    const shots = await Promise.all(shown.map(s => C.thumbnail(byId.get(s.asset).image, 256)));
    const text = P.stage({lines: page.lines, background: bg.name, shown: true, stickers: shown.map((s, i) => {
      const asset = byId.get(s.asset);
      return {name: asset.name, prompt: asset.prompt, ratio: shots[i].ratio};
    })});
    const content = Pr.withImages(state.settings.text, [{image: back.url}, ...shots.map(shot => ({image: shot.url})), {text}]);
    const spots = P.parseStage(await chat(P.STAGE_SYSTEM, [{role: 'user', content}], {quick: true}), shown.length);
    // size: the sticker's size when staged, so a later change in 素材 can scale it (ZCompose.layout).
    shown.forEach((s, i) => { if (spots[i]) s.spot = {...spots[i], size: byId.get(s.asset).size || null}; });
  }

  /* Stage pages three at a time; returns how many could not be staged and why the last one failed. */
  async function stagePages(pages, byId) {
    let failed = 0, reason = '';
    if (textProblem()) return {failed, reason};
    await eachLimited(pages.filter(p => p.bg && p.stickers.length), 3, async page => {
      try { await stagePage(page, byId); } catch (error) { failed++; reason = error.message; }
    });
    return {failed, reason};
  }

  async function drawAsset(asset, onWait = () => {}) {
    // Stickers from a model that draws real transparency need no cutting; prepareSticker leaves an
    // already transparent picture alone and cuts a white backdrop away otherwise.
    const transparent = asset.kind === 'sticker' && Pr.transparentStickers(state.settings.image);
    const request = Pr.imageRequest(state.settings.image, P.assetPrompt(asset, {transparent, place: place()}), asset.kind);
    const response = await Pr.whileBusy(() => B.request({slot: 'image', ...request}), {onWait});
    const out = Pr.imageResult(response.status, response.text);
    let src, objectUrl = null;
    if (out.b64) src = `data:${out.mime || 'image/png'};base64,${out.b64}`;
    else src = objectUrl = URL.createObjectURL(await B.download(out.url));
    try {
      asset.image = asset.kind === 'sticker' ? await C.prepareSticker(src) : await C.prepareBackground(src);
      asset.source = 'ai';
    } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
  }

  /* stage: ask again where stickers stand on pages with a new background or a sticker never staged
     (older books, or one that had no picture). Off when only a size changed. */
  async function recompose(assetId, {stage = true} = {}) {
    const byId = new Map(state.assets.map(a => [a.id, a]));
    const asset = byId.get(assetId);
    const uses = page => page.bg === assetId || page.stickers.some(s => s.asset === assetId);
    for (const book of state.stories) {
      const pages = book.pages.filter(uses);
      if (!pages.length) continue;
      if (stage && asset) await stagePages(pages.filter(p => asset.kind === 'bg' || p.stickers.some(s => !s.spot)), byId);
      for (const page of pages) page.picture = await composeFrom(page, byId);
      await state.store.putStory(book);
    }
  }

  /* ---------- making a book ---------- */
  function chooseOptions() {
    const m = state.settings.make, learning = items('learning').map(i => i.text);
    let targets = [];
    if (m.targetMode === 'pick') targets = [...state.make.picked].filter(t => learning.includes(t));
    else if (m.targetMode === 'random') targets = G.pick(learning, Number(m.count) || 2);
    const custom = m.themeMode === 'custom' && m.theme.trim();
    return {targets, theme: custom || G.pick(G.themes(place()), 1)[0], randomTheme: !custom, pages: Number(m.pages) || 6, textMode: m.textMode, imageMode: m.imageMode};
  }

  function log(line) {
    state.make.log.push(line);
    if (state.tab === 'make') render();
  }

  async function chat(system, messages, options = {}) {
    const request = Pr.chatRequest(state.settings.text, system, messages, options);
    const response = await B.request({slot: 'text', ...request});
    return Pr.chatText(state.settings.text, response.status, response.text);
  }

  async function startMake(options) {
    state.make.failure = null;
    state.make.draft = null;
    state.make.log = [];
    if (options.textMode === 'paste') {
      state.make.paste = {options, input: '', report: null, loose: null, story: null,
        prompt: P.forPaste({items: state.items, targets: options.targets, theme: options.theme, pages: options.pages, assets: state.assets, previous: options.previous, script: script(), place: place()})};
      go('make');
      return;
    }
    if (textProblem()) { toast(textProblem()); return; }
    state.make.busy = true;
    go('make');
    log(`这次要练：${options.targets.join('、') || '不指定'}；主题：${options.theme}`);
    try {
      const result = await G.writeStory({chat, items: state.items, targets: options.targets, theme: options.theme, pages: options.pages, assets: state.assets, previous: options.previous, script: script(), place: place(), onProgress: log});
      if (result.report.ok) showDraft(result.story, result.report, options);
      else { state.make.failure = {result, options}; log('试了几稿，还没有完全只用字库里的字。'); }
    } catch (error) {
      log(`出错了：${error.message}`);
    } finally {
      state.make.busy = false;
      if (state.tab === 'make') render();
    }
  }

  function showDraft(story, report, options) {
    state.make.draft = {story, report, options};
    log('文字写好了，看看行不行。');
    go('make');
  }

  async function finishBook(story, report, options) {
    const plan = G.planAssets(story, state.assets, St.makeId);
    const fresh = plan.newAssets, waiting = G.waiting(plan, state.assets), draw = [...fresh, ...waiting];
    if (draw.length && options.imageMode === 'auto') {
      if (imageProblem()) log(imageProblem());
      else {
        log(`画 ${draw.length} 张图：${draw.map(a => a.name).join('、')}……`);
        let done = 0;
        await eachLimited(draw, 3, async asset => {
          const busy = ms => log(`图片服务有点忙，${Math.round(ms / 1000)} 秒后再画「${asset.name}」……`);
          try { await drawAsset(asset, busy); await state.store.putAsset(asset); log(`画好了「${asset.name}」（${++done}/${draw.length}）`); }
          catch (error) { done++; log(`「${asset.name}」没画成：${error.message}`); }
        });
        // Older books that use a picture drawn just now get it too, where they had left it out.
        for (const asset of waiting) if (asset.image) await recompose(asset.id, {stage: false});
      }
      state.assets = await state.store.assets();
    }
    const byId = new Map([...state.assets, ...fresh].map(a => [a.id, a]));
    if (!textProblem() && plan.pages.some(p => p.bg && p.stickers.length)) {
      log('看着背景摆位置……');
      const {failed, reason} = await stagePages(plan.pages, byId);
      if (failed) log(`有 ${failed} 页没摆成（${reason}），这几页用默认位置。`);
    }
    log('拼图……');
    const pages = [];
    for (const page of plan.pages) pages.push({...page, picture: await composeFrom(page, byId)});
    const book = {id: St.makeId('book'), title: story.title, createdAt: new Date().toISOString(), theme: options.theme,
      targets: options.targets, borrowed: report.borrowed || [], style: null, pages};
    log('编好了。');
    openReader(book, {preview: true, pending: fresh.filter(a => !a.image), options});
  }

  async function savePreview() {
    const r = state.reader;
    for (const asset of r.pending || []) await state.store.putAsset(asset);
    await state.store.putStory(r.book);
    await reload();
    closeReader();
    state.make.log = [];
    go('shelf');
    toast('放进书架了');
  }

  function again() {
    const book = state.reader.book;
    const options = {...state.reader.options, previous: {title: book.title, lines: book.pages.flatMap(p => p.lines)}};
    closeReader();
    if (options.randomTheme) options.theme = G.pick(G.themes(place()), 1)[0];
    startMake(options);
  }

  function checkPaste() {
    const paste = state.make.paste;
    paste.input = $('#paste-input').value;
    const {targets} = paste.options;
    let story;
    try { story = P.parse(paste.input); }
    catch (error) { Object.assign(paste, {story: null, loose: null, report: {ok: false, problems: [{type: 'format', message: error.message}]}}); render(); return; }
    const report = H.check(story, {items: state.items, targets});
    if (report.ok) { usePaste(story, report); return; }
    const known = new Set(state.items.map(i => i.text));
    const loose = H.check(story, {items: state.items, targets, extra: H.wanneng(script()).filter(ch => !known.has(ch))});
    Object.assign(paste, {story, report, loose});
    render();
  }

  async function usePaste(story, report) {
    const options = state.make.paste.options;
    state.make.paste = null;
    state.make.busy = false;
    showDraft(story, report, options);
  }

  /* ---------- actions ---------- */
  async function setPath(path, raw, number) {
    const [group, key] = path.split('.');
    const value = number ? Number(raw) : raw;
    const settings = state.settings;
    if (path === 'place') {
      settings.place = St.PLACES.includes(value) ? value : 'hk';
    } else if (path === 'text.preset') {
      const p = Pr.preset(Pr.TEXT_PRESETS, value);
      settings.text = {preset: p.id, base: p.base, model: p.model};
    } else if (path === 'image.preset') {
      const p = Pr.preset(Pr.IMAGE_PRESETS, value);
      settings.image = {...settings.image, preset: p.id, base: p.base, model: p.model};
    } else {
      settings[group] = {...settings[group], [key]: typeof value === 'string' && group !== 'make' ? value.trim() : value};
    }
    await state.store.saveSettings(settings);
    render();
  }

  const actions = {
    async set(el) { await setPath(el.dataset.path, el.dataset.value, el.dataset.number); },
    'sheet-ok': () => closeSheet(true),
    'sheet-cancel': () => closeSheet(false),

    'open-book': el => { const book = state.stories.find(b => b.id === el.dataset.id); if (book) openReader(book); },
    'book-menu': el => {
      const book = state.stories.find(b => b.id === el.dataset.id);
      if (!book) return;
      openSheet(`<h2>${esc(book.title)}</h2><div class="stack">
        <button data-action="book-rename" data-id="${esc(book.id)}">改书名</button>
        <button data-action="book-recompose" data-id="${esc(book.id)}">重新拼图</button>
        <button class="danger" data-action="book-delete" data-id="${esc(book.id)}">删除这本书</button>
        <button data-action="sheet-cancel">取消</button></div>`);
    },
    'book-rename': el => {
      const book = state.stories.find(b => b.id === el.dataset.id);
      openSheet(`<h2>改书名</h2><input id="rename" class="field" maxlength="40" value="${esc(book.title)}">
        <div class="row"><button data-action="sheet-cancel">取消</button><button class="primary" data-action="book-rename-save" data-id="${esc(book.id)}">保存</button></div>`);
    },
    async 'book-rename-save'(el) {
      const book = state.stories.find(b => b.id === el.dataset.id), title = $('#rename').value.trim().slice(0, 40);
      if (!title) { toast('书名不能是空的'); return; }
      book.title = title;
      await state.store.putStory(book);
      closeSheet();
      render();
    },
    async 'book-recompose'(el) {
      closeSheet();
      const book = state.stories.find(b => b.id === el.dataset.id), byId = new Map(state.assets.map(a => [a.id, a]));
      if (!textProblem()) toast('看着背景重新摆位置……');
      const {failed, reason} = await stagePages(book.pages, byId);
      for (const page of book.pages) page.picture = await composeFrom(page, byId);
      await state.store.putStory(book);
      render();
      // A page that could not be staged again keeps the spots it had.
      toast(failed ? `拼好了。有 ${failed} 页没能重新摆（${reason}），这几页没变。` : '拼好了');
    },
    async 'book-delete'(el) {
      const book = state.stories.find(b => b.id === el.dataset.id);
      closeSheet();
      if (!book || !await ask(`删除「${book.title}」？删除后找不回来。`, '删除', true)) return;
      await state.store.removeStory(book.id);
      await reload();
      render();
    },

    'reader-close': () => closeReader(),
    'reader-prev': () => turn(-1),
    'reader-next': () => turn(1),
    'preview-save': () => savePreview(),
    'preview-again': () => again(),
    'preview-discard': () => { closeReader(); render(); },

    'toggle-pick': el => {
      const text = el.dataset.text;
      if (state.make.picked.has(text)) state.make.picked.delete(text); else state.make.picked.add(text);
      render();
    },
    make() {
      if (state.make.busy) return;
      const options = chooseOptions();
      if (state.settings.make.targetMode === 'pick' && !options.targets.length) { toast('先点选几个要练的字'); return; }
      startMake(options);
    },
    retry() { const options = state.make.failure.options; startMake(options); },
    'use-anyway'() {
      const {result, options} = state.make.failure;
      state.make.failure = null;
      showDraft(result.story, result.report, options);
    },
    async 'draft-use'() {
      const {story, report, options} = state.make.draft;
      state.make.draft = null;
      state.make.busy = true;
      render();
      try { await finishBook(story, report, options); }
      catch (error) { log(`出错了：${error.message}`); }
      finally { state.make.busy = false; if (state.tab === 'make') render(); }
    },
    'draft-again'() {
      const {story, options} = state.make.draft;
      state.make.draft = null;
      startMake({...options, previous: {title: story.title, lines: story.pages.flatMap(p => p.lines)}});
    },
    'draft-drop'() { state.make.draft = null; state.make.log = []; render(); },
    async 'paste-copy'() { toast(await B.copy(state.make.paste.prompt) ? '已复制' : '复制失败，请展开内容手动复制'); },
    'paste-check': () => checkPaste(),
    async 'paste-repair'() {
      state.make.paste.input = '';
      const ok = await B.copy(P.repair(state.make.paste.report.problems));
      Object.assign(state.make.paste, {report: null, loose: null, story: null});
      render();
      toast(ok ? '已复制修改意见，发回给 AI，再把新的回答粘贴过来' : '复制失败');
    },
    'paste-loose': () => usePaste(state.make.paste.story, state.make.paste.loose),
    'paste-anyway': () => usePaste(state.make.paste.story, state.make.paste.report),
    'paste-cancel': () => { state.make.paste = null; render(); },

    level: el => { state.level = el.dataset.value; render(); },
    async 'add-words'() {
      const {valid, invalid} = H.parseEntries($('#new-words').value);
      if (!valid.length && !invalid.length) { toast('先写几个字'); return; }
      const {added, already} = await state.store.addItems(valid, state.level);
      await reload();
      render();
      const parts = [];
      if (added.length) parts.push(`加了 ${added.length} 个`);
      if (already.length) parts.push(`已经有：${already.map(i => i.text).join('、')}`);
      if (invalid.length) parts.push(`只能加汉字：${invalid.join('、')}`);
      toast(parts.join('；'));
      if (invalid.length) $('#new-words').value = invalid.join(' ');
    },
    'word-menu': el => {
      const item = state.items.find(i => i.id === el.dataset.id);
      if (!item) return;
      const to = item.level === 'learning' ? 'known' : 'learning';
      openSheet(`<p class="sheet-word">${esc(item.text)}</p><div class="stack">
        <button class="primary" data-action="word-move" data-id="${esc(item.id)}" data-value="${to}">挪到「${to === 'known' ? '认识的' : '正在学的'}」</button>
        <button class="danger" data-action="word-delete" data-id="${esc(item.id)}">删除</button>
        <button data-action="sheet-cancel">取消</button></div>`);
    },
    async 'word-move'(el) { await state.store.setLevel(el.dataset.id, el.dataset.value); closeSheet(); await reload(); render(); },
    async 'word-delete'(el) { await state.store.removeItem(el.dataset.id); closeSheet(); await reload(); render(); },

    'art-kind': el => { state.artKind = el.dataset.value; render(); },
    async 'art-copy'(el) { const asset = state.assets.find(a => a.id === el.dataset.id); toast(await B.copy(P.assetPrompt(asset, {transparent: asset.kind === 'sticker' && Pr.transparentStickers(state.settings.image), place: place()})) ? '已复制描述，拿去生成图片后再导入' : '复制失败'); },
    'art-import': el => { closeSheet(); state.importTarget = el.dataset.id; $('#file-image').click(); },
    async 'art-draw'(el) {
      const asset = state.assets.find(a => a.id === el.dataset.id);
      if (!asset) return;
      closeSheet();
      toast(`正在画「${asset.name}」……`);
      try {
        await drawAsset(asset);
        await state.store.putAsset(asset);
        await reload();
        await recompose(asset.id);
        await reload();
        render();
        toast(`「${asset.name}」画好了`);
      } catch (error) { toast(error.message); }
    },
    'art-open': el => {
      const asset = state.assets.find(a => a.id === el.dataset.id);
      if (!asset) return;
      const used = state.stories.filter(b => b.pages.some(p => p.bg === asset.id || p.stickers.some(s => s.asset === asset.id))).length;
      openSheet(`<figure class="asset-view ${asset.kind}"><img src="${esc(asset.image)}" alt=""></figure>
        <label class="field-label">名字<input id="asset-name" class="field" maxlength="20" value="${esc(asset.name)}"></label>
        <label class="field-label">画面描述<textarea id="asset-prompt" class="field" rows="3" maxlength="300">${esc(asset.prompt)}</textarea></label>
        ${asset.kind === 'sticker' ? `<p class="field-label">在画面里的大小</p><div class="seg">${[['large', '大'], ['medium', '中'], ['small', '小']].map(([v, label]) =>
          `<button data-action="art-size" data-id="${esc(asset.id)}" data-value="${v}" class="${(asset.size || 'large') === v ? 'on' : ''}">${label}</button>`).join('')}</div>
        <p class="hint">大：人、大动物。中：猫、狗、小熊。小：鸟、皮球、杯子。</p>` : ''}
        <p class="hint">${used ? `有 ${used} 本书用到它。换图后这些书会自动重新拼图。` : '还没有书用到它。'}</p>
        <div class="stack">
          <button data-action="art-save" data-id="${esc(asset.id)}">保存名字和描述</button>
          ${imageProblem() ? '' : `<button data-action="art-draw" data-id="${esc(asset.id)}">按描述重新生成</button>`}
          <button data-action="art-import" data-id="${esc(asset.id)}">换一张图（导入）</button>
          <button data-action="art-copy" data-id="${esc(asset.id)}">复制描述</button>
          <button class="danger" data-action="art-delete" data-id="${esc(asset.id)}">删除</button>
          <button data-action="sheet-cancel">关闭</button>
        </div>`);
    },
    async 'art-size'(el) {
      const asset = state.assets.find(a => a.id === el.dataset.id);
      if (!asset || asset.size === el.dataset.value) return;
      asset.size = el.dataset.value;
      for (const button of el.parentElement.children) button.classList.toggle('on', button === el);
      await state.store.putAsset(asset);
      await reload();
      await recompose(asset.id, {stage: false});
      await reload();
      render();
      toast('改好了，用到它的书已经重新拼图');
    },
    async 'art-save'(el) {
      const asset = state.assets.find(a => a.id === el.dataset.id);
      asset.name = $('#asset-name').value.trim().slice(0, 20) || asset.name;
      asset.prompt = $('#asset-prompt').value.trim().slice(0, 300) || asset.prompt;
      await state.store.putAsset(asset);
      closeSheet();
      await reload();
      render();
      toast('保存了');
    },
    async 'art-delete'(el) {
      const asset = state.assets.find(a => a.id === el.dataset.id);
      closeSheet();
      if (!asset || !await ask(`删除「${asset.name}」？已经拼好的书里的图不受影响。`, '删除', true)) return;
      await state.store.removeAsset(asset.id);
      await reload();
      render();
    },
    'art-new': () => openSheet(`<h2>新建素材</h2>
      <div class="seg"><button class="on" data-action="art-new-kind" data-value="sticker">角色或物品</button><button data-action="art-new-kind" data-value="bg">背景</button></div>
      <label class="field-label">名字<input id="asset-name" class="field" maxlength="20" placeholder="比如：小熊"></label>
      <label class="field-label">画面描述<textarea id="asset-prompt" class="field" rows="3" maxlength="300" placeholder="比如：一只圆圆的浅棕色小熊，戴红色围巾"></textarea></label>
      <div class="row"><button data-action="sheet-cancel">取消</button><button class="primary" data-action="art-create">新建</button></div>`),
    'art-new-kind': el => {
      for (const button of el.parentElement.children) button.classList.toggle('on', button === el);
    },
    async 'art-create'() {
      const kind = $('#sheet .seg .on').dataset.value, name = $('#asset-name').value.trim().slice(0, 20), prompt = $('#asset-prompt').value.trim().slice(0, 300);
      if (!name) { toast('写一个名字'); return; }
      await state.store.putAsset({id: St.makeId(kind === 'bg' ? 'bg' : 'st'), kind, name, prompt: prompt || name, style: null, image: null, createdAt: new Date().toISOString()});
      closeSheet();
      state.artKind = kind;
      await reload();
      render();
    },

    async 'save-key'(el) {
      const slot = el.dataset.slot, input = $(`#key-${slot}`), value = input.value;
      input.value = '';
      const error = B.setKey(slot, state.settings[slot].base, value);
      if (error) { toast(error); return; }
      // Text and image at the same service (Gemini, Qwen) use one key: fill the other box too while it is empty.
      const other = slot === 'text' ? 'image' : 'text', here = origin(state.settings[slot].base);
      const both = !state.keys[other] && here && origin(state.settings[other].base) === here && !B.setKey(other, state.settings[other].base, value);
      state.keys = B.keyInfo();
      render();
      toast(both ? 'Key 已保存，文字和图片都用这个 Key' : 'Key 已保存');
    },
    async 'delete-key'(el) {
      if (!await ask('删除这个 Key？之后需要重新填写。', '删除', true)) return;
      B.deleteKey(el.dataset.slot);
      state.keys = B.keyInfo();
      render();
    },
    async export() {
      const data = await state.store.exportAll();
      const day = new Date().toISOString().slice(0, 10);
      B.saveFile(`zizi-stories-${day}.json`, JSON.stringify(data));
    },
    import: () => $('#file-backup').click(),
  };

  /* ---------- events ---------- */
  document.addEventListener('click', event => {
    const tab = event.target.closest('#tabs button');
    if (tab) { if (state.reader) closeReader(); go(tab.dataset.tab); return; }
    const el = event.target.closest('[data-action]');
    if (el && actions[el.dataset.action] && !el.disabled) {
      Promise.resolve(actions[el.dataset.action](el)).catch(error => toast(error.message || '出错了'));
    }
  });

  document.addEventListener('change', event => {
    const el = event.target.closest('[data-setting]');
    if (el) setPath(el.dataset.setting, el.value, el.dataset.number).catch(error => toast(error.message));
  });

  $('#sheet').addEventListener('click', event => { if (event.target === $('#sheet')) closeSheet(false); });
  $('#sheet').addEventListener('cancel', event => { event.preventDefault(); closeSheet(false); });

  $('#file-image').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    const asset = state.assets.find(a => a.id === state.importTarget);
    state.importTarget = null;
    if (!file || !asset) return;
    const url = URL.createObjectURL(file);
    try {
      toast('处理图片……');
      asset.image = asset.kind === 'sticker' ? await C.prepareSticker(url) : await C.prepareBackground(url);
      asset.source = 'import';
      await state.store.putAsset(asset);
      await reload();
      await recompose(asset.id);
      await reload();
      render();
      toast(`「${asset.name}」的图换好了`);
    } catch (error) { toast(error.message); }
    finally { URL.revokeObjectURL(url); }
  });

  $('#file-backup').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const counts = await state.store.importAll(JSON.parse(await file.text()));
      await reload();
      render();
      toast(`恢复了 ${counts.items} 个字、${counts.assets} 个素材、${counts.stories} 本书`);
    } catch (error) { toast(error instanceof SyntaxError ? '这个文件打不开' : error.message); }
  });

  let touch = null;
  $('#reader').addEventListener('touchstart', event => { touch = event.touches[0] ? {x: event.touches[0].clientX, y: event.touches[0].clientY} : null; }, {passive: true});
  $('#reader').addEventListener('touchend', event => {
    const end = event.changedTouches[0];
    if (!touch || !end) return;
    const dx = end.clientX - touch.x, dy = end.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
  }, {passive: true});

  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (state.reader) renderReader(); }, 150); });

  window.ziziBack = () => {
    if ($('#sheet').open) { closeSheet(false); return true; }
    if (state.reader) { closeReader(); render(); return true; }
    if (state.make.paste) { state.make.paste = null; render(); return true; }
    if (state.tab !== 'shelf') { go('shelf'); return true; }
    return false;
  };

  (async () => {
    try {
      state.store = St.create(St.indexed());
      await reload();
      const lost = state.store.unreadable(), books = lost.stories || 0, pictures = lost.assets || 0;
      if (books || pictures) toast(`有${books ? ` ${books} 本书` : ''}${books && pictures ? '和' : ''}${pictures ? ` ${pictures} 个素材` : ''}读不出来（可能是保存时手机突然关机），先跳过了，其他的都在。`);
    } catch (error) { toast(error.message); }
    render();
  })();
})();
