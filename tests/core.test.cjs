'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../app/www/js/han.js');
const P = require('../app/www/js/prompt.js');
const G = require('../app/www/js/generate.js');
const Pr = require('../app/www/js/providers.js');
const C = require('../app/www/js/compose.js');
const S = require('../app/www/js/store.js');

const lib = (...texts) => texts.map((text, i) => ({id: 'w' + i, text, level: 'known'}));
const story = (pages, title = '') => ({title, pages: pages.map(lines => ({lines, background: null, stickers: []}))});

test('parseEntries keeps Han entries and reports the rest', () => {
  const {valid, invalid} = H.parseEntries('山 水，人民广场、abc 山\n3号线');
  assert.deepEqual(valid, ['山', '水', '人民广场']);
  assert.deepEqual(invalid, ['abc', '3号线']);
});

test('a multi-character entry is read whole and does not unlock its characters', () => {
  const items = lib('人民广场', '我', '去', '人');
  assert.equal(H.check(story([['我去人民广场。']]), {items}).ok, true);
  const report = H.check(story([['我去广场。']]), {items});
  assert.equal(report.ok, false);
  assert.deepEqual(report.problems.find(p => p.type === 'unknown').chars.map(c => c.ch), ['广', '场']);
});

test('title, symbols, missing targets and long lines are all checked', () => {
  const items = lib('我', '是', '小', '熊', '你', '谁');
  const report = H.check(story([['你是谁？'], ['我是小熊3号。']], '大熊'), {items, targets: ['谁', '熊', '山']});
  const types = report.problems.map(p => p.type).sort();
  assert.deepEqual(types, ['missing', 'symbol', 'unknown']);
  assert.equal(report.problems.find(p => p.type === 'unknown').chars[0].ch, '大');
  assert.deepEqual(report.problems.find(p => p.type === 'missing').targets, ['山']);
  assert.equal(report.targetCounts['熊'], 1);
  const long = H.check(story([['我'.repeat(H.MAX_LINE + 1)]]), {items});
  assert.equal(long.problems[0].type, 'long');
});

test('borrowed common characters pass only when allowed and are reported', () => {
  const items = lib('我', '是', '小', '熊');
  assert.equal(H.check(story([['我是小熊的。']]), {items}).ok, false);
  const loose = H.check(story([['我是小熊的。']]), {items, extra: ['的', '了']});
  assert.equal(loose.ok, true);
  assert.deepEqual(loose.borrowed, ['的']);
});

test('parse tolerates fences and chatter, normalises pictures', () => {
  const raw = '好的！\n```json\n{"title":"你好","pages":[{"lines":"你是谁？\\n我是小熊。","background":{"new":"b1","name":"公园","prompt":"绿色的公园"},"stickers":[{"id":"st_1","at":"left"},{"new":"n1","name":"苹果","prompt":"红苹果","size":"small","at":"nowhere"},{"bogus":1}]}]}\n```';
  const parsed = P.parse(raw);
  assert.equal(parsed.title, '你好');
  assert.deepEqual(parsed.pages[0].lines, ['你是谁？', '我是小熊。']);
  assert.equal(parsed.pages[0].background.new, 'b1');
  assert.equal(parsed.pages[0].stickers.length, 2);
  assert.equal(parsed.pages[0].stickers[1].size, 'small');
  assert.equal(parsed.pages[0].stickers[1].at, 'left');
  assert.throws(() => P.parse('没有 JSON'), /JSON/);
});

test('request lists library, targets, borrowed characters and assets', () => {
  const text = P.request({items: lib('我', '人民广场'), targets: ['我'], theme: '坐地铁', pages: 3, extra: ['的'],
    assets: [{id: 'bg_1', kind: 'bg', name: '地铁', prompt: '地铁车厢'}, {id: 'st_1', kind: 'sticker', name: '小熊', prompt: '小熊'}]});
  assert.match(text, /【可用的字】我/);
  assert.match(text, /【可用的词】人民广场/);
  assert.match(text, /常用字】的/);
  assert.match(text, /bg_1：地铁（地铁车厢）/);
  assert.match(text, /st_1：小熊/);
  assert.doesNotMatch(text, /st_1：小熊（/);
  assert.doesNotMatch(text, /上一本/);
  const again = P.request({items: lib('我'), targets: ['我'], previous: {title: '我在跑', lines: ['我跑。', '我也跑。']}});
  assert.match(again, /【上一本】「我在跑」：我跑。我也跑。（这次换一个书名和情节）/);
});

const good = JSON.stringify({title: '你好', pages: [{lines: ['小熊，你是谁？'], background: {new: 'b1', name: '公园', prompt: '公园'}, stickers: [{new: 'n1', name: '小熊', prompt: '棕色小熊', at: 'center'}]},
  {lines: ['你好，小熊！'], background: {new: 'b1', name: '公园', prompt: '公园'}, stickers: [{new: 'n1', name: '小熊', prompt: '棕色小熊'}, {id: 'st_old', at: 'right'}]}]});

test('writeStory repairs a bad draft using the checker feedback', async () => {
  const items = lib('你', '是', '谁', '我', '小', '熊', '好');
  const seen = [];
  const replies = [JSON.stringify({title: '大熊', pages: [{lines: ['我是大熊。']}]}), good];
  const chat = async (system, messages) => { seen.push(messages.map(m => m.role).join(',')); return replies.shift(); };
  const result = await G.writeStory({chat, items, targets: ['谁'], pages: 2});
  assert.equal(result.report.ok, true);
  assert.equal(result.attempts, 2);
  assert.deepEqual(seen, ['user', 'user,assistant,user']);
});

test('writeStory falls back to borrowed characters only after strict tries fail', async () => {
  const items = lib('我', '是', '小', '熊');
  const prompts = [];
  const chat = async (system, messages) => { prompts.push(messages[0].content); return JSON.stringify({title: '小熊', pages: [{lines: ['我是小熊的。']}]}); };
  const result = await G.writeStory({chat, items, strictTries: 2, looseTries: 1});
  assert.equal(prompts.length, 3);
  assert.doesNotMatch(prompts[0], /常用字/);
  assert.match(prompts[2], /常用字/);
  assert.equal(result.report.ok, true);
  assert.equal(result.loose, true);
  assert.deepEqual(result.report.borrowed, ['的']);
});

test('writeStory returns the best failing draft and stops on transport errors', async () => {
  const items = lib('我');
  const result = await G.writeStory({chat: async () => 'nope', items, strictTries: 1, looseTries: 0});
  assert.equal(result.report.ok, false);
  assert.equal(result.story, null);
  await assert.rejects(G.writeStory({chat: async () => { throw Error('Key 无效'); }, items}), /Key/);
});

test('planAssets reuses existing assets and creates each new one once', () => {
  let n = 0;
  const assets = [{id: 'st_old', kind: 'sticker', name: '苹果'}, {id: 'bg_park', kind: 'bg', name: '公园'}];
  const plan = G.planAssets(P.parse(good), assets, kind => `${kind}_new${++n}`);
  assert.equal(plan.pages[0].bg, 'bg_park'); // Same name as an existing background.
  assert.equal(plan.newAssets.length, 1);
  assert.equal(plan.newAssets[0].name, '小熊');
  assert.equal(plan.pages[0].stickers[0].asset, plan.pages[1].stickers[0].asset);
  assert.equal(plan.pages[1].stickers[1].asset, 'st_old');
  const unknown = G.planAssets({pages: [{lines: ['我'], background: {id: 'st_old'}, stickers: [{id: 'missing', at: 'left'}]}]}, assets, () => 'x');
  assert.equal(unknown.pages[0].bg, null);
  assert.equal(unknown.pages[0].stickers.length, 0);
});

test('planAssets follows bare back-references to a new asset, in either order', () => {
  let n = 0;
  const story = P.parse(JSON.stringify({title: '小熊', pages: [
    {lines: ['我'], background: {new: 'b1'}, stickers: [{new: 'n1', at: 'left'}]},
    {lines: ['你'], background: {new: 'b1', name: '山里', prompt: '晚上的山'}, stickers: [{new: 'n1', name: '小熊', prompt: '棕色小熊'}, {id: 'n1', at: 'right'}]},
    {lines: ['他'], background: null, stickers: [{new: 'n9'}]},
  ]}));
  const plan = G.planAssets(story, [], kind => `${kind}_${++n}`);
  assert.deepEqual(plan.newAssets.map(a => a.name), ['山里', '小熊']);
  assert.equal(plan.pages[0].bg, plan.pages[1].bg);
  assert.equal(plan.pages[0].stickers[0].asset, plan.pages[1].stickers[0].asset);
  assert.equal(plan.pages[1].stickers[1].asset, plan.pages[0].stickers[0].asset);
  assert.equal(plan.pages[2].stickers.length, 0); // Never described anywhere.
});

test('providers build OpenAI-compatible and Anthropic requests', () => {
  const openai = Pr.chatRequest({preset: 'deepseek', base: 'https://api.deepseek.com/', model: 'deepseek-chat'}, 'SYS', [{role: 'user', content: 'hi'}]);
  assert.equal(openai.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(openai.auth, 'bearer');
  assert.deepEqual(openai.body.messages[0], {role: 'system', content: 'SYS'});
  assert.deepEqual(openai.body.response_format, {type: 'json_object'});
  const claude = Pr.chatRequest({preset: 'claude', base: 'https://api.anthropic.com', model: 'claude-opus-5-5'}, 'SYS', [{role: 'user', content: 'hi'}]);
  assert.equal(claude.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(claude.auth, 'x-api-key');
  assert.equal(claude.headers['anthropic-version'], '2026-10-21');
  assert.equal(claude.body.system, 'SYS');
  assert.equal(claude.body.fallbacks, 'default');
  assert.equal('temperature' in claude.body, false);
  assert.throws(() => Pr.chatRequest({preset: 'kimi', base: 'https://api.moonshot.cn/v1', model: ''}, 'S', []), /模型名/);
  assert.equal(Pr.chatText({preset: 'claude'}, 200, JSON.stringify({content: [{type: 'thinking', thinking: ''}, {type: 'text', text: '{"a":1}'}], stop_reason: 'end_turn'})), '{"a":1}');
  assert.throws(() => Pr.chatText({preset: 'claude'}, 200, JSON.stringify({content: [], stop_reason: 'refusal'})), /拒绝/);
  assert.equal(Pr.chatText({preset: 'deepseek'}, 200, JSON.stringify({choices: [{message: {content: 'ok'}, finish_reason: 'stop'}]})), 'ok');
  assert.throws(() => Pr.chatText({preset: 'deepseek'}, 401, JSON.stringify({error: {message: 'bad key'}})), /Key 无效.*bad key/);
  const image = Pr.imageRequest({preset: 'doubao', base: 'https://ark.cn-beijing.volces.com/api/v3', model: 'seedream'}, '小熊');
  assert.equal(image.url, 'https://ark.cn-beijing.volces.com/api/v3/images/generations');
  assert.equal(image.body.response_format, 'b64_json');
  assert.equal(image.body.size, '1024x1024');
  // Gemini's own API: landscape backgrounds, square stickers, the key in its own header.
  const gemini = Pr.preset(Pr.IMAGE_PRESETS, 'gemini');
  const bg = Pr.imageRequest({preset: 'gemini', base: gemini.base, model: gemini.model}, '公园', 'bg');
  assert.equal(bg.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent');
  assert.equal(bg.auth, 'x-goog-api-key');
  assert.equal(bg.body.contents[0].parts[0].text, '公园');
  assert.deepEqual(bg.body.generationConfig, {responseModalities: ['IMAGE'], imageConfig: {aspectRatio: '4:3'}});
  // An address saved from the OpenAI-style preset still works.
  const sticker = Pr.imageRequest({preset: 'gemini', base: 'http://10.0.2.2:8791/v1beta/openai/', model: 'gemini-2.5-flash-image'}, '熊');
  assert.equal(sticker.url, 'http://10.0.2.2:8791/v1beta/models/gemini-2.5-flash-image:generateContent');
  assert.equal(sticker.body.generationConfig.imageConfig.aspectRatio, '1:1');
  assert.equal(Pr.transparentStickers({preset: 'gemini', model: 'gemini-nano-banana-3'}), true);
  assert.equal(Pr.transparentStickers({preset: 'gemini', model: 'gemini-2.5-flash-image'}), false);
  assert.equal(Pr.transparentStickers({preset: 'openai', model: 'gpt-image-1'}), false);
  const reply = {candidates: [{content: {parts: [{text: '好的'}, {inlineData: {mimeType: 'image/jpeg', data: 'BBB'}}]}, finishReason: 'STOP'}]};
  assert.deepEqual(Pr.imageResult(200, JSON.stringify(reply)), {b64: 'BBB', mime: 'image/jpeg'});
  assert.throws(() => Pr.imageResult(200, JSON.stringify({candidates: [{finishReason: 'IMAGE_SAFETY'}]})), /IMAGE_SAFETY/);
  assert.throws(() => Pr.imageResult(200, JSON.stringify({promptFeedback: {blockReason: 'OTHER'}})), /OTHER/);
  assert.throws(() => Pr.imageResult(404, JSON.stringify({error: {message: 'no model'}})), /404.*no model/);
  assert.deepEqual(Pr.imageResult(200, JSON.stringify({data: [{b64_json: 'AAA'}]})), {b64: 'AAA'});
  assert.deepEqual(Pr.imageResult(200, JSON.stringify({data: [{url: 'https://cdn.example/a.png'}]})), {url: 'https://cdn.example/a.png'});
  assert.throws(() => Pr.imageResult(200, JSON.stringify({data: [{url: 'javascript:alert(1)'}]})), /没有返回图片/);
});

function picture(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a = 255] = paint(x, y);
    data.set([r, g, b, a], (y * width + x) * 4);
  }
  return {data, width, height};
}

test('removeBackground clears a white backdrop but keeps the subject and enclosed white', () => {
  // White page, red ring with a white hole in the middle: the hole is not connected to the border.
  const img = picture(40, 40, (x, y) => {
    const d = Math.hypot(x - 20, y - 20);
    return d < 12 && d > 5 ? [200, 30, 30] : [252, 252, 250];
  });
  assert.equal(C.removeBackground(img), true);
  const alpha = (x, y) => img.data[(y * 40 + x) * 4 + 3];
  assert.equal(alpha(0, 0), 0);
  assert.equal(alpha(20, 11), 255);   // ring
  assert.equal(alpha(20, 20), 255);   // white hole stays
  const box = C.opaqueBounds(img);
  assert.ok(box.w <= 26 && box.w >= 20);
});

test('removeBackground does not eat into a pale, textured subject on white', () => {
  // A white rabbit: fur only a few shades off the backdrop, with texture but no outline.
  const img = picture(40, 40, (x, y) => Math.hypot(x - 20, y - 20) < 12 ? ((x + y) % 2 ? [246, 246, 245] : [253, 252, 252]) : [254, 255, 255]);
  assert.equal(C.removeBackground(img), true);
  const alpha = (x, y) => img.data[(y * 40 + x) * 4 + 3];
  assert.equal(alpha(0, 0), 0);
  for (const [x, y] of [[20, 20], [14, 20], [20, 26], [25, 16]]) assert.equal(alpha(x, y), 255, `fur at ${x},${y}`);
});

test('removeBackground leaves busy or already transparent images alone', () => {
  const noisy = picture(20, 20, (x, y) => [(x * 37) % 255, (y * 91) % 255, (x * y) % 255]);
  assert.equal(C.removeBackground(noisy), false);
  const clear = picture(20, 20, (x, y) => [0, 0, 0, x === 0 ? 0 : 255]);
  assert.equal(C.removeBackground(clear), false);
});

test('stickers are drawn on a screen that does not share their colour', () => {
  const screen = (name, prompt) => P.screenFor({name, prompt});
  assert.equal(screen('小男孩', '穿红色短裤和白色背心'), 'blue');      // Skin and hair stay natural on blue.
  assert.equal(screen('妈妈', '穿浅粉色上衣'), 'blue');
  assert.equal(screen('爷爷', '穿绿色上衣'), 'blue');
  assert.equal(screen('小女孩', '穿蓝色牛仔裤'), 'magenta');          // Never on the colour they wear.
  assert.equal(screen('奶奶', '穿粉色上衣和蓝色裤子'), 'green');
  assert.equal(screen('大熊猫', '一只大熊猫，坐着'), 'magenta');
  assert.equal(screen('浅橘色小猫', '一只浅橘色的小猫'), 'magenta');
  assert.equal(screen('小白兔', '一只白色的小兔子'), 'green');        // Magenta turned white fur pink.
  assert.equal(screen('一碗白米饭', '白色瓷碗'), 'green');
  assert.equal(screen('粉色气球', '一个粉色的气球'), 'green');
  assert.equal(screen('小青蛙', '一只绿色的小青蛙'), 'blue');
  assert.equal(screen('一盆桃花', '粉色的桃花'), 'blue');            // Flowers come with leaves.
  assert.equal(screen('年桔', '绿叶上挂满橙色的小金桔'), 'blue');
  assert.equal(screen('积木塔', '红黄蓝绿几种颜色'), 'magenta');      // Green and blue both.
  assert.match(P.assetPrompt({kind: 'sticker', name: '小青蛙', prompt: '绿色的小青蛙'}), /纯蓝色（#0000FF/);
  assert.match(P.assetPrompt({kind: 'sticker', name: '小女孩', prompt: '粉色裙子'}), /穿着鞋的全身，从头顶到鞋底.*纯蓝色（#0000FF/);
  assert.match(P.assetPrompt({kind: 'sticker', name: '小白兔', prompt: '白色的小兔子'}), /纯绿色（#00FF00/);
  assert.doesNotMatch(P.assetPrompt({kind: 'sticker', name: '小青蛙', prompt: '绿色的小青蛙'}, {transparent: true}), /纯蓝色|纯绿色|纯品红色/);
});

// A sticker as Qwen draws it on a green screen (its green is not quite pure): a white subject with a
// soft shadow under it, an opening through it, a green-leaning eye, a pocket of screen seen through
// hair (part screen, with the screen itself showing in its middle), and a stray speck.
const GREEN = [6, 226, 10];
const mix = (a, b, t) => a.map((v, c) => Math.round(v * t + b[c] * (1 - t)));
function onScreen(screen, subject) {
  return picture(60, 60, (x, y) => {
    if (x === 5 && y === 5) return [200, 40, 40];                                    // speck
    const d = Math.hypot(x - 30, y - 26);
    if (d < 4 && y > 14 && y < 40 && Math.abs(x - 30) < 3) return screen;            // the opening
    if (Math.hypot(x - 22, y - 22) < 1.5) return [90, 170, 60];                      // green-leaning eye
    if (x === 35 && y === 31) return screen;                                         // the pocket: screen
    if (Math.hypot(x - 35, y - 31) < 1.8) return mix(subject, screen, 0.55);         // seen through hair
    if (d < 13) return subject;
    if (d < 14) return mix(subject, screen, 0.5);                                    // the outline: half each
    if (Math.hypot((x - 30) / 2, y - 41) < 4) return screen.map(v => Math.round(v * 0.62)); // shadow below
    return screen;
  });
}

test('removeBackground cuts a green screen by hue: shadow, opening and speck go, the subject stays', () => {
  const img = onScreen(GREEN, [246, 246, 244]);
  assert.equal(C.removeBackground(img), true);
  const px = (x, y) => Array.from(img.data.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 4));
  assert.equal(px(0, 0)[3], 0);
  assert.equal(px(30, 41)[3], 0, 'shadow');
  assert.equal(px(30, 26)[3], 0, 'opening');
  assert.equal(px(5, 5)[3], 0, 'speck');
  assert.equal(px(22, 22)[3], 255, 'eye');
  assert.equal(px(35, 31)[3], 0, 'screen in the pocket');
  const hair = px(34, 31);
  assert.ok(hair[3] > 60 && hair[3] < 200, `pocket is part see-through: ${hair}`);
  assert.ok(hair[1] - Math.max(hair[0], hair[2]) < 10, `pocket is not green: ${hair}`);
  assert.equal(px(20, 30)[3], 255, 'white subject');
  assert.deepEqual(px(20, 30).slice(0, 3), [246, 246, 244]);
  const box = C.opaqueBounds(img);
  assert.ok(box.x >= 16 && box.y >= 12 && box.w <= 29 && box.h <= 29, JSON.stringify(box));
});

test('removeBackground unmixes the outline: half-screen pixels are half see-through, in the subject colour', () => {
  for (const subject of [[226, 140, 70], [20, 18, 22]]) {  // orange fur, black fur
    const img = onScreen(GREEN, subject);
    C.removeBackground(img);
    const edge = [];
    for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) {
      const d = Math.hypot(x - 30, y - 26);
      if (d >= 13 && d < 14) edge.push(Array.from(img.data.slice((y * 60 + x) * 4, (y * 60 + x) * 4 + 4)));
    }
    for (const [r, g, b, a] of edge) {
      assert.ok(a > 90 && a < 170, `alpha ${a} for ${subject}`);
      assert.ok(Math.abs(r - subject[0]) + Math.abs(g - subject[1]) + Math.abs(b - subject[2]) < 20, `colour ${[r, g, b]} for ${subject}`);
    }
  }
});

test('removeBackground keeps a green subject on a blue screen and red blocks on magenta', () => {
  const blue = onScreen([3, 44, 220], [70, 170, 60]);
  assert.equal(C.removeBackground(blue), true);
  assert.equal(blue.data[(30 * 60 + 20) * 4 + 3], 255);
  assert.equal(blue.data[3], 0);
  const magenta = onScreen([243, 11, 181], [220, 30, 40]);
  assert.equal(C.removeBackground(magenta), true);
  assert.equal(magenta.data[(30 * 60 + 20) * 4 + 3], 255);
  assert.equal(magenta.data[(41 * 60 + 30) * 4 + 3], 0, 'shadow on magenta');
});

test('layout spreads stickers that share a spot and keeps small props in front', () => {
  const spots = C.layout([{at: 'center'}, {at: 'center'}, {at: 'left', size: 'small'}]);
  assert.notEqual(spots[0].x, spots[1].x);
  assert.equal(spots[2].front, true);
  assert.ok(spots[2].height < spots[0].height);
  assert.equal(C.layout([{at: 'right'}])[0].maxWidth, 0.7);
  assert.equal(C.layout([{at: 'right', size: 'normal'}])[0].height, 0.66, 'old books: normal is large');
});

test('layout follows real sizes: a bird in a tree is small and up high, a dog is in between', () => {
  const [boy, dog, bird] = C.layout([{at: 'left', size: 'large'}, {at: 'center', size: 'medium'}, {at: 'right', size: 'small', high: true}]);
  assert.ok(boy.height > dog.height && dog.height > bird.height);
  assert.ok(bird.height <= boy.height / 2.5, 'a bird is far smaller than a child');
  assert.ok(bird.bottom < 0.6, 'up in the tree, not on the grass');
  assert.equal(bird.shadow, false);
  assert.equal(boy.shadow, true);
  assert.ok(bird.depth < boy.depth && boy.depth < dog.depth, 'high things behind, smaller things in front');
});

test('a book draws library stickers still waiting for a picture, once each, in page order', () => {
  const assets = [
    {id: 'st_boy', kind: 'sticker', name: '男孩', image: null},
    {id: 'st_mom', kind: 'sticker', name: '妈妈', image: 'data:image/png;base64,AA'},
    {id: 'bg_bus', kind: 'bg', name: '巴士', image: null},
    {id: 'st_bird', kind: 'sticker', name: '小鸟', image: null},
  ];
  const story = P.parse(JSON.stringify({title: '坐巴士', pages: [
    {lines: ['我上车。'], background: {id: 'bg_bus'}, stickers: [{id: 'st_boy', at: 'left'}, {id: 'st_mom', at: 'right'}]},
    {lines: ['我看小鸟。'], background: {id: 'bg_bus'}, stickers: [{id: 'st_boy', at: 'left'}, {new: 'n1', name: '小狗', prompt: '小狗'}]},
  ]}));
  const plan = G.planAssets(story, assets, kind => `${kind}_new`);
  const waiting = G.waiting(plan, assets);
  assert.deepEqual(waiting.map(a => a.id), ['bg_bus', 'st_boy'], 'the bird is not in this book; mother has a picture; the new dog is drawn anyway');
  assert.equal(waiting[1], assets[0], 'the library object itself, so drawing it fills the library');
});

test('staging: the model is shown the page and its stickers, and its answer becomes spots', () => {
  const text = P.stage({lines: ['妈妈，你看小猫。'], background: '客厅', shown: true, stickers: [
    {name: '女孩', prompt: '黄色连衣裙的女孩', ratio: 0.38}, {name: '茶杯', prompt: '茶杯', ratio: 1.1}]});
  assert.match(text, /第一张图是这一页的背景，后面的图依次是贴纸 0、1/);
  assert.match(text, /「妈妈，你看小猫。」/);
  assert.match(text, /0：女孩（黄色连衣裙的女孩）。宽是高的 0\.38 倍。/);
  assert.match(text, /1：茶杯。宽是高的 1\.10 倍。/);
  assert.match(text, /脚踩在看得见的地面/);
  assert.match(text, /放在桌面上/);
  assert.match(text, /不要总是一左一右/);
  assert.match(text, /看不到地面的.*只露出上半身/);
  assert.doesNotMatch(P.stage({lines: ['我'], stickers: [{name: '鸟'}]}), /后面的图/);
  const spots = P.parseStage('```json\n{"stickers":[{"i":1,"x":800,"y":700,"h":90},{"i":0,"x":300,"y":950,"h":480},{"i":5,"x":1,"y":1,"h":100}]}\n```', 2);
  assert.deepEqual(spots, [{x: 0.3, bottom: 0.95, height: 0.48, air: false}, {x: 0.8, bottom: 0.7, height: 0.09, air: false}]);
  const partial = P.parseStage('{"stickers":[{"x":120,"y":2000,"h":500,"air":true},{"i":1,"x":"a","y":1,"h":1}]}', 2);
  assert.deepEqual(partial, [{x: 0.12, bottom: 1.5, height: 0.5, air: true}, null], 'no index: taken in order; nonsense left out; feet at most half a picture below');
  assert.throws(() => P.parseStage('我不知道', 2), /看不懂/);
  assert.throws(() => P.parseStage('{"stickers":[{"i":0,"x":1,"y":1,"h":5000}]}', 1), /没有可用的位置/);
});

test('staged stickers stand where the model said, farther ones behind, always whole in the picture', () => {
  const [mom, cup, bird] = C.layout([
    {at: 'left', size: 'large', spot: {x: 0.3, bottom: 0.95, height: 0.6, air: false, size: 'large'}},
    {at: 'right', size: 'small', spot: {x: 0.8, bottom: 0.7, height: 0.09, air: false, size: 'small'}},
    {at: 'right', size: 'small', spot: {x: 0.2, bottom: 0.4, height: 0.1, air: true, size: 'small'}},
  ]);
  assert.deepEqual([mom.x, mom.bottom, mom.height], [0.3, 0.95, 0.6]);
  assert.deepEqual([cup.x, cup.bottom, cup.height], [0.8, 0.7, 0.09], 'on the table, not at the feet line');
  assert.ok(bird.depth < cup.depth && cup.depth < mom.depth, 'drawn far to near');
  assert.equal(bird.shadow, false);
  assert.equal(mom.shadow, true);
  // Made smaller in 素材 after staging: scaled like the fixed sizes, not asked again.
  const [smaller] = C.layout([{size: 'medium', spot: {x: 0.5, bottom: 0.9, height: 0.66, size: 'large'}}]);
  assert.ok(Math.abs(smaller.height - 0.36) < 1e-9);
  // Pushed back inside: a wide sticker at the right edge, a tall one near the top.
  const edge = C.fit({x: 0.98, bottom: 0.9, height: 0.5, maxWidth: 0.9}, 1);
  assert.equal(edge.x + edge.w / 2, C.W);
  const tall = C.fit({x: 0.5, bottom: 0.3, height: 0.6, maxWidth: 0.9}, 0.4);
  assert.equal(tall.bottom - tall.h, 0);
  // No ground in the background: the feet go below the edge, but half the sticker stays in view.
  const sky = C.fit({x: 0.5, bottom: 1.3, height: 0.5, maxWidth: 0.9}, 0.4);
  assert.equal(sky.bottom, 1.25 * C.H);
  assert.equal(C.fit({x: 0.5, bottom: 1.2, height: 0.6, maxWidth: 0.9}, 0.4).bottom, 1.2 * C.H);
  // Mixed with an unstaged sticker, the fixed sizes count only the unstaged ones.
  assert.equal(C.layout([{at: 'left', spot: {x: 0.2, bottom: 0.9, height: 0.5}}, {at: 'right'}])[1].height, 0.66);
});

test('pictures go into a chat message in each protocol\'s own shape; quick asks for less thinking', () => {
  const parts = [{image: 'data:image/jpeg;base64,QUJD'}, {text: '看图'}];
  assert.deepEqual(Pr.withImages({preset: 'qwen'}, parts), [{type: 'image_url', image_url: {url: 'data:image/jpeg;base64,QUJD'}}, {type: 'text', text: '看图'}]);
  assert.deepEqual(Pr.withImages({preset: 'claude'}, parts), [{type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: 'QUJD'}}, {type: 'text', text: '看图'}]);
  const gemini = {preset: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest'};
  assert.equal(Pr.chatRequest(gemini, 's', [], {quick: true}).body.reasoning_effort, 'low');
  assert.equal(Pr.chatRequest(gemini, 's', []).body.reasoning_effort, undefined, 'stories keep their thinking');
  const qwen = Pr.chatRequest({preset: 'qwen', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-max'}, 's', [], {quick: true}).body;
  assert.equal(qwen.enable_thinking, false);
  assert.equal(qwen.reasoning_effort, undefined);
  assert.deepEqual(Pr.chatRequest({preset: 'claude', base: 'https://api.anthropic.com', model: 'claude-opus-5-5'}, 's', [], {quick: true}).body.output_config, {effort: 'low'});
});

test('the model gives sizes and high places; new stickers remember their size', () => {
  const raw = JSON.stringify({title: '看小鸟', pages: [
    {lines: ['我看树上的小鸟。'], background: null, stickers: [{new: 'n1', name: '男孩', prompt: '男孩', at: 'left', size: 'large'}, {new: 'n2', name: '小鸟', prompt: '黄色小鸟', at: 'right', size: 'small', high: true}]},
    {lines: ['小鸟看我。'], background: null, stickers: [{new: 'n2', at: 'center', size: 'huge'}]},
  ]});
  const story = P.parse(raw);
  assert.deepEqual(story.pages[0].stickers[1], {new: 'n2', name: '小鸟', prompt: '黄色小鸟', at: 'right', size: 'small', high: true});
  assert.equal(story.pages[1].stickers[0].size, null);
  assert.equal(story.pages[1].stickers[0].high, undefined);
  let n = 0;
  const plan = G.planAssets(story, [], kind => `${kind}_${++n}`);
  const bird = plan.newAssets.find(a => a.name === '小鸟');
  assert.equal(bird.size, 'small');
  assert.deepEqual(plan.pages[0].stickers[1], {asset: bird.id, at: 'right', size: 'small', high: true});
  assert.match(P.SYSTEM, /"high":true/);
  assert.match(P.SYSTEM, /鸟、皮球、杯子这类小东西写 "small"/);
});

test('a book that cannot be read back is left out; words, pictures and other books still load', async () => {
  // A stand-in for the phone's IndexedDB where one book's large value was lost.
  const data = {items: [{id: 'w1', text: '山', level: 'known', createdAt: '2026-01-01T00:00:00Z'}], assets: [], settings: [],
    stories: [{id: 'b_ok', title: '看花', createdAt: '2026-01-02T00:00:00Z', pages: []}, {id: 'b_lost', title: '坐巴士', createdAt: '2026-01-03T00:00:00Z', pages: []}]};
  const lost = new Set(['b_lost']);
  const later = f => setTimeout(f, 0);
  const db = {objectStoreNames: {contains: () => true}, transaction(name) {
    const tx = {}, request = {};
    const answer = (fails, value) => { later(() => { if (fails) tx.onerror && tx.onerror(); else { request.result = value; tx.oncomplete(); } }); return request; };
    tx.objectStore = () => ({
      getAll: () => answer(data[name].some(r => lost.has(r.id)), data[name]),
      getAllKeys: () => answer(false, data[name].map(r => r.id)),
      get: id => answer(lost.has(id), data[name].find(r => r.id === id)),
    });
    return tx;
  }};
  const saved = global.indexedDB;
  global.indexedDB = {open() { const request = {}; later(() => { request.result = db; request.onsuccess(); }); return request; }};
  try {
    const store = S.create(S.indexed('test'));
    assert.deepEqual((await store.stories()).map(b => b.title), ['看花']);
    assert.equal(store.unreadable().stories, 1);
    assert.equal((await store.items()).length, 1);
    assert.equal(store.unreadable().items, 0);
    lost.clear();
    assert.equal((await store.stories()).length, 2);
    assert.equal(store.unreadable().stories, 0, 'the count is for the last read only');
    assert.deepEqual(S.create(S.memory()).unreadable(), {});
  } finally { global.indexedDB = saved; }
});

test('store keeps two levels, settings defaults and validates backups', async () => {
  const store = S.create(S.memory());
  const first = await store.addItems(['山', '水'], 'learning');
  const second = await store.addItems(['山', '我'], 'known');
  assert.equal(first.added.length, 2);
  assert.deepEqual(second.already.map(i => i.text), ['山']);
  await store.setLevel(first.added[0].id, 'known');
  const items = await store.items();
  assert.deepEqual(items.map(i => `${i.text}:${i.level}`), ['山:known', '水:learning', '我:known']);
  const settings = await store.settings();
  assert.equal(settings.keyPolicy, 'saved');
  assert.equal(settings.reader.textPosition, 'below');
  await store.saveSettings({...settings, reader: {textPosition: 'above'}});
  assert.equal((await store.settings()).reader.textPosition, 'above');
  assert.equal((await store.settings()).text.preset, 'gemini');
  assert.equal((await store.settings()).image.model, 'gemini-nano-banana-3');
  assert.equal((await store.settings()).make.pages, 6);

  const backup = await store.exportAll();
  backup.assets = [{id: 'st_1', kind: 'sticker', name: '熊', image: 'data:image/png;base64,AAAA', createdAt: 'x'}, {id: 'st_2', kind: 'sticker', name: '坏', image: '" onerror="alert(1)'}];
  backup.stories = [{id: 's1', title: '书', createdAt: 'x', pages: [{lines: ['我'], picture: 'javascript:alert(1)', stickers: [{asset: 'st_1', at: 'up'},
    {asset: 'st_2', at: 'left', spot: {x: 0.4, bottom: 1.2, height: 0.5, air: 'yes', size: 'small', extra: 1}}, {asset: 'st_3', at: 'left', spot: {x: 2, bottom: 0.5, height: 0.5}}]}]}];
  backup.items.push({id: 'bad', text: 'abc', level: 'known'});
  const fresh = S.create(S.memory());
  const counts = await fresh.importAll(backup);
  assert.deepEqual(counts, {items: 3, assets: 2, stories: 1});
  assert.equal((await fresh.asset('st_2')).image, null);
  const saved = await fresh.story('s1');
  assert.equal(saved.pages[0].picture, null);
  assert.equal(saved.pages[0].stickers[0].at, 'center');
  assert.deepEqual(saved.pages[0].stickers[1].spot, {x: 0.4, bottom: 1.2, height: 0.5, air: false, size: 'small'}, 'a staged spot survives a backup');
  assert.equal(saved.pages[0].stickers[2].spot, undefined, 'a spot off the picture is dropped');
  await assert.rejects(fresh.importAll({format: 'other'}), /备份/);
  await assert.rejects(fresh.importAll({format: 'zizi-stories-backup', version: 1, items: [{id: 'x', text: '<img>', level: 'known'}]}), /没有能用/);

  // Restoring onto a phone where 山 was typed again keeps one 山.
  const again = S.create(S.memory());
  await again.addItems(['山'], 'learning');
  const merged = await again.importAll(backup);
  assert.equal(merged.items, 2);
  assert.deepEqual((await again.items()).map(i => `${i.text}:${i.level}`).sort(), ['山:learning', '我:known', '水:learning']);
});

test('one sentence a page, and the Hong Kong setting is asked for', () => {
  const items = lib('看', '小', '狗', '来', '了', '你', '好', '说', '跑', '啊');
  const story = pages => ({title: '小狗', pages: pages.map(lines => ({lines, stickers: []}))});
  assert.equal(H.check(story([['小狗来了。'], ['小狗跑啊跑……'], ['小狗，你好！']]), {items}).ok, true);
  assert.equal(H.check(story([['“你好！”小狗说。']]), {items}).ok, true);
  const two = H.check(story([['小狗来了。'], ['看！小狗来了。']]), {items});
  assert.deepEqual(two.problems.map(p => [p.type, p.page, p.count]), [['sentences', 2, 2]]);
  assert.equal(H.check(story([['小狗来了。', '小狗跑。']]), {items}).problems[0].type, 'sentences');
  assert.match(P.problemLines(two.problems)[0], /第 2 页写了 2 句，每页只能写一句/);
  const system = P.forPaste({items, pages: 6});
  assert.match(system, /每页只写一句话/);
  assert.match(system, /书面语/);
  assert.match(system, /香港/);
  assert.match(system, /【页数】6 页/);
  assert.match(P.assetPrompt({kind: 'bg', name: '港铁', prompt: '港铁车厢'}), /香港的场景.*横向/);
  assert.match(P.assetPrompt({kind: 'sticker', name: '小狗', prompt: '黄色小狗'}, {transparent: true}), /透明背景.*alpha/);
  assert.doesNotMatch(P.assetPrompt({kind: 'sticker', name: '小狗', prompt: '黄色小狗'}, {transparent: true}), /白色背景/);
  assert.match(P.assetPrompt({kind: 'sticker', name: '小狗', prompt: '黄色小狗'}), /穿着鞋的全身，从头顶到鞋底.*悬在画面中间.*一整片纯品红色（#FF00FF.*没有任何阴影/);
  assert.match(system, /明亮、浅一点的颜色/);
  assert.equal(P.assetPrompt({kind: 'bg', name: '家', prompt: '香港的家里。'}), '香港的家里。画面明亮，光线充足，颜色明快。这是香港的场景。一张横向的场景背景图，画面里不要有人物和动物，不要文字。');
  assert.match(P.assetPrompt({kind: 'sticker', name: '小狗', prompt: '黄色小狗。'}, {transparent: true}), /^黄色小狗。光线明亮，颜色明快。画面里只有/);
  assert.doesNotMatch(P.assetPrompt({kind: 'bg', name: '家'}) + P.assetPrompt({kind: 'sticker', name: '熊'}), /鲜艳|晚上|。。/);
});

test('simplified is the default script; traditional stays available underneath', async () => {
  assert.equal((await S.create(S.memory()).settings()).make.script, 'hans');
  assert.equal(H.wanneng('hant').length, H.wanneng('hans').length);
  assert.ok(H.wanneng('hant').includes('們') && H.wanneng('hant').includes('媽') && !H.wanneng('hant').includes('们'));
  assert.ok(H.wanneng('hans').includes('们') && !H.wanneng('hans').includes('們'));
  const items = lib('媽', '貓', '狗', '小');
  assert.match(P.request({items}), /【字形】书名和正文全部用简体字/);
  assert.match(P.request({items, script: 'hant'}), /【字形】書名和正文全部用繁體字/);
  // The loose phase borrows from the traditional list when the library is traditional.
  const prompts = [];
  const chat = async (system, messages) => { prompts.push(messages[0].content); return JSON.stringify({title: '小貓', pages: [{lines: ['小貓來了。']}]}); };
  const result = await G.writeStory({chat, items, script: 'hant', strictTries: 1, looseTries: 1});
  assert.match(prompts[1], /來/);
  assert.equal(result.report.ok, true);
  assert.deepEqual(result.report.borrowed, ['來', '了']);
  assert.equal(H.check({title: '小猫', pages: [{lines: ['小猫来了。']}]}, {items}).ok, false);
});

test('Guangzhou: stories, themes and backgrounds; anything else stays Hong Kong', async () => {
  const gz = P.system('gz');
  assert.match(gz, /故事发生在广州/);
  assert.match(gz, /用广州真实的地名/);
  assert.match(gz, /背景画广州真实的地方/);
  assert.doesNotMatch(gz, /香港/);
  assert.match(gz, /每页只写一句话/);
  assert.equal(P.system('hk'), P.SYSTEM);
  assert.equal(P.system(undefined), P.SYSTEM);
  assert.equal(P.system('mars'), P.SYSTEM);
  assert.match(P.forPaste({items: lib('我'), pages: 4, place: 'gz'}), /故事发生在广州/);
  assert.match(P.forPaste({items: lib('我'), pages: 4}), /故事发生在香港/);
  assert.match(P.assetPrompt({kind: 'bg', name: '珠江', prompt: '珠江边'}, {place: 'gz'}), /这是广州的场景。一张横向/);
  assert.match(P.assetPrompt({kind: 'bg', name: '家', prompt: '家里'}), /这是香港的场景/);
  assert.ok(G.themes('gz').includes('去喝早茶') && !G.themes('gz').includes('坐叮叮车'));
  assert.equal(G.themes('hk'), G.THEMES);
  assert.equal(G.themes(undefined), G.THEMES);
  let asked = null;
  const reply = JSON.stringify({title: '我', pages: [{lines: ['我。'], background: null, stickers: []}]});
  const result = await G.writeStory({chat: async system => { asked = system; return reply; }, items: lib('我'), pages: 1, place: 'gz'});
  assert.equal(result.report.ok, true);
  assert.equal(asked, gz);
  await G.writeStory({chat: async system => { asked = system; return reply; }, items: lib('我'), pages: 1});
  assert.equal(asked, P.SYSTEM);
});

test('each app starts with its place and the services that work there; Guangzhou needs one key', () => {
  const origin = url => new URL(url).origin;
  assert.deepEqual(Object.keys(P.PLACES).sort(), [...S.PLACES].sort());
  assert.deepEqual(Object.keys(S.START).sort(), [...S.PLACES].sort());
  for (const place of S.PLACES) {
    assert.ok(G.themes(place).length >= 10, place);
    const start = S.defaults(place);
    assert.equal(start.place, place);
    const text = Pr.TEXT_PRESETS.find(p => p.id === start.text.preset), image = Pr.IMAGE_PRESETS.find(p => p.id === start.image.preset);
    assert.ok(text && image, place);
    assert.deepEqual([start.text.base, start.text.model], [text.base, text.model], place);
    assert.deepEqual([start.image.base, start.image.model], [image.base, image.model], place);
    assert.equal(origin(start.image.base), origin(start.text.base), `${place}: one key for text and pictures`);
  }
  const gz = S.defaults('gz');
  assert.deepEqual([gz.text.preset, gz.text.model, gz.image.preset, gz.image.model], ['qwen', 'qwen3.8-max', 'qwen', 'qwen-image-3.0-pro']);
  assert.equal(origin(gz.text.base), 'https://dashscope.aliyuncs.com');
  const chat = Pr.chatRequest(gz.text, 'system', [{role: 'user', content: 'hi'}]);
  assert.equal(chat.body.enable_thinking, false);
  assert.deepEqual(chat.body.response_format, {type: 'json_object'});
  assert.equal(Pr.chatRequest({preset: 'deepseek', base: 'https://api.deepseek.com', model: 'deepseek-chat'}, 's', []).body.enable_thinking, undefined);
});

test('Qwen pictures go through Model Studio\'s own API and come back as an https link', () => {
  const config = {preset: 'qwen', base: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-image-x'};
  const bg = Pr.imageRequest(config, '珠江边', 'bg'), sticker = Pr.imageRequest(config, '小狗', 'sticker');
  assert.equal(bg.url, 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(bg.auth, 'bearer');
  assert.deepEqual(bg.body.input.messages, [{role: 'user', content: [{text: '珠江边'}]}]);
  assert.deepEqual(bg.body.parameters, {size: '1472*1104', n: 1, watermark: false, prompt_extend: false});
  assert.equal(sticker.body.parameters.size, '1024*1024');
  assert.equal(sticker.body.model, 'qwen-image-x');
  assert.equal(Pr.transparentStickers(Pr.preset(Pr.IMAGE_PRESETS, 'qwen')), false);
  const link = 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.png?Expires=1&Signature=x';
  const ok = {output: {choices: [{finish_reason: 'stop', message: {role: 'assistant', content: [{image: link}]}}]}, usage: {image_count: 1}};
  assert.deepEqual(Pr.imageResult(200, JSON.stringify(ok)), {url: link});
  const plain = {output: {choices: [{finish_reason: 'stop', message: {content: [{image: 'http://example.com/a.png'}]}}]}};
  assert.throws(() => Pr.imageResult(200, JSON.stringify(plain)), /没有返回图片/);
  const refused = {output: {choices: [{finish_reason: 'content_filter', message: {content: []}}]}};
  assert.throws(() => Pr.imageResult(200, JSON.stringify(refused)), /没有画这张图（content_filter）/);
  assert.throws(() => Pr.imageResult(400, JSON.stringify({code: 'DataInspectionFailed', message: 'Input data may contain inappropriate content.'})), /AI 服务返回错误（400）。Input data may contain inappropriate/);
  assert.throws(() => Pr.imageResult(401, JSON.stringify({code: 'InvalidApiKey', message: 'Invalid API-key provided.'})), /Key 无效/);
});

test('the Hong Kong app is the default; old settings and backups stay Hong Kong', async () => {
  assert.deepEqual(require('../app/www/js/edition.js'), {id: 'hk', name: '字字故事'});
  assert.deepEqual(S.DEFAULTS, S.defaults('hk'));
  assert.deepEqual(S.defaults(undefined), S.defaults('hk'));
  assert.equal(S.defaults('hk').text.preset, 'gemini');
  const fresh = S.create(S.memory());
  assert.equal((await fresh.settings()).place, 'hk');
  await fresh.saveSettings({...(await fresh.settings()), place: 'gz'});
  assert.equal((await fresh.settings()).place, 'gz');
  const backend = S.memory();
  await backend.put('settings', {id: 'main', keyPolicy: 'saved', reader: {textPosition: 'above'}});
  assert.equal((await S.create(backend).settings()).place, 'hk');
  await backend.put('settings', {id: 'main', place: 'mars'});
  assert.equal((await S.create(backend).settings()).place, 'hk');
  const backup = place => ({format: 'zizi-stories-backup', version: 1, items: lib('我'), assets: [], stories: [], settings: {...(place ? {place} : {}), reader: {textPosition: 'below'}}});
  for (const [place, expected] of [[undefined, 'hk'], ['gz', 'gz'], ['mars', 'hk']]) {
    const store = S.create(S.memory());
    await store.importAll(backup(place));
    assert.equal((await store.settings()).place, expected, String(place));
  }
});

test('the version under Settings is the app version', () => {
  const fs = require('node:fs'), path = require('node:path');
  const manifest = fs.readFileSync(path.join(__dirname, '../android/AndroidManifest.xml'), 'utf8').match(/android:versionName="([^"]+)"/)[1];
  assert.ok(fs.readFileSync(path.join(__dirname, '../app/www/js/app.js'), 'utf8').includes(`const VERSION = '${manifest}';`));
});

test('a busy picture service is asked again, waiting longer each time, then the answer is passed on', async () => {
  const run = async statuses => {
    const waits = [], told = [], left = [...statuses];
    const response = await Pr.whileBusy(async () => ({status: left.shift(), text: '{}'}), {sleep: async ms => { waits.push(ms); }, onWait: ms => told.push(ms)});
    return {status: response.status, waits, told, sent: statuses.length - left.length};
  };
  assert.deepEqual(await run([200]), {status: 200, waits: [], told: [], sent: 1});
  assert.deepEqual(await run([429, 429, 200]), {status: 200, waits: [8000, 15000], told: [8000, 15000], sent: 3});
  assert.deepEqual(await run([429, 500]), {status: 500, waits: [8000], told: [8000], sent: 2});
  const gaveUp = await run([429, 429, 429, 429, 429, 429]);
  assert.deepEqual([gaveUp.status, gaveUp.sent, gaveUp.waits], [429, 5, [8000, 15000, 30000, 45000]]);
});
