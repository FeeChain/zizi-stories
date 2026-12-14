'use strict';
/* Character rules: every Han character in a book must come from the child's library. */
const ZHan = (() => {
  const HAN = /\p{Script=Han}/u;
  const ENTRY = /^\p{Script=Han}{1,12}$/u;
  const PUNCT = new Set([...'，。！？、：；“”‘’《》（）…—～·,.!?:;"\'()~ 　']);
  const MAX_LINE = 16;

  // Reference only: high-frequency characters that make short sentences possible.
  // The parent adds them to the library by hand; generation may borrow them only as a last resort.
  // The same high-frequency characters in both scripts (traditional in Hong Kong forms, e.g. 裏).
  const WANNENG_BY_SCRIPT = {
    hans: [...new Set([...'我你他她它们的了是不在有这那个一二三大小上下中里来去看说走跑跳吃喝玩坐站好和也都很要会想爱叫没什么谁哪吗呢吧啊家门车天日月水山火土木人口手头多少长高早晚白红花草鸟鱼书开关出回到给拿找做听笑哭朋友妈爸'])],
    hant: [...new Set([...'我你他她它們的了是不在有這那個一二三大小上下中裏來去看說走跑跳吃喝玩坐站好和也都很要會想愛叫沒什麼誰哪嗎呢吧啊家門車天日月水山火土木人口手頭多少長高早晚白紅花草鳥魚書開關出回到給拿找做聽笑哭朋友媽爸'])],
  };
  const WANNENG = WANNENG_BY_SCRIPT.hans;
  const wanneng = script => WANNENG_BY_SCRIPT[script === 'hant' ? 'hant' : 'hans'];

  const isHan = ch => HAN.test(ch);

  function parseEntries(text) {
    const valid = [], invalid = [];
    for (const raw of String(text || '').split(/[\s,，、;；。.]+/)) {
      const entry = raw.trim();
      if (!entry) continue;
      (ENTRY.test(entry) ? valid : invalid).push(entry);
    }
    return {valid: [...new Set(valid)], invalid};
  }

  function vocab(items, extra = []) {
    const chars = new Set(), words = [];
    for (const item of items) {
      const text = typeof item === 'string' ? item : item.text;
      if (!text) continue;
      if ([...text].length === 1) chars.add(text); else words.push(text);
    }
    const borrowed = new Set();
    for (const ch of extra) if (!chars.has(ch)) { chars.add(ch); borrowed.add(ch); }
    words.sort((a, b) => b.length - a.length);
    return {chars, words, borrowed};
  }

  /* Greedy longest match: a multi-character entry such as 人民广场 is read as a whole and does not
     make its characters usable on their own. */
  function segment(text, voc) {
    const tokens = [];
    const chars = [...String(text)];
    for (let i = 0; i < chars.length;) {
      const ch = chars[i];
      if (!isHan(ch)) {
        tokens.push({text: ch, kind: PUNCT.has(ch) || /\s/.test(ch) ? 'punct' : 'symbol', ok: PUNCT.has(ch) || /\s/.test(ch)});
        i++; continue;
      }
      const rest = chars.slice(i).join('');
      const word = voc.words.find(w => rest.startsWith(w));
      if (word) { tokens.push({text: word, kind: 'word', ok: true}); i += [...word].length; continue; }
      tokens.push({text: ch, kind: 'char', ok: voc.chars.has(ch), borrowed: voc.borrowed.has(ch)});
      i++;
    }
    return tokens;
  }

  function hanCount(text) { return [...String(text)].filter(isHan).length; }

  function count(haystack, needle) {
    if (!needle) return 0;
    let n = 0, at = haystack.indexOf(needle);
    while (at !== -1) { n++; at = haystack.indexOf(needle, at + needle.length); }
    return n;
  }

  function check(story, {items, targets = [], extra = []}) {
    const voc = vocab(items, extra);
    const problems = [];
    const unknown = new Map(), symbols = new Set(), borrowedUsed = new Set();
    const pages = story && Array.isArray(story.pages) ? story.pages : [];
    if (!pages.length) problems.push({type: 'pages'});
    const texts = [];
    if (story && story.title) texts.push({page: 0, line: 0, text: story.title});
    pages.forEach((page, p) => {
      const lines = Array.isArray(page.lines) ? page.lines : [];
      if (!lines.length) problems.push({type: 'empty', page: p + 1});
      // One sentence a page: a sentence ends at 。！？ (a run like ！？ counts once, and one inside a
      // quotation does not end it); 「看！小狗来了。」 is two, 「“你好！”小狗说。」 is one.
      const sentences = Math.max(lines.length, lines.join('').split(/[。！？!?]+(?![”」』"])/).filter(part => hanCount(part)).length);
      if (sentences > 1) problems.push({type: 'sentences', page: p + 1, count: sentences});
      lines.forEach((line, l) => {
        texts.push({page: p + 1, line: l + 1, text: line});
        const length = hanCount(line);
        if (length > MAX_LINE) problems.push({type: 'long', page: p + 1, line: l + 1, length});
      });
    });
    for (const {page, text} of texts) {
      for (const token of segment(text, voc)) {
        if (token.kind === 'symbol') symbols.add(token.text);
        else if (token.kind === 'char' && !token.ok && !unknown.has(token.text)) unknown.set(token.text, {page, text});
        else if (token.borrowed) borrowedUsed.add(token.text);
      }
    }
    if (unknown.size) problems.push({type: 'unknown', chars: [...unknown.entries()].map(([ch, where]) => ({ch, page: where.page, text: where.text}))});
    if (symbols.size) problems.push({type: 'symbol', chars: [...symbols]});
    const body = pages.flatMap(page => Array.isArray(page.lines) ? page.lines : []).join('\n');
    const targetCounts = {};
    for (const target of targets) targetCounts[target] = count(body, target);
    const missing = targets.filter(t => !targetCounts[t]);
    if (missing.length) problems.push({type: 'missing', targets: missing});
    const weight = {unknown: 3, symbol: 3, missing: 4, long: 1, sentences: 2, empty: 6, pages: 20};
    let score = 0;
    for (const problem of problems) {
      const n = problem.type === 'unknown' || problem.type === 'symbol' ? problem.chars.length : problem.type === 'missing' ? problem.targets.length : 1;
      score += weight[problem.type] * n;
    }
    return {ok: !problems.length, problems, score, targetCounts, borrowed: [...borrowedUsed]};
  }

  return {WANNENG, wanneng, MAX_LINE, isHan, parseEntries, vocab, segment, check, hanCount};
})();
if (typeof module !== 'undefined') module.exports = ZHan;
