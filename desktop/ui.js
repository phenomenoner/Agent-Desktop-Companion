'use strict';
const $ = (s) => document.querySelector(s),
  call = window.adc.call;
const pet = new URLSearchParams(location.search).get('pet');
const names = { ahc: 'AHC', hermes: 'Hermes' };
const looks = {};
const demoNames = { ahc: '藍璃', hermes: '何曦' };
const labels = {
  idle: '待命',
  thinking: '等待受理',
  working: '工作中',
  waiting: '等你回覆',
  done: '已完成',
  failed: '執行失敗',
  offline: '離線',
  listening: '聆聽中',
};
const kinds = {
  user: '你',
  tool: '工具',
  pending: '等待受理',
  working: '處理中',
  approval: '需要核准',
  question: '需要回答',
  done: '完成',
  failed: '執行失敗',
  unknown: '待確認',
  resolved: '已處理',
  stopped: '已停止',
};
let model,
  agent,
  view,
  lastRender = '',
  editing = null,
  decision = null,
  recording = false,
  sending = false;
const drafts = new Map();
const show = (node, text) => {
  node.textContent = text;
};
function element(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function hint(message) {
  show($('#feedback'), message);
}
function update(m) {
  model = m;
  const a = pet || m.selected,
    v = m.states[a],
    changed = view?.binding !== v.binding;
  if (!pet && changed) {
    if (view) drafts.set(view.binding, $('#draft').value);
    $('#draft').value = drafts.get(v.binding) || '';
    lastRender = '';
    hint('');
    if (decision) {
      decision = null;
      $('#confirm').close();
    }
  }
  agent = a;
  view = v;
  document.body.className = a;
  const state = m.listening === a ? 'listening' : v.state;
  const describe = (s) => labels[s];
  const avatar = $(pet ? '#figure' : '#portrait');
  window.paintCharacter(avatar, a, state, m.speaking === a, { pack: looks[a] });
  const title = looks[a]
    ? names[a] + ' · ' + looks[a].name
    : m.mode[a] === 'demo'
      ? names[a] + ' · ' + demoNames[a]
      : names[a];
  if (pet) {
    avatar.setAttribute('aria-label', '開啟 ' + title + ' 工作面板');
    show(
      $('#tag'),
      title + ' · ' + describe(state) + (v.readOnly ? ' · 唯讀' : m.mode[a] === 'demo' ? ' · 示範' : '')
    );
    const bubble = v.issue || v.controls.at(-1)?.text || v.lines.at(-1)?.text;
    $('#bubble').hidden = !bubble || m.quiet || m.muted[a] || m.locked;
    show($('#bubble'), $('#bubble').hidden ? '' : bubble.slice(0, 55));
    return;
  }
  $('#quiet').setAttribute('aria-pressed', m.quiet);
  $('#draft').maxLength = a === 'ahc' ? 4096 : 6000;
  $('#again').disabled = !!v.checking;
  show($('#again'), v.checking ? '同步中' : '同步');
  for (const id of Object.keys(names)) {
    $('#' + id).setAttribute('aria-selected', a === id);
    $('#' + id).classList.toggle('unread', m.unread[id] && a !== id);
    $('#' + id).classList.toggle('disconnected', m.states[id].state === 'offline');
    show($('#' + id + ' small'), describe(m.states[id].state));
  }
  show($('#who'), title + '  ·  ' + v.label);
  $('#who').title = $('#who').textContent;
  show(
    $('#what'),
    (v.readOnly ? '唯讀 · ' : '') +
      (v.active > 1 ? v.active + ' 個進行中 · ' : '') +
      (v.last
        ? '上次同步 ' + new Date(v.last).toLocaleTimeString('zh-TW', { hour12: false })
        : '尚未同步')
  );
  show($('#notice'), v.issue + (v.paused ? '，請按同步重試。' : ''));
  const key = JSON.stringify([v.lines, v.controls, v.capabilities, v.issue, m.mode[a]]);
  if (lastRender !== key) {
    lastRender = key;
    const list = $('#timeline'),
      nearBottom = changed || list.scrollHeight - list.scrollTop - list.clientHeight < 75;
    list.replaceChildren();
    if (!v.lines.length) {
      const intro = element('div', '', 'empty');
      intro.append(
        element('b', m.mode[a] === 'demo' ? '試著跟 ' + names[a] + ' 打聲招呼' : '等待工作事件'),
        document.createTextNode(
          m.mode[a] === 'demo'
            ? '離線示範不會連線或執行指令。送出文字後，試試回覆提問或處理核准。'
            : '目前僅顯示已授權的工作。'
        )
      );
      list.append(intro);
    }
    for (const l of v.lines) {
      const node = element('article', '', l.kind);
      node.append(
        element(
          'small',
          l.kind === 'status' ? l.id : (kinds[l.kind] || '活動') + '  ·  ' + l.id.slice(0, 10)
        ),
        document.createTextNode(l.text || '尚無文字內容')
      );
      list.append(node);
    }
    if (nearBottom) list.scrollTop = list.scrollHeight;
    const box = $('#decisions');
    box.replaceChildren();
    for (const c of v.controls) {
      const part = element('div', c.text + '\n');
      if (c.kind === 'approval' && c.text && v.capabilities.includes('approve')) {
        for (const action of ['approve', 'deny']) {
          if (!v.capabilities.includes(action)) continue;
          const button = element(
            'button',
            action === 'approve' ? '核准一次' : '拒絕',
            action === 'approve' ? 'primary' : ''
          );
          button.onclick = () => confirmAction(action, c);
          part.append(button);
        }
      } else
        part.append(
          element(
            'small',
            c.kind === 'question' && v.capabilities.includes('clarify')
              ? '在下方輸入回答'
              : '請回原服務處理'
          )
        );
      box.append(part);
    }
  }
  const cap = v.capabilities;
  const action =
    v.controls.some((c) => c.kind === 'question') && cap.includes('clarify')
      ? 'clarify'
      : cap.includes('steer')
        ? 'steer'
        : cap.includes('continue')
          ? 'continue'
          : cap.includes('start')
            ? 'start'
            : null;
  show($('#target'), '傳給 ' + names[a] + '  /  ' + v.label + (v.id ? '  ·  ' + v.id.slice(0, 12) : ''));
  show(
    $('#send'),
    { clarify: '回答', steer: '補充', continue: '續接', start: '送出' }[action] || '等待中'
  );
  $('#send').dataset.action = action || '';
  $('#send').disabled = !action || sending || recording;
  $('#draft').placeholder = action ? '輸入訊息，Shift + Enter 換行' : '可先保留草稿';
  $('#draft').disabled = recording;
  $('#stop').hidden = !cap.includes('stop');
  show(
    $('#mic'),
    recording ? (recording.released ? '辨識中' : m.listening === a ? '放開結束' : '準備中') : '按住說話'
  );
  $('#mic').setAttribute('aria-pressed', String(!!recording && !recording.released));
  $('#speak').disabled = !!recording;
  show($('#speak'), m.speaking ? '停止朗讀' : '朗讀');
}
function confirmAction(action, c) {
  decision = { action, binding: view.binding, id: c.id, key: c.key, revision: view.revision };
  show(
    $('#ctitle'),
    { stop: '停止這項工作？', approve: '確認只核准這一次？', deny: '確認拒絕？' }[action]
  );
  show($('#cdetail'), names[agent] + ' · ' + view.label + '\n' + c.id + '\n' + (c.text || ''));
  $('#confirm').showModal();
  $('#back').focus();
}
async function send(v) {
  if (!v || sending || v.binding !== view.binding) return;
  sending = true;
  update(model);
  hint('正在確認工作狀態…');
  const ok = await call('act', v).catch(() => false);
  if (ok && v.text) {
    if (v.binding === view.binding && $('#draft').value === v.text) $('#draft').value = '';
    if (drafts.get(v.binding) === v.text) drafts.delete(v.binding);
  }
  sending = false;
  update(model);
  if (v.binding === view.binding)
    hint(ok ? '已送出，請以服務回報為準。' : '未確認送出。請同步後核對工作與權限。');
}
if (pet) {
  $('#pet').hidden = false;
  for (const id of ['#tag', '#bubble']) $(id).onclick = () => call('open');
  let down;
  $('#figure').onpointerdown = (e) => {
    if (e.button !== 0) return;
    down = [e.screenX, e.screenY, false];
    e.currentTarget.setPointerCapture(e.pointerId);
    call('begin');
  };
  $('#figure').onpointermove = (e) => {
    if (!down) return;
    const x = e.screenX - down[0],
      y = e.screenY - down[1];
    if (Math.abs(x) + Math.abs(y) > 4) down[2] = true;
    if (down[2]) call('move', { x, y });
  };
  $('#figure').onpointerup = () => {
    if (down) call(down[2] ? 'end' : 'open');
    down = null;
  };
  $('#figure').onpointercancel = () => {
    down = null;
    call('end');
  };
  $('#figure').onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') call('open');
  };
  document.oncontextmenu = (e) => {
    e.preventDefault();
    call('menu');
  };
} else {
  $('#panel').hidden = false;
  for (const a of Object.keys(names)) $('#' + a).onclick = () => call('select', a);
  $('#hide').onclick = () => call('hide');
  $('#quiet').onclick = () => call('quiet');
  $('#again').onclick = () => call('retry', agent);
  $('#stop').onclick = () => confirmAction('stop', { id: view.id });
  $('#back').onclick = () => $('#confirm').close();
  $('#yes').onclick = () => {
    const d = decision;
    decision = null;
    $('#confirm').close();
    send(d);
  };
  $('#draft').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey) {
      e.preventDefault();
      $('#send').click();
    }
  };
  $('#send').onclick = () => {
    const text = $('#draft').value,
      action = $('#send').dataset.action;
    if (!text.trim()) return $('#draft').focus();
    const q = action === 'clarify' ? view.controls.find((c) => c.kind === 'question') : null;
    send({
      text,
      action,
      revision: view.revision,
      id: q?.id || view.id,
      key: q?.key,
      binding: view.binding,
    });
  };
  const mic = $('#mic');
  async function beginVoice(input) {
    if (recording || !view || sending) return;
    const current = { input, target: view.binding, agent, released: false, cancelled: false };
    recording = current;
    update(model);
    hint('顯示「放開結束」後開始說話，放開後可編輯文字。');
    const text = await call('listen', current.agent).catch(() => '');
    recording = false;
    update(model);
    if (current.target !== view.binding || current.cancelled) return;
    if (typeof text === 'string' && text) {
      $('#draft').value = ($('#draft').value + text).slice(0, $('#draft').maxLength);
      hint('請確認辨識結果，再手動送出。');
    } else hint('未取得語音，請按住等準備完成，或使用文字。');
  }
  function endVoice(input, cancel = false) {
    if (
      !recording ||
      recording.input !== input ||
      recording.cancelled ||
      (!cancel && recording.released)
    )
      return;
    recording.released = true;
    recording.cancelled = cancel;
    update(model);
    if (cancel) hint('已取消收音。');
    call(cancel ? 'cancel' : 'release', recording.agent);
  }
  mic.style.touchAction = 'none';
  mic.onpointerdown = (e) => {
    if (e.button !== 0 || recording) return;
    mic.setPointerCapture(e.pointerId);
    beginVoice(e.pointerId);
  };
  mic.onpointerup = (e) => endVoice(e.pointerId);
  mic.onpointercancel = (e) => endVoice(e.pointerId, true);
  mic.onlostpointercapture = (e) => {
    if (!recording?.released) endVoice(e.pointerId, true);
  };
  mic.onkeydown = (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) beginVoice(e.key);
    }
  };
  mic.onkeyup = (e) => endVoice(e.key);
  const cancelVoice = () => {
    if (recording) endVoice(recording.input, true);
  };
  mic.onblur = cancelVoice;
  window.addEventListener('blur', cancelVoice);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancelVoice();
  });
  $('#speak').onclick = async () => {
    if (model.speaking) return call('cancel');
    if (!(await call('speak', agent))) hint('無可朗讀內容，或語音目前無法使用。');
  };
  const f = $('#settings'),
    field = (k) => f.elements.namedItem(k);
  function toggle() {
    $('#remote').hidden = field('mode').value === 'demo';
    $('#ahcFields').hidden = $('#opField').hidden = editing !== 'ahc';
    $('#runField').hidden = editing !== 'hermes';
    field('routeDigest').disabled = editing !== 'ahc' || $('#remote').hidden;
  }
  field('mode').onchange = toggle;
  $('#dismiss').onclick = () => $('#sheet').close();
  $('#sheet').onclose = () => {
    f.reset();
    editing = null;
  };
  $('#studio').onclick = () => call('studio');
  $('#setup').onclick = async () => {
    editing = agent;
    f.reset();
    show($('#problem'), '');
    const v = await call('config', editing);
    for (const k of Object.keys(v)) if (field(k)) field(k).value = v[k];
    show($('#bindingLabel'), editing === 'ahc' ? 'AHC 任務 ID' : 'Hermes Session ID');
    toggle();
    $('#sheet').showModal();
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const cfg = Object.fromEntries(new FormData(f));
    cfg.write = field('write').checked;
    const ok = await call('configure', { agent: editing, cfg });
    if (ok) $('#sheet').close();
    else show($('#problem'), '請檢查來源、工作身分及權杖。工作進行中或結果待確認時不可切換。');
  };
}
window.adc.appearance((a, pack) => {
  looks[a] = pack;
  if (model) update(model);
});
window.adc.view(update);
window.addEventListener('load', () => call('ready'), { once: true });
