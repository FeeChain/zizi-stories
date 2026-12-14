'use strict';
/* Puppet-theatre pictures: one background plus cut-out stickers, flattened into one image. */
const ZCompose = (() => {
  const W = 1200, H = 900;
  const X = {left: 0.24, center: 0.5, right: 0.76};

  /* Remove a solid backdrop that touches the border (AI "white background" output).
     The fill only crosses pixels that are nearly the backdrop colour AND nearly the same as the
     pixel it came from: an AI backdrop is flat, so it stops at the faint outline around a pale
     subject (cream puppy, white rabbit) instead of eating into it. Enclosed white stays.
     Works on any {data,width,height}; returns false when there is no clear backdrop. */
  function removeBackground(img) {
    const {data, width, height} = img;
    const border = [];
    for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
    for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
    if (border.some(p => data[p * 4 + 3] < 250)) return false; // Already transparent.
    const channel = c => { const v = border.map(p => data[p * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const color = [channel(0), channel(1), channel(2)];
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

  /* Pure layout so it can be tested without a canvas. */
  function layout(stickers) {
    const large = stickers.filter(s => sizeOf(s) === 'large').length;
    const baseH = large <= 1 ? 0.66 : large === 2 ? 0.58 : 0.5;
    const used = {};
    return stickers.map(s => {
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
      let h = H * spot.height, w = image.naturalWidth * (h / image.naturalHeight);
      if (w > W * spot.maxWidth) { w = W * spot.maxWidth; h = image.naturalHeight * (w / image.naturalWidth); }
      if (spot.shadow) shadow(ctx, W * spot.x, H * spot.bottom - h * 0.015, w);
      ctx.drawImage(image, W * spot.x - w / 2, H * spot.bottom - h, w, h);
    }
    return out.toDataURL('image/jpeg', 0.85);
  }

  return {W, H, removeBackground, opaqueBounds, layout, loadImage, prepareSticker, prepareBackground, page};
})();
if (typeof module !== 'undefined') module.exports = ZCompose;
