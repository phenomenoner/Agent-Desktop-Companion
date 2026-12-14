'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const limit = 16 * 1024 * 1024;
const png = 'data:image/png;base64,';
function check(ok, why = '角色包內容有誤，請檢查格式與圖片。') {
  if (!ok) throw Error(why);
}
function clean(s, n, required = false) {
  check(
    typeof s === 'string' &&
      s.length <= n &&
      (!required || s.trim()) &&
      !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(s)
  );
  return s.trim();
}
// Keep credentials and transient runs out of the appearance key.
function slot(agent, c) {
  check(['ahc', 'hermes'].includes(agent));
  if (c.mode === 'demo') return 'demo-' + agent;
  check(c.mode === 'remote');
  return hash(
    JSON.stringify([
      agent,
      c.origin,
      c.profile,
      c.task,
      agent === 'ahc' ? [c.generation, c.path, c.goal, c.routeDigest, c.channel] : null,
    ])
  );
}
function picture(url, codec, exact) {
  check(typeof url === 'string' && url.startsWith(png) && url.length < 5 * 1024 * 1024);
  const buffer = Buffer.from(url.slice(png.length), 'base64');
  check(
    buffer.length >= 33 &&
      buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      buffer.toString('ascii', 12, 16) === 'IHDR'
  );
  const w = buffer.readUInt32BE(16),
    h = buffer.readUInt32BE(20);
  check(
    w > 0 && h > 0 && w <= 1536 && h <= 1536 && (!exact || (w === 512 && h === 896)),
    '圖片尺寸不符合規格。'
  );
  const decoded = codec.createFromBuffer(buffer);
  check(!decoded.isEmpty() && decoded.getSize().width === w && decoded.getSize().height === h);
  const pixels = decoded.toBitmap();
  let area = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 32) area++;
  check(area > 64, '圖片沒有可見的主體。');
  return png + decoded.toPNG().toString('base64');
}
function normalize(value, codec, verify = false) {
  check(
    value?.format === 'companion/1' &&
      Array.isArray(value.frames) &&
      value.frames.length === 8 &&
      value.frames[0] &&
      JSON.stringify(value).length <= limit
  );
  const name = clean(value.name, 40, true);
  check(!/[\n\r]/.test(name));
  const frames = value.frames.map((f) => {
    if (f === null) return null;
    check(Array.isArray(f.face) && f.face.length === 3 && f.face.every(Number.isInteger));
    const [x, y, n] = f.face;
    check(n >= 32 && x >= 0 && y >= 0 && x + n <= 512 && y + n <= 896, '臉部取景超出範圍。');
    check(typeof f.src === 'string' && (!verify || hash(f.src) === f.sha256), '圖像校驗失敗。');
    const src = picture(f.src, codec, true);
    return { src, face: [x, y, n], sha256: hash(src) };
  });
  const pack = { format: 'companion/1', name, frames };
  check(JSON.stringify(pack).length <= limit, '角色包超過 16 MiB。');
  return pack;
}
function library(folder, crypto, codec) {
  const dir = path.join(folder, 'companions');
  fs.mkdirSync(dir, { recursive: true });
  const index = path.join(dir, 'library.dat');
  const packFile = (id) => {
    check(/^[a-f0-9-]{36}$/.test(id));
    return path.join(dir, id + '.dat');
  };
  const load = (file) => JSON.parse(crypto.decryptString(fs.readFileSync(file)));
  function store(file, data) {
    check(crypto.isEncryptionAvailable(), '系統加密不可用，已保留原有設定。');
    const tmp = file + '.' + randomUUID();
    fs.writeFileSync(tmp, crypto.encryptString(JSON.stringify(data)), { flag: 'wx', flush: true });
    fs.renameSync(tmp, file);
  }
  let db = fs.existsSync(index) ? load(index) : { entries: [], bindings: {} };
  function commit(next) {
    store(index, next);
    db = next;
  }
  function get(id) {
    check(
      db.entries.some((e) => e.id === id),
      '找不到這個角色版本。'
    );
    const item = load(packFile(id));
    return { ...item, pack: normalize(item.pack, codec, true) };
  }
  function active(key) {
    const id = db.bindings[key]?.current;
    if (!id) return null;
    return { id, ...get(id).pack };
  }
  function bind(key, id) {
    const old = db.bindings[key]?.current || null;
    const next = id ? { id, ...get(id).pack } : null;
    if (old !== id)
      commit({ ...db, bindings: { ...db.bindings, [key]: { current: id, previous: old } } });
    return next;
  }
  return {
    get,
    active,
    bind,
    list(key) {
      return { entries: db.entries, selection: db.bindings[key] || {} };
    },
    undo(key) {
      check(db.bindings[key] && 'previous' in db.bindings[key]);
      return bind(key, db.bindings[key].previous);
    },
    save(data) {
      const pack = normalize(data.pack, codec);
      const id = randomUUID(),
        info = clean(data.info || '', 600),
        traits = clean(data.traits || '', 500);
      const entry = { id, name: pack.name, time: Date.now(), count: pack.frames.filter(Boolean).length };
      store(packFile(id), { pack, info, traits });
      commit({ ...db, entries: [entry, ...db.entries] });
      return id;
    },
    import(data) {
      return normalize(data, codec, true);
    },
  };
}
module.exports = { library, slot, clean, check, picture, normalize, limit };
