/* Display complete painted poses without bone transforms. Both windows derive
 * their views from the same frame. Centers are measured at the planted feet. */
(() => {
  'use strict';
  const base = new URL('.', document.currentScript.src);
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const characters = {
    ahc: {
      sheets: ['lyria.png', 'lyria-work.png'],
      feet: [204, 560, 917, 1276, 205, 565, 916, 1278],
      face: [195, 550, 905, 1265, 195, 550, 902, 1267],
      top: 8,
      side: 210,
      delay: 4450,
    },
    hermes: {
      sheets: ['lady-h.png', 'lady-h-work.png'],
      feet: [202, 548, 895, 1242, 202, 549, 896, 1242],
      face: [202, 547, 892, 1237, 203, 548, 893, 1238],
      top: 0,
      side: 210,
      delay: 5310,
    },
  };
  // Number pairs are frame index and exposure in ms. A zero exposure holds.
  window.demoPoses = async (agent) => {
    const config = characters[agent];
    const sheets = await Promise.all(
      config.sheets.map(async (file) => {
        const img = new Image();
        img.src = new URL(file, base).href;
        await img.decode();
        return img;
      })
    );
    return config.feet.map((x, i) => {
      const c = document.createElement('canvas');
      c.width = 316;
      c.height = 1086;
      c.getContext('2d').drawImage(sheets[Math.floor(i / 4)], x - 158, 0, 316, 1086, 0, 0, 316, 1086);
      return c;
    });
  };
  const clips = {
    idle: [[0, 0]],
    offline: [[0, 0]],
    failed: [[0, 0]],
    thinking: [
      [2, 1900],
      [0, 1300],
    ],
    waiting: [[2, 0]],
    working: [
      [4, 680],
      [5, 480],
      [4, 520],
      [5, 1180],
    ],
    listening: [
      [2, 1650],
      [0, 970],
      [1, 150],
      [0, 1640],
    ],
    speaking: [
      [6, 155],
      [7, 130],
      [6, 170],
      [0, 135],
      [6, 105],
      [7, 175],
      [0, 245],
    ],
    done: [
      [2, 175],
      [3, 1060],
      [2, 180],
      [0, 0],
    ],
  };
  const still = { working: 4, thinking: 2, waiting: 2, listening: 2, done: 3, speaking: 6 };
  const players = new Map();
  function svg(tag, attrs) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  function frame(p, index) {
    const { el, config, layers } = p;
    if (config.frames) {
      const i = config.frames[index] ? index : 0;
      if (p.index !== i) {
        const [x, y, side] = config.frames[i].face;
        p.stage.setAttribute('viewBox', p.face ? [x, y, side, side].join(' ') : '0 0 512 896');
        for (const [n, layer] of layers.entries())
          if (layer) layer.setAttribute('visibility', n === i ? 'visible' : 'hidden');
        p.index = i;
        el.dataset.frame = String(i);
      }
      return;
    }
    const sheet = index < 4 ? 0 : 1;
    const x = p.face ? config.face[index] - config.side / 2 : config.feet[index] - 158;
    const y = p.face ? config.top : 0;
    layers[sheet].setAttribute('x', -x);
    layers[sheet].setAttribute('y', -y);
    layers[sheet].setAttribute('visibility', 'visible');
    layers[1 - sheet].setAttribute('visibility', 'hidden');
    el.dataset.frame = String(index);
  }
  function play(p) {
    clearTimeout(p.timer);
    const mode = p.mode;
    if (reduced.matches || document.hidden || !p.el.isConnected) {
      frame(p, still[mode] ?? 0);
      return;
    }
    const frames =
      mode === 'idle'
        ? [
            [0, p.config.delay],
            [1, 150],
          ]
        : clips[mode];
    function advance(i) {
      if (!p.el.isConnected) {
        players.delete(p.el);
        return;
      }
      const [index, ms] = frames[i];
      frame(p, index);
      if (ms) p.timer = setTimeout(() => advance((i + 1) % frames.length), ms);
    }
    advance(0);
  }
  function mount(el, agent, face, pack) {
    if (pack) {
      const stage = svg('svg', { class: 'cel', 'aria-hidden': 'true', overflow: 'hidden' });
      const layers = pack.frames.map((f) => {
        if (!f) return null;
        const layer = svg('image', { width: 512, height: 896, visibility: 'hidden', href: f.src });
        stage.append(layer);
        return layer;
      });
      el.replaceChildren(stage);
      el.classList.add('companion-art');
      el.classList.toggle('full', !face);
      el.dataset.companionAgent = el.dataset.portrait = agent;
      el.dataset.version = pack.id;
      const p = {
        el,
        agent,
        face,
        stage,
        config: { frames: pack.frames, delay: 4600 },
        layers,
        version: pack.id,
      };
      players.set(el, p);
      return p;
    }
    delete el.dataset.version;
    const config = characters[agent],
      w = face ? config.side : 316,
      h = face ? config.side : 1086;
    const stage = svg('svg', { class: 'cel', viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true' });
    // Nested viewport clips the sheet before letterboxing on wide desktops.
    const viewport = svg('svg', { width: w, height: h, overflow: 'hidden' });
    const layers = config.sheets.map((file) => {
      const layer = svg('image', { width: 1448, height: 1086, visibility: 'hidden' });
      layer.addEventListener('load', () => (layer.dataset.loaded = 'yes'), { once: true });
      layer.addEventListener('error', () => (layer.dataset.loaded = 'no'), { once: true });
      layer.setAttribute('href', new URL(file, base).href);
      viewport.append(layer);
      return layer;
    });
    stage.append(viewport);
    el.replaceChildren(stage);
    el.classList.add('companion-art');
    el.classList.toggle('full', !face);
    el.dataset.companionAgent = el.dataset.portrait = agent;
    const p = { el, agent, face, config, layers };
    players.set(el, p);
    return p;
  }
  window.paintCharacter = (el, agent, state, speaking, options = {}) => {
    if (!el || !Object.hasOwn(characters, agent)) return;
    const face = el.id === 'portrait' || options.face === true;
    let p = players.get(el);
    if (!p || p.agent !== agent || p.face !== face || p.version !== options.pack?.id) {
      clearTimeout(p?.timer);
      p = mount(el, agent, face, options.pack);
    }
    state = Object.hasOwn(clips, state) ? state : 'idle';
    const mode = speaking && state !== 'offline' ? 'speaking' : state;
    el.dataset.companionState = state;
    el.dataset.companionSpeaking = String(mode === 'speaking');
    if (Number.isInteger(options.pose) && options.pack) {
      clearTimeout(p.timer);
      p.mode = null;
      frame(p, options.pose);
      return;
    }
    if (p.mode !== mode || options.replay) {
      p.mode = mode;
      play(p);
    }
  };
  window.stopCharacter = (el) => {
    const p = players.get(el);
    if (p) clearTimeout(p.timer);
    players.delete(el);
  };
  function refresh() {
    for (const p of players.values()) play(p);
  }
  reduced.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
})();
