'use strict';
/* Puppet-theatre pictures: one background plus cut-out stickers, flattened into one image. */
const ZCompose = (() => {
  const W = 1200, H = 900;
  const X = {left: 0.24, center: 0.5, right: 0.76};

  /* Remove the backdrop of a sticker. Works on any {data,width,height}; returns false when there is no
     clear backdrop, and leaves an already transparent picture alone.
     A coloured screen (green, blue or magenta, as the sticker prompt asks for) is cut by its hue: see
     removeScreen. A white or other pale backdrop (an imported picture) is cut by a fill from the
     border that only crosses pixels nearly the backdrop colour AND nearly the same as the pixel it
     came from: an AI backdrop is flat, so it stops at the faint outline around a pale subject (cream
     puppy, white rabbit) instead of eating into it. Enclosed white stays. */
  function removeBackground(img) {
    const {data, width, height} = img;
    const border = [];
    for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
    for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
    if (border.some(p => data[p * 4 + 3] < 250)) return false; // Already transparent.
    const channel = c => { const v = border.map(p => data[p * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const color = [channel(0), channel(1), channel(2)];
    if (Math.max(...color) - Math.min(...color) >= SCREEN_CHROMA) return removeScreen(img, color, border);
    const off = i => Math.max(Math.abs(data[i] - color[0]), Math.abs(data[i + 1] - color[1]), Math.abs(data[i + 2] - color[2]));
    const near = border.map(p => off(p * 4)).filter(d => d <= 30).sort((a, b) => a - b);
    if (near.length < border.length * 0.6) return false;
    const tolerance = Math.max(8, Math.min(24, near[Math.floor(near.length * 0.9)] + 6)); // The backdrop's own noise.
    const STEP = 6;
    const step = (a, b) => Math.max(Math.abs(data[a] - data[b]), Math.abs(data[a + 1] - data[b + 1]), Math.abs(data[a + 2] - data[b + 2]));
    const seen = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let head = 0, tail = 0;
    for (const p of border) if (!seen[p] && off(p * 4) <= tolerance) { seen[p] = 1; queue[tail++] = p; }
    const around = p => {
      const x = p % width, y = (p - x) / width;
      return [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1];
    };
    while (head < tail) {
      const p = queue[head++];
      data[p * 4 + 3] = 0;
      for (const n of around(p)) if (n >= 0 && !seen[n] && off(n * 4) <= tolerance && step(n * 4, p * 4) <= STEP) { seen[n] = 1; queue[tail++] = n; }
    }
    // Soften the outline, two pixels deep: each fades with its likeness to the backdrop.
    let ring = [];
    for (let p = 0; p < width * height; p++) if (!seen[p] && around(p).some(n => n >= 0 && seen[n] === 1)) ring.push(p);
    for (let depth = 0; depth < 2; depth++) {
      const next = [];
      for (const p of ring) seen[p] = 2;
      for (const p of ring) {
        const d = off(p * 4), alpha = d <= tolerance / 2 ? 0 : Math.round(255 * Math.min(1, (d - tolerance / 2) / (tolerance * 2.5)));
        data[p * 4 + 3] = Math.min(data[p * 4 + 3], alpha);
        for (const n of around(p)) if (n >= 0 && !seen[n]) { seen[n] = 2; next.push(n); }
      }
      ring = next;
    }
    return true;
  }

  /* A coloured screen, as film uses. How much a pixel leans to the screen is judged by hue alone: how
     far the screen's own channels stand out from the others, against the pixel's brightness. So the
     soft shadow the model draws on the screen goes, as do darker corners, while white, black and every
     colour unlike the screen stays.
     A pixel on the outline is a mix of the subject and the screen. It takes the colour of the nearest
     pixel that is surely subject, and is as opaque as it is made of that colour rather than the
     screen: so the edge of orange fur stays orange instead of khaki, and black fur keeps its edge.
     Screen light thrown on the subject is taken out (on green, white fur would turn mint). Screen
     enclosed by the subject goes too (the opening of a gate, screen seen between locks of hair); an
     enclosed spot that only leans to the screen's hue and shows no screen (a green eye) stays. */
  const SCREEN_CHROMA = 90;
  const SUBJECT = 0.15, SCREEN = 0.7;  // Lean to the screen's hue: up to SUBJECT surely subject, from SCREEN on surely screen.
  function removeScreen(img, color, border) {
    const {data, width, height} = img, n = width * height;
    const mid = (Math.max(...color) + Math.min(...color)) / 2;
    const hi = [0, 1, 2].filter(c => color[c] > mid), lo = [0, 1, 2].filter(c => color[c] <= mid);
    const lead = (d, i) => {
      let top = 255, rest = 0;
      for (const c of hi) if (d[i + c] < top) top = d[i + c];
      for (const c of lo) if (d[i + c] > rest) rest = d[i + c];
      return top - rest;
    };
    const share = (d, i) => { const l = lead(d, i); return l < 16 ? 0 : l / Math.max(d[i], d[i + 1], d[i + 2]); };
    const full = share(color, 0);
    const tint = new Float32Array(n);
    for (let p = 0; p < n; p++) tint[p] = share(data, p * 4) / full;
    if (border.filter(p => tint[p] >= SCREEN).length < border.length * 0.6) return false;
    const around = p => {
      const x = p % width, y = (p - x) / width;
      return [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1];
    };
    const queue = new Int32Array(n);
    // Connected groups of the pixels that pass test: each pixel's group, each group's size, and
    // whether the group touches the border.
    const groups = test => {
      const group = new Int32Array(n).fill(-1), sizes = [], edges = [];
      for (let s = 0; s < n; s++) {
        if (group[s] >= 0 || !test(s)) continue;
        const id = sizes.length;
        let head = 0, tail = 0, edge = false;
        group[s] = id; queue[tail++] = s;
        while (head < tail) {
          const p = queue[head++], x = p % width, y = (p - x) / width;
          if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
          for (const q of around(p)) if (q >= 0 && group[q] < 0 && test(q)) { group[q] = id; queue[tail++] = q; }
        }
        sizes.push(tail); edges.push(edge);
      }
      return {group, sizes, edges};
    };
    // 2: an enclosed spot that leans to the screen's hue but has no screen in it (an eye); 1: leans to
    // the screen no more than grey does, so surely subject. A spot that shows the screen anywhere is
    // screen seen between locks of hair or past an arm, and is cut like any other.
    const sure = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (tint[p] <= SUBJECT) sure[p] = 1;
    const unsure = groups(p => !sure[p]), pure = new Int32Array(unsure.sizes.length);
    for (let p = 0; p < n; p++) if (tint[p] >= SCREEN) pure[unsure.group[p]]++;
    for (let p = 0; p < n; p++) {
      const g = unsure.group[p];
      if (g >= 0 && !unsure.edges[g] && !pure[g]) sure[p] = 2;
    }
    for (let p = 0; p < n; p++) if (sure[p] === 1 && lead(data, p * 4) > 6) sure[p] = 0;
    // How far each pixel is from the screen, up to 10: only there can a pixel be part screen.
    const near = new Uint8Array(n).fill(255);
    let head = 0, tail = 0;
    for (let p = 0; p < n; p++) if (tint[p] >= SCREEN) { near[p] = 0; queue[tail++] = p; }
    while (head < tail) {
      const p = queue[head++];
      if (near[p] < 10) for (const q of around(p)) if (q >= 0 && near[q] === 255) { near[q] = near[p] + 1; queue[tail++] = q; }
    }
    // Sure pixels right at the outline still carry some screen, so colours are taken from 3 pixels in.
    const depth = new Uint8Array(n);
    head = tail = 0;
    for (let p = 0; p < n; p++) if (sure[p] && around(p).some(q => q >= 0 && !sure[q])) { depth[p] = 1; queue[tail++] = p; }
    while (head < tail) {
      const p = queue[head++];
      if (depth[p] < 3) for (const q of around(p)) if (q >= 0 && sure[q] && !depth[q]) { depth[q] = depth[p] + 1; queue[tail++] = q; }
    }
    const deep = p => sure[p] === 1 && (!depth[p] || depth[p] >= 3);  // A kept spot leans to the screen: no colour source.
    const despill = i => { const spill = lead(data, i); if (spill > 0) for (const c of hi) data[i + c] -= spill; };
    // The nearest deep pixel of every other pixel, and how far it is.
    const from = new Int32Array(n).fill(-1), far = new Uint16Array(n);
    head = tail = 0;
    for (let p = 0; p < n; p++) if (deep(p)) { from[p] = p; queue[tail++] = p; }
    while (head < tail) {
      const p = queue[head++];
      for (const q of around(p)) if (q >= 0 && from[q] < 0) { from[q] = from[p]; far[q] = far[p] + 1; queue[tail++] = q; }
    }
    const alpha = new Uint8Array(n);
    // Part subject, part screen: as opaque as it is made of the subject's colour, and that colour.
    const unmix = (i, f) => {
      let dot = 0, len = 0;
      for (let c = 0; c < 3; c++) { const d = data[f + c] - color[c]; dot += (data[i + c] - color[c]) * d; len += d * d; }
      return len ? Math.round(255 * Math.min(1, Math.max(0, dot / len))) : 0;
    };
    for (let p = 0; p < n; p++) {
      const i = p * 4, f = from[p] * 4;
      if (sure[p] === 2) alpha[p] = 255;
      else if (tint[p] >= SCREEN) {
        // Screen hue, but right against the subject: black fur or dark hair half over the screen looks
        // like the screen in shadow. Against a light subject this comes out see-through, so shadows go.
        alpha[p] = from[p] >= 0 && far[p] <= 4 ? unmix(i, f) : 0;  // Sources sit 3 pixels in: this is 2 pixels out.
        if (alpha[p] < 50) alpha[p] = 0;
        else { data[i] = data[f]; data[i + 1] = data[f + 1]; data[i + 2] = data[f + 2]; }
      } else if (near[p] <= 10 && from[p] >= 0 && far[p] <= 8 && lead(data, i) > lead(data, f) + 6) {
        alpha[p] = unmix(i, f);
        if (alpha[p]) { data[i] = data[f]; data[i + 1] = data[f + 1]; data[i + 2] = data[f + 2]; }
      } else {
        // The subject itself (screen light on it goes), or a strand far from any solid part (a
        // whisker), unmixed by its lean to the screen.
        const a = Math.min(1, (SCREEN - tint[p]) / (SCREEN - SUBJECT));
        alpha[p] = Math.round(255 * a);
        if (a >= 0.15) for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - (1 - a) * color[c]) / a;
        despill(i);
      }
    }
    // Lone specks left in the screen go: they would stretch the sticker's box.
    const speck = Math.max(20, n * 0.0002), seen = groups(p => alpha[p] > 8);
    for (let p = 0; p < n; p++) { const g = seen.group[p]; data[p * 4 + 3] = g >= 0 && seen.sizes[g] < speck ? 0 : alpha[p]; }
    return true;
  }

  function opaqueBounds({data, width, height}) {
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    return maxX < 0 ? null : {x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1};
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(Error('图片打不开，可能不是有效的图片文件。'));
      image.src = src;
    });
  }

  function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    return c;
  }

  async function prepareSticker(src) {
    const image = await loadImage(src);
    const scale = Math.min(1, 700 / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.max(1, Math.round(image.naturalWidth * scale)), h = Math.max(1, Math.round(image.naturalHeight * scale));
    const work = canvas(w, h), ctx = work.getContext('2d', {willReadFrequently: true});
    ctx.drawImage(image, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h);
    removeBackground(pixels);
    ctx.putImageData(pixels, 0, 0);
    const box = opaqueBounds(pixels);
    if (!box) throw Error('这张图抠完背景后什么也没剩下，换一张试试。');
    const pad = 6, out = canvas(box.w + pad * 2, box.h + pad * 2);
    out.getContext('2d').drawImage(work, box.x, box.y, box.w, box.h, pad, pad, box.w, box.h);
    return out.toDataURL('image/png');
  }

  async function prepareBackground(src) {
    const image = await loadImage(src);
    const out = canvas(W, H), ctx = out.getContext('2d');
    const scale = Math.max(W / image.naturalWidth, H / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h);
    return out.toDataURL('image/jpeg', 0.86);
  }

  /* Real-world size, so a bird is small next to a child: large (people, big animals), medium (cats,
     dogs, teddy bears), small (birds, balls, cups). Anything else, including the old 'normal', is large. */
  const sizeOf = s => s.size === 'medium' || s.size === 'small' ? s.size : 'large';
  const HEIGHT = {medium: 0.36, small: 0.2}, WIDTH = {large: 0.42, medium: 0.36, small: 0.24};
  const FEET = {large: 0.97, medium: 0.955, small: 0.94};
  const DEPTH = {large: 1, medium: 2, small: 3};

  /* Pure layout so it can be tested without a canvas. A sticker with a spot was staged by the text
     model looking at the background (ZPrompt.stage): it stands where the model said, as tall as it
     said, and farther things go behind nearer ones. If the parent changed the sticker's size in 素材
     after that, its height follows by the same ratio as the fixed sizes below. Stickers without a
     spot (no background, no text model that sees pictures) take the fixed slots left, centre, right. */
  const SCALE = {large: 0.66, medium: 0.36, small: 0.2};
  function layout(stickers) {
    const large = stickers.filter(s => !s.spot && sizeOf(s) === 'large').length;
    const baseH = large <= 1 ? 0.66 : large === 2 ? 0.58 : 0.5;
    const used = {};
    return stickers.map(s => {
      if (s.spot) {
        const {x, bottom, height, air} = s.spot;
        const resized = s.spot.size && s.size && s.spot.size !== sizeOf(s) ? SCALE[sizeOf(s)] / SCALE[sizeOf({size: s.spot.size})] : 1;
        return {x, bottom, height: Math.min(0.95, height * resized), maxWidth: 0.9, depth: bottom, front: false, shadow: !air};
      }
      const slot = X[s.at] ? s.at : 'center';
      const repeat = used[slot] = (used[slot] || 0) + 1;
      const shift = repeat === 1 ? 0 : (repeat % 2 ? -1 : 1) * 0.13 * Math.ceil((repeat - 1) / 2);
      const size = sizeOf(s), high = Boolean(s.high);
      return {
        x: Math.min(0.92, Math.max(0.08, X[slot] + shift)),
        // Up a tree or in the sky: the feet sit a little below the middle of the picture.
        bottom: high ? 0.46 : FEET[size],
        height: size === 'large' ? baseH : HEIGHT[size],
        maxWidth: stickers.length === 1 ? Math.max(WIDTH[size], 0.7 * (size === 'large' ? 1 : HEIGHT[size] / 0.66)) : WIDTH[size],
        // Things up high go behind; on the ground, smaller things stand in front of bigger ones.
        depth: high ? 0 : DEPTH[size],
        front: !high && size === 'small',
        shadow: !high,
      };
    });
  }

  /* A sticker's box in pixels: as tall as its spot says unless that makes it wider than allowed,
     and moved, never cut, at the sides and top. Its foot may go below the picture, when the background
     shows no ground (sky, treetops, the view from a window), but at least half of it stays in view. */
  function fit(spot, ratio) {
    let h = H * spot.height, w = h * ratio;
    if (w > W * spot.maxWidth) { w = W * spot.maxWidth; h = w / ratio; }
    if (h > H) { h = H; w = h * ratio; }
    const x = Math.min(W - w / 2, Math.max(w / 2, W * spot.x));
    const bottom = Math.min(H + h / 2, Math.max(h, H * spot.bottom));
    return {x, bottom, w, h};
  }

  /* A small JPEG of a picture for a model to look at, and the picture's width over its height.
     Transparent parts go light grey, so a sticker's outline shows. */
  async function thumbnail(src, max = 768) {
    const image = await loadImage(src);
    const ratio = image.naturalWidth / image.naturalHeight;
    const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
    const out = canvas(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(image, 0, 0, out.width, out.height);
    return {url: out.toDataURL('image/jpeg', 0.8), ratio};
  }

  /* A soft oval under the feet, so a cut-out stands on the ground instead of floating on it. */
  function shadow(ctx, x, y, width) {
    const rx = width * 0.36, ry = Math.max(5, width * 0.07);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    fade.addColorStop(0, 'rgba(40, 30, 20, 0.3)');
    fade.addColorStop(1, 'rgba(40, 30, 20, 0)');
    ctx.fillStyle = fade;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /** bg: data URL or null; stickers: [{image, at, size, high}] with image a data URL. */
  async function page(bg, stickers) {
    const out = canvas(W, H), ctx = out.getContext('2d');
    if (bg) {
      ctx.drawImage(await loadImage(bg), 0, 0, W, H);
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#e6f0f4'); sky.addColorStop(0.7, '#f7f1e3'); sky.addColorStop(1, '#e7dcc4');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    }
    const placed = layout(stickers);
    const order = stickers.map((s, i) => i).sort((a, b) => placed[a].depth - placed[b].depth);
    for (const i of order) {
      if (!stickers[i].image) continue;
      const image = await loadImage(stickers[i].image), spot = placed[i];
      const box = fit(spot, image.naturalWidth / image.naturalHeight);
      if (spot.shadow) shadow(ctx, box.x, box.bottom - box.h * 0.015, box.w);
      ctx.drawImage(image, box.x - box.w / 2, box.bottom - box.h, box.w, box.h);
    }
    return out.toDataURL('image/jpeg', 0.85);
  }

  return {W, H, removeBackground, opaqueBounds, layout, fit, thumbnail, loadImage, prepareSticker, prepareBackground, page};
})();
if (typeof module !== 'undefined') module.exports = ZCompose;
