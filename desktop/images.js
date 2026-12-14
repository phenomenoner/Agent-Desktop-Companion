'use strict';
window.artwork = (() => {
  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  function candidates(text) {
    const out = [];
    function add(k, v) {
      const key = k.toLowerCase();
      const type = /^(?:名稱|名字|姓名|暱稱|角色名|顯示名稱|name|display[_ -]?name|nickname)$/.test(key)
        ? 'name'
        : /^(?:appearance|visual|traits|外觀|特徵|形象)$/.test(key)
          ? 'traits'
          : /^(?:alias|aliases|bio|description|personality|別名|簡介|個性)$/.test(key)
            ? 'info'
            : null;
      if (!type) return;
      if (Array.isArray(v)) v = v.filter((e) => typeof e === 'string').join('、');
      if (typeof v !== 'string') return;
      v = v.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
      if (v && v.length <= { name: 40, info: 600, traits: 500 }[type])
        out.push({ type, key: k, value: v });
    }
    try {
      const o = JSON.parse(text);
      for (const value of [
        o,
        o?.identity,
        o?.profile,
        ...(Array.isArray(o?.agents) ? o.agents.slice(0, 16) : []),
      ]) {
        if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) add(k, v);
      }
    } catch {
      for (const line of text.split(/\r?\n/)) {
        const match = line
          .replace(/[*_`#]/g, '')
          .trim()
          .replace(/^[-+]\s*/, '')
          .match(/^([^:：=]{1,24})\s*[:：=]\s*(.+)$/);
        if (match) add(match[1].trim(), match[2]);
      }
    }
    return out.slice(0, 24);
  }
  // Inspect dimensions before decoding untrusted PNG and JPEG files.
  function dimensions(b) {
    const v = new DataView(b);
    if (b.byteLength < 32) throw Error('圖檔不完整。');
    if (v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(12) === 0x49484452)
      return [v.getUint32(16), v.getUint32(20), 'image/png'];
    if (v.getUint16(0) === 0xffd8) {
      let i = 2;
      while (i + 9 < b.byteLength && v.getUint8(i) === 255) {
        if (v.getUint8(i + 1) === 255) {
          i++;
          continue;
        }
        const k = v.getUint8(i + 1);
        if ([192, 193, 194].includes(k)) return [v.getUint16(i + 7), v.getUint16(i + 5), 'image/jpeg'];
        const length = v.getUint16(i + 2);
        if (length < 2 || k === 218) break;
        i += length + 2;
      }
    }
    throw Error('請使用 PNG 或 JPEG。');
  }
  async function load(file, sheet = false) {
    if (!file || file.size > 16 * 1024 * 1024) throw Error('每張圖最大 16 MiB。');
    const raw = await file.arrayBuffer();
    const [w, h, type] = dimensions(raw);
    if (!w || !h || w * h > 20000000 || Math.max(w, h) > 8192) throw Error('圖片過大或無法辨識。');
    const bitmap = await createImageBitmap(new Blob([raw], { type }));
    try {
      const scale = Math.min(1, (sheet ? 4096 : 1280) / Math.max(bitmap.width, bitmap.height));
      const c = canvas(
        Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale))
      );
      c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
      return c;
    } finally {
      bitmap.close();
    }
  }
  async function decode(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = canvas(img.naturalWidth, img.naturalHeight);
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  }
  function cells(c) {
    const w = Math.floor(c.width / 4),
      h = Math.floor(c.height / 2);
    if (w < 48 || h < 48) throw Error('圖集請使用四欄兩排。');
    return Array.from({ length: 8 }, (_, i) => {
      const part = canvas(w, h);
      part.getContext('2d').drawImage(c, (i % 4) * w, Math.floor(i / 4) * h, w, h, 0, 0, w, h);
      return part;
    });
  }
  function erase(d, w, h, t) {
    // Flood only edge-connected regions. Preserve enclosed clothing of the same color.
    const q = new Int32Array(w * h);
    for (const start of [0, w - 1, w * (h - 1), w * h - 1]) {
      const rgb = d.slice(start * 4, start * 4 + 4);
      if (rgb[3] < 32) continue;
      let tail = 0;
      function visit(i) {
        const j = i * 4;
        if (
          !d[j + 3] ||
          Math.max(Math.abs(d[j] - rgb[0]), Math.abs(d[j + 1] - rgb[1]), Math.abs(d[j + 2] - rgb[2])) > t
        )
          return;
        d[j + 3] = 0;
        q[tail++] = i;
      }
      visit(start);
      for (let k = 0; k < tail; k++) {
        const p = q[k];
        if (p % w) visit(p - 1);
        if (p % w < w - 1) visit(p + 1);
        if (p >= w) visit(p - w);
        if (p < w * (h - 1)) visit(p + w);
      }
    }
  }
  function face(x, y, n) {
    n = Math.round(Math.min(512, Math.max(n, 32)));
    return [
      Math.max(0, Math.min(512 - n, Math.round(x - n / 2))),
      Math.max(0, Math.min(896 - n, Math.round(y - n / 2))),
      n,
    ];
  }
  function pose(source, { cut = false, tolerance = 28, foot = 872, shift = 0 } = {}) {
    const { width: w, height: h } = source;
    const pixels = source.getContext('2d').getImageData(0, 0, w, h);
    const d = pixels.data;
    if (cut) erase(d, w, h, tolerance);
    let left = w,
      right = -1,
      top = h,
      bottom = -1,
      area = 0;
    for (let i = 0; i < w * h; i++) {
      if (d[4 * i + 3] < 32) continue;
      const x = i % w,
        y = Math.floor(i / w);
      left = Math.min(x, left);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      area++;
    }
    if (area < 65) throw Error('主體太小或已被去背移除，請調低容差。');
    const sw = right - left + 1,
      sh = bottom - top + 1;
    const scale = Math.min(488 / sw, (foot - 16) / sh);
    const dw = Math.round(sw * scale),
      dh = Math.round(sh * scale);
    let sum = 0,
      n = 0;
    for (let y = bottom - Math.floor(sh * 0.05); y <= bottom; y++)
      for (let x = left; x <= right; x++)
        if (d[(y * w + x) * 4 + 3] > 80) {
          sum += x - left;
          n++;
        }
    const anchor = n ? sum / n : sw / 2;
    const dx = Math.max(0, Math.min(512 - dw, Math.round(256 - anchor * scale + shift)));
    const c = canvas(w, h);
    c.getContext('2d').putImageData(pixels, 0, 0);
    const out = canvas(512, 896),
      ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, left, top, sw, sh, dx, foot - dh, dw, dh);
    const size = sw / sh > 0.7 ? dw * 0.82 : dh * 0.23;
    const f = face(dx + dw / 2, foot - dh + size * 0.5, size);
    return { src: out.toDataURL(), face: f };
  }
  return { load, decode, pose, face, candidates, cells };
})();
