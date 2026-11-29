"use strict";
let hardwareStripLed = 0;
let hardwareBanksLinked = false;
let hardwareView = 0;
let hardwareCalibrationTimer;
let pendingRate = null;
let quickState = null;
let quickOptionsExpanded = false;
let brightnessPreview = null;
let hardwareEdits = new Map();
let clearingOverrideZone = "";
let switchSearchQuery = "", switchBrandFilter = "All";
const hwRatesHz = [8000, 4000, 2000, 1000, 500, 250, 125];
const hwRateNames = hwRatesHz.map(hz => hz.toLocaleString() + " Hz");
const hwSleepMinutes = [0, 1, 2, 3, 5, 10, 15, 20, 25, 30, 45, 60, 120];
const hwHex = (v) => Array.from(v, (x) => x.toString(16).padStart(2, "0")).join("");

function hwNode(kind, parent, text, className) {
  const el = document.createElement(kind);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  parent.append(el);
  return el;
}
function hwSelect(parent, name, id, items, value) {
  const row = hwNode("div", parent, undefined, "field");
  hwNode("label", row, name).htmlFor = id;
  const el = hwNode("select", row);
  el.id = id;
  for (const [k, title] of items) el.add(new Option(title, k));
  el.value = String(value);
  return el;
}
function hwColor(parent, name, id, hex) {
  const row = hwNode("div", parent, undefined, "field");
  hwNode("label", row, name).htmlFor = id;
  const picker = hwNode("input", row);
  picker.type = "color";
  picker.id = id;
  picker.value = hex;
  const text = hwNode("input", row);
  text.id = id + "Hex";
  text.className = "hw-hex";
  text.type = "text";
  text.setAttribute("aria-label", name + " hex code");
  text.autocomplete = "off";
  text.spellcheck = false;
  text.pattern = "#?[0-9A-Fa-f]{6}";
  text.required = true;
  text.maxLength = 7;
  text.value = picker.value.toUpperCase();
  picker.syncHex = () => {
    text.value = picker.rainbowSlot && picker.value === "#000000" ? "Rainbow" : picker.value.toUpperCase();
    text.setCustomValidity("");
  };
  picker.addEventListener("input", picker.syncHex);
  function acceptHex() {
    if (picker.rainbowSlot && text.value.toLowerCase() === "rainbow") text.value = "Rainbow";
    if (!text.validity.valid) return false;
    const color = text.value === "Rainbow" ? "#000000" : "#" + text.value.replace(/^#/, "").toLowerCase();
    if (picker.value !== color) {
      picker.value = color;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }
  text.addEventListener("input", () => {
    text.setCustomValidity("");
    acceptHex();
  });
  text.addEventListener("change", () => {
    if (!acceptHex()) {
      text.setCustomValidity(picker.rainbowSlot ? "Enter Rainbow or six hexadecimal digits, such as #28A0FA." : "Enter six hexadecimal digits, such as #28A0FA.");
      text.reportValidity();
      return;
    }
    picker.syncHex();
  });
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      text.blur();
    }
  });
  return picker;
}
// Recorded on an SU66 Max at rest, main zone, firmware 0.1.3.0, rainbow palette.
const observedEffects = [
  "Fixed rainbow bands", "Moving columns", "Moving rows", "Mirrored sweep",
  "Shaded diagonal bands", "Diagonal gradient", "Horizontal gradient", "Soft color wash",
  "Soft color bands", "Two-color blocks", "Diagonal stripes", "Dark ribbons",
  "Scattered rainbow", "Filling color field", "Scattered points", "Faint clusters",
  "Dark at rest", "Dark at rest", "Dark at rest", "Dark at rest",
];
function hasEffectSamples(zone) {
  return zone === 0 && board.firmware === "0.1.3.0" &&
    board.effects[0] === observedEffects.length && board.effects[1] === 5;
}
function effectName(index, zone) {
  const number = "Effect " + (index + 1);
  const description = hasEffectSamples(zone) && observedEffects[index];
  return description ? number + " · " + description : number;
}
function effectGallery(parent, effect, selectValue) {
  const gallery = hwNode("details", parent, undefined, "effect-gallery");
  const summary = hwNode("summary", gallery);
  const currentSample = hwNode("span", summary, undefined, "effect-sample");
  currentSample.setAttribute("aria-hidden", "true");
  hwNode("span", summary, "Browse effect previews");
  hwNode("p", gallery, "Recorded on an SU66 Max with the rainbow palette and no keys held. Select an effect to apply it.", "hint");
  const play = hwButton(gallery, "Play previews", () => {
    const playing = gallery.classList.toggle("playing");
    play.textContent = playing ? "Pause previews" : "Play previews";
    play.setAttribute("aria-pressed", String(playing));
  });
  play.className = "effect-play";
  play.setAttribute("aria-pressed", "false");
  gallery.addEventListener("toggle", () => {
    if (gallery.open) return;
    gallery.classList.remove("playing");
    play.textContent = "Play previews";
    play.setAttribute("aria-pressed", "false");
  });
  const grid = hwNode("div", gallery, undefined, "effect-grid");
  for (const [index, name] of observedEffects.entries()) {
    const button = hwButton(grid, "", () => {
      if (Number(effect.value) !== index) selectValue(effect, index);
      gallery.open = false;
      summary.focus();
    });
    button.setAttribute("aria-label", effectName(index, 0));
    const sample = hwNode("span", button, undefined, "effect-sample");
    sample.style.setProperty("--sample-row", index);
    sample.setAttribute("aria-hidden", "true");
    hwNode("strong", button, String(index + 1).padStart(2, "0"));
    hwNode("span", button, name);
  }
  function update() {
    currentSample.style.setProperty("--sample-row", effect.value);
    for (const [i, button] of Array.from(grid.children).entries())
      button.setAttribute("aria-pressed", String(i === Number(effect.value)));
  }
  effect.addEventListener("change", update);
  update();
}
function rainbowOption(picker) {
  const button = hwButton(picker.parentElement, "Use rainbow", () => {
    picker.value = "#000000";
    picker.dispatchEvent(new Event("change", { bubbles: true }));
    text.focus({ preventScroll: true });
  });
  button.className = "rainbow-option";
  const text = $(picker.id + "Hex");
  const hexPattern = text.pattern;
  text.addEventListener("focus", () => { if (text.value === "Rainbow") text.select(); });
  return (slot) => {
    if (picker.rainbowSlot !== (slot === 0)) {
      picker.rainbowSlot = slot === 0;
      text.pattern = picker.rainbowSlot ? hexPattern + "|Rainbow" : hexPattern;
      picker.syncHex();
    }
    const active = picker.rainbowSlot && picker.value === "#000000";
    button.hidden = slot !== 0 || active;
    picker.classList.toggle("rainbow-color", active);
    return active;
  };
}
function hwPalettePlane(picker, swatches) {
  const disclosure = document.createElement("details");
  disclosure.className = "palette-disclosure";
  swatches.before(disclosure);
  const summary = hwNode("summary", disclosure, "Open solid color picker");
  const editor = hwNode("div", disclosure, undefined, "palette-editor");
  const plane = hwNode("div", editor, undefined, "palette-plane");
  plane.setAttribute("aria-hidden", "true");
  hwNode("i", plane);
  const hue = hwNode("input", editor);
  hue.type = "range";
  hue.max = "359";
  hue.value = "0";
  hue.className = "palette-hue";
  hue.setAttribute("aria-label", "Palette hue");
  let saturation = 0, value = 0, activePointer = null;
  let original = picker.value;
  restoreRangeOnScroll(hue, () => {
    picker.value = original;
    picker.syncHex();
    sync();
  });
  function draw() {
    plane.style.setProperty("--hue", hue.value);
    plane.style.setProperty("--saturation", saturation * 100 + "%");
    plane.style.setProperty("--value-y", (1 - value) * 100 + "%");
    hue.setAttribute("aria-valuetext", hue.value + " degrees");
  }
  function sync() {
    original = picker.value;
    const [r, g, b] = original.slice(1).match(/../g).map(x => parseInt(x, 16) / 255);
    const low = Math.min(r, g, b);
    value = Math.max(r, g, b);
    const delta = value - low;
    saturation = value ? delta / value : 0;
    if (delta) {
      const sector = value === r ? (g-b)/delta : value === g ? 2+(b-r)/delta : 4+(r-g)/delta;
      hue.value = Math.round((sector * 60 + 360) % 360) % 360;
    }
    draw();
  }
  function preview() {
    const channel = (n) => {
      const k = (n + Number(hue.value) / 60) % 6;
      return Math.round(255 * value * (1 - saturation * Math.max(0, Math.min(k, 4-k, 1))));
    };
    picker.value = "#" + hwHex([channel(5), channel(3), channel(1)]);
    picker.syncHex();
    draw();
  }
  function commit() {
    if (picker.value !== original) picker.dispatchEvent(new Event("change", {bubbles:true}));
  }
  function move(event) {
    if (event.pointerId !== activePointer) return;
    const bounds = plane.getBoundingClientRect();
    saturation = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    value = 1 - Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    preview();
  }
  plane.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || activePointer !== null) return;
    activePointer = event.pointerId;
    plane.setPointerCapture(activePointer);
    move(event);
  };
  plane.onpointermove = move;
  plane.onpointerup = (event) => {
    if (event.pointerId !== activePointer) return;
    move(event);
    activePointer = null;
    commit();
  };
  plane.onlostpointercapture = () => {
    if (activePointer === null) return;
    activePointer = null;
    picker.value = original;
    picker.syncHex();
    sync();
  };
  hue.oninput = preview;
  hue.onchange = commit;
  picker.addEventListener("change", sync);
  sync();
  disclosure.ontoggle = () => {
    if (disclosure.open && !summary.hidden && picker.value === "#000000") {
      saturation = 1;
      value = 1;
      draw();
    }
  };
  function showRainbow(active) {
    if (summary.hidden === !active) return;
    summary.hidden = !active;
    disclosure.open = !active;
  }
  return { sync, showRainbow };
}
function restoreRangeOnScroll(slider, restore = () => slider.dispatchEvent(new Event("input", {bubbles:true}))) {
  let start = null;
  slider.addEventListener("pointerdown", event => {
    if (event.isPrimary && event.pointerType === "touch") start = slider.value;
  });
  slider.addEventListener("pointerup", () => { start = null; });
  slider.addEventListener("pointercancel", () => {
    if (start === null) return;
    slider.value = start;
    start = null;
    restore();
  });
}
function hwRange(parent, name, id, initial) {
  const row = hwNode("div", parent, undefined, "field");
  hwNode("label", row, name).htmlFor = id;
  const slider = hwNode("input", row);
  slider.type = "range";
  restoreRangeOnScroll(slider);
  slider.min = "0";
  slider.max = "100";
  slider.id = id;
  slider.value = initial;
  const output = hwNode("output", row, initial + "%");
  output.setAttribute("for", id);
  const update = () => {
    output.textContent = slider.value + "%";
    slider.style.setProperty("--fill", output.textContent);
  };
  slider.addEventListener("input", update);
  update();
  return slider;
}
function hwButton(parent, text, click) {
  const button = hwNode("button", parent, text);
  button.type = "button";
  button.onclick = click;
  return button;
}
function powerChoices(dual) {
  return dual ? [[0,"Off"],[1,"Lower LEDs"],[2,"Upper LEDs"],[3,"Both banks"]] : [[0,"Off"],[1,"On"]];
}
function hwHeading(parent, text) {
  const el = hwNode("h3", parent, text);
  return el;
}
function hwCard(parent, title, wide = false) {
  const section = hwNode("section", parent, undefined, "hw-card" + (wide ? " hw-wide" : ""));
  hwHeading(section, title);
  return section;
}
function parseSwitchPreset(hex, name) {
  const raw = Uint8Array.from(hex.match(/../g), (v) => parseInt(v, 16));
  const word = (i) => raw[i] + 256 * raw[i + 1];
  const [english, original = ""] = name.split(" / ");
  const sep = english.indexOf(" · ");
  const brand = sep > 0 ? english.slice(0, sep).trim() : "Other";
  const model = sep > 0 ? english.slice(sep + 3).trim() : english.trim();
  const travel = word(2) / 1000;
  return {
    hex,
    brand,
    model,
    original: original.trim(),
    travel,
    label: english.trim(),
    display: english.trim() + " · " + travel.toFixed(2) + " mm",
    searchText: (english + " " + original + " " + travel.toFixed(2) + " mm " + travel.toFixed(2) + "mm").toLowerCase(),
  };
}
function hwPresets(values) {
  return Object.entries(values).map(([hex, name]) => {
    const info = parseSwitchPreset(hex, name);
    return [hex, info.display];
  });
}
async function hardwareFrame(result) {
  const version = context;
  if (!board) return;
  result ??= await api("hw_frame");
  if (version !== context || !board || document.hidden) return;

  // The firmware reports RGB before PWM. Apply the zone's measured master level for display.
  function dimmer(zone) {
    const [power, percent] = result.output[zone];
    const shown = zone === 0 && tab === "quick" ? brightnessPreview ?? percent : percent;
    return power ? (shown / 100) ** (1 / 2.2) : 0;
  }
  function dim(hex, gain) {
    if (gain === 0) return "#000000";
    if (gain === 1) return hex;
    const n = parseInt(hex.slice(1), 16);
    return (
      "#" +
      hwHex([
        Math.round((n >>> 16) * gain),
        Math.round(((n >>> 8) & 255) * gain),
        Math.round((n & 255) * gain),
      ])
    );
  }
  if (result.output[0]) {
    const gain = dimmer(0);
    for (const cap of document.querySelectorAll(".key")) {
      const pos = cap.dataset.pos;
      if (!result.keys[pos]) continue;
      const rgb = (result.keys[pos] = dim(result.keys[pos], gain));
      if (cap.style.getPropertyValue("--key-rgb") === rgb) continue;
      cap.style.setProperty("--key-rgb", rgb);
    }
    receivedRgbFrame(0,result.keys);
  }
  if (result.output[1]) {
    const gain = dimmer(1),
      bar = $("hwStrip");
    result.strip = result.strip.map((rgb) => dim(rgb, gain));
    if (bar) renderStripColors(bar,result.strip);
    receivedRgbFrame(1,result.strip);
  }
  return result;
}
async function hardwareCommit() {
  let applied = 0;
  for (const [id, edit] of hardwareEdits) {
    try {
      await edit.commit();
    } catch (error) {
      throw Error((applied ? applied + " setting groups verified. " : "") + error.message);
    }
    hardwareEdits.delete(id);
    applied++;
  }
  delete draft.hardware;
}
async function writePollingRate(state, value) {
  pendingRate = value;
  try {
    await api("hw_global", {name:"rate", value, original:state.rate});
    state.rate = value;
    pendingRate = null;
  } catch (error) {
    if (board) pendingRate = null;
    throw error;
  }
}
function checkPollingRate(rate) {
  if (pendingRate === null) return;
  const reported = hwRateNames[rate] || "polling rate code " + rate;
  notice("Connected keyboard reports " + reported + ". Requested " + hwRateNames[pendingRate] + ".");
  pendingRate = null;
}
async function loadQuickHardware() {
  const host = $("quickHardware");
  brightnessPreview = null;
  updateRgbCaption();
  quickState = null;
  host.replaceChildren();
  try {
    quickState = await api("hw_quick");
  } catch (error) {
    if (!board) throw error;
    hwNode("p", host, "Could not read the backlight or polling rate. Reload to try again.", "hint");
    return;
  }
  const state = quickState;
  function quickCard(title, action, open) {
    const card = hwCard(host, title);
    const header = hwNode("div", card, undefined, "quick-card-head");
    header.append(card.querySelector("h3"));
    hwButton(header, action, open);
    return card;
  }
  const lighting = quickCard("Profile backlight", "Edit colors", () => openView("lighting", 0));
  const controls = hwNode("div", lighting, undefined, "quick-lights");
  const effects = Array.from({length:board.effects[0]}, (_, i) => [i, effectName(i, 0)]);
  const brightness = hwRange(controls, "Brightness", "quickBrightness", state.base[2]);
  const toggle = hwButton(controls, "Effect, speed and LED power", () => {
    quickOptionsExpanded = !quickOptionsExpanded;
    toggle.setAttribute("aria-expanded", String(quickOptionsExpanded));
  });
  toggle.className = "quick-options-toggle";
  toggle.setAttribute("aria-controls", "quickLightOptions");
  toggle.setAttribute("aria-expanded", String(quickOptionsExpanded));
  const options = hwNode("div", controls, undefined, "quick-light-options");
  options.id = "quickLightOptions";
  const speed = hwRange(options, "Animation speed", "quickSpeed", state.base[3]);
  const effect = hwSelect(options, "Lighting effect", "quickEffect", effects, state.base[1]);
  const power = hwSelect(options, "LED power", "quickPower", powerChoices(state.dual), state.base[0]);
  brightness.addEventListener("input", () => {
    brightnessPreview = +brightness.value === state.base[2] ? null : +brightness.value;
    updateRgbCaption();
  });
  for (const control of [effect, brightness, speed, power]) {
    control.addEventListener("change", () => {
      const desired = state.base.slice();
      desired.splice(0, 4, +power.value, +effect.value, +brightness.value, +speed.value);
      if (desired.some((v,i) => v !== state.base[i])) draft.quickLight = desired;
      else delete draft.quickLight;
      if (+brightness.value === state.base[2]) brightnessPreview = null;
      scheduleSave();
    });
  }
  const usb = quickCard("USB reporting", "Check polling rate", () => openView("polling"));
  const choices = state.rates.map(id => [id, hwRateNames[id]]);
  if (!state.rates.includes(state.rate)) choices.push([state.rate, hwRateNames[state.rate] || "Current setting"]);
  const rate = hwSelect(usb, "Polling rate", "quickRate", choices, state.rate);
  const rateHelp = hwNode("small", usb, "How often the keyboard reports input. Applies to every profile.", "setting-help");
  rateHelp.id = "quickRateHelp";
  rate.setAttribute("aria-describedby", rateHelp.id);
  rate.onchange = () => {
    if (+rate.value === state.rate) delete draft.quickRate;
    else draft.quickRate = +rate.value;
    scheduleSave();
  };
  checkPollingRate(state.rate);

}
async function saveQuickLight() {
  if (!draft.quickLight) return;
  const values = draft.quickLight;
  await api("hw_light_base", {area:0, original:quickState.base, values});
  recordDelta(["lighting","0","base"], quickState.base, values);
  quickState.base = values;
  delete draft.quickLight;
  brightnessPreview = null;
  updateRgbCaption();
}
function renderStripColors(strip, colors) {
  Array.from(strip.children).forEach((pixel, i) => {
    if (pixel.dataset.rgb !== colors[i]) {
      pixel.style.backgroundColor = colors[i];
      pixel.dataset.rgb = colors[i];
    }
  });
}
function hwStrip(parent) {
  const strip = hwNode("div", parent);
  strip.id = "hwStrip";
  strip.setAttribute("aria-label", "Live underglow LEDs");
  strip.style.cssText =
    "display:grid;grid-template-columns:repeat(38,1fr);gap:1px;margin:8px 0;height:8px;border-radius:3px;overflow:hidden";
  for (let i = 0; i < 38; i++) hwNode("i", strip);
  if (rgbFrames[1]) renderStripColors(strip,rgbFrames[1].colors);
  hwButton(parent, "Pause preview", toggleRgbPreview).id = "stripPause";
  hwNode("small", parent, "", "hint").id = "stripCaption";
  updateRgbCaption();
}
function canLeaveSwitchCalibration() {
  const finish = $("hwCalibrate");
  if (tab !== "switches" || finish?.dataset.active !== "true") return true;
  notice("Finish calibration before switching screens or profiles.");
  finish.focus();
  return false;
}
async function hardwareRender() {
  const generation = ++hardwareView,
    page = tab,
    host = $("fields");
  clearTimeout(hardwareCalibrationTimer);
  const customPage = page === "lighting";
  const positions = selectedKeys().map(([row, col]) => [row, col]);
  const action = { lighting: "hw_light", device: "hw_general", switches: "hw_device" }[page];
  const state = await api(action, { led: hardwareStripLed, positions });
  if (generation !== hardwareView || tab !== page || !board) return;
  host.replaceChildren();
  const form = hwNode("form", host);
  form.className = customPage ? "hw-layout rgb-workbench" : "hw-layout " + (page === "device" ? "device-settings" : "switch-settings");
  form.onsubmit = (event) => event.preventDefault();
  form.noValidate = false;
  const commits = (hardwareEdits = new Map());
  function updateDirty() {
    if (commits.size || form.querySelector(".hw-hex:invalid")) draft.hardware = true;
    else delete draft.hardware;
  }
  form.addEventListener("input", (event) => {
    if (event.target.classList.contains("hw-hex")) {
      updateDirty();
      scheduleSave();
    }
  });
  function addChange(id, changed, describe, commit, control) {
    if (changed) commits.set(id, {describe, commit, control});
    else commits.delete(id);
    updateDirty();
    scheduleSave();
  }
  async function applySelected(baselines, value, action, property) {
    let done = 0;
    for (const [row, col] of positions) {
      const pos = row + "-" + col;
      if (baselines[pos] === value) continue;
      try {
        await api(action, { row, col, original: baselines[pos], [property]: value });
      } catch (error) {
        throw Error(done + " key changes verified. " + error.message);
      }
      if (action === "hw_led") recordDelta(["lighting", "0", "custom", pos], baselines[pos], value);
      if (action === "hw_switch") recordDelta(["switches", pos], baselines[pos], value);
      baselines[pos] = value;
      done++;
    }
  }
  if (customPage) {
    const areaItems = Object.keys(board.effects).map((a) => [+a, a === "0" ? "Key backlight" : "Underglow"]);
    const zoneName = area === 0 ? "Key backlight" : "Underglow";
    const profileZone = () => profileLabel(board.profile) + " · " + zoneName + " · ";
    const zone = hwSelect(form, "Lighting zone", "area", areaItems, area);
    zone.parentElement.classList.add("rgb-zone");
    const modes = hwNode("div", zone.parentElement, undefined, "lighting-modes");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "Lighting controls");
    for (const [paint, name] of [[false, "Effects"], [true, area === 0 ? "Per-key colors" : "Individual LEDs"]]) {
      const button = hwButton(modes, name, () => {
        if (lightingPaint === paint) return;
        navigate(async () => {
          lightingPaint = paint;
          await read();
          $("fields").querySelector(".lighting-modes [aria-pressed=true]")?.focus({preventScroll:true});
        });
      });
      button.setAttribute("aria-pressed", String(paint === lightingPaint));
    }
    const brightness = hwRange(zone.parentElement, "Brightness", "brightness", state.base[2]);
    brightness.parentElement.hidden = lightingPaint;
    hwNode("p", zone.parentElement, "Effects and brightness follow this profile. Individual key and underglow colors are shared across profiles.", "hint rgb-scope-note");
    const colorCard = hwCard(form, "Effect color");
    colorCard.classList.add("rgb-color");
    const effectsCard = hwCard(form, "Lighting effect");
    const lightCard = hwCard(form, "LED banks");
    const paintCard = hwCard(form, area === 0 ? "Per-key color" : "Individual LED color");
    paintCard.id = "individualLighting";
    for (const card of [colorCard, effectsCard, lightCard]) card.hidden = lightingPaint;
    paintCard.hidden = !lightingPaint;
    paintCard.classList.add("rgb-individual");


    zone.onchange = () => {
      const next = Number(zone.value);
      zone.value = area;
      navigate(async () => {
        area = next;
        await read();
      });
    };
    if (area === 1) hwStrip(zone.parentElement);
    const base = state.base;
    const modeItems = Array.from({ length: board.effects[area] }, (_, i) => [i, effectName(i, area)]);
    const effect = hwSelect(effectsCard, "Effect", "effect", modeItems, base[1]);
    if (hasEffectSamples(area)) effectGallery(effectsCard, effect, selectValue);
    else hwNode("p", effectsCard, "No recorded previews for this zone and firmware.", "hint");
    const powerItems = powerChoices(state.dual);
    const bank = hwSelect(lightCard, "LED power", "hwPower", powerItems, base[0]);
    bank.parentElement.classList.add("hw-native-choice");
    const switches = hwNode("div", lightCard, undefined, "hw-toggle-group");
    switches.setAttribute("role", "group");
    switches.setAttribute("aria-label", "LED power");
    for (const [bit, title] of state.dual
      ? [
          [2, "Upper LEDs"],
          [1, "Lower LEDs"],
        ]
      : [[1, "Underglow LEDs"]]) {
      const btn = hwButton(switches, title, () => {
        const mask = Number(bank.value);
        selectValue(bank, state.dual && hardwareBanksLinked ? (mask & bit ? 0 : 3) : mask ^ bit);
      });
      btn.dataset.bit = bit;
      btn.id = "hwBank" + bit;
    }
    if (state.dual) {
      const linked = hwButton(lightCard, "Switch both banks together", () => {
        hardwareBanksLinked = !hardwareBanksLinked;
        linked.setAttribute("aria-pressed", String(hardwareBanksLinked));
      });
      linked.setAttribute("aria-pressed", String(hardwareBanksLinked));
    }

    const visibility = hwNode("p", lightCard, undefined, "hw-visibility");
    const speed = hwRange(effectsCard, "Animation speed", "speed", base[3]);
    const direction = hwSelect(
      effectsCard,
      "Direction",
      "hwDirection",
      [
        [0, "Forward"],
        [1, "Reverse"],
      ],
      base[4],
    );
    const slots = Array.from({ length: 8 }, (_, i) => [i, "Color " + (i + 1)]);
    const slot = hwSelect(colorCard, "Palette slot", "hwSlot", slots, base[5]);
    slot.parentElement.classList.add("hw-native-choice");
    const colors = hwNode("div", colorCard, undefined, "hw-swatches");
    colors.setAttribute("role", "group");
    colors.setAttribute("aria-label", "Active effect color");
    const paletteColor = (i) => "#" + hwHex(state.palette.slice(i * 4, i * 4 + 3).reverse());
    const paletteChanges = new Map();
    const colorAt = (i) => paletteChanges.get(i) ?? paletteColor(i);
    for (const [i, title] of slots) {
      const btn = hwButton(colors, "", () => selectValue(slot, i));
      btn.className = "hw-swatch";
      btn.id = "hwSwatch" + i;
      btn.value = i;
      btn.setAttribute("aria-label", title);
      btn.title = title;
    }
    const picker = hwColor(colorCard, "Active color", "hwPaletteColor", colorAt(+slot.value));
    const syncRainbow = rainbowOption(picker);
    const plane = hwPalettePlane(picker, colors);
    const controls = [bank, effect, brightness, speed, direction, slot];
    function selectValue(input, value) {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function repaint() {

      for (const btn of switches.children)
        btn.setAttribute("aria-pressed", String(Boolean(Number(bank.value) & Number(btn.dataset.bit))));
      for (const btn of colors.children) {
        const i = Number(btn.value),
          hex = colorAt(i),
          rainbow = hex === "#000000" && i === 0;
        btn.style.setProperty(
          "--swatch-fill",
          rainbow ? "linear-gradient(110deg,#da4e70,#ffa636,#55bf85,#507dec,#b26be6)" : hex,
        );
        btn.setAttribute("aria-pressed", String(btn.value === slot.value));
        btn.title = "Color " + (i + 1) + " · " + (rainbow ? "Rainbow" : hex.toUpperCase());
        btn.setAttribute("aria-label", btn.title);
      }
      plane.showRainbow(syncRainbow(+slot.value));
      picker.labels[0].textContent = "Color " + (+slot.value + 1);
      visibility.textContent =
        Number(bank.value) === 0
          ? "LED power is off. Enable a bank to see this zone."
          : Number(brightness.value) === 0
            ? "Brightness is at zero. Raise it to see the LEDs."
            : (state.dual
                ? Number(bank.value) === 3
                  ? "Both banks on"
                  : Number(bank.value) === 2
                    ? "Upper LEDs on"
                    : "Lower LEDs on"
                : "Underglow on") +
              " · " +
              brightness.value +
              "% brightness";
    }
    function stageBase() {
      const desired = controls.map((el) => Number(el.value));
      const changedControls = controls.filter((_, i) => desired[i] !== base[i]);
      let control = changedControls[0]?.id;
      if (control === bank.id) {
        const changedBanks = desired[0] ^ base[0];
        control = [...switches.children].find(btn => changedBanks & Number(btn.dataset.bit))?.id;
      }
      if (control === slot.id) control = "hwSwatch" + desired[5];
      if (slot.value !== picker.dataset.slot) {
        picker.dataset.slot = slot.value;
        picker.value = colorAt(+slot.value);
        picker.syncHex();
        plane.sync();
      }
      repaint();
      addChange(
        "base",
        changedControls.length,
        () => profileZone() + changedControls.map(recoveryField).join(", "),
        async () => {
          await api("hw_light_base", { original: base, values: desired });
          recordDelta(["lighting", String(area), "base"], base, desired);
          state.base.splice(0, 6, ...desired);
        },
        control,
      );
    }
    controls.forEach((el) => el.addEventListener("change", stageBase));
    brightness.addEventListener("input", repaint);
    picker.dataset.slot = slot.value;
    picker.onchange = () => {
      picker.syncHex();
      const i = +slot.value;
      if (picker.value === paletteColor(i)) paletteChanges.delete(i);
      else paletteChanges.set(i, picker.value);
      repaint();
      addChange("palette", paletteChanges.size > 0,
        () => profileZone() + Array.from(paletteChanges, ([idx,rgb]) => "Color " + (idx + 1) + " " + rgb).join(", "), async () => {
        for (const [idx, color] of paletteChanges) {
          await api("hw_light_palette", { slot: idx, color, original: state.palette });
          const previous = state.palette.slice();
          state.palette.splice(
            idx * 4,
            3,
            ...color
              .slice(1)
              .match(/../g)
              .map((v) => parseInt(v, 16))
              .reverse(),
          );
          recordDelta(["lighting", String(area), "palette"], previous, state.palette);
          paletteChanges.delete(idx);
        }
      }, picker.id + "Hex");
    };
    repaint();
    hwNode(
      "p",
      colorCard,
      "Selecting a swatch applies it to this effect.",
      "hint",
    );
    const advancedColor = hwNode("details", colorCard);
    hwNode("summary", advancedColor, "Color correction");
    hwNode("p", advancedColor, "Adjust the red, green and blue balance for this lighting zone.", "hint");
    const correction = hwColor(advancedColor, "RGB balance", "hwCorrection", "#" + hwHex(state.correction));
    correction.onchange = () => {
      const color = correction.value;
      correction.syncHex();
      addChange("correction", color !== "#" + hwHex(state.correction), () => profileZone() + recoveryField(correction), async () => {
        await api("hw_light_correction", { color, original: state.correction });
        const previous = state.correction;
        state.correction = color
          .slice(1)
          .match(/../g)
          .map((v) => parseInt(v, 16));
        recordDelta(["lighting", String(area), "correction"], previous, state.correction);
      }, correction.id);
    };
    if (area === 1) {
      const led = hwSelect(
        paintCard,
        "Strip LED",
        "hwLed",
        Array.from({ length: 38 }, (_, i) => [i, "LED " + (i + 1)]),
        hardwareStripLed,
      );
      led.onchange = () => {
        const next = +led.value;
        led.value = hardwareStripLed;
        navigate(async () => {
          hardwareStripLed = next;
          await hardwareRender();
        });
      };
    }
    const target =
      area === 1
        ? "LED " + (hardwareStripLed + 1)
        : positions.length === 1
          ? physical()
          : positions.length + " keys";
    const overrides = () => (area === 1 ? [state.custom] : Object.values(state.overrides));
    const mixed = new Set(overrides()).size > 1;
    const choices = [
      [0, "Follow lighting effect"],
      [1, "Use custom color"],
    ];
    if (mixed) choices.unshift([-1, "Mixed colors"]);
    const paintMode = hwSelect(
      paintCard,
      target,
      "hwOverride",
      choices,
      mixed ? -1 : state.custom === null ? 0 : 1,
    );
    const paint = hwColor(paintCard, "Override color", "hwPaintColor", state.custom || "#ffffff");
    paintMode.disabled = area === 0 && !positions.length;
    paint.disabled = paintMode.disabled;
    paint.nextElementSibling.disabled = paint.disabled;
    const paintHint = hwNode("p", paintCard, undefined, "hint");
    const paintHelp = () => {
      paintHint.textContent = paintMode.disabled
        ? "Select at least one key on the keyboard to paint it."
        : paintMode.value === "0"
          ? "Pick a color to override the effect on " + target + "."
          : paintMode.value === "1"
            ? "This selection uses its own color. Choose Follow lighting effect to clear the override."
            : "The selected keys use different colors.";
    };
    function stagePaint() {
      const color = paintMode.value === "1" ? paint.value : null;
      paintHelp();
      addChange("paint", paintMode.value !== "-1" && overrides().some((v) => v !== color),
        () => ["All profiles",zoneName,target,color || "Follow lighting effect"].join(" · "), async () => {
        if (area === 1) {
          await api("hw_led", { led: hardwareStripLed, color, original: state.custom });
          recordDelta(["lighting", "1", "custom", String(hardwareStripLed)], state.custom, color);
        }
        else await applySelected(state.overrides, color, "hw_led", "color");
        state.custom = color;
      });
    }
    paintMode.onchange = stagePaint;
    paint.onchange = () => {
      paint.syncHex();
      paintMode.value = "1";
      stagePaint();
    };
    paintHelp();
    hwButton(paintCard, "Clear zone overrides…", () =>
      navigate(async () => {
        if (!window.confirm("Clear all custom colors in this zone and let its effect color every LED?"))
          return;
        let count;
        clearingOverrideZone = zoneName;
        try {
          count = await api("hw_light_clear", { confirmed: true });
        } finally {
          clearingOverrideZone = "";
        }
        await hardwareRender();
        notice(count + " custom color overrides cleared");
      }),
    );
    const sync = hwCard(form, "RGB sync", true),
      syncApp = hwNode("a", sync, "Open EchoRGB");
    syncApp.href = "https://lighting.xsyd.top/";
    syncApp.target = "_blank";
    syncApp.rel = "noopener noreferrer";
  } else if (page === "device") {
    hwNode("p", form, "These settings apply to every onboard profile.", "settings-scope hw-wide");
    const choices = {
      rate: ["USB polling rate", state.rates.map((v) => [v, hwRateNames[v]]),
        "Choose how often the keyboard can report input over USB. Changing the rate may briefly reconnect it."],
      system: [
        "Operating system layout",
        [
          [0, "Windows"],
          [1, "macOS"],
        ],
        "Select the key mappings and Fn layers for your operating system.",
      ],
      sleep: ["Backlight sleep timer", hwSleepMinutes.map((m) => [m, m ? m + " min" : "Never"]),
        "Turn off the lighting after this much inactivity."],
      shake: [
        "Switch stabilization",
        [
          [1, "On"],
          [0, "Off"],
        ],
        "Enable the keyboard's filter for small fluctuations in switch position.",
      ],
    };
    for (const [name, [title, items, description]] of Object.entries(choices)) {
      if (!items.some(([v]) => v === state[name])) items.push([state[name], "Current value (" + state[name] + ")"]);
      const section = hwNode("div", form, undefined, "hw-card hw-wide device-setting");
      let el;
      if (name === "shake" && [0, 1].includes(state[name])) {
        const row = hwNode("div", section, undefined, "field");
        hwNode("label", row, title).htmlFor = "hw-shake";
        el = hwNode("input", row);
        el.id = "hw-shake";
        el.type = "checkbox";
        el.setAttribute("role", "switch");
        el.checked = Boolean(state[name]);
      } else {
        el = hwSelect(section, title, "hw-" + name, items, state[name]);
      }
      const hint = hwNode("p", section, description, "hint");
      hint.id = el.id + "-help";
      el.setAttribute("aria-describedby", hint.id);
      if (name === "rate") hwButton(section, "Check polling rate", () => openView("polling"));
      el.onchange = () => {
        const value = Number(el.type === "checkbox" ? el.checked : el.value);
        addChange(name, value !== state[name], () => "Keyboard-wide · " + recoveryField(el), async () => {
          if (name === "rate") return writePollingRate(state, value);
          await api("hw_global", { name, value, original: state[name] });
          state[name] = value;
          if (name === "system") {
            board.shortcutKeys = await api("shortcuts");
            showShortcuts();
          }
        });
      };
    }
    checkPollingRate(state.rate);
    const restore = hwNode("details", form);
    restore.className = "hw-card hw-wide device-restore";
    hwNode("summary", restore, "Restore factory settings");
    const scope = hwSelect(
      restore,
      "Reset scope",
      "hwScope",
      [
        ["", "Choose what to reset"],
        [0, "Entire keyboard"],
        [1, "Switch calibration"],
        [2, "Actuation and Rapid Trigger"],
        [3, "Lighting"],
        [4, "Key mappings"],
        [5, "Advanced keys"],
        [6, "Macros"],
        [7, "Switch presets"],
      ],
      "",
    );
    hwNode(
      "p",
      restore,
      "Back up the affected profiles before resetting. Calibration and device-wide preferences must be set up again after a reset that clears them.",
      "hint",
    );
    const reset = hwButton(restore, "Restore defaults…", () =>
      navigate(async () => {
        const meaning = scope.selectedOptions[0].text;
        if (!scope.value) return;
        if (window.prompt('Type RESET to restore defaults for "' + meaning + '".') !== "RESET") return;
        await api("hw_reset", { scope: Number(scope.value), confirmation: "RESET" });
        draft = {};
        offline("Factory reset acknowledged. Reconnecting to the keyboard.");
      }),
    );
    reset.disabled = true;
    scope.onchange = () => { reset.disabled = !scope.value; };
  } else {
    const switches = hwCard(form, "Installed switch", true);
    const parsedPresets = Object.entries(state.presets).map(([hex, name]) => parseSwitchPreset(hex, name));
    const presetByHex = new Map(parsedPresets.map((item) => [item.hex, item]));
    const switchItems = hwPresets(state.presets),
      currentPresets = Object.values(state.switches);
    const mixed = new Set(currentPresets).size > 1;
    if (mixed) switchItems.unshift(["mixed", "Mixed switch presets"]);
    const summary = hwNode("div", switches, undefined, "switch-summary");
    const renderSwitchSummary = (activeHex) => {
      summary.replaceChildren();
      if (!positions.length) {
        hwNode("p", summary, "Select one or more keys on the keyboard map to inspect or change their switch preset.", "hint");
        return;
      }
      const info = activeHex && activeHex !== "mixed" ? presetByHex.get(activeHex) : null;
      const head = hwNode("div", summary, undefined, "switch-summary-head");
      const titleWrap = hwNode("div", head);
      hwNode("strong", titleWrap, info ? info.label : "Mixed switch presets");
      if (info?.original) hwNode("span", titleWrap, "Original catalog: " + info.original, "switch-original");
      const badges = hwNode("div", head, undefined, "switch-badges");
      if (info) hwNode("span", badges, info.travel.toFixed(2) + " mm travel", "switch-badge");
      if (positions.length === 1 && typeof state.calibrated === "boolean") {
        const calBadge = hwNode("span", badges, state.calibrated ? "Calibrated" : "Needs calibration", "switch-badge");
        calBadge.dataset.state = state.calibrated ? "ok" : "warn";
      }
    };
    renderSwitchSummary(mixed ? "mixed" : currentPresets[0]);
    const switchSelect = hwSelect(
      switches,
      positions.length === 1 ? "Preset for " + physical() : "Preset for " + positions.length + " keys",
      "hwSwitch",
      switchItems,
      mixed ? "mixed" : currentPresets[0],
    );
    for (const option of switchSelect.options) {
      const catalogName = state.presets[option.value];
      if (catalogName) option.title = catalogName;
    }
    switchSelect.disabled = !positions.length || state.calibrating;
    let syncSwitchList = () => {};
    switchSelect.onchange = () => {
      const value = switchSelect.value;
      renderSwitchSummary(value);
      syncSwitchList();
      addChange(
        "switch",
        value !== "mixed" && Object.values(state.switches).some((s) => s !== value),
        () => profileLabel(board.profile) + " · " + recoveryField(switchSelect),
        async () => {
          const changedSelected = state.switches[posId(key)] !== value;
          await applySelected(state.switches, value, "hw_switch", "preset");
          if (changedSelected) state.calibrated = false;
          const mixedOpt = switchSelect.querySelector('option[value="mixed"]');
          if (mixedOpt) mixedOpt.remove();
          renderSwitchSummary(value);
          syncSwitchList();
        },
        "hwSwitch",
      );
    };
    if (parsedPresets.length > 1) {
      const finder = hwNode("div", switches, undefined, "switch-finder");
      const search = hwNode("input", finder);
      search.id = "switchSearch";
      search.type = "search";
      search.value = switchSearchQuery;
      search.placeholder = "Search switches by English name, brand, or Chinese name…";
      search.setAttribute("aria-label", "Filter switch presets");
      const knownGroups = ["Gateron", "TTC", "Jiang Wan", "Other"];
      const presentBrands = knownGroups.filter((brand) => parsedPresets.some((p) => p.brand === brand));
      const brandChoices = ["All", ...presentBrands];
      if (!brandChoices.includes(switchBrandFilter)) switchBrandFilter = "All";
      const brandBar = hwNode("div", finder, undefined, "switch-brands");
      brandBar.setAttribute("role", "group");
      brandBar.setAttribute("aria-label", "Filter switches by catalog group");
      const list = hwNode("div", finder, undefined, "switch-list");
      list.setAttribute("role", "radiogroup");
      list.setAttribute("aria-label", "Switch presets");
      const countLine = hwNode("p", finder, "", "hint switch-count");
      const renderList = () => {
        switchSearchQuery = search.value;
        const q = search.value.trim().toLowerCase();
        for (const btn of brandBar.children) btn.setAttribute("aria-pressed", String(btn.dataset.brand === switchBrandFilter));
        list.replaceChildren();
        const matches = parsedPresets.filter((item) => {
          if (switchBrandFilter !== "All" && item.brand !== switchBrandFilter) return false;
          return !q || item.searchText.includes(q);
        });
        for (const item of matches) {
          const btn = hwButton(list, "", () => {
            if (switchSelect.disabled || switchSelect.value === item.hex) return;
            switchSelect.value = item.hex;
            switchSelect.dispatchEvent(new Event("change", { bubbles: true }));
          });
          btn.className = "switch-item";
          btn.setAttribute("role", "radio");
          btn.dataset.hex = item.hex;
          btn.disabled = switchSelect.disabled;
          const selected = switchSelect.value === item.hex;
          btn.setAttribute("aria-checked", String(selected));
          btn.tabIndex = -1;
          const top = hwNode("span", btn, undefined, "switch-item-top");
          hwNode("strong", top, item.model);
          hwNode("span", top, item.travel.toFixed(2) + " mm", "switch-item-travel");
          const sub = hwNode("span", btn, undefined, "switch-item-sub");
          hwNode("span", sub, item.brand);
          if (item.original) {
            sub.append(document.createTextNode(" · "));
            const orig = hwNode("span", sub, item.original);
            orig.lang = "zh-Hans";
          }
        }
        const focusable = list.querySelector('[aria-checked="true"]') || list.firstElementChild;
        if (focusable) focusable.tabIndex = 0;
        countLine.textContent = matches.length === 0
          ? "No switches match your filter."
          : "Showing " + matches.length + " of " + parsedPresets.length + " supported switches.";
      };
      list.onfocusin = (event) => {
        const btn = event.target.closest(".switch-item");
        if (!btn) return;
        const prev = list.querySelector('.switch-item[tabindex="0"]');
        if (prev) prev.tabIndex = -1;
        btn.tabIndex = 0;
      };
      list.onkeydown = (event) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        const items = Array.from(list.children);
        const index = items.indexOf(event.target.closest(".switch-item"));
        if (index < 0 || !items.length) return;
        event.preventDefault();
        const cols = Math.max(1, getComputedStyle(list).gridTemplateColumns.split(" ").length);
        const nextIdx = {
          ArrowLeft: index - 1,
          ArrowRight: index + 1,
          ArrowUp: index - cols,
          ArrowDown: index + cols,
          Home: 0,
          End: items.length - 1,
        }[event.key];
        const target = items[Math.max(0, Math.min(nextIdx, items.length - 1))];
        if (target) {
          target.focus();
          if (!target.disabled) target.click();
        }
      };
      syncSwitchList = () => {
        for (const btn of list.children) {
          const checked = btn.dataset.hex === switchSelect.value;
          btn.setAttribute("aria-checked", String(checked));
          btn.tabIndex = checked ? 0 : -1;
        }
        if (!list.querySelector('.switch-item[tabindex="0"]') && list.firstElementChild) {
          list.firstElementChild.tabIndex = 0;
        }
      };
      if (brandChoices.length > 2) {
        for (const brand of brandChoices) {
          const b = hwButton(brandBar, brand, () => {
            switchBrandFilter = brand;
            renderList();
          });
          b.dataset.brand = brand;
        }
      } else brandBar.hidden = true;
      search.oninput = renderList;
      renderList();
    }
    hwNode(
      "p",
      switches,
      state.calibrating
        ? "Finish calibration below before changing switch presets."
        : "Select keys on the layout, then match their preset to the physical switch installed on your board. Changing a preset clears calibration for those keys—run calibration below afterwards for accurate travel readings.",
      "hint",
    );
    const calibration = hwCard(form, "Keyboard calibration", true);
    const line = hwNode(
      "p",
      calibration,
      state.calibrating
        ? "Press each installed key all the way down and release it. Calibrated keys highlight in green on the map."
        : "Release all keys before starting. Then fully press and release each installed key and choose Finish calibration.",
      "hint",
    );
    const calProgressWrap = hwNode("div", calibration, undefined, "cal-progress");
    calProgressWrap.hidden = !state.calibrating;
    const calBar = hwNode("div", calProgressWrap, undefined, "cal-progress-bar");
    calBar.setAttribute("role", "progressbar");
    calBar.setAttribute("aria-label", "Calibration progress");
    calBar.setAttribute("aria-valuemin", "0");
    calBar.setAttribute("aria-valuemax", "100");
    calBar.setAttribute("aria-valuenow", "0");
    const calBarFill = hwNode("div", calBar, undefined, "cal-progress-fill");
    const calLabel = hwNode("span", calProgressWrap, "Reading calibration progress…", "hint");
    const calibrationButton = hwButton(calibration, state.calibrating ? "Finish calibration" : "Start calibration", () =>
      navigate(async () => {
        if (
          !state.calibrating &&
          !window.confirm(
            "Start calibration for the whole keyboard? Release all keys first, then press each installed key fully and release it. Finish calibration here.",
          )
        )
          return;
        await api("hw_calibration", { enter: !state.calibrating });
        draft = {};
        await hardwareRender();
        notice(state.calibrating ? "Calibration finished" : "Calibration started");
        if (state.calibrating)
          document.querySelectorAll(".key.calibrated-new").forEach((el) => {
            el.classList.remove("calibrated-new");
          });
      }),
    );
    calibrationButton.id = "hwCalibrate";
    calibrationButton.dataset.active = String(state.calibrating);
    if (state.calibrating) {
      const update = async () => {
        if (!board || tab !== "switches" || generation !== hardwareView) return;
        try {
          const report = await api("hw_calibration_status");
          if (generation !== hardwareView || tab !== "switches") return;
          const states = Object.values(report.status);
          const fresh = states.filter((v) => v === 2).length,
            stored = states.filter((v) => v === 1).length;
          const total = Math.max(1, states.length);
          const pct = Math.round(((fresh + stored) / total) * 100);
          calBarFill.style.width = pct + "%";
          calBar.setAttribute("aria-valuenow", String(pct));
          calLabel.textContent = (fresh + stored) + " / " + states.length + " keys calibrated (" + fresh + " new this session)";
          line.textContent =
            fresh +
            " new · " +
            stored +
            " previously calibrated · " +
            (states.length - fresh - stored) +
            " uncalibrated. " +
            physical() +
            " reads " +
            (report.travel / 1000).toFixed(3) +
            " mm, ADC " +
            report.adc +
            ".";
          document.querySelectorAll(".key").forEach((el) => {
            el.classList.toggle("calibrated-new", report.status[el.dataset.pos] === 2);
          });
          hardwareCalibrationTimer = setTimeout(update, 350);
        } catch (e) {
          notice(e.message);
        }
      };
      hardwareCalibrationTimer = setTimeout(update, 100);
    }
  }
}
