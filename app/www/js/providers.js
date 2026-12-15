'use strict';
/* Request shapes for the AI services a parent can use with their own key. The key itself is
   attached by the Android layer; nothing here ever sees it. */
const ZProviders = (() => {
  const TEXT_PRESETS = [
    {id: 'deepseek', name: 'DeepSeek', protocol: 'openai', base: 'https://api.deepseek.com', model: 'deepseek-chat', json: true},
    {id: 'qwen', name: '通义千问', protocol: 'openai', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-max', json: true,
      // Thinking left on, qwen3.8-max gave no answer within 4½ minutes; off, a draft takes about 25 s.
      body: {enable_thinking: false}},
    {id: 'kimi', name: 'Kimi', protocol: 'openai', base: 'https://api.moonshot.cn/v1', model: '', json: true},
    {id: 'doubao', name: '豆包（火山方舟）', protocol: 'openai', base: 'https://ark.cn-beijing.volces.com/api/v3', model: '', json: false},
    {id: 'openai', name: 'OpenAI', protocol: 'openai', base: 'https://api.openai.com/v1', model: '', json: true},
    {id: 'claude', name: 'Claude', protocol: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-opus-5-5', json: false},
    // quick: for small jobs such as staging a page; thinking at its default, Gemini took up to 37 s a page, at low about 5 s.
    {id: 'gemini', name: 'Gemini', protocol: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', json: false,
      quick: {reasoning_effort: 'low'}},
    {id: 'custom', name: '其他（OpenAI 兼容接口）', protocol: 'openai', base: '', model: '', json: false},
  ];
  const IMAGE_PRESETS = [
    {id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: '', b64: false},
    {id: 'doubao', name: '豆包 Seedream（火山方舟）', base: 'https://ark.cn-beijing.volces.com/api/v3', model: '', b64: true},
    // Gemini's own API. Its default model draws real transparent stickers (the others fake a checkerboard).
    {id: 'gemini', name: 'Gemini', protocol: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-nano-banana-3', transparent: true},
    // Alibaba Cloud Model Studio's own image API: works in mainland China, same key as the text preset.
    // No model there draws real transparency, so stickers come on white and the app cuts them out.
    {id: 'qwen', name: '通义千问', protocol: 'dashscope', base: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-image-3.0-pro'},
    {id: 'custom', name: '其他（OpenAI 兼容接口）', base: '', model: '', b64: false},
  ];
  // Model Studio's image sizes, in its own width*height form: 4:3 for backgrounds, square stickers.
  const DASHSCOPE_SIZE = {bg: '1472*1104', sticker: '1024*1024'};
  // Models that accept Anthropic's server-side refusal fallback.
  const CLAUDE_FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-fable-5-2', 'claude-fable-5-1']);
  const ANTHROPIC_VERSION = '2026-10-21';

  const preset = (list, id) => list.find(p => p.id === id) || list[list.length - 1];
  const trimBase = base => String(base || '').trim().replace(/\/+$/, '');

  function endpoint(base, suffix) {
    const clean = trimBase(base);
    if (!clean) throw Error('请先在「设置」里填写服务地址。');
    return clean.endsWith(suffix) ? clean : clean + suffix;
  }

  /* quick: a small job (staging a page), so the preset may ask the model to think less. */
  function chatRequest(config, system, messages, {quick = false} = {}) {
    const p = preset(TEXT_PRESETS, config.preset);
    const model = String(config.model || '').trim();
    if (!model) throw Error('请先在「设置」里填写文字 AI 的模型名。');
    if (p.protocol === 'anthropic') {
      const body = {model, max_tokens: 16000, system, messages};
      if (quick) body.output_config = {effort: 'low'};
      const headers = {'anthropic-version': ANTHROPIC_VERSION};
      if (CLAUDE_FALLBACK.has(model)) {
        body.fallbacks = 'default';
        headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      }
      return {url: endpoint(config.base, '/v1/messages'), auth: 'x-api-key', headers, body};
    }
    const body = {...(p.body || {}), ...(quick && p.quick || {}), model, messages: [{role: 'system', content: system}, ...messages]};
    if (config.json ?? p.json) body.response_format = {type: 'json_object'};
    return {url: endpoint(config.base, '/chat/completions'), auth: 'bearer', headers: {}, body};
  }

  /* The content of a user message that shows pictures: parts are {text} or {image} (a data URL), in
     order, put in the shape the preset's protocol wants. A model that cannot see pictures answers
     with an error; callers fall back. */
  function withImages(config, parts) {
    const anthropic = preset(TEXT_PRESETS, config.preset).protocol === 'anthropic';
    return parts.map(part => {
      if (part.text != null) return {type: 'text', text: part.text};
      if (!anthropic) return {type: 'image_url', image_url: {url: part.image}};
      const [, mime, data] = /^data:([^;]+);base64,(.*)$/.exec(part.image) || [];
      return {type: 'image', source: {type: 'base64', media_type: mime, data}};
    });
  }

  function readJson(text) {
    try { return JSON.parse(text); } catch { return null; }
  }

  function errorMessage(status, json) {
    const detail = json && (json.error && (json.error.message || json.error.code) || json.message || json.msg);
    if (status === 401 || status === 403) return `Key 无效或没有权限（${status}）。${detail ? detail : ''}`;
    if (status === 402 || status === 429) return `额度不够或请求太频繁（${status}）。${detail ? detail : ''}`;
    if (status === 404) return `找不到这个地址或模型（404），请检查服务地址和模型名。${detail ? detail : ''}`;
    return `AI 服务返回错误（${status}）。${detail ? String(detail).slice(0, 200) : ''}`;
  }

  function chatText(config, status, text) {
    const json = readJson(text);
    if (status < 200 || status >= 300) throw Error(errorMessage(status, json));
    if (!json) throw Error('AI 服务返回的内容看不懂。');
    const p = preset(TEXT_PRESETS, config.preset);
    if (p.protocol === 'anthropic') {
      if (json.stop_reason === 'refusal') throw Error('模型拒绝了这次请求，换个主题再试试。');
      const out = (json.content || []).filter(block => block.type === 'text').map(block => block.text).join('');
      if (json.stop_reason === 'max_tokens') throw Error('回答太长被截断了，请减少页数再试。');
      return out;
    }
    const choice = json.choices && json.choices[0];
    if (!choice) throw Error('AI 服务没有返回内容。');
    if (choice.finish_reason === 'length') throw Error('回答太长被截断了，请减少页数再试。');
    const content = choice.message && choice.message.content;
    return Array.isArray(content) ? content.map(part => part.text || '').join('') : String(content || '');
  }

  function imageRequest(config, prompt, kind = 'sticker') {
    const p = preset(IMAGE_PRESETS, config.preset);
    const model = String(config.model || '').trim();
    if (!model) throw Error('请先在「设置」里填写图片 AI 的模型名。');
    if (p.protocol === 'gemini') {
      // An OpenAI-style address saved earlier (…/v1beta/openai) still works.
      const base = trimBase(config.base).replace(/\/openai$/, '');
      if (!base) throw Error('请先在「设置」里填写服务地址。');
      return {url: `${base}/models/${encodeURIComponent(model)}:generateContent`, auth: 'x-goog-api-key', headers: {}, body: {
        contents: [{parts: [{text: prompt}]}],
        generationConfig: {responseModalities: ['IMAGE'], imageConfig: {aspectRatio: kind === 'bg' ? '4:3' : '1:1'}},
      }};
    }
    if (p.protocol === 'dashscope') {
      return {url: endpoint(config.base, '/services/aigc/multimodal-generation/generation'), auth: 'bearer', headers: {}, body: {
        model, input: {messages: [{role: 'user', content: [{text: prompt}]}]},
        // prompt_extend off: the app's own wording (white backdrop, no shadow) must reach the model as is.
        parameters: {size: DASHSCOPE_SIZE[kind] || DASHSCOPE_SIZE.sticker, n: 1, watermark: false, prompt_extend: false},
      }};
    }
    const body = {model, prompt, n: 1, size: config.size || '1024x1024'};
    if (config.b64 ?? p.b64) body.response_format = 'b64_json';
    return {url: endpoint(config.base, '/images/generations'), auth: 'bearer', headers: {}, body};
  }

  /* A busy service answers 429. Qwen's picture service drew the first five of ten pictures asked for
     within a minute and turned the other five away, so wait and ask again, longer each time. */
  const BUSY_WAITS = [8000, 15000, 30000, 45000];
  async function whileBusy(send, {waits = BUSY_WAITS, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), onWait = () => {}} = {}) {
    for (let i = 0; ; i++) {
      const response = await send();
      if (response.status !== 429 || i >= waits.length) return response;
      onWait(waits[i]);
      await sleep(waits[i]);
    }
  }

  /* Ask for a transparent sticker only from the model known to draw one; anything else gets a white
     backdrop, which the app cuts away. */
  function transparentStickers(config) {
    const p = preset(IMAGE_PRESETS, config.preset);
    return !!p.transparent && String(config.model || '').trim() === p.model;
  }

  function imageResult(status, text) {
    const json = readJson(text);
    if (status < 200 || status >= 300) throw Error(errorMessage(status, json));
    if (json && (json.candidates || json.promptFeedback)) { // Gemini's own API.
      const candidate = (json.candidates || [])[0] || {};
      const part = ((candidate.content || {}).parts || []).map(p => p.inlineData || p.inline_data).find(d => d && d.data);
      if (part) return {b64: part.data, mime: /^image\/(png|jpeg|webp)$/.test(part.mimeType || part.mime_type) ? (part.mimeType || part.mime_type) : 'image/png'};
      const why = (json.promptFeedback && json.promptFeedback.blockReason) || candidate.finishReason;
      throw Error(why && why !== 'STOP' ? `图片服务没有画这张图（${why}），换个描述再试试。` : '图片服务没有返回图片。');
    }
    if (json && json.output && typeof json.output === 'object') { // Model Studio: a short-lived https link.
      const choice = (Array.isArray(json.output.choices) && json.output.choices[0]) || {};
      const content = choice.message && Array.isArray(choice.message.content) ? choice.message.content : [];
      const url = content.map(part => part && part.image).find(u => typeof u === 'string' && /^https:\/\//.test(u));
      if (url) return {url};
      const why = json.output.message || json.output.code || choice.finish_reason;
      throw Error(why && why !== 'stop' ? `图片服务没有画这张图（${String(why).slice(0, 120)}），换个描述再试试。` : '图片服务没有返回图片。');
    }
    const item = json && Array.isArray(json.data) && json.data[0];
    if (item && typeof item.b64_json === 'string' && item.b64_json) return {b64: item.b64_json};
    // The native side decides which hosts it will fetch from (https only, except the dev Mac in debug builds).
    if (item && typeof item.url === 'string' && /^https?:\/\//.test(item.url)) return {url: item.url};
    throw Error('图片服务没有返回图片。');
  }

  return {TEXT_PRESETS, IMAGE_PRESETS, preset, chatRequest, chatText, withImages, imageRequest, imageResult, whileBusy, transparentStickers, errorMessage, endpoint};
})();
if (typeof module !== 'undefined') module.exports = ZProviders;
