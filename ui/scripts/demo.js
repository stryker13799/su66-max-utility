"use strict";
window.su66Demo = (() => {
  const LAYOUT = [
    [1, 0, 41], [1, 1, 30], [1, 2, 31], [1, 3, 32], [1, 4, 33], [1, 5, 34], [1, 6, 35],
    [1, 7, 36], [1, 8, 37], [1, 9, 38], [1, 10, 39], [1, 11, 45], [1, 12, 46], [1, 13, 42],
    [2, 0, 43], [2, 1, 20], [2, 2, 26], [2, 3, 8], [2, 4, 21], [2, 5, 23], [2, 6, 28],
    [2, 7, 24], [2, 8, 12], [2, 9, 18], [2, 10, 19], [2, 11, 47], [2, 12, 48], [2, 13, 49],
    [3, 0, 57], [3, 1, 4], [3, 2, 22], [3, 3, 7], [3, 4, 9], [3, 5, 10], [3, 6, 11],
    [3, 7, 13], [3, 8, 14], [3, 9, 15], [3, 10, 51], [3, 11, 52], [3, 13, 40],
    [4, 0, 225], [4, 2, 29], [4, 3, 27], [4, 4, 6], [4, 5, 25], [4, 6, 5], [4, 7, 17],
    [4, 8, 16], [4, 9, 54], [4, 10, 55], [4, 11, 56], [4, 12, 229], [4, 13, 82], [4, 14, 76],
    [5, 0, 224], [5, 1, 227], [5, 2, 226], [5, 4, 44], [5, 6, 44], [5, 8, 44],
    [5, 9, 230], [5, 10, 61697], [5, 12, 80], [5, 13, 81], [5, 14, 79],
  ];
  const DEMO_PRESETS = {
    "4031de0da848": "Other · Skyline / 天际线轴",
    "1010660d1059": "Gateron · Magnetic Jade / 磁玉轴",
    "20103e0d204e": "Gateron · Magnetic Jade Pro / 磁玉Pro",
    "8010520d2c4c": "Gateron · Magnetic Jade Max / 磁玉Max",
    "10205c0d1450": "TTC · Magneto (KOM) / 万磁王",
    "a020840da451": "TTC · Uranus / 天王轴",
    "b0303e0d844e": "Other · Wukong / 悟空轴",
    "803a1e0d0045": "Other · Nezha / 哪吒轴",
    "2033420e9443": "Other · Polar Magnetic Pro+ / 极磁轴Pro+",
    "3030ac0df055": "Other · Babao α (Eight Treasures) / 八宝轴α",
    "304c100e004c": "Jiang Wan · Cullinan / 库里南轴",
  };
  const DEMO_GROUPS = {
    Media: { 8425: "Volume up", 8426: "Volume down", 8418: "Mute", 8397: "Play / pause", 8373: "Next track", 8374: "Previous track" },
    Mouse: {
      16384: "Release mouse", 16640: "Left click", 16896: "Right click", 17152: "Middle click",
      17408: "Forward", 17664: "Back", 17920: "Move left", 18176: "Move right",
      18432: "Move up", 18688: "Move down", 18945: "Scroll up", 19201: "Scroll down",
    },
    System: { 4434: "Mission Control", 4905: "Task Manager", 6151: "Show desktop", 6152: "File Explorer", 6165: "Run" },
    Layers: { 0: "Disabled", 1: "Pass through", 61696: "Base layer", 61697: "Fn 1", 61698: "Fn 2", 61699: "Fn 3" },
    Macros: Object.fromEntries(Array.from({length:16}, (_, i) => [62720 + i, "Macro " + (i+1)])),
    Lighting: { 62215: "Toggle keyboard lighting", 62208: "Next lighting effect", 62210: "Brightness up", 62211: "Brightness down", 62212: "Increase effect speed", 62213: "Decrease effect speed" },
    "Keyboard controls": { 61957: "Activate profile 1", 61958: "Activate profile 2", 61959: "Activate profile 3", 61960: "Activate profile 4", 61953: "Windows layout", 61954: "Mac layout", 61961: "Lock Windows key" },
  };
  const WASD = new Set(["2-2", "3-1", "3-2", "3-3"]);
  const posKey = (r, c) => r + "-" + c;
  const toHex = (arr) => Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (p) => parseInt(p, 16));
  const putU16 = (buf, off, val) => { buf[off] = val & 255; buf[off + 1] = (val >> 8) & 255; };
  const getU16 = (buf, off) => buf[off] | (buf[off + 1] << 8);

  function packTuning(row, col, { mode, actuation, reset, first, press, release, top, bottom, preset, calibrated = 1 }) {
    const buf = new Uint8Array(64);
    buf[0] = 4; buf[1] = 1; buf[2] = row; buf[3] = col;
    buf[4] = mode;
    putU16(buf, 5, actuation);
    putU16(buf, 7, reset);
    putU16(buf, 9, first);
    putU16(buf, 11, press);
    putU16(buf, 13, release);
    putU16(buf, 15, top);
    putU16(buf, 17, bottom);
    buf[20] = calibrated;
    buf.set(fromHex(preset), 21);
    return toHex(buf);
  }
  function packRemap(layer, row, col, code) {
    const buf = new Uint8Array(64);
    buf[0] = 3; buf[1] = 3; buf[2] = layer; buf[3] = row; buf[4] = col;
    putU16(buf, 5, code);
    return toHex(buf);
  }
  function defaultPalette(hueShift = 0) {
    const colors = [
      [0, 0, 0], [255, 212, 87], [80, 185, 255], [113, 217, 154],
      [255, 108, 128], [186, 128, 255], [255, 154, 72], [240, 244, 248],
    ];
    const out = new Array(32).fill(0);
    for (let i = 0; i < 8; i++) {
      const c = colors[(i + hueShift) % colors.length];
      out[i * 4] = c[2]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[0];
    }
    return out;
  }

  let state = null;
  let active = false;
  let lastStepAt = 0;
  const heldCodes = new Set();
  let simulatedPress = null;
  const keyPhys = new Map();
  const ALLOWED_GLOBALS = new Set(["rate", "system", "shake", "sleep"]);

  function makeProfile(name, index) {
    const tuning = {};
    const bindings = {};
    const layers = [[], []].map(() =>
      Array.from({ length: 4 }, (_, l) => {
        const m = {};
        for (const [r, c, code] of LAYOUT) {
          if (l === 0) m[posKey(r, c)] = code;
          else if (l === 1 && r === 3 && c >= 5 && c <= 8) m[posKey(r, c)] = 61957 + (c - 5);
          else m[posKey(r, c)] = 1;
        }
        return m;
      }),
    );
    for (const [r, c] of LAYOUT) {
      const id = posKey(r, c);
      const isWasd = WASD.has(id);
      const fps = index === 0;
      tuning[id] = packTuning(r, c, {
        mode: fps && isWasd ? 1 : 0,
        actuation: fps ? (isWasd ? 400 : 1500) : 2000,
        reset: fps ? (isWasd ? 400 : 1500) : 2000,
        first: fps && isWasd ? 400 : 1200,
        press: fps && isWasd ? 150 : 300,
        release: fps && isWasd ? 150 : 300,
        top: 150,
        bottom: 150,
        preset: "4031de0da848",
      });
      bindings[id] = "00";
    }
    return {
      name,
      tuning,
      layers,
      bindings,
      lighting: {
        0: { base: [3, index === 0 ? 1 : index === 1 ? 6 : 0, 82, 48, 0, index === 0 ? 0 : 1], palette: defaultPalette(index), correction: [255, 255, 255] },
        1: { base: [1, 0, 75, 40, 0, 0], palette: defaultPalette(index), correction: [255, 255, 255] },
      },
      macros: Array.from({ length: 16 }, () => ({ enabled: false, repeat: 0, mode: 0, events: [] })),
    };
  }

  function initState() {
    state = {
      session: 99,
      profile: 0,
      system: 0,
      rate: 0,
      rates: [0, 1, 2, 3, 4, 5],
      shake: 1,
      sleep: 5,
      calibrating: false,
      calStatus: {},
      sharedCustom: { 0: {}, 1: {} },
      profiles: [
        makeProfile("FPS Competitive", 0),
        makeProfile("Typing & Work", 1),
        makeProfile("Rhythm / Osu", 2),
        makeProfile("Custom 4", 3),
      ],
    };
    keyPhys.clear();
    lastStepAt = performance.now();
    for (const [r, c] of LAYOUT) keyPhys.set(posKey(r, c), { depth: 0, pressed: false, rtActive: false, anchor: 0 });
  }

  function onKeyDown(e) {
    if (!active) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "Space" && document.body.dataset.view === "tester" && tag !== "BUTTON" && tag !== "A") {
      e.preventDefault();
    }
    const code = typeof codeToHidUsage === "function" ? codeToHidUsage(e.code) : null;
    if (code != null) {
      heldCodes.add(code);
      // A quick tap can begin and end between calibration polls.
      if (state.calibrating) {
        const entry = LAYOUT.find(([, c, usage]) => usage === code && (usage !== 44 || c === 6));
        if (entry) state.calStatus[posKey(...entry)] = 2;
      }
    }
  }
  function onKeyUp(e) {
    if (!active) return;
    const code = typeof codeToHidUsage === "function" ? codeToHidUsage(e.code) : null;
    if (code != null) heldCodes.delete(code);
  }
  function onBlur() { heldCodes.clear(); simulatedPress = null; }

  function stepPhysics() {
    const prof = state.profiles[state.profile];
    const now = performance.now();
    const dt = Math.min(50, Math.max(8, now - (lastStepAt || now)));
    lastStepAt = now;
    const step = dt * 80;
    const scan = {};
    for (const [r, c, code] of LAYOUT) {
      const id = posKey(r, c);
      const raw = fromHex(prof.tuning[id]);
      const max = getU16(raw, 23) || 3550;
      const mode = raw[4];
      const act = getU16(raw, 5), first = getU16(raw, 9), press = getU16(raw, 11), rel = getU16(raw, 13);
      const top = getU16(raw, 15);
      const bottomEdge = max - getU16(raw, 17);
      const phys = keyPhys.get(id);
      const down = heldCodes.has(code);
      if (simulatedPress?.id === id) phys.depth = Math.min(max, simulatedPress.depth);
      else phys.depth = down ? Math.min(max, phys.depth + step) : Math.max(0, phys.depth - step);
      const sensed = Math.min(phys.depth, bottomEdge);
      if (phys.depth <= top || (mode === 2 && phys.depth < first && phys.depth < bottomEdge)) {
        phys.rtActive = false;
        phys.anchor = 0;
        phys.pressed = false;
      } else if (mode === 0) {
        phys.rtActive = false;
        phys.anchor = 0;
        phys.pressed = phys.depth >= act || (phys.pressed && phys.depth >= bottomEdge);
      } else if (!phys.rtActive) {
        phys.rtActive = phys.pressed = phys.depth >= first;
        phys.anchor = sensed;
      } else if (phys.pressed) {
        phys.anchor = Math.max(phys.anchor, sensed);
        if (phys.anchor - sensed >= rel) {
          phys.pressed = false;
          phys.anchor = sensed;
        }
      } else {
        phys.anchor = Math.min(phys.anchor, sensed);
        if (sensed - phys.anchor >= press) {
          phys.pressed = true;
          phys.anchor = sensed;
        }
      }
      scan[id] = [Math.round(phys.depth), phys.pressed];
    }
    return scan;
  }

  function hslHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
  }

  function buildFrame(zone) {
    const prof = state.profiles[state.profile];
    const light = prof.lighting[zone];
    const [power, effect, brightness, speed, direction, slot] = light.base;
    const pal = light.palette.slice(slot * 4, slot * 4 + 3);
    const isRainbow = slot === 0 && pal[0] === 0 && pal[1] === 0 && pal[2] === 0;
    const solid = "#" + toHex([pal[2], pal[1], pal[0]]);
    const t = (performance.now() / 1000) * (0.25 + (speed / 100) * 1.4) * (direction ? -1 : 1);
    const keys = {};
    if (zone === 0) {
      for (const [r, c] of LAYOUT) {
        const id = posKey(r, c);
        if (state.sharedCustom[0][id]) {
          keys[id] = state.sharedCustom[0][id];
        } else if (effect >= 16) {
          keys[id] = "#101214";
        } else if (isRainbow) {
          const phase = effect === 2 ? r * 42 : effect === 0 ? c * 24 : c * 22 + r * 14;
          keys[id] = hslHex(((phase + t * 90) % 360 + 360) % 360, 0.82, 0.56);
        } else {
          keys[id] = solid;
        }
      }
    }
    const strip = [];
    if (zone === 1) {
      for (let i = 0; i < 38; i++) {
        if (state.sharedCustom[1][String(i)]) strip.push(state.sharedCustom[1][String(i)]);
        else if (isRainbow) strip.push(hslHex((((i * 9.5 + t * 95) % 360) + 360) % 360, 0.82, 0.55));
        else strip.push(solid);
      }
    }
    return { keys, strip, output: { [zone]: [power, brightness] } };
  }

  function shortcuts() {
    const prof = state.profiles[state.profile];
    const out = [];
    for (let l = 0; l < 4; l++) {
      const layerMap = prof.layers[state.system][l];
      for (const [r, c, phys] of LAYOUT) {
        const slot = layerMap[posKey(r, c)] - 61957;
        if (slot >= 0 && slot < 4) out.push([slot, l, phys, c]);
      }
    }
    return out;
  }

  function request(action, data = {}) {
    if (!state) initState();
    const prof = state.profiles[state.profile];
    if (action === "connect") {
      return Promise.resolve({
        value: {
          session: state.session,
          firmware: "0.1.3.0",
          profile: state.profile,
          count: state.profiles.length,
          minimum: 1,
          keys: LAYOUT,
          effects: { 0: 20, 1: 5 },
          factoryCodes: [...new Set(LAYOUT.map((k) => k[2]))],
          shortcutKeys: shortcuts(),
          names: state.profiles.map((p) => p.name),
          groups: DEMO_GROUPS,
          gamepad: false,
        },
      });
    }
    if (action === "hw_quick") {
      return Promise.resolve({ value: { base: prof.lighting[0].base.slice(), dual: true, rate: state.rate, rates: state.rates } });
    }
    if (action === "telemetry") {
      const readings = stepPhysics();
      const id = posKey(data.row, data.col);
      const [depth, pressed] = readings[id] || [0, false];
      const frame = data.frameZone != null ? buildFrame(data.frameZone) : null;
      return Promise.resolve({ value: { depth, pressed, scan: data.scan ? readings : null, frame } });
    }
    if (action === "read") {
      const id = posKey(data.row, data.col);
      if (data.target === "remap") {
        return Promise.resolve({ value: packRemap(data.layer || 0, data.row, data.col, prof.layers[state.system][data.layer || 0][id]) });
      }
      return Promise.resolve({ value: prof.tuning[id] });
    }
    if (action === "snapshot") {
      const records = {};
      const bindings = {};
      for (const [r, c] of data.positions || []) {
        const id = posKey(r, c);
        if (data.target === "remap") {
          records[id] = packRemap(data.layer || 0, r, c, prof.layers[state.system][data.layer || 0][id]);
          const mode = parseInt(prof.bindings[id].slice(0, 2), 16);
          if (mode) bindings[id] = mode;
        } else {
          records[id] = prof.tuning[id];
        }
      }
      return Promise.resolve({ value: data.withBindings ? { records, bindings } : records });
    }
    if (action === "save_selection") {
      const verified = {};
      for (const id of Object.keys(data.originals || {})) {
        const [r, c] = id.split("-").map(Number);
        if (data.target === "remap") {
          const code = data.codes ? data.codes[id] : data.changes.code;
          prof.layers[state.system][data.layer || 0][id] = code;
          verified[id] = packRemap(data.layer || 0, r, c, code);
        } else {
          const buf = fromHex(prof.tuning[id]);
          const offsets = { actuation: 5, reset: 7, first: 9, press: 11, release: 13, top: 15, bottom: 17 };
          for (const [field, val] of Object.entries(data.changes || {})) {
            if (field === "mode") buf[4] = val;
            else if (field in offsets) putU16(buf, offsets[field], val);
          }
          if ("actuation" in (data.changes || {})) putU16(buf, 7, getU16(buf, 5));
          prof.tuning[id] = verified[id] = toHex(buf);
        }
      }
      return Promise.resolve({ value: data.returnVerified ? verified : Object.keys(verified).length });
    }
    if (action === "layer") {
      const l = data.layer || 0;
      const mapping = {};
      for (const [r, c, def] of LAYOUT) {
        const id = posKey(r, c);
        mapping[id] = [prof.layers[state.system][l][id], l === 0 ? def : 1];
      }
      const value = data.withSystem ? { system: state.system, mapping } : mapping;
      if (data.withSystem && data.withBindings)
        value.bindings = Object.fromEntries(Object.entries(prof.bindings).map(([id, raw]) => [id, parseInt(raw.slice(0, 2), 16)]));
      return Promise.resolve({ value });
    }
    if (action === "shortcuts") return Promise.resolve({ value: shortcuts() });
    if (action === "profile") {
      state.profile = data.slot;
      return Promise.resolve({ value: state.profile });
    }
    if (action === "rename") {
      prof.name = data.name.trim();
      return Promise.resolve({ value: state.profiles.map((p) => p.name) });
    }
    if (action === "hw_light") {
      const z = data.area || 0;
      const overrides = {};
      if (z === 0) {
        for (const [r, c] of data.positions || []) overrides[posKey(r, c)] = state.sharedCustom[0][posKey(r, c)] ?? null;
      }
      const custom = z === 1 ? state.sharedCustom[1][String(data.led || 0)] ?? null : state.sharedCustom[0][posKey(data.row, data.col)] ?? null;
      return Promise.resolve({
        value: {
          base: prof.lighting[z].base.slice(),
          palette: prof.lighting[z].palette.slice(),
          correction: prof.lighting[z].correction.slice(),
          custom,
          overrides,
          dual: z === 0,
        },
      });
    }
    if (action === "hw_light_base") {
      prof.lighting[data.area || 0].base = data.values.slice();
      return Promise.resolve({ value: true });
    }
    if (action === "hw_light_palette") {
      const pal = prof.lighting[data.area || 0].palette;
      const rgb = fromHex(data.color.slice(1)).reverse();
      pal.splice(data.slot * 4, 3, ...rgb);
      return Promise.resolve({ value: true });
    }
    if (action === "hw_light_correction") {
      prof.lighting[data.area || 0].correction = Array.from(fromHex(data.color.slice(1)));
      return Promise.resolve({ value: true });
    }
    if (action === "hw_led") {
      const z = data.area || 0;
      const id = z === 1 ? String(data.led) : posKey(data.row, data.col);
      if (data.color) state.sharedCustom[z][id] = data.color;
      else delete state.sharedCustom[z][id];
      return Promise.resolve({ value: data.color });
    }
    if (action === "hw_light_clear") {
      const z = data.area || 0;
      const count = Object.keys(state.sharedCustom[z]).length;
      state.sharedCustom[z] = {};
      return Promise.resolve({ value: count });
    }
    if (action === "hw_general") {
      return Promise.resolve({ value: { rate: state.rate, rates: state.rates, system: state.system, shake: state.shake, sleep: state.sleep } });
    }
    if (action === "hw_device") {
      const id = posKey(data.row, data.col);
      const raw = fromHex(prof.tuning[id]);
      const switches = {};
      for (const [r, c] of data.positions || [[data.row, data.col]]) {
        switches[posKey(r, c)] = fromHex(prof.tuning[posKey(r, c)]).slice(21, 27);
        switches[posKey(r, c)] = toHex(switches[posKey(r, c)]);
      }
      return Promise.resolve({
        value: {
          rate: state.rate, rates: state.rates, system: state.system, shake: state.shake, sleep: state.sleep,
          axis: { id: getU16(raw, 21), travel: getU16(raw, 23), coefficient: getU16(raw, 25) },
          presets: DEMO_PRESETS,
          switches,
          axisRaw: toHex(raw.slice(21, 27)),
          calibrated: Boolean(raw[20]),
          calibrating: state.calibrating,
        },
      });
    }
    if (action === "hw_global") {
      if (!ALLOWED_GLOBALS.has(data.name)) return Promise.resolve({ error: "Unknown setting." });
      state[data.name] = data.value;
      return Promise.resolve({ value: data.value });
    }
    if (action === "hw_switch") {
      if (state.calibrating) return Promise.resolve({ error: "Finish calibration before changing switch presets." });
      const id = posKey(data.row, data.col);
      const buf = fromHex(prof.tuning[id]);
      buf.set(fromHex(data.preset), 21);
      buf[20] = 0;
      prof.tuning[id] = toHex(buf);
      return Promise.resolve({ value: true });
    }
    if (action === "hw_calibration_info") {
      const uncalibrated = Object.keys(prof.tuning).filter(id => !fromHex(prof.tuning[id])[20]);
      return Promise.resolve({ value: { calibrating: state.calibrating, uncalibrated } });
    }
    if (action === "hw_calibration") {
      state.calibrating = Boolean(data.enter);
      if (state.calibrating) {
        for (const id of Object.keys(prof.tuning)) state.calStatus[id] = Number(Boolean(fromHex(prof.tuning[id])[20]));
      } else {
        for (const [r, c] of LAYOUT) {
          const id = posKey(r, c);
          if (state.calStatus[id] === 2) {
            const buf = fromHex(prof.tuning[id]);
            buf[20] = 1;
            prof.tuning[id] = toHex(buf);
            state.calStatus[id] = 1;
          }
        }
      }
      return Promise.resolve({ value: state.calibrating });
    }
    if (action === "hw_calibration_status") {
      stepPhysics();
      const id = posKey(data.row, data.col);
      const d = keyPhys.get(id)?.depth || 0;
      return Promise.resolve({ value: { status: { ...state.calStatus }, travel: Math.round(d), adc: Math.round(1200 + d * 0.4) } });
    }
    if (action === "advanced_read") {
      const id = posKey(data.row, data.col);
      const travel = getU16(fromHex(prof.tuning[id]), 23) || 3550;
      return Promise.resolve({ value: { bindings: { ...prof.bindings }, travel, rapidSwitch: true, mouseDks: true } });
    }
    if (action === "advanced_save") {
      const id = posKey(data.row, data.col);
      const cfg = data.binding;
      const old = fromHex(prof.bindings[id]);
      if (old[0] === 6 || old[0] === 7) prof.bindings[posKey(old[1], old[2])] = "00";
      if (cfg.mode === 0) {
        prof.bindings[id] = "00";
      } else if (cfg.mode === 1) {
        const b = new Uint8Array(17);
        b[0] = 1;
        cfg.codes.forEach((v, i) => putU16(b, 1 + i * 2, v || 0));
        cfg.stages.forEach((v, i) => { b[9 + i] = v || 0; });
        putU16(b, 13, cfg.depths[0]); putU16(b, 15, cfg.depths[1]);
        prof.bindings[id] = toHex(b);
      } else if (cfg.mode === 2) {
        const b = new Uint8Array(13);
        b[0] = 2;
        cfg.codes.forEach((v, i) => putU16(b, 1 + i * 2, v || 0));
        cfg.depths.forEach((v, i) => putU16(b, 7 + i * 2, v || 0));
        prof.bindings[id] = toHex(b);
      } else if (cfg.mode === 4) {
        const b = new Uint8Array(5); b[0] = 4; putU16(b, 1, cfg.codes[0] || 0); putU16(b, 3, cfg.time || 0);
        prof.bindings[id] = toHex(b);
      } else if (cfg.mode === 3 || cfg.mode === 5) {
        const b = new Uint8Array(7); b[0] = cfg.mode; putU16(b, 1, cfg.codes[0] || 0); putU16(b, 3, cfg.codes[1] || 0); putU16(b, 5, cfg.time || 0);
        prof.bindings[id] = toHex(b);
      } else if (cfg.mode === 6 || cfg.mode === 7) {
        const [pr, pc] = cfg.partner;
        const pid = posKey(pr, pc);
        const mk = (tr, tc, c0, c1, prio) => {
          const b = new Uint8Array(cfg.mode === 6 ? 10 : 9);
          b[0] = cfg.mode; b[1] = tr; b[2] = tc; putU16(b, 3, c0 || 0); putU16(b, 5, c1 || 0); putU16(b, 7, cfg.time || 0);
          if (cfg.mode === 6) b[9] = prio;
          return toHex(b);
        };
        const inv = [0, 2, 1, 3][cfg.priority || 0];
        prof.bindings[id] = mk(pr, pc, cfg.codes[0], cfg.codes[1], cfg.priority || 0);
        prof.bindings[pid] = mk(data.row, data.col, cfg.codes[1], cfg.codes[0], inv);
      }
      return Promise.resolve({ value: true });
    }
    if (action === "macro_read") {
      const slot = data.slot || 0;
      const capacity = 256;
      const usedOther = prof.macros.reduce((sum, m, i) => sum + (i === slot ? 0 : m.events.length), 0);
      const record = structuredClone(prof.macros[slot]);
      return Promise.resolve({ value: { record, stamp: JSON.stringify(record), count: 16, capacity, available: capacity - usedOther } });
    }
    if (action === "macro_save") {
      prof.macros[data.slot] = structuredClone(data.record);
      return Promise.resolve({ value: true });
    }
    if (action === "polling_check") {
      return Promise.resolve({ value: { rate: state.rate, endpoint: { speed: "High-speed", address: 1, pipes: [{ endpoint: 1, intervalUs: 125 * (1 << state.rate) }] } } });
    }
    if (action === "profile_export") {
      const keys = {}, switches = {};
      for (const [r, c] of LAYOUT) {
        const id = posKey(r, c);
        const b = fromHex(prof.tuning[id]);
        keys[id] = [b[4], ...[5, 7, 9, 11, 13, 15, 17].map((o) => getU16(b, o))];
        switches[id] = toHex(b.slice(21, 27));
      }
      return Promise.resolve({
        value: {
          format: "switchboard.su66.v2", device: "1CA6:3009", firmware: "0.1.3.0",
          sourceSlot: state.profile, system: state.system, name: prof.name,
          keys, switches, layers: structuredClone(prof.layers[state.system]),
          advanced: { ...prof.bindings },
          lighting: {
            0: { ...structuredClone(prof.lighting[0]), custom: Object.fromEntries(LAYOUT.map(([r, c]) => [posKey(r, c), state.sharedCustom[0][posKey(r, c)] ?? null])) },
            1: { ...structuredClone(prof.lighting[1]), custom: Object.fromEntries(Array.from({ length: 38 }, (_, i) => [String(i), state.sharedCustom[1][String(i)] ?? null])) },
          },
          macros: structuredClone(prof.macros),
        },
      });
    }
    if (action === "profile_import") {
      try {
        const b = data.backup;
        if (!b || typeof b !== "object" || typeof b.name !== "string" || !b.keys || typeof b.keys !== "object") {
          return Promise.resolve({ value: { ok: false, error: "Invalid profile backup file." } });
        }
        const nextTuning = {};
        for (const [id, vals] of Object.entries(b.keys)) {
          if (!Array.isArray(vals) || vals.length < 8) throw Error("Invalid key record.");
          const [r, c] = id.split("-").map(Number);
          const preset = b.switches?.[id] || "4031de0da848";
          if (typeof preset !== "string" || !/^[0-9a-f]{12}$/i.test(preset)) throw Error("Invalid switch preset.");
          nextTuning[id] = packTuning(r, c, {
            mode: vals[0], actuation: vals[1], reset: vals[2], first: vals[3],
            press: vals[4], release: vals[5], top: vals[6], bottom: vals[7],
            preset,
          });
        }
        prof.name = b.name;
        Object.assign(prof.tuning, nextTuning);
        if (Array.isArray(b.layers)) prof.layers[state.system] = structuredClone(b.layers);
        if (b.advanced && typeof b.advanced === "object") prof.bindings = { ...b.advanced };
        if (b.lighting && typeof b.lighting === "object") {
          for (const z of [0, 1]) {
            const item = b.lighting[String(z)];
            if (!item || !Array.isArray(item.base) || !Array.isArray(item.palette) || !Array.isArray(item.correction)) continue;
            prof.lighting[z] = { base: item.base.slice(), palette: item.palette.slice(), correction: item.correction.slice() };
            state.sharedCustom[z] = {};
            for (const [k, v] of Object.entries(item.custom || {})) if (v) state.sharedCustom[z][k] = v;
          }
        }
        if (Array.isArray(b.macros)) prof.macros = structuredClone(b.macros);
        return Promise.resolve({ value: { ok: true, updated: 1 } });
      } catch {
        return Promise.resolve({ value: { ok: false, error: "Invalid profile backup file." } });
      }
    }
    return Promise.resolve({ error: "Not available in Demo Mode. Connect a physical SU66 Max for this feature." });
  }

  return {
    get active() { return active; },
    calibrateKey(id) { if (active && state.calibrating) state.calStatus[id] = 2; },
    setPress(id, depth) { simulatedPress = active && id ? {id, depth} : null; },
    start() {
      initState();
      active = true;
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
    },
    stop() {
      active = false;
      onBlur();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    },
    request,
  };
})();
