'use strict';
/* What the text model is asked, and how its answer is read back. */
const ZPrompt = ((H) => {
  /* Where the stories happen: the daily life the text model writes about and the places the
     backgrounds show. Hong Kong for us; Guangzhou for a friend's family. */
  const PLACES = {
    hk: {
      name: '香港',
      life: '故事发生在香港，是香港小朋友熟悉的日常：坐港铁、坐巴士、坐叮叮车、去茶餐厅、去公园、去海滩、去爬山、在家里……不要写内地才有的地方和事物。',
      scenes: '背景画香港的地方：香港的街道、港铁车厢和月台、巴士上、叮叮车、茶餐厅、公园、海滩、山上的小路、香港的家里……不要出现内地的地标和街景。',
      scene: '这是香港的场景。',
    },
    gz: {
      name: '广州',
      life: '故事发生在广州，是广州小朋友熟悉的日常：坐地铁、坐公交车、去喝早茶、去菜市场、去公园、在珠江边散步、看广州塔、逛花市、在家里……需要地名时，用广州真实的地名。',
      scenes: '背景画广州真实的地方：广州的街道和骑楼、地铁车厢和站台、公交车上、早茶酒楼、菜市场、公园、珠江边、小区、广州的家里……',
      scene: '这是广州的场景。',
    },
  };
  const placeOf = place => PLACES[place] ? PLACES[place] : PLACES.hk;

  const system = place => `你在给一个刚开始认字的小朋友写「自己读」的小书。他认识的字很少，书里的每一个字他都要自己读出来，所以用字必须非常严格。

【用字规则（最重要）】
1. 书名和正文只能用【可用的字】里的单字，以及【可用的词】里的词。不能出现任何别的汉字。
2. 【可用的词】只能整个词一起用，不能拆开用里面的字，除非那个字也在【可用的字】里。
3. 可以用标点：，。！？、：“”…… 不能用数字、字母、拼音或表情符号。
4. 【这次要练的字】每个都必须出现，最好在不同的页里出现两三次。
5. 写不出来时，宁可句子更短、更简单，甚至只有两三个字，也不要用别的字。重复的句式完全没问题。

【内容】
- 每页只写一句话，不超过 12 个字。句子中间可以有逗号，但一页里不能有两句（「看！小狗来了。」算两句）。
- 用书面语，不用粤语口语。
- ${placeOf(place).life}
- 要具体、有画面：谁、在哪里、做什么、说什么。可以非常简单，比如「你是谁？」「小狗来了。」。
- 不讲道理，不说教，不抽象。好玩一点：问答、重复、小小的意外都可以，一页接一页地讲下去。

【画面】
每页配一个画面，由一张背景和 0–3 张贴纸叠起来。贴纸是透明底的单个角色或物品。
- 人物和物品优先用【素材库】里已有的素材，写它的 id。背景要配合这次的主题：旧背景对不上主题就新建，不要为了用旧素材改主题。
- 没有合适的就新建：写一个新标识（如 "n1"）、名字和画面描述。描述只写长什么样（颜色、样子、表情），不写画风。画面描述不受用字规则限制。
- 给小朋友看，画面要明亮：角色和物品挑明亮、浅一点的颜色（比如浅棕色的熊、黄色的小鸭、红色的皮球、浅蓝色的碗），少用黑色、深棕色这类暗色；场景要光线充足、亮堂堂的。
- 同一个角色在整本书里用同一个素材；新建的素材在后面几页继续用同一个新标识。
- 贴纸位置 at 只能是 left、center、right。
- 每张贴纸都写 size，按真实的大小：人和大动物写 "large"；猫、狗、小熊这类小动物写 "medium"；鸟、皮球、杯子这类小东西写 "small"。
- 在树上、天上、墙上这类高处的贴纸，加 "high":true；站在地上的不用写。
- 画面要和这一页的字对得上，不需要画出动作。
- ${placeOf(place).scenes}

【只输出 JSON】不要任何解释，不要 markdown：
{"title":"书名","pages":[{"lines":["这一页的一句话"],"background":{"id":"已有背景的id"},"stickers":[{"id":"已有贴纸的id","at":"left","size":"large"},{"new":"n1","name":"名字","prompt":"画面描述","at":"right","size":"medium"}]}]}
新建背景：{"new":"b1","name":"名字","prompt":"画面描述"}。不需要背景时写 null。`;
  const SYSTEM = system('hk');

  function itemTexts(items) { return items.map(item => typeof item === 'string' ? item : item.text); }

  function request({items, targets = [], theme = '', pages = 4, assets = [], extra = [], previous = null, script = 'hans'}) {
    const texts = itemTexts(items);
    const singles = texts.filter(t => [...t].length === 1), words = texts.filter(t => [...t].length > 1);
    const backgrounds = assets.filter(a => a.kind === 'bg'), stickers = assets.filter(a => a.kind === 'sticker');
    const describe = a => `${a.id}：${a.name}${a.prompt && a.prompt !== a.name ? `（${a.prompt.slice(0, 40)}）` : ''}`;
    const parts = [
      // The library decides the script; saying so keeps the model from drifting into the other one.
      script === 'hans' ? '【字形】书名和正文全部用简体字。' : '【字形】書名和正文全部用繁體字（香港寫法），不要用簡體字。',
      `【可用的字】${singles.join(' ') || '（无）'}`,
      `【可用的词】${words.join(' ') || '（无）'}`,
    ];
    if (extra.length) parts.push(`【实在不够时也可以用的常用字】${extra.join(' ')}（尽量少用，能不用就不用）`);
    parts.push(`【这次要练的字】${targets.join(' ') || '（不指定，随便用可用的字）'}`);
    parts.push(`【主题】${theme || '随便'}（主题只是灵感，用字规则优先）`);
    parts.push(`【页数】${pages} 页`);
    // 「再来一本」: same characters, so say what the last book was and ask for something else.
    if (previous && previous.title) parts.push(`【上一本】「${previous.title}」：${previous.lines.join('').slice(0, 80)}（这次换一个书名和情节）`);
    parts.push(`【素材库】${assets.length ? '' : '空的，全部新建'}`);
    if (backgrounds.length) parts.push(`背景：${backgrounds.map(describe).join('；')}`);
    if (stickers.length) parts.push(`贴纸：${stickers.map(describe).join('；')}`);
    return parts.join('\n');
  }

  function forPaste(options) {
    return `${system(options.place)}\n\n${request(options)}`;
  }

  function problemLines(problems) {
    const out = [];
    for (const p of problems) {
      if (p.type === 'format') out.push(p.message || '回答不是有效的 JSON。');
      else if (p.type === 'unknown') out.push(`用了不能用的字：${p.chars.map(c => `「${c.ch}」（${c.page ? `第 ${c.page} 页` : '书名'}「${c.text}」）`).join('、')}。请换成可用的字，或者删掉这句。`);
      else if (p.type === 'symbol') out.push(`出现了不能用的符号：${p.chars.join(' ')}`);
      else if (p.type === 'missing') out.push(`${p.targets.map(t => `「${t}」`).join('')}没有出现。`);
      else if (p.type === 'long') out.push(`第 ${p.page} 页第 ${p.line} 句太长（${p.length} 个字），请缩短。`);
      else if (p.type === 'sentences') out.push(`第 ${p.page} 页写了 ${p.count} 句，每页只能写一句。可以删掉一句，或者把多出来的放到新的一页。`);
      else if (p.type === 'empty') out.push(`第 ${p.page} 页没有字。`);
      else if (p.type === 'pages') out.push('没有任何一页。');
    }
    return out;
  }

  function repair(problems) {
    return `这一稿有问题，请修改后重新输出完整的 JSON（只输出 JSON）：\n${problemLines(problems).map(l => `- ${l}`).join('\n')}`;
  }

  const clip = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const AT = ['left', 'center', 'right'], SIZES = ['large', 'medium', 'small'];

  function ref(raw, index) {
    if (!raw) return null;
    if (typeof raw === 'string') return {id: raw.trim().slice(0, 40)};
    if (typeof raw !== 'object') return null;
    const at = AT.includes(raw.at) ? raw.at : AT[[1, 0, 2][index % 3]];
    // size: how big the thing really is (a bird is small next to a child); null when the model gave none.
    const size = SIZES.includes(raw.size) ? raw.size : null, high = raw.high === true || raw.high === 'true';
    const place = high ? {at, size, high} : {at, size};
    if (typeof raw.id === 'string' && raw.id.trim()) return {id: raw.id.trim().slice(0, 40), ...place};
    if (raw.new != null && String(raw.new).trim()) {
      // A later page may point back with just {"new":"n1"}; the planner finds its name elsewhere in the book.
      const name = clip(raw.name, 20) || clip(raw.prompt, 10), prompt = clip(raw.prompt, 300) || clip(raw.name, 20);
      return {new: String(raw.new).trim().slice(0, 20), name, prompt, ...place};
    }
    return null;
  }

  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) throw Error('回答是空的。');
    const cleaned = text.replace(/```(?:json)?/gi, '');
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start < 0 || end < start) throw Error('回答里没有找到 JSON。');
    let raw;
    try { raw = JSON.parse(cleaned.slice(start, end + 1)); }
    catch { throw Error('回答不是有效的 JSON。'); }
    if (!raw || !Array.isArray(raw.pages)) throw Error('回答里没有 pages。');
    const pages = raw.pages.slice(0, 12).map(page => {
      const source = page && typeof page === 'object' ? page : {};
      const lines = (Array.isArray(source.lines) ? source.lines : typeof source.lines === 'string' ? source.lines.split('\n') : typeof source.text === 'string' ? source.text.split('\n') : [])
        .map(line => clip(String(line), 60)).filter(Boolean).slice(0, 6);
      const stickers = (Array.isArray(source.stickers) ? source.stickers : []).map(ref).filter(Boolean).slice(0, 3);
      return {lines, background: ref(source.background, 0), stickers};
    });
    const title = clip(raw.title, 40) || (pages[0] && pages[0].lines[0]) || '';
    return {title, pages};
  }

  /* The coloured screen a sticker is drawn on, as film uses, cut away afterwards by its hue (compose.js).
     A white backdrop could not be told apart from a white subject (sneakers, rice), and Qwen draws a
     soft shadow under things whatever it is told, which on white stayed behind as a pale patch.
     The screen's light falls on the subject and stays in its colours, so the screen is chosen by what
     its light would spoil. People go on blue: green turned their legs olive and magenta their hair
     ends rose, while blue leaves skin and hair looking natural (magenta if they wear blue, green if
     pink as well). A green subject (a frog, a plant, flowers with leaves) goes on blue too, or magenta
     if it is blue as well. Green for other pink or purple things, and for white ones: green light on
     white comes off again, while magenta turned a white rabbit pink. Magenta for the rest: on khaki,
     orange or brown fur it only reads as warm. */
  const GREENISH = /绿|青|草|叶|树|竹|蛙|菜|瓜|葱|芹|豆|花|苗|苔|藤|鹦鹉|恐龙|龟|虫|仙人掌|牛油果|西兰花|薄荷|抹茶|橄榄|植物|森林|孔雀/;
  const BLUISH = /蓝|靛|海|鲸|天空|牛仔|水母|孔雀/;
  const PINKISH = /粉|紫|玫|品红|洋红|桃红/;
  const PEOPLE = /孩|男|女|妈|爸|爷|奶|婆|公公|叔|伯|姨|舅|哥|姐|弟|妹|宝宝|宝贝|老师|学生|医生|司机|警察|厨师|人/;
  const SCREENS = {green: '纯绿色（#00FF00，像拍电影用的绿幕）', blue: '纯蓝色（#0000FF，像拍电影用的蓝幕）', magenta: '纯品红色（#FF00FF）'};
  function screenFor(asset) {
    const text = `${asset.name || ''} ${asset.prompt || ''}`;
    const blue = BLUISH.test(text), pink = PINKISH.test(text);
    if (PEOPLE.test(text)) return !blue ? 'blue' : pink ? 'green' : 'magenta';
    if (GREENISH.test(text)) return blue ? 'magenta' : 'blue';
    return pink || /白/.test(text) ? 'green' : 'magenta';
  }

  /* The picture request for one asset. No style words: the style is left to the model on purpose.
     transparent: only for a model that really draws an alpha channel; others get a coloured screen. */
  // Brightness words only: 「鲜艳」 or a mention of night changed the style or the time of day in tests.
  // 「悬在画面中间」 and 「没有任何阴影」 keep the shadow small; the cutout removes what is left of it.
  function assetPrompt(asset, {transparent = false, place = 'hk'} = {}) {
    const base = (asset.prompt || asset.name || '').trim().replace(/[。.\s]+$/, '');
    if (asset.kind === 'bg') return `${base}。画面明亮，光线充足，颜色明快。${placeOf(place).scene}一张横向的场景背景图，画面里不要有人物和动物，不要文字。`;
    const only = `${base}。光线明亮，颜色明快。画面里只有这一个「${asset.name}」，完整（人要画出穿戴整齐、穿着鞋的全身，从头顶到鞋底都在画面里；动物要画出整个身体和脚；都不要裁掉）、正面`;
    return transparent
      ? `${only}。透明背景：输出带 alpha 通道的 PNG，「${asset.name}」以外的地方完全透明。没有地面，没有影子，不要文字和边框。`
      : `${only}，悬在画面中间，四周留白。背景是一整片${SCREENS[screenFor(asset)]}，没有地面，没有任何阴影、倒影或投影，不要文字和边框。`;
  }

  /* Staging: the text model looks at a page's background and says where each sticker stands and how
     tall it is, so feet land on the floor, a cup on a table, and a mother is taller than her child.
     Coordinates run 0–1000 over the picture, which models read more reliably than fractions. */
  const STAGE_SYSTEM = `你是儿童绘本的美术编辑。每一页的画面是一张背景，加上几张透明底的贴纸（人物、动物或物品）叠在上面。你看着背景，决定每张贴纸放在哪里、多大，让它们看起来真的在这个地方。只输出 JSON。`;

  /* shown: the sticker pictures follow the background in the same message, so the model sees a
     standing sparrow as standing and a sitting cat as sitting. */
  function stage({lines = [], background = '', stickers = [], shown = false}) {
    const list = stickers.map((s, i) => {
      const about = s.prompt && s.prompt !== s.name ? `（${s.prompt.slice(0, 50)}）` : '';
      const ratio = s.ratio ? `宽是高的 ${s.ratio.toFixed(2)} 倍。` : '';
      return `${i}：${s.name}${about}。${ratio}`;
    });
    return [
      shown ? `第一张图是这一页的背景，后面的图依次是贴纸 ${stickers.map((s, i) => i).join('、')}（灰色底只是为了看清楚，贴上去时是透明的）。` : '图是这一页的背景。',
      `这一页的字：「${lines.join('')}」`,
      background ? `背景：${background}` : '',
      `贴纸：\n${list.join('\n')}`,
      `坐标用 0 到 1000：画面左边 x=0，右边 x=1000；上边 y=0，下边 y=1000。每张贴纸给出：
- x：贴纸底部中间的横坐标
- y：贴纸最下面的纵坐标（人和动物是脚底，杯子、碗是杯底、碗底）
- h：贴纸的高度（整个画面高 1000）`,
      `怎么摆：
1. 放在它真的会在的地方。人和动物的脚踩在看得见的地面、地板或路上，不要踩在桌子、椅子、沙发、墙上，也不要悬在半空。背景里看不到地面的（只有天空、树梢、窗外的风景），人和动物就站得比画面下边更低（y 大于 1000，最多 1500），只露出上半身，像从下面看上去一样。杯子、碗、点心、水果、玩具这类东西，背景里有桌子或台面的话就放在桌面上。鸟${shown ? '按贴纸的样子：站着的鸟站在树枝、栏杆或地上，飞着的才放在空中' : '站在树枝、栏杆或地上'}。
2. 大小要和背景里的东西比，符合真实的比例和远近：门大约 2 米高，桌面离地大约 0.75 米，椅子座位离地大约 0.45 米；大人大约 1.6 米高，三四岁的小孩大约 1 米，小猫小狗大约 0.3 米，杯子大约 0.1 米。离镜头越远（越靠画面上方）就要越小。
3. 这是给小朋友看的书，每张贴纸都要看得清楚：放在离镜头近的地方（画面的下半部分；放在桌上的，选离镜头最近的桌子）。人至少 h=400，小猫小狗至少 h=150，鸟、杯子、皮球这类小东西至少 h=90。小东西为了看得清楚可以比真实的大一些。
4. 按这一页的字来摆：说话的、一起做事的角色站得近一点；可以稍微重叠，但不要挡住脸，也不要挡住字里说到的东西。
5. 贴纸不要超出画面的左右和上边。
6. 不要总是一左一右：看背景里哪里有空地，按这一页的意思来摆。
7. 在空中的（飞着的鸟、气球）加 "air":true。`,
      `只输出：{"stickers":[{"i":0,"x":500,"y":950,"h":600}]}`,
    ].filter(Boolean).join('\n\n');
  }

  /* The model's answer as [{x, bottom, height, air}] in fractions of the picture, one per sticker in
     order; null for a sticker it left out or placed nonsensically. Throws if nothing is usable. */
  function parseStage(text, count) {
    const cleaned = String(text || '').replace(/```(?:json)?/gi, '');
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    let raw = null;
    try { raw = JSON.parse(cleaned.slice(start, end + 1)); } catch { raw = null; }
    const list = raw && Array.isArray(raw.stickers) ? raw.stickers : null;
    if (!list) throw Error('摆位置的回答看不懂。');
    const out = Array(count).fill(null);
    list.forEach((s, n) => {
      if (!s || typeof s !== 'object') return;
      const i = Number.isInteger(s.i) && s.i >= 0 && s.i < count ? s.i : n < count ? n : -1;
      const x = Number(s.x), y = Number(s.y), h = Number(s.h);
      if (i < 0 || out[i] || ![x, y, h].every(Number.isFinite) || h < 20 || h > 1000) return;
      // y past 1000: no ground in the background, so the sticker stands below the edge and shows its top.
      out[i] = {x: Math.min(1, Math.max(0, x / 1000)), bottom: Math.min(1.5, Math.max(0.05, y / 1000)), height: h / 1000, air: s.air === true || s.air === 'true'};
    });
    if (out.every(s => !s)) throw Error('摆位置的回答里没有可用的位置。');
    return out;
  }

  return {PLACES, SYSTEM, system, request, forPaste, repair, problemLines, parse, screenFor, assetPrompt, STAGE_SYSTEM, stage, parseStage};
})(typeof ZHan !== 'undefined' ? ZHan : require('./han.js'));
if (typeof module !== 'undefined') module.exports = ZPrompt;
