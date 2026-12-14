'use strict';
const { check, clean, picture } = require('./library.cjs');
const poses = [
  'relaxed idle pose, eyes open',
  'same idle pose with eyes closed for a blink',
  'raise a hand halfway to greet',
  'wave hello with an open palm',
  'look down and write in a notebook',
  'move the pen across the same notebook',
  'speak with lips slightly parted',
  'speak with mouth open wider',
];
function plan(data, codec) {
  check(
    typeof data.endpoint === 'string' && URL.canParse(data.endpoint),
    '請先填寫圖片服務的完整網址。'
  );
  const u = new URL(data.endpoint);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  check(
    (u.protocol === 'https:' || (local && u.protocol === 'http:')) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname.endsWith('/images/edits'),
    '請提供完整 HTTPS 圖片編輯端點。本機可用 HTTP。'
  );
  const model = clean(data.model, 100, true),
    key = clean(data.key, 500);
  check(/^[a-zA-Z0-9_.:/-]+$/.test(model) && !/[\r\n]/.test(key));
  const ids = data.ids;
  check(
    Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= 7 &&
      new Set(ids).size === ids.length &&
      ids.every((i) => Number.isInteger(i) && i >= 0 && i < 8) &&
      (ids[0] !== 0 || ids.length === 1) &&
      (!ids.includes(0) || ids.length === 1)
  );
  check(
    Array.isArray(data.refs) &&
      data.refs.length > 0 &&
      data.refs.length < 5 &&
      (ids[0] === 0 || data.refs.length === 1)
  );
  const refs = data.refs.map((r) => ({
    role: clean(r.role, 24, true),
    src: picture(r.src, codec, false),
  }));
  const style = clean(data.style, 100),
    features = clean(data.traits, 500);
  const brief =
    'Draw one full body illustration of the same character, head to feet with clear margins and transparent background. Keep the face, anatomy, outfit, camera, scale and planted feet consistent. No text, panels, other figures or props unless requested. Reference order: ' +
    refs.map((r) => r.role).join(', ') +
    '. Style: ' +
    style +
    '. Preserve: ' +
    features +
    '. ';
  return { endpoint: u.href, model, key, refs, ids, brief };
}
async function generate(job, { confirm, send = fetch, codec, signal, receive }) {
  const { endpoint, model, key, refs, ids, brief } = job;
  const detail = [
    endpoint,
    model,
    refs.length +
      ' 張參考圖 × ' +
      ids.length +
      ' 次請求。' +
      (key ? '會附上本次輸入的 API 金鑰。' : '未提供金鑰。'),
    '服務可能按次計費，請先核對費率。取消不會撤回已送出的請求。',
    brief,
    ...ids.map((i) => poses[i]),
  ].join('\n');
  if (!(await confirm(detail)) || signal.aborted) return { cancelled: true };
  let completed = 0;
  for (const i of ids) {
    if (signal.aborted) return { cancelled: true, completed };
    const body = new FormData();
    for (const r of refs)
      body.append(
        refs.length > 1 ? 'image[]' : 'image',
        new Blob([Buffer.from(r.src.split(',')[1], 'base64')], { type: 'image/png' }),
        'reference.png'
      );
    for (const [k, v] of Object.entries({
      model,
      prompt: brief + poses[i],
      size: '1024x1536',
      output_format: 'png',
      background: 'transparent',
      n: '1',
    }))
      body.append(k, v);
    const response = await send(endpoint, {
      method: 'POST',
      body,
      redirect: 'error',
      credentials: 'omit',
      headers: key ? { Authorization: 'Bearer ' + key } : {},
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    });
    if (!response.ok) throw Error('圖片服務回覆 HTTP ' + response.status);
    let total = 0;
    const chunks = [];
    for await (const piece of response.body) {
      total += piece.length;
      check(total <= 20 * 1024 * 1024);
      chunks.push(piece);
    }
    const encoded = JSON.parse(Buffer.concat(chunks).toString('utf8')).data?.[0]?.b64_json;
    check(typeof encoded === 'string');
    const bytes = Buffer.from(encoded, 'base64');
    check(
      bytes.length > 32 &&
        bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
        bytes.readUInt32BE(16) <= 2048 &&
        bytes.readUInt32BE(20) <= 2048
    );
    const img = codec.createFromBuffer(bytes);
    check(!img.isEmpty());
    if (signal.aborted) return { cancelled: true, completed };
    receive(i, img.toDataURL());
    completed++;
  }
  return { completed };
}
module.exports = { plan, generate };
