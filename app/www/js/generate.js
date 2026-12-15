'use strict';
/* Write -> check -> repair. The model writes; plain code decides whether a child can read it. */
const ZGenerate = ((H, P) => {
  // Daily life in each place (see ZPrompt.PLACES). Only inspiration: the characters in the library
  // decide what can be written.
  const THEMES_BY_PLACE = {
    hk: ['坐港铁', '坐巴士', '坐叮叮车', '坐渡海小轮', '去茶餐厅', '去街市买菜', '去公园', '去游乐场', '去海滩', '去爬山', '下雨了', '过生日', '捉迷藏', '晚上睡觉', '看小动物', '找朋友', '搭积木', '在家里'],
    gz: ['坐地铁', '坐公交车', '去喝早茶', '去菜市场买菜', '去越秀公园', '去动物园', '去游乐场', '在珠江边散步', '坐船游珠江', '看广州塔', '逛花市', '下雨了', '过生日', '捉迷藏', '晚上睡觉', '看小动物', '找朋友', '搭积木', '在家里'],
  };
  const THEMES = THEMES_BY_PLACE.hk;
  const themes = place => THEMES_BY_PLACE[place] || THEMES;

  function pick(list, n, random = Math.random) {
    const pool = [...list];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, Math.max(0, n));
  }

  /**
   * chat(system, messages) -> Promise<string>. Strict tries use only the library; if none passes,
   * loose tries may also borrow high-frequency characters (WANNENG) the library does not have.
   */
  async function writeStory({chat, items, targets = [], theme = '', pages = 4, assets = [], previous = null, script = 'hans', place = 'hk', strictTries = 3, looseTries = 2, onProgress = () => {}}) {
    const known = new Set(items.map(item => item.text));
    const extra = H.wanneng(script).filter(ch => !known.has(ch));
    const phases = [{extra: [], tries: strictTries, label: '只用字库'}];
    if (extra.length && looseTries > 0) phases.push({extra, tries: looseTries, label: '加上万能字'});
    let best = null, attempt = 0;
    for (const phase of phases) {
      const messages = [{role: 'user', content: P.request({items, targets, theme, pages, assets, previous, script, extra: phase.extra})}];
      for (let i = 0; i < phase.tries; i++) {
        attempt++;
        onProgress(`第 ${attempt} 稿（${phase.label}）……`);
        const text = await chat(P.system(place), messages);
        let story = null, report;
        try {
          story = P.parse(text);
          report = H.check(story, {items, targets, extra: phase.extra});
        } catch (error) {
          report = {ok: false, problems: [{type: 'format', message: error.message}], score: 100, borrowed: []};
        }
        const candidate = {story, report, text, attempts: attempt, loose: phase.extra.length > 0};
        if (!best || report.score < best.report.score) best = candidate;
        if (report.ok) {
          onProgress(`第 ${attempt} 稿通过检查。`);
          return candidate;
        }
        onProgress(P.problemLines(report.problems).join(' '));
        messages.push({role: 'assistant', content: text}, {role: 'user', content: P.repair(report.problems)});
      }
    }
    return best;
  }

  /* Resolve the model's picture choices against the asset library. Unknown ids are dropped;
     each new asset is created once per book even if several pages use it. */
  function planAssets(story, assets, makeId) {
    const byId = new Map(assets.map(a => [a.id, a]));
    const byName = new Map(assets.map(a => [a.kind + ':' + a.name, a]));
    const created = new Map();
    const start = Date.now();
    // A new asset is described once and then referred to by its tag alone, possibly on an earlier page.
    const described = new Map();
    for (const page of story.pages) {
      const refs = [[page.background, 'bg'], ...page.stickers.map(s => [s, 'sticker'])];
      for (const [ref, kind] of refs) {
        if (ref && ref.new && ref.name && !described.has(kind + ':' + ref.new)) described.set(kind + ':' + ref.new, ref);
      }
    }
    function resolve(ref, kind) {
      if (!ref) return null;
      if (ref.id) {
        const found = byId.get(ref.id);
        if (found) return found.kind === kind ? found.id : null;
        if (!described.has(kind + ':' + ref.id)) return null;
        ref = {new: ref.id};
      }
      const key = kind + ':' + ref.new;
      if (created.has(key)) return created.get(key).id;
      if (!ref.name) ref = described.get(key);
      if (!ref) return null;
      const sameName = byName.get(kind + ':' + ref.name);
      if (sameName) return sameName.id;
      const size = ref.size || (described.get(key) || {}).size || null;
      // One millisecond apart, so lists show them in story order.
      const draft = {id: makeId(kind), kind, name: ref.name, prompt: ref.prompt, style: null, image: null, createdAt: new Date(start + created.size).toISOString()};
      // A new sticker keeps the size it was first given, so the same bird stays small in every book.
      if (kind === 'sticker' && size) draft.size = size;
      created.set(key, draft);
      byName.set(kind + ':' + draft.name, draft);
      byId.set(draft.id, draft);
      return draft.id;
    }
    const pages = story.pages.map(page => ({
      lines: page.lines,
      bg: resolve(page.background, 'bg'),
      stickers: page.stickers.map(s => ({asset: resolve(s, 'sticker'), at: s.at, size: s.size || null, ...(s.high ? {high: true} : {})})).filter(s => s.asset),
    }));
    return {pages, newAssets: [...created.values()]};
  }

  /* Library assets the book uses that still have no picture (they sit under 「待补图」), in the order
     the pages first use them. They are drawn along with the new ones: a page leaves out a sticker
     with no picture, so without this a reused boy or mother silently went missing from the book. */
  function waiting(plan, assets) {
    const byId = new Map(assets.map(a => [a.id, a]));
    const ids = new Set(plan.pages.flatMap(page => [page.bg, ...page.stickers.map(s => s.asset)]).filter(Boolean));
    return [...ids].map(id => byId.get(id)).filter(a => a && !a.image);
  }

  return {THEMES, themes, pick, writeStory, planAssets, waiting};
})(typeof ZHan !== 'undefined' ? ZHan : require('./han.js'), typeof ZPrompt !== 'undefined' ? ZPrompt : require('./prompt.js'));
if (typeof module !== 'undefined') module.exports = ZGenerate;
