'use strict';
const $ = (id) => document.getElementById(id);
const art = window.artwork;
const poses = ['待命', '眨眼', '抬手', '揮手', '書寫', '移筆', '說話', '開口'];
const sources = Array(8).fill(null);
let frames = Array(8).fill(null),
  refs = [],
  chosen = 0,
  version = 0,
  ctx,
  loading = false;
let received = Promise.resolve(),
  generationError = null;
const msg = (text, error = false) => {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
};
async function call(action, data) {
  const r = await window.studio.call(action, data);
  if (r.error) throw Error(r.error);
  return r.value;
}
function btn(text, callback) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = () => run(callback);
  return b;
}
function el(tag, text) {
  const x = document.createElement(tag);
  x.textContent = text;
  return x;
}
function image(src, alt) {
  const img = new Image();
  img.src = src;
  img.alt = alt;
  return img;
}
function toggleBusy(value) {
  loading = value;
  for (const x of document.querySelectorAll('button,input,textarea,select')) {
    if (x.id === 'stop') continue;
    if (value) {
      x.dataset.disabled = String(x.disabled);
      x.disabled = true;
    } else {
      x.disabled = x.dataset.disabled === 'true';
      delete x.dataset.disabled;
    }
  }
}
async function run(fn) {
  if (loading) return;
  toggleBusy(true);
  try {
    await fn();
  } catch (e) {
    msg(e.message || '無法處理，請檢查檔案。', true);
  } finally {
    toggleBusy(false);
    enabled();
  }
}
function enabled() {
  const ready = !!frames[0] && !!$('name').value.trim();
  $('apply').disabled = $('save').disabled = !ready;
  $('useRef').disabled = $('compareBtn').disabled = $('draft').disabled = !refs.length;
  $('approved').disabled = !frames[0];
  $('fill').disabled = !$('approved').checked || !frames[0] || frames.every(Boolean);
  $('redo').disabled = !$('approved').checked || !frames[0] || !chosen;
  $('align').disabled = !sources[chosen];
  $('remove').disabled = !frames[chosen];
  for (const i of ['fx', 'fy', 'size']) $(i).disabled = !frames[chosen];
  $('undo').disabled = !(ctx && Object.hasOwn(ctx.selection, 'previous'));
  $('count').textContent =
    '待製作 ' +
    frames.slice(1).filter((f) => !f).length +
    ' 格。重做目標：' +
    (chosen ? poses[chosen] : '請到動作分頁選擇其他格');
}
function tab(id) {
  for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== id;
  for (const b of document.querySelectorAll('[data-tab]'))
    b.setAttribute('aria-pressed', String(b.dataset.tab === id));
  if (id === 'motion')
    $('brief').value =
      '同一角色全身透明 PNG，4 欄 × 2 排等分，等高、腳底對齊，不要文字或邊框。依序 ' +
      poses.join('、') +
      '。' +
      $('style').value +
      '。' +
      $('traits').value;
  window.scrollTo(0, 0);
}
function play(fixed = false) {
  const options = { pack: frames[0] ? { id: String(version), frames } : undefined, replay: true };
  if (fixed && frames[chosen]) options.pose = chosen;
  if (fixed && !frames[0] && frames[chosen])
    options.pack = { id: String(version), frames: frames.map((f) => f || frames[chosen]) };
  const mode = $('play').value;
  for (const id of ['actor', 'face']) {
    const node = $(id);
    if (!options.pack) {
      window.stopCharacter(node);
      node.replaceChildren();
      continue;
    }
    window.paintCharacter(node, ctx.agent, mode === 'speaking' ? 'idle' : mode, mode === 'speaking', {
      ...options,
      face: id === 'face',
    });
  }
  $('empty').hidden = !!options.pack;
  $('poseLabel').textContent = fixed ? poses[chosen] : $('play').selectedOptions[0].textContent;
}
function render(fixed = true) {
  version++;
  const f = frames[chosen];
  if (f) {
    const [x, y, n] = f.face;
    $('fx').value = x + n / 2;
    $('fy').value = y + n / 2;
    $('size').value = n;
  }
  $('editLabel').textContent = '調整取景 · ' + poses[chosen];
  $('title').textContent = $('name').value.trim() || '我的桌伴';
  $('poses').replaceChildren(
    ...frames.map((p, i) => {
      const b = btn(poses[i], () => {
        chosen = i;
        render();
      });
      b.prepend(p ? image(p.src, poses[i]) : el('span', '＋'));
      b.setAttribute('aria-pressed', String(i === chosen));
      return b;
    })
  );
  const count = frames.filter(Boolean).length;
  const unique = new Set(frames.filter(Boolean).map((f) => f.src)).size;
  $('summary').textContent =
    count +
    ' / 8 格　' +
    (!count
      ? '等待匯入圖片'
      : count === 1
        ? '原圖模式 · 人物保持靜止'
        : unique < count
          ? '有重複畫格，請檢查動作'
          : '請試播，再確認臉部與腳底對齊');
  play(fixed);
  if (!loading) enabled();
}
function renderRefs() {
  $('references').replaceChildren(
    ...refs.map((r, i) => {
      const row = el('div', '');
      row.className = 'ref';
      const select = el('select', '');
      select.setAttribute('aria-label', '參考用途');
      for (const role of ['主圖', '臉部', '側面', '服裝', '細節']) select.add(new Option(role, role));
      select.value = r.role;
      select.onchange = () => {
        if (select.value === '主圖') {
          refs[0].role = '細節';
          refs.splice(i, 1);
          refs.unshift(r);
          r.role = '主圖';
        } else if (i > 0) r.role = select.value;
        renderRefs();
      };
      row.append(
        image(r.src, r.role),
        select,
        btn('裁切', () => crop(i)),
        btn('移除', () => {
          refs.splice(i, 1);
          if (refs.length) refs[0].role = '主圖';
          renderRefs();
        })
      );
      return row;
    })
  );
  if (refs.length) $('compare').src = refs[0].src;
  else {
    $('compare').removeAttribute('src');
    $('compare').hidden = true;
    $('compareBtn').setAttribute('aria-pressed', 'false');
  }
  if (!loading) enabled();
}
function replaceFrame(i, c, settings) {
  frames[i] = art.pose(c, settings);
  sources[i] = c;
  chosen = i;
  if (!i) $('approved').checked = false;
  render();
}
function setFiles(id, handler) {
  $(id).onchange = () => {
    const files = Array.from($(id).files);
    $(id).value = '';
    if (files.length) run(() => handler(files));
  };
}
function data() {
  if (!frames[0] || !$('name').value.trim()) throw Error('請填寫名字並加入待命圖。');
  return {
    pack: { format: 'companion/1', frames, name: $('name').value.trim() },
    info: $('info').value,
    traits: $('traits').value,
  };
}
async function loadItem({ pack, info = '', traits = '' }) {
  const decoded = await Promise.all(pack.frames.map((f) => (f ? art.decode(f.src) : null)));
  refs = [];
  renderRefs();
  $('candidates').replaceChildren();
  $('token').value = '';
  $('name').value = pack.name;
  $('info').value = info;
  $('traits').value = traits;
  frames = pack.frames;
  decoded.forEach((c, i) => (sources[i] = c));
  chosen = 0;
  $('approved').checked = false;
  render();
  tab('motion');
  msg('已載入草稿，儲存並套用後才會變更桌面。');
}
function library(context) {
  ctx = context;
  $('target').textContent = ctx.label;
  $('targetBtn').textContent = '改用 ' + (ctx.agent === 'ahc' ? 'Hermes' : 'AHC');
  const list = $('entries');
  list.replaceChildren();
  if (!ctx.entries.length) list.textContent = '還沒有角色。輸入名字與設定圖即可儲存第一版。';
  for (const e of ctx.entries) {
    const row = el('div', '');
    row.className = 'entry';
    const desc = el('div', '');
    desc.append(
      el(
        'b',
        (ctx.selection.current === e.id ? (ctx.available ? '使用中 · ' : '無法載入 · ') : '') + e.name
      ),
      el('div', e.count + ' 格 · ' + new Date(e.time).toLocaleString('zh-TW'))
    );
    const actions = el('div', '');
    actions.className = 'row';
    actions.append(
      btn('載入', async () => {
        if (!frames.some(Boolean) || confirm('以這個版本替換目前草稿？'))
          await loadItem(await call('read', e.id));
      }),
      btn('套用', () => bind(e.id)),
      btn('匯出', async () => {
        if (!confirm('將「' + e.name + '」的名稱、' + e.count + ' 張圖和取景資料匯出為未加密檔案？'))
          return;
        msg((await call('export', e.id)) ? '已匯出角色包。' : '已取消匯出。');
      })
    );
    row.append(desc, actions);
    list.append(row);
  }
}
async function bind(id) {
  library(await call('bind', id));
  msg('已套用到 ' + ctx.label + '。可從角色庫復原。');
}
async function save(apply) {
  const r = await call('save', data());
  library(r);
  if (apply) await bind(r.id);
  else msg('已另存新版本，桌面維持原樣。');
}
setFiles('text', async (files) => {
  if (files.length > 5) throw Error('一次最多五份文件。');
  const list = $('candidates');
  list.replaceChildren();
  for (const f of files) {
    if (f.size > 256 * 1024) throw Error('單份身分檔最大 256 KiB。');
    for (const item of art.candidates(await f.text())) {
      const option = btn(f.name + ' · ' + item.key + ' · ' + item.value, () => {
        $(item.type).value = item.value;
        render();
        msg('已帶入欄位，可再修改。');
      });
      list.append(option);
    }
  }
  msg(
    list.children.length
      ? '選取想採用的欄位，未選內容不會保存。'
      : '找不到可直接辨識的欄位，請手動填寫。'
  );
});
setFiles('refs', async (files) => {
  if (files.length + refs.length > 4) throw Error('最多四張參考圖。');
  const next = [];
  for (const f of files) {
    const c = await art.load(f);
    next.push({ src: c.toDataURL(), role: refs.length + next.length ? '細節' : '主圖' });
  }
  refs.push(...next);
  renderRefs();
  if (!frames[0]) replaceFrame(0, await art.decode(refs[0].src));
  msg('已加入參考。若要更換立繪，請按「以主圖建立立繪」。');
});
setFiles('single', async ([file]) => {
  replaceFrame(chosen, await art.load(file));
  msg('已替換所選格。');
});
setFiles('sheet', async ([f]) => {
  const cells = art.cells(await art.load(f, true));
  const next = cells.map((c) =>
    art.pose(c, { cut: $('cut').checked, tolerance: +$('tolerance').value })
  );
  frames = next;
  cells.forEach((c, i) => (sources[i] = c));
  chosen = 0;
  $('approved').checked = false;
  render();
  msg('已匯入八格，請逐格檢查。');
});
setFiles('pack', async ([f]) => {
  if (f.size > 16 * 1024 * 1024) throw Error('角色包最大 16 MiB。');
  let input;
  try {
    input = JSON.parse(await f.text());
  } catch {
    throw Error('無法讀取角色包。');
  }
  await loadItem({ pack: await call('import', input) });
});
for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => $(b.dataset.open).click();
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => tab(b.dataset.tab);
$('useRef').onclick = () => run(async () => replaceFrame(0, await art.decode(refs[0].src)));
$('name').oninput = () => {
  $('title').textContent = $('name').value.trim() || '我的桌伴';
  enabled();
};
$('replay').onclick = $('play').onchange = () => play();
$('compareBtn').onclick = () => {
  $('compare').hidden = !$('compare').hidden;
  $('compareBtn').setAttribute('aria-pressed', String(!$('compare').hidden));
};
$('align').onclick = () =>
  run(() =>
    replaceFrame(chosen, sources[chosen], {
      cut: $('cut').checked,
      tolerance: +$('tolerance').value,
      foot: +$('foot').value,
      shift: +$('shift').value,
    })
  );
$('remove').onclick = () => {
  if (!chosen) $('approved').checked = false;
  frames[chosen] = sources[chosen] = null;
  render();
};
for (const id of ['fx', 'fy', 'size'])
  $(id).oninput = () => {
    if (!frames[chosen]) return;
    frames[chosen].face = art.face(+$('fx').value, +$('fy').value, +$('size').value);
    version++;
    play(true);
  };
$('save').onclick = () => run(() => save(false));
$('apply').onclick = () => run(() => save(true));
$('reset').onclick = () => run(() => bind(null));
$('undo').onclick = () =>
  run(async () => {
    library(await call('undo'));
    msg('已復原上次套用。');
  });
$('approved').onchange = enabled;
$('local').onclick = () => {
  $('token').value = '';
  $('endpoint').value = 'http://127.0.0.1:8080/v1/images/edits';
};
$('cloud').onclick = () => {
  $('token').value = '';
  $('endpoint').value = 'https://api.openai.com/v1/images/edits';
};
$('endpoint').oninput = () => {
  $('token').value = '';
};
window.studio.frame((i, src) => {
  received = received
    .then(async () => {
      const c = await art.decode(src);
      replaceFrame(i, c);
      msg('已收到「' + poses[i] + '」。請保留視窗，成品可儲存到角色庫。');
    })
    .catch(() => {
      generationError = true;
      window.studio.call('stop');
    });
});
async function generate(ids) {
  if (!ids.length) return;
  const draft = ids[0] === 0;
  if (!draft && !$('approved').checked) throw Error('請先確認待命圖。');
  const input = {
    ids,
    refs: draft ? refs : [{ role: '已確認的定稿', src: frames[0].src }],
    endpoint: $('endpoint').value.trim(),
    model: $('model').value.trim(),
    key: $('token').value,
    style: $('style').value,
    traits: $('traits').value,
  };
  $('stop').hidden = false;
  generationError = null;
  msg('等待確認或圖片服務回應。每張會單獨送出，已完成的畫格會保留。');
  let r;
  try {
    r = await call('generate', input);
  } finally {
    await received;
    $('stop').hidden = true;
  }
  if (generationError) throw Error('有畫格無法使用，請先核對結果。');
  msg(
    r.cancelled
      ? '已停止，收到的畫格已保留在草稿。'
      : draft
        ? '請對照參考圖，確認定稿後再生成動作。'
        : '已完成，請試播動作並儲存。'
  );
}
$('draft').onclick = () => run(() => generate([0]));
$('fill').onclick = () => run(() => generate(frames.flatMap((f, i) => (i && !f ? [i] : []))));
$('redo').onclick = () => run(() => generate([chosen]));
$('stop').onclick = () => call('stop');
run(async () => {
  library(await call('init'));
  render();
  if (ctx.entries.length) tab('shelf');
});
async function retarget(a) {
  const service = a === 'ahc' ? 'AHC' : 'Hermes';
  if (!confirm('將套用目標改為 ' + service + '？草稿會保留，原本的桌面外觀不變。')) return;
  library(await call('target', a));
  $('token').value = '';
  msg('現在的套用目標是 ' + ctx.label + '。');
  render();
}
window.studio.suggest((a) => run(() => retarget(a)));
$('targetBtn').onclick = () => run(() => retarget(ctx.agent === 'ahc' ? 'hermes' : 'ahc'));
$('monogram').onclick = () =>
  run(() => {
    if (!$('name').value.trim()) throw Error('請先填寫名字。');
    if (frames.some(Boolean) && !confirm('以名字圖示替換目前的動作草稿？')) return;
    const c = document.createElement('canvas');
    c.width = c.height = 400;
    const g = c.getContext('2d');
    g.fillStyle = '#165b55';
    g.beginPath();
    g.arc(200, 200, 196, 0, 2 * Math.PI);
    g.fill();
    g.font = 'bold 180px "Microsoft JhengHei", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff3d6';
    g.fillText(Array.from($('name').value.trim())[0], 200, 206);
    frames.fill(null);
    sources.fill(null);
    replaceFrame(0, c);
    msg('已建立名字圖示，之後可再加入全身立繪。');
  });
$('template').onclick = () =>
  run(async () => {
    if (
      (frames.some(Boolean) || $('name').value) &&
      !confirm('以示範取代目前草稿？未儲存的內容會消失。')
    )
      return;
    const cells = await window.demoPoses(ctx.agent);
    const next = cells.map((c) => art.pose(c));
    await loadItem({ pack: { name: ctx.agent === 'ahc' ? '藍璃' : '何曦', frames: next } });
    msg('這是內建示範的八個姿勢，可選格、試播或替換。');
  });
async function crop(i) {
  const img = await art.decode(refs[i].src);
  const c = $('region'),
    g = c.getContext('2d');
  c.width = img.width;
  c.height = img.height;
  const bounds = ['left', 'top', 'right', 'bottom'];
  const rect = () =>
    bounds.map((id, j) => Math.round((+$(id).value * (j % 2 ? c.height : c.width)) / 100));
  function show() {
    const [x, y, r, b] = rect();
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0);
    g.fillStyle = '#123c39a8';
    g.fillRect(0, 0, c.width, c.height);
    $('doCrop').disabled = r - x < 16 || b - y < 16;
    if ($('doCrop').disabled) return;
    g.clearRect(x, y, r - x, b - y);
    g.drawImage(img, x, y, r - x, b - y, x, y, r - x, b - y);
    g.strokeStyle = '#ed962b';
    g.lineWidth = Math.max(1, c.width / 140);
    g.setLineDash([c.width / 40, c.width / 80]);
    g.strokeRect(x, y, r - x, b - y);
  }
  bounds.forEach((id, j) => {
    $(id).value = j < 2 ? 0 : 100;
    $(id).oninput = show;
  });
  $('cancelCrop').onclick = () => $('crop').close();
  $('doCrop').onclick = () =>
    run(() => {
      const [x, y, r, b] = rect();
      const part = document.createElement('canvas');
      part.width = r - x;
      part.height = b - y;
      part.getContext('2d').drawImage(img, x, y, r - x, b - y, 0, 0, r - x, b - y);
      if (i === 0) replaceFrame(0, part);
      refs[i].src = part.toDataURL();
      renderRefs();
      $('crop').close();
      msg(i === 0 ? '已更新主圖及待命畫格。' : '已更新參考圖。');
    });
  $('crop').showModal();
  show();
}
