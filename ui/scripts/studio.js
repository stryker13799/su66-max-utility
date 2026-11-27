"use strict";
const $ = (id) => document.getElementById(id);
const names = new Map(
  Object.entries({
    40: "Enter",
    41: "Esc",
    42: "Backspace",
    43: "Tab",
    44: "Space",
    45: "-",
    46: "=",
    47: "[",
    48: "]",
    49: "\\",
    51: ";",
    52: "'",
    53: "`",
    54: ",",
    55: ".",
    56: "/",
    57: "Caps",
    70: "PrtSc",
    71: "ScrLk",
    72: "Pause",
    73: "Insert",
    74: "Home",
    75: "PgUp",
    76: "Del",
    77: "End",
    78: "PgDn",
    79: "→",
    80: "←",
    81: "↓",
    82: "↑",
    224: "L Ctrl",
    225: "L Shift",
    226: "L Alt",
    227: "Win",
    228: "R Ctrl",
    229: "R Shift",
    230: "R Alt",
    231: "R Win",
    61697: "Fn",
  }).map(([code, name]) => [Number(code), name]),
);
for (let i = 0; i < 26; i++) names.set(4 + i, String.fromCharCode(65 + i));
for (let i = 0; i < 10; i++) names.set(30 + i, String((i + 1) % 10));
for (let i = 0; i < 12; i++) {
  names.set(58 + i, "F" + (1 + i));
  names.set(104 + i, "F" + (13 + i));
}
const mods = ["Ctrl", "Shift", "Alt", "Win"];
function label(code) {
  if (names.has(code)) return names.get(code);
  if (code >= 0x1100 && code <= 0x1fff && names.has(code & 255)) {
    return [...mods.filter((_, i) => code & (1 << (i + 8))), names.get(code & 255)].join(" + ");
  }
  return "HID " + code;
}
const units = {
  42: 2,
  43: 1.5,
  49: 1.5,
  57: 1.75,
  40: 2.25,
  225: 2,
  229: 1,
  224: 1.25,
  226: 1.25,
  227: 1.25,
  44: 2,
};
const extras = {
  0: "Disabled",
  1: "Pass through",
  50: "Non-US #",
  83: "Num Lock",
  84: "Numpad /",
  85: "Numpad *",
  86: "Numpad -",
  87: "Numpad +",
  88: "Numpad Enter",
  99: "Numpad .",
  100: "Non-US \\",
  101: "Menu",
  102: "Power",
  103: "Numpad =",
  8425: "Volume up",
  8426: "Volume down",
  8418: "Mute",
  8397: "Play / pause",
  8373: "Next track",
  8374: "Previous track",
  62215: "Toggle keyboard lighting",
  62208: "Next lighting effect",
  62210: "Brightness up",
  62211: "Brightness down",
  62212: "Increase effect speed",
  62213: "Decrease effect speed",
  16640: "Left mouse button",
  16896: "Right mouse button",
  17152: "Middle mouse button",
  61957: "Activate profile 1",
  61958: "Activate profile 2",
  61959: "Activate profile 3",
  61960: "Activate profile 4",
  61953: "Windows layout",
  61954: "Mac layout",
  61697: "Fn 1",
  61698: "Fn 2",
  61699: "Fn 3",
};
Object.entries(extras).forEach(([n, s]) => names.set(+n, s));
for (let i = 0; i < 10; i++) names.set(89 + i, "Numpad " + ((i + 1) % 10));
const titles = {
  quick: "Quick Settings",
  tuning: "Actuation Point",
  rt: "Rapid Trigger",
  remap: "Remap",
  lighting: "RGB Settings",
  advanced: "Advanced Keys",
  macros: "Macros",
  device: "General settings",
  switches: "Switch selector",
  polling: "Polling rate test",
  updates: "Updates",
  interface: "Interface",
  profiles: "My Profiles",
  gamepad: "Gamepad",
  tester: "Input Tester",
};
let board = null,
  key = [2, 2, 26],
  tab = readPreference("startup", ["quick", "profiles", "lighting", "tuning", "rt"]),
  area = 0,
  original = "",
  draft = {},
  busy = false;
let layer = 0,
  remapSystem = null,
  selection = new Set(["2-2"]),
  snapshots = {},
  layerMap = {},
  lastFrame = 0;
const keyTabs = new Set(["quick", "tuning", "rt", "remap", "advanced"]);
const bulkTab = () =>
  ["quick", "tuning", "rt", "remap", "switches"].includes(tab) || (tab === "lighting" && area === 0);
const posId = (k) => k[0] + "-" + k[1];
const selectedKeys = () => board?.keys.filter((k) => selection.has(posId(k))) || [];
const profileLabel = (i) => {
  const n = board.names?.[i];
  return !n || /^配置[一二三四]$/.test(n) ? "Profile " + (i + 1) : i + 1 + " · " + n;
};
let context = 0,
  travelSettings = null,
  lastConnect = 0,
  autoReason = "";
const undoLog = [],
  redoLog = [];
let pendingHistory = null,
  recordingHistory = true;
let externalProfile = null;
let editDeltas = [];
function recordDelta(path, before, after, system = null) {
  if (recordingHistory && busy && JSON.stringify(before) !== JSON.stringify(after)) {
    editDeltas.push({ path, before: structuredClone(before), after: structuredClone(after), system });
  }
}
function pushHistory(entry) {
  undoLog.push(entry);
  if (undoLog.length > 8) undoLog.shift();
  redoLog.length = 0;
}
const profileEdits = new Set([
  "save",
  "advanced_save",
  "hw_light_clear",
  "profile_import",
]);
const bytes = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
const u16 = (p, n) => p[n] | (p[n + 1] << 8);
const changed = () => Object.keys(draft).length > 0;
const physical = () =>
  key[2] === 44
    ? { 4: "Left space", 6: "Center space", 8: "Right space" }[key[1]] || "Space"
    : label(key[2]);
const options = (entries) => entries.map(([v, n]) => new Option(n, v));
function notice(text) {
  $("message").textContent = text;
}
let saveTimer,
  saving = false,
  saveError = "",
  activeJob = null;
const advancedModes = [
  "No binding",
  "Dynamic Keystroke",
  "Multi-point trigger",
  "Mod Tap",
  "Toggle key",
  "End trigger",
  "SOCD / Snappy Tappy",
  "Rapid Switch / Rappy Snappy",
];
let bindingEditor;
function editorValid() {
  return !$("fields").querySelector(":invalid") && (!["advanced", "macros"].includes(tab) || bindingEditor?.editorReady());
}
function scheduleSave(delay = 240) {
  clearTimeout(saveTimer);
  saveError = "";
  syncControls();
  if (changed() && editorValid()) {
    saveTimer = setTimeout(() => {
      if (!busy && board && changed() && editorValid()) job(saveEdits);
    }, delay);
  }
}
function showShortcuts() {
  board.shortcuts = {};
  for (const [slot, fn, code, col] of board.shortcutKeys || []) {
    const name =
      code === 44 ? { 4: "Left space", 6: "Center space", 8: "Right space" }[col] || "Space" : label(code);
    (board.shortcuts[slot] ||= []).push(["", "Fn + ", "Fn 2 + ", "Fn 3 + "][fn] + name);
  }
  window.refreshShell?.();
}
let savedFeedbackTimer;
function syncControls() {
  const state = !board
    ? "offline"
    : saving
      ? "saving"
      : saveError
        ? "error"
        : changed()
          ? "pending"
          : "saved";
  const status = $("saveStatus");
  if (status) {
    status.dataset.state = state;
    const text = {
      offline: "Offline",
      saving: "Saving…",
      error: "Couldn’t save",
      pending: "Editing",
      saved: savedFeedbackTimer ? "Saved to keyboard" : "Connected",
    }[state];
    if (status.textContent !== text) status.textContent = text;
    status.title = saveError || text;
  }
  $("apply").disabled = busy || !board || !changed() || !editorValid();
  $("profile").disabled = busy || !board;
  $("profileShortcut").disabled = busy || !board;
  for (const slot of $("profileSlots").querySelectorAll("button")) slot.setAttribute("aria-disabled", String(busy || !board));
  $("chooseKey").disabled = busy || !board;
  $("fields").inert = busy || !board;
  $("quickHardware").inert = busy || !board;
  $("keyboard").inert = busy || !board;
  $("remapLayers").inert = busy || !board;
  $("mapTools").inert = busy || !board;
  $("matchKeys").disabled = busy || !board || !selection.size || !keyMapRecords;
  document.querySelector("nav").inert = busy || !board;
  $("apply").hidden = !saveError || !changed();
  for (const id of ["selectAll", "selectWasd", "invertSelection", "clearSelection"])
    if ($(id)) $(id).disabled = busy || !board || !bulkTab();
  if ($("reload")) $("reload").disabled = busy || !board;
  for (const [id, items] of [
    ["undo", undoLog],
    ["redo", redoLog],
  ]) {
    $(id).disabled = busy || !board || changed() || items.at(-1)?.slot !== board.profile;
  }
}
function resetGraph() {
  travelSettings = null;
  window.travelMotion?.reset();
}
function readTravelSettings(raw) {
  const p = bytes(raw);
  travelSettings = {
    max: u16(p, 23),
    mode: p[4],
    actuation: u16(p, 5),
    first: u16(p, 9),
    label: physical(),
  };
  window.travelMotion?.select(travelSettings.label);
}
function reportTravel(depth, pressed) {
  if (!travelSettings?.max) return;
  const { mode, max, label } = travelSettings;
  const field = (draft.mode ?? mode) === 0 ? "actuation" : "first";
  const edited = draft[field];
  const threshold =
    Number.isInteger(edited) && edited >= board.minimum && edited <= max ? edited : travelSettings[field];
  const preview = threshold !== travelSettings[field] || (draft.mode ?? mode) !== mode;
  window.travelMotion?.sample({ time: performance.now(), depth, pressed, label, max, threshold, preview });
}
function offline(message) {
  externalProfile = null;
  if ($("shortcutDialog").open) $("shortcutDialog").close();
  keyMapRecords = null;
  quickState = null;
  brightnessPreview = null;
  rgbPaused = false;
  rgbFrameTime = null;
  $("quickHardware").hidden = true;
  clearTimeout(saveTimer);
  saveError = "";
  board = null;
  original = "";
  draft = {};
  context++;
  undoLog.length = 0;
  redoLog.length = 0;
  pendingHistory = null;
  $("status").textContent = "Keyboard offline";
  $("status").className = "status";
  $("keyboard").innerHTML = '<div class="waiting"></div>';
  $("keyboard").firstChild.textContent = message;
  $("keyCount").textContent = "";
  $("firmware").textContent = "";
  $("profile").replaceChildren(new Option("Waiting for keyboard"));
  $("scope").textContent = "";
  $("selected").textContent = "Reconnecting automatically";
  $("fields").replaceChildren();
  notice(message);
  resetGraph();
  syncControls();
}
async function api(action, more = {}) {
  const version = context;
  const background = ["sample", "hw_frame", "tester", "telemetry", "hw_calibration_status"].includes(
    action,
  );
  if (busy && recordingHistory && profileEdits.has(action) && !pendingHistory) {
    pendingHistory = await api("profile_export");
  }
  const data = {
    session: board?.session,
    profile: board?.profile,
    row: key[0],
    col: key[1],
    target: tab,
    area,
    layer,
    ...more,
  };
  let reply;
  try {
    if (window.browserUSB) reply = await window.browserUSB.request(action,data);
    else {
      const response = await fetch("/api", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Switchboard": "1" },
      body: JSON.stringify({ action, data }),
    });
      reply = await response.json();
    }
  } catch (error) {
    const message = window.browserUSB ? error.message : "Local USB service is offline. Open SU66 Max Utility.exe to reconnect.";
    if (!background || version === context) offline(message);
    throw Error(message);
  }
  if (reply.error) {
    if (background && version !== context) throw Error(reply.error);
    if (board && Number.isInteger(reply.activeProfile)) {
      const dialog = $("shortcutDialog");
      const shortcutSaving = dialog.open && dialog.querySelector('form[method="dialog"] button').disabled;
      externalProfile = {
        slot: reply.activeProfile,
        previous: externalProfile?.previous ?? profileLabel(board.profile),
        pending: externalProfile?.pending || changed() || (dialog.open && !$("shortcutSave").disabled),
        interrupted: externalProfile?.interrupted || saving || shortcutSaving || Boolean(saveError) ||
          Boolean(pendingHistory) || action === "save_selection",
      };
      clearTimeout(saveTimer);
      pendingHistory = null;
      editDeltas = [];
      if (!busy) void job(followOnboardProfile);
      throw Error("Reading the active profile…");
    }
    if (reply.offline || reply.refresh) {
      if (reply.refresh) {
        autoReason = reply.error;
        lastConnect = 0;
      }
      offline(reply.error);
    }
    throw Error(reply.error);
  }
  return reply.value;
}
async function job(task) {
  if (busy) return;
  const focused = document.activeElement;
  const focusTab = tab;
  const refocus = focused?.closest("#keyboard, #fields, #mapTools, #remapLayers, #quickHardware");
  const navTarget = focused?.closest("nav [data-tab]");
  busy = true;
  editDeltas = [];
  let finish;
  activeJob = new Promise((resolve) => {
    finish = resolve;
  });
  context++;
  syncControls();
  try {
    await task();
  } catch (e) {
    notice(e.message);
  } finally {
    if (pendingHistory && board) {
      const before = pendingHistory;
      pendingHistory = null;
      try {
        const after = await api("profile_export");
        if (after.sourceSlot === before.sourceSlot && JSON.stringify(before) !== JSON.stringify(after)) {
          pushHistory({ slot: before.sourceSlot, before, after });
        }
      } catch (e) {
        notice(e.message);
      }
    } else if (board && editDeltas.length) pushHistory({ slot: board.profile, edits: editDeltas });
    editDeltas = [];
    busy = false;
    syncControls();
    if (((refocus && tab === focusTab) || navTarget?.dataset.tab === tab) && document.activeElement === document.body) {
      const control = focused.isConnected ? focused : focused.id ? $(focused.id) : null;
      control?.focus({ preventScroll: true });
    }
    finish();
    activeJob = null;
    if (externalProfile && board) void job(followOnboardProfile);
  }
}
function layout() {
  keyMapRecords = null;
  const root = $("keyboard");
  root.replaceChildren();
  const picker = $("chooseKey");
  picker.replaceChildren(new Option("Choose a key…", ""));
  for (let row = 1; row <= 5; row++) {
    const line = document.createElement("div");
    line.className = "keyrow";
    root.append(line);
    for (const entry of board.keys.filter((k) => k[0] === row)) {
      const [, col, code] = entry,
        button = document.createElement("button");
      button.className = "key" + (code < 30 || (code >= 30 && code <= 39) ? "" : " mod");
      button.style.setProperty("--units", units[code] || 1);
      const text = code === 44 ? { 4: "Space L", 6: "Space", 8: "Space R" }[col] || "Space" : label(code);
      button.textContent = text;
      button.title = text + " · row " + row + ", column " + col;
      button.dataset.legend = text;
      button.dataset.pos = row + "-" + col;
      picker.add(new Option(text, button.dataset.pos));
      button.onclick = (event) => {
        if (event.detail === 2 && tuningViews.has(tab) && mapControl.value !== "rgb") {
          selectMatching(button.dataset.pos);
          return;
        }
        navigate(async () => {
          const id = posId(entry);
          if (
            bulkTab() &&
            (event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              $("touchSelect")?.getAttribute("aria-pressed") === "true")
          ) {
            if (selection.has(id)) selection.delete(id);
            else selection.add(id);
          } else {
            selection = new Set([id]);
          }
          key = selection.has(id) || !selection.size ? entry : selectedKeys()[0];
          resetGraph();
          await read({ reuseMap: true });
        });
      };
      line.append(button);
    }
  }
}
$("chooseKey").onchange = (event) => {
  const picker = event.currentTarget;
  const cap = $("keyboard").querySelector('[data-pos="' + picker.value + '"]');
  if (!cap) return;
  const scroller = cap.closest(".board-scroll");
  if (scroller.scrollWidth > scroller.clientWidth) {
    cap.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" });
  }
  cap.click();
};
$("keyboard").addEventListener("keydown", (event) => {
  const cap = event.target.closest(".key");
  if (!cap || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key))
    return;
  event.preventDefault();
  const row = cap.parentElement;
  let next;
  if (event.key === "ArrowLeft") next = cap.previousElementSibling;
  else if (event.key === "ArrowRight") next = cap.nextElementSibling;
  else if (event.key === "Home") next = row.firstElementChild;
  else if (event.key === "End") next = row.lastElementChild;
  else {
    const adjacent = event.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
    const center = (el) => {
      const box = el.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    const x = center(cap);
    if (adjacent)
      next = [...adjacent.children].reduce((a, b) =>
        Math.abs(center(a) - x) <= Math.abs(center(b) - x) ? a : b,
      );
  }
  if (next) {
    const previous = $("keyboard").querySelector('.key[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }
});
function highlight() {
  document.querySelectorAll(".key").forEach((b) => {
    b.removeAttribute("aria-label");
    const active = selection.has(b.dataset.pos);
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", active);
    b.tabIndex = b.dataset.pos === posId(key) ? 0 : -1;
    b.classList.remove("pressed");
    const mapped = layerMap[b.dataset.pos];
    const remapped = tab === "remap" && mapped && mapped[0] !== mapped[1];
    b.classList.toggle("remapped", Boolean(remapped));
    if (tab === "remap" && mapped) {
      const assignment = mapped[0] === 1 ? "transparent" : label(mapped[0]);
      const space = mapped[0] === 44 && b.dataset.legend.startsWith("Space");
      b.textContent = space ? b.dataset.legend : mapped[0] === 1 ? "·" : assignment;
      b.title = b.dataset.legend + " mapped to " + assignment + (remapped ? " (factory: " + label(mapped[1]) + ")" : "");
      b.setAttribute("aria-label", b.title);
    } else {
      b.textContent = b.dataset.legend;
      b.title = b.dataset.legend;
    }
  });
  $("selected").textContent =
    selection.size === 1 ? physical() + " selected" : selection.size + " keys selected";
  $("chooseKey").value = selection.size === 1 && $("touchSelect").getAttribute("aria-pressed") !== "true" ? posId(key) : "";
  drawKeyMap();
}
const tuningViews = new Set(["quick", "rt", "tuning"]);
let keyMapRecords = null;
let rgbPaused = false;
let rgbFrameTime = null, rgbFreshnessTimer = 0;
function updateRgbCaption() {
  const caption = $("rgbCaption");
  let text;
  if (rgbPaused) text = "Preview paused. Keyboard lighting continues.";
  else if (tab === "quick" && brightnessPreview !== null) text = "Brightness preview · " + brightnessPreview + "%";
  else if (rgbFrameTime === null) text = "Waiting for keyboard lighting.";
  else if (performance.now() - rgbFrameTime >= 750) text = "Showing the last lighting frame from your keyboard.";
  else text = "Colors show the keyboard’s live backlight.";
  if (caption.textContent !== text) caption.textContent = text;
}
function checkRgbFrameAge() {
  rgbFreshnessTimer = 0;
  updateRgbCaption();
  if (rgbFrameTime === null) return;
  const remaining = 750 - (performance.now() - rgbFrameTime);
  if (remaining > 0) rgbFreshnessTimer = setTimeout(checkRgbFrameAge, Math.ceil(remaining));
}
function receivedRgbFrame() {
  const wasStale = rgbFrameTime === null || performance.now() - rgbFrameTime >= 750;
  rgbFrameTime = performance.now();
  if (wasStale) updateRgbCaption();
  if (!rgbFreshnessTimer) rgbFreshnessTimer = setTimeout(checkRgbFrameAge, 750);
}
$("pauseRgb").onclick = () => {
  rgbPaused = !rgbPaused;
  if (!rgbPaused) rgbFrameTime = null;
  drawKeyMap();
};
function readPreference(key, choices) {
  try {
    const value = localStorage.getItem("su66." + key);
    if (choices.includes(value)) return value;
  } catch {}
  return choices[0];
}
function quickMapPreference() {
  return readPreference("quickMap", ["rgb", "actuation", "rapid", "press", "release"]);
}
function renderInterface() {
  const box = hwCard($("fields"), "Display preferences");
  hwNode("p", box, "Saved in this browser on this computer.", "hint");
  for (const [key, label, choices] of [
    ["startup", "Open the utility on", ["quick","profiles","lighting","tuning","rt"].map(id => [id, titles[id]])],
    ["quickMap", "Default Quick Settings map", [...mapControl].map(input => [input.value, input.parentElement.textContent.trim()])],
  ]) {
    const control = hwSelect(box, label, key, choices, readPreference(key, choices.map(([id]) => id)));
    control.onchange = () => {
      try {
        localStorage.setItem("su66." + key, control.value);
        notice("Saved in this browser");
      } catch { notice("Browser storage is unavailable."); }
    };
  }
}
const mapControl = $("mapTools").elements.namedItem("mapMetric");
if (tuningViews.has(tab)) mapControl.value = tab === "quick" ? quickMapPreference() : tab === "rt" ? "rapid" : "actuation";
const mobileMap = $("mobileMapMetric");
for (const radio of mapControl)
  mobileMap.add(new Option(radio.parentElement.textContent.trim(),radio.value));
mobileMap.onchange = () => { mapControl.value = mobileMap.value; };
const mapMetrics = {
  actuation: "Actuation",
  press: "Re-press",
  release: "Release",
};
function drawKeyMap() {
  const tuning = tuningViews.has(tab);
  $("mapTools").hidden = !tuning || !board;
  const metric = mapControl.value;
  mobileMap.value = metric;
  const visible = tuning && metric !== "rgb";
  $("pauseRgb").hidden = !tuning || metric !== "rgb" || !board;
  $("rgbCaption").hidden = $("pauseRgb").hidden;
  updateRgbCaption();
  $("pauseRgb").textContent = rgbPaused ? "Resume preview" : "Pause preview";
  $("pauseRgb").title = "Pause or resume the on-screen backlight preview";
  const paired = metric === "rapid";
  $("keyboard").classList.toggle("paired-map", visible && paired);
  $("matchKeys").hidden = !visible || !board;
  $("matchKeys").disabled = !selection.size || !keyMapRecords || busy;
  $("keyboard").classList.toggle("value-map", visible);
  $("mapScale").hidden = !visible;
  $("mapDetail").hidden = !visible;
  if (!visible || !board) return;
  const mm = (n) => (n / 1000).toFixed(n % 10 ? 3 : 2);
  let selectedDetail = "";
  let preview = false;
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    const pos = cap.dataset.pos;
    const raw = keyMapRecords?.[pos];
    if (!raw) {
      cap.dataset.value = "";
      cap.dataset.secondary = "";
      cap.removeAttribute("data-preview");
      cap.style.removeProperty("--depth-fill");
      continue;
    }
    const p = bytes(raw);
    const edits = selection.has(pos) ? draft : {};
    const value = (name, offset) => Number.isInteger(edits[name]) ? edits[name] : u16(p,offset);
    const rt = (edits.mode ?? p[4]) !== 0;
    const actuation = rt ? value("first",9) : value("actuation",5);
    const press = value("press",11), release = value("release",13);
    const depth = paired ? press : {actuation, press, release}[metric];
    const active = metric === "actuation" || rt;
    const savedActive = metric === "actuation" || p[4] !== 0;
    const savedOffset = metric === "actuation" ? (p[4] ? 9 : 5) : metric === "press" || paired ? 11 : 13;
    const unsaved = active !== savedActive || (active && (depth !== u16(p,savedOffset) || (paired && release !== u16(p,13))));
    cap.toggleAttribute("data-preview", unsaved);
    cap.toggleAttribute("data-equal-depth", paired && rt && press === release);
    if (unsaved) preview = true;
    cap.dataset.value = active ? mm(depth) : "Off";
    cap.dataset.secondary = paired && active ? mm(release) : "";
    cap.style.setProperty("--depth-fill", (active ? Math.min(100, 100 * depth / Math.max(1,u16(p,23))) : 0) + "%");
    const detail = "Actuation " + mm(actuation) + " mm" + (rt ? " · Re-press " + mm(press) + " mm · Release " + mm(release) + " mm" : " · Rapid Trigger off");
    cap.title = cap.dataset.legend + " · " + detail;
    const spoken = paired ? detail : mapMetrics[metric] + " " + (active ? mm(depth) + " mm" : "off");
    cap.setAttribute("aria-label", cap.dataset.legend + ", " + spoken + (unsaved ? ", unsaved preview" : ""));
    if (pos === posId(key) && selection.has(pos)) selectedDetail = detail;
  }
  $("mapDetail").textContent = selection.size > 1 && selectedDetail ? physical() + " · " + selectedDetail : selectedDetail;
  $("mapScale").textContent = (preview ? "Preview in mm" : "Distances in mm") + (paired ? " · ↖ re-press / release ↘ · Equal depths shown once" : "");
}
$("mapTools").onchange = () => {
  highlight();
  if (!board || mapControl.value === "rgb" || board.keys.every(k => keyMapRecords?.[posId(k)])) return;
  const loadMap = async () => {
    const missing = board.keys.filter(k => !keyMapRecords?.[posId(k)]);
    if (!missing.length) return;
    const records = await api("snapshot", {target:"tuning", positions:missing.map(k => k.slice(0,2))});
    keyMapRecords = Object.assign(keyMapRecords || {}, records);
    drawKeyMap();
  };
  if (changed() && editorValid() && !saveError) navigate(loadMap);
  else job(loadMap);
};
async function connect() {
  await job(async () => {
    lastConnect = Date.now();
    board = await api("connect");
    for (const group of Object.values(board.groups))
      for (const [c, name] of Object.entries(group)) names.set(+c, name);
    showShortcuts();
    key = board.keys.find((k) => k[0] === key[0] && k[1] === key[1]) || board.keys[0];
    $("profile").replaceChildren(
      ...options(Array.from({ length: board.count }, (_, i) => [i, profileLabel(i)])),
    );
    $("profile").value = board.profile;
    $("status").textContent = "Connected via USB";
    $("status").className = "status on";
    $("keyCount").textContent = board.keys.length + " switch positions";
    $("firmware").textContent = "Firmware " + board.firmware;
    layout();
    resetGraph();
    await read();
    if (autoReason) {
      notice(autoReason + " Settings reloaded.");
      autoReason = "";
    }
  });
}
async function navigate(task) {
  if (busy) await activeJob;
  if (!board || busy) return;
  clearTimeout(saveTimer);
  if (changed()) {
    if (editorValid()) {
      await job(saveEdits);
      if (!board || changed() || saveError) return;
    } else if (!window.confirm("Discard this unfinished edit?")) return;
  }
  return job(task);
}
async function loadPanelModule(path, exports, host, title) {
  try {
    const module = await import(path);
    if (exports.every(name => typeof module[name] === "function")) return module;
  } catch {
    // A failed request and an older copy of the module have the same recovery.
  }
  const panel = hwCard(host, title + " couldn’t load");
  hwNode("p", panel, "Reload the page to open this tool.", "hint");
  hwButton(panel, "Reload page", () => window.location.reload());
  notice(title + " unavailable");
  return null;
}
async function read({ reuseMap = false } = {}) {
  clearTimeout(saveTimer);
  saveError = "";
  draft = {};
  original = "";
  snapshots = {};
  if (!tuningViews.has(tab)) keyMapRecords = null;
  $("fields").replaceChildren();
  if (!bulkTab() && selection.size !== 1) selection = new Set([posId(key)]);
  $("remapLayers").hidden = tab !== "remap";
  if (tab === "remap") {
    for (const button of $("remapLayers").querySelectorAll("button"))
      button.setAttribute("aria-pressed", Number(button.dataset.layer) === layer);
    const current = await api("layer", { withSystem: true });
    layerMap = current.mapping;
    remapSystem = current.system;
    $("remapBank").textContent = remapSystem === 1 ? "macOS keymap" : "Windows keymap";
  }
  highlight();
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === tab));
  $("panelTitle").textContent = titles[tab];
  $("scope").textContent = keyTabs.has(tab)
    ? selection.size === 1
      ? physical()
      : selection.size + " keys"
    : "";
  notice("Read from keyboard");
  $("quickHardware").hidden = tab !== "quick";
  if (tab === "quick" && (!reuseMap || !quickState)) await loadQuickHardware();
  if (tab === "remap") $("scope").textContent += remapSystem === 1 ? " · macOS" : " · Windows";
  if (tab === "advanced" || tab === "macros") {
    bindingEditor ??= await loadPanelModule("./advanced.js",
      ["advancedRender", "advancedApply", "macroRender", "macroApply", "editorReady"], $("fields"), titles[tab]);
    if (!bindingEditor) return;
    return tab === "advanced" ? bindingEditor.advancedRender() : bindingEditor.macroRender();
  }
  if (tab === "lighting" || tab === "device" || tab === "switches") return await hardwareRender();
  if (tab === "polling") {
    const module = await loadPanelModule("./polling.js", ["renderPollingDiagnostic"], $("fields"), titles[tab]);
    return module?.renderPollingDiagnostic($("fields"));
  }
  if (tab === "updates") return renderUpdates($("fields"));
  if (tab === "interface") return renderInterface();
  if (tab === "profiles") return profilesPanel();
  if (tab === "tester") {
    readTravelSettings(await api("read", { target: "tuning" }));
    const heading = document.createElement("h2");
    heading.textContent = "Pressed keys";
    $("fields").append(heading);
    const live = document.createElement("output");
    live.id = "pressedKeys";
    live.textContent = "Waiting for keyboard scan…";
    $("fields").append(live);
    hint("Hold a combination to see every key the keyboard registers.");
    return;
  }
  if (tab === "gamepad") {
    $("fields").textContent = board.gamepad
      ? "This firmware advertises a gamepad interface."
      : "Firmware " +
        board.firmware +
        " reports no onboard gamepad. Xbox controller output and Wooting analog curves are unavailable on this SU66 Max.";
    return;
  }
  const firstMap = tuningViews.has(tab) && mapControl.value !== "rgb" && board.keys.some(k => !keyMapRecords?.[posId(k)]);
  const positions = selectedKeys().map((k) => k.slice(0, 2));
  const targets = firstMap ? board.keys.map((k) => k.slice(0, 2)) : positions;
  const cached = reuseMap && !firstMap && tuningViews.has(tab) && keyMapRecords && positions.every(p => keyMapRecords[posId(p)]);
  const response = cached ? keyMapRecords : targets.length ? await api("snapshot", {
    system: remapSystem,
    withBindings: tab === "remap",
    target: tab === "remap" ? "remap" : "tuning",
    positions: targets,
  }) : {};
  if (tab === "remap" && response.bindings && Object.keys(response.bindings).length) {
    const panel = $("fields");
    hwHeading(panel, "Advanced binding in use");
    hint("Remove the advanced binding before changing this key’s assignment, or select another key.");
    for (const entry of selectedKeys()) {
      const mode = response.bindings[posId(entry)];
      if (!mode) continue;
      const name = $("keyboard").querySelector('[data-pos="' + posId(entry) + '"]').dataset.legend;
      hwButton(panel, "Edit " + name + " · " + (advancedModes[mode] || "Advanced binding"), () =>
        navigate(async () => {
          tab = "advanced";
          await applySelection([entry], entry);
          window.scrollTo(0, 0);
        }));
    }
    return;
  }
  const records = response.records ?? response;
  if (tuningViews.has(tab)) {
    keyMapRecords = Object.assign(keyMapRecords || {}, records);
    drawKeyMap();
  }
  if (!selection.size) {
    $("fields").textContent = "Select one or more keys on the keyboard to edit their settings.";
    return;
  }
  snapshots = Object.fromEntries(positions.map(p => [posId(p), records[posId(p)]]));
  original = snapshots[posId(key)];
  if (tab !== "remap") readTravelSettings(original);
  render();
}
function field(name) {
  const div = document.createElement("div"),
    text = document.createElement("label");
  div.className = "field";
  text.textContent = name;
  div.append(text);
  $("fields").append(div);
  return [div, text];
}
function selectField(name, id, items, selected, change) {
  const [row, text] = field(name),
    input = document.createElement("select");
  input.id = id;
  text.htmlFor = id;
  input.replaceChildren(...options(items));
  input.value = selected;
  input.onchange = () => change(Number(input.value));
  row.append(input);
}
function update(field, value, initial, commit = true) {
  if (value === initial) delete draft[field];
  else draft[field] = value;
  if (tuningViews.has(tab)) {
    if (mapControl.value !== "rgb" && !(mapControl.value === "rapid" && ["press","release"].includes(field)) && ["first","actuation","press","release"].includes(field))
      mapControl.value = field === "first" ? "actuation" : field;
    drawKeyMap();
  }
  clearTimeout(saveTimer);
  saveError = "";
  if (commit) scheduleSave();
  else syncControls();
}
function mixedValue(offset, size = 2) {
  const values = Object.values(snapshots).map((raw) =>
    size === 1 ? bytes(raw)[offset] : u16(bytes(raw), offset),
  );
  return values.every((v) => v === values[0]) ? values[0] : null;
}
function numeric(name, id, initial, min, max, scale, unit, linked = false) {
  const [row, text] = field(name),
    slider = document.createElement("input"),
    box = document.createElement("input");
  text.htmlFor = id;
  box.id = id;
  slider.id = id + "-slider";
  slider.type = "range";
  box.type = "number";
  box.required = true;
  for (const input of [slider, box]) {
    input.min = min / scale;
    input.max = max / scale;
    input.step = 1 / scale;
    const v = Object.hasOwn(draft, id) ? draft[id] : initial;
    input.value = v == null ? (input === slider ? min / scale : "") : v / scale;
  }
  if (initial === null) {
    box.placeholder = "Mixed";
    box.required = false;
  }
  slider.setAttribute("aria-label", name + " slider");
  const change = (input) => {
    const raw = input.valueAsNumber * scale,
      value = input.validity.valid && Number.isFinite(raw) ? Math.round(raw) : null;
    if (input === slider) box.value = slider.value;
    else if (box.validity.valid) slider.value = box.value;
    if (value === null && initial === null && input.validity.valid) {
      delete draft[id];
      if (linked) delete draft.release;
      drawKeyMap();
      syncControls();
    } else {
      if (linked) {
        if (value === mixedValue(13)) delete draft.release;
        else draft.release = value;
      }
      update(id, value, linked ? mixedValue(11) : initial, false);
    }
  };
  slider.oninput = () => change(slider);
  box.oninput = () => change(box);
  box.onchange = slider.onchange = () => scheduleSave();
  box.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      box.blur();
      scheduleSave(0);
    }
  };
  const suffix = document.createElement("span");
  suffix.className = "unit";
  suffix.textContent = unit;
  row.append(slider, box, suffix);
}
let splitSensitivity = null, sensitivityScope = "";
function render() {
  const p = bytes(original);
  $("fields").replaceChildren();
  if (tab !== "remap") {
    const initial = mixedValue(4, 1),
      mode = draft.mode ?? initial;
    const max = Math.min(...Object.values(snapshots).map((raw) => u16(bytes(raw), 23))),
      min = board.minimum;
    if (max < min) {
      $("fields").textContent = "This selection includes a position without a configured travel range.";
      return;
    }
    if (tab !== "tuning") {
      const modes = [
        [0, "Fixed actuation"],
        [1, "Rapid Trigger"],
        [2, "Interval Rapid Trigger"],
      ];
      if (initial === null) modes.unshift([-1, "Mixed modes"]);
      selectField("Trigger mode", "mode", modes, mode ?? -1, (value) => {
        const restoreFocus = document.activeElement === $("mode");
        if (value === -1) {
          delete draft.mode;
          drawKeyMap();
          syncControls();
        }
        else update("mode", value, initial);
        render();
        if (restoreFocus) $("mode").focus({ preventScroll: true });
      });
    }
    const controls = [];
    if (["tuning", "quick"].includes(tab) && mode !== 1 && mode !== 2)
      controls.push([
        mode === null ? "Fixed-mode actuation and reset" : "Actuation and reset point",
        "actuation",
        5,
      ]);
    if (tab === "tuning" && mode !== 0) controls.push(["Rapid Trigger first actuation", "first", 9]);
    if (tab === "rt" || (tab === "quick" && mode !== 0))
      controls.push(
        ["First actuation", "first", 9],
        ["Re-press distance", "press", 11],
        ["Release distance", "release", 13],
      );
    if (tab === "tuning") controls.push(["Top dead zone", "top", 15], ["Bottom dead zone", "bottom", 17]);
    const scope = [board.session,board.profile,...Object.keys(snapshots)].join("/");
    if (scope !== sensitivityScope) {
      splitSensitivity = null;
      sensitivityScope = scope;
    }
    const split = splitSensitivity ?? Object.values(snapshots).some(raw => {
      const record = bytes(raw);
      return u16(record,11) !== u16(record,13);
    });
    for (const [name, id, offset] of controls) {
      if (id === "press") {
        const [row, label] = field("Split sensitivity");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.id = label.htmlFor = "splitSensitivity";
        box.checked = split;
        box.onchange = () => {
          const next = box.checked;
          box.checked = split;
          navigate(() => {
            splitSensitivity = next;
            return read({reuseMap:true});
          });
        };
        row.append(box);
      }
      if (!split && id === "release") continue;
      const linked = !split && id === "press";
      const value = mixedValue(offset);
      numeric(linked ? "Re-press and release" : name, id, linked && value !== mixedValue(13) ? null : value,
        offset >= 15 ? 0 : min, max, 1000, "mm", linked);
    }
    if (tab === "quick") {
      const host = $("fields"),
        card = (heading) => {
          const section = document.createElement("section");
          section.className = "quick-card";
          const h = document.createElement("h2");
          h.textContent = heading;
          section.append(h);
          hwNode("span", h, $("selected").textContent, "quick-scope");
          return section;
        };
      const activation = card("Actuation Point"),
        rapid = card("Rapid Trigger");
      hwNode("p", activation, "Distance from rest until the key registers a press.", "hint");
      const trigger = $("actuation") || $("first"),
        modeSelector = $("mode");
      if (trigger) activation.append(trigger.closest(".field"));
      if (mode === 1) hwNode("p", rapid, "Release slightly to reset the key, then press down again to repeat.", "hint");
      if (modeSelector) rapid.append(modeSelector.closest(".field"));
      for (const id of ["splitSensitivity", "press", "release", "first"])
        if ($(id) && !activation.contains($(id))) rapid.append($(id).closest(".field"));
      if (mode === 0) {
        const desc = document.createElement("p");
        desc.className = "hint";
        desc.textContent = "Enable Rapid Trigger to set independent re-press and release distances.";
        rapid.append(desc);
      }
      host.replaceChildren(activation, rapid);
    }
    if (tab === "rt" && mode === 0)
      hint("Rapid Trigger distances take effect when you enable a Rapid Trigger mode.");
    if (tab === "rt" && mode === 1)
      hint("Re-press is measured from where the key starts moving down again. Release is measured from where it starts moving up.");
    if (tab === "tuning")
      hint("Top and bottom dead zones ignore movement at either end of the switch’s travel.");
  } else if (tab === "remap") {
    const current = mixedValue(5),
      [row, text] = field("Assignment");
    const sel = document.createElement("select");
    sel.id = "code";
    text.htmlFor = "code";
    row.append(sel);
    const special = new Set(Object.values(board.groups).flatMap((group) => Object.keys(group).map(Number)));
    const base = [...new Set([...names.keys(), ...board.factoryCodes])]
      .filter((c) => !special.has(c))
      .sort((a, b) => a - b);
    const groups = {
      "Keyboard keys": Object.fromEntries(base.map((c) => [c, label(c)])),
      ...board.groups,
    };
    if (current === null) sel.add(new Option("Mixed assignments", ""));
    else if (!names.has(current)) sel.add(new Option(label(current), current));
    for (const [name, entries] of Object.entries(groups)) {
      const group = document.createElement("optgroup");
      group.label = name;
      for (const [c, n] of Object.entries(entries)) group.append(new Option(n, c));
      sel.append(group);
    }
    sel.value = draft.code ?? current ?? "";
    sel.onchange = () => update("code", Number(sel.value), current);
    const [searchRow, searchLabel] = field("Find an assignment");
    const search = document.createElement("input");
    search.type = "search";
    search.id = searchLabel.htmlFor = "assignmentSearch";
    search.placeholder = "Key, media, profile…";
    searchRow.append(search);
    const results = document.createElement("div");
    results.className = "assignment-results";
    const resultCount = document.createElement("output");
    resultCount.className = "search-count";
    $("fields").append(resultCount, results);
    search.oninput = () => {
      results.replaceChildren();
      resultCount.textContent = "";
      const term = search.value.trim().toLowerCase();
      if (!term) return;
      for (const opt of sel.querySelectorAll("optgroup option")) {
        if (!(opt.label + " " + opt.parentElement.label).toLowerCase().includes(term)) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = opt.label;
        button.title = opt.parentElement.label;
        button.onclick = () => {
          sel.value = opt.value;
          sel.dispatchEvent(new Event("change"));
          sel.focus();
        };
        results.append(button);
      }
      const count = results.childElementCount;
      resultCount.textContent = count === 1 ? "1 match" : count + " matches";
    };
    const chord = document.createElement("details"),
      summary = document.createElement("summary");
    summary.textContent = "Modifier combination";
    chord.append(summary);
    $("fields").append(chord);
    const modifierRow = document.createElement("div");
    modifierRow.className = "chord";
    chord.append(modifierRow);
    const source = draft.code ?? current ?? 0,
      isChord = source >= 0x1100 && source <= 0x1fff;
    const toggles = mods.map((name, i) => {
      const tag = document.createElement("label"),
        box = document.createElement("input");
      box.type = "checkbox";
      box.checked = isChord && Boolean(source & (1 << (i + 8)));
      tag.append(box, document.createTextNode(name));
      modifierRow.append(tag);
      return box;
    });
    const ordinary = document.createElement("select");
    ordinary.setAttribute("aria-label", "Combination key");
    ordinary.replaceChildren(...options(base.filter((c) => c >= 4 && c <= 115).map((c) => [c, label(c)])));
    ordinary.value = isChord ? source & 255 : key[2] >= 4 && key[2] <= 115 ? key[2] : 4;
    modifierRow.append(ordinary);
    const chordButton = document.createElement("button");
    chordButton.type = "button";
    chordButton.textContent = "Use combination";
    modifierRow.append(chordButton);
    const check = () => {
      chordButton.disabled = !toggles.some((box) => box.checked);
    };
    toggles.forEach((box) => (box.oninput = check));
    check();
    chordButton.onclick = () => {
      const mask = toggles.reduce((value, box, i) => (box.checked ? value | (1 << i) : value), 0);
      const code = 0x1000 | (mask << 8) | Number(ordinary.value);
      if (!Array.from(sel.options).some((opt) => opt.value === String(code)))
        sel.add(new Option(label(code), code));
      sel.value = code;
      update("code", code, current);
    };
    if (selection.size === 1) {
      const def = layerMap[posId(key)][1];
      actionButton("Use factory assignment · " + label(def), () => {
        update("code", def, current);
        render();
      });
    }
  }
  syncControls();
}
function actionButton(text, fn) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.onclick = fn;
  $("fields").append(b);
  return b;
}
function hint(text) {
  const p = document.createElement("p");
  p.className = "hint";
  p.textContent = text;
  $("fields").append(p);
}
async function importWithSwitchConsent(action, data) {
  const result = await api(action, data);
  if (!result.confirmSwitches) return result;
  const count = Object.keys(result.confirmSwitches).length;
  if (
    !window.confirm(
      "Restore different switch presets on " +
        count +
        " keys? You will need to recalibrate those switches in Switch selector.",
    )
  )
    return null;
  const restored = await api(action, { ...data, confirmedSwitches: result.confirmSwitches });
  if (restored.confirmSwitches)
    throw Error("The switch presets changed during confirmation. Import the file again.");
  return restored;
}
function downloadProfile(backup, suffix = "") {
  const file = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "SU66-Profile-" + (board.profile + 1) + suffix + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
async function refreshImportedProfile() {
  board = await api("connect");
  showShortcuts();
  for (const option of $("profile").options) option.textContent = profileLabel(+option.value);
  await read();
  $("profileFiles").open = true;
}
let profileLighting;
async function profilesPanel() {
  $("fields").replaceChildren();
  const [row, text] = field("Profile name"),
    name = document.createElement("input");
  const settings = hwNode("section", $("fields"), undefined, "profile-settings");
  const identity = hwNode("div", settings, undefined, "profile-identity");
  hwNode("h2", identity, "Active profile");
  identity.append(row);
  name.id = "profileName";
  text.htmlFor = name.id;
  name.value = board.names[board.profile] || "";
  name.maxLength = 32;
  row.append(name);
  name.oninput = () => {
    const value = name.value.trim();
    const originalName = board.names[board.profile];
    const invalid = value !== originalName && (!value || new TextEncoder().encode(value).length > 32);
    name.setCustomValidity(invalid ? "Use a name of 1 to 32 UTF-8 bytes." : "");
    update("name", value, originalName, false);
  };
  name.onchange = () => scheduleSave();
  name.onkeydown = (event) => {
    if (event.key === "Enter") name.blur();
  };
  profileLighting = await api("hw_light", {area:0, positions:[]});
  const section = hwNode("div", settings, undefined, "profile-light");
  hwNode("h2", section, "Profile lighting");
  hwNode("p", section, effectName(profileLighting.base[1], 0) + " · " + profileLighting.base[2] + "% brightness", "hint");
  const slot = profileLighting.base[5];
  const stored = () => "#" + hwHex(profileLighting.palette.slice(slot * 4, slot * 4 + 3).reverse());
  const picker = hwColor(section, "Effect palette color " + (slot + 1), "profileColor", stored());
  const syncRainbow = rainbowOption(picker);
  syncRainbow(slot);
  const hex = $("profileColorHex");
  hex.addEventListener("input", () => update("incompleteColor", !hex.validity.valid, false));
  picker.onchange = () => {
    picker.syncHex();
    syncRainbow(slot);
    delete draft.incompleteColor;
    update("color", picker.value, stored());
  };
  hwNode("p", section, "Switching profiles changes the effect and palette. Individual key and strip colors are shared.", "hint");
  const lights = hwNode("div", section, undefined, "profile-actions");
  hwButton(lights, "Edit effects and per-key colors", () => openView("lighting", 0));
  if (board.effects[1]) hwButton(lights, "Edit underglow", () => openView("lighting", 1));
  const files = hwNode("details", $("fields"), undefined, "profile-files");
  files.id = "profileFiles";
  hwNode("summary", files, "Backup and sharing");
  const formats = hwNode("div", files, undefined, "profile-file-formats");
  const utility = hwNode("section", formats);
  hwHeading(utility, "Utility backup");
  hwNode("p", utility, "Save lighting, the current OS keymap, switch settings, advanced keys and macros to a file.", "hint");
  const actions = hwNode("div", utility, undefined, "profile-actions");
  hwButton(actions, "Export profile", () =>
    navigate(async () => {
      notice("Reading settings from the keyboard…");
      downloadProfile(await api("profile_export"));
      notice("Profile exported");
    }),
  );
  const upload = document.createElement("input");
  upload.type = "file";
  upload.accept = ".json,application/json";
  upload.hidden = true;
  utility.append(upload);
  hwButton(actions, "Import profile…", () => {
    upload.value = "";
    upload.click();
  });
  upload.onchange = () =>
    navigate(async () => {
      const file = upload.files[0];
      if (!file) return;
      if (file.size > 500000) throw Error("Choose a native profile smaller than 500 KB.");
      const backup = JSON.parse(await file.text());
      if (
        !window.confirm(
          "Import " +
            file.name +
            " into " +
            profileLabel(board.profile) +
            " and replace the included macro slots? A backup will download first.",
        )
      ) {
        upload.value = "";
        return;
      }
      downloadProfile(await api("profile_export"), "-before-import");
      const result = await importWithSwitchConsent("profile_import", { backup });
      if (!result) {
        notice("Import canceled");
        return;
      }
      if (!result.ok) {
        if (result.recovery) downloadProfile(result.recovery, "-recovery");
        throw Error(result.error);
      }
      await refreshImportedProfile();
      notice("Imported settings verified on keyboard");
    });
  const module = await loadPanelModule("./vendor-profile.js", ["appendVendorProfiles"], formats, "SparkLink profiles");
  module?.appendVendorProfiles(formats);
}
function checkTesterScanAge(live) {
  if (!live.isConnected || tab !== "tester") return;
  const remaining = live.lastScanTime + 750 - performance.now();
  if (remaining > 0) {
    live.scanTimer = setTimeout(checkTesterScanAge, Math.ceil(remaining), live);
    return;
  }
  live.scanTimer = 0;
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    cap.classList.remove("pressed");
    cap.title = cap.dataset.legend;
  }
  live.textContent = "No recent keyboard scan";
}
async function tick() {
  const version = context,
    start = performance.now();
  let interval = 1000 / 60;
  try {
    if (document.hidden) {
      interval = 150;
      return;
    }
    if (!board) {
      interval = 2250;
      if (window.browserUSB?.supported === false) return;
      if (!busy && !$("retryConnection").disabled && Date.now() - lastConnect >= 2200) await connect();
      return;
    }
    if (busy) return;

    const visible = (element) => {
      const bounds = element?.getBoundingClientRect();
      return Boolean(
        bounds && bounds.width && bounds.height && bounds.bottom > 0 && bounds.top < innerHeight,
      );
    };
    const travel = Boolean(travelSettings?.max) && visible(document.querySelector(".meter"));
    const keysVisible = visible($("keyboard"));
    const tester = tab === "tester" && (keysVisible || travel || visible($("pressedKeys")));
    const wantsRGB = tab === "lighting" || (tuningViews.has(tab) && mapControl.value === "rgb" && !rgbPaused);
    const zone = visible($("hwStrip")) ? 1 : keysVisible && tab !== "tester" && wantsRGB ? 0 : null;
    const inputsVisible = travel || tester;
    if (!inputsVisible) interval = zone === null ? 100 : 1000 / 30;
    if (!inputsVisible && zone === null) {
      if (start - (tick.lastHeartbeat ?? -Infinity) < 750) return;
      tick.lastHeartbeat = start;
    }
    const frameDue = zone !== null && (!inputsVisible || start - lastFrame >= 31);
    const { depth, scan, frame } = await api("telemetry", {
      travel,
      scan: tester,
      frameZone: frameDue ? zone : null,
    });
    if (version !== context || !board || busy || document.hidden) return;
    if (depth !== null) reportTravel(depth, scan ? scan[posId(key)][1] : null);
    const live = scan && $("pressedKeys");
    if (live) {
      live.lastScanTime = performance.now();
      if (!live.scanTimer) live.scanTimer = setTimeout(checkTesterScanAge, 750, live);
      const down = [];
      for (const cap of document.querySelectorAll(".key")) {
        const [travel, pressed] = scan[cap.dataset.pos];
        cap.classList.toggle("pressed", pressed);
        const title = cap.textContent + " · " + (travel / 1000).toFixed(3) + " mm";
        if (cap.title !== title) cap.title = title;
        if (pressed) down.push(cap.textContent);
      }
      const message = down.length ? "Pressed · " + down.join(" + ") : "All keys released";
      if (live.textContent !== message) live.textContent = message;
    }
    if (frame) {
      lastFrame = start;
      if (!(tuningViews.has(tab) && rgbPaused)) await hardwareFrame(frame);
    }
  } catch (e) {
    if (version === context || !board) notice(e.message);
    interval = 150;
  } finally {
    // One request in flight. Deduct USB/HTTP time from the sample period.
    if (window.browserUSB && interval <= 1000 / 60 && !document.hidden) {
      const due = start + interval - 1;
      const nextFrame = time => time >= due ? tick() : requestAnimationFrame(nextFrame);
      requestAnimationFrame(nextFrame);
    } else setTimeout(tick, Math.max(4, interval - (performance.now() - start)));
  }
}
async function saveEdits() {
  clearTimeout(saveTimer);
  if (!board || !changed() || !editorValid()) return;
  saving = true;
  saveError = "";
  syncControls();
  try {
    if (tab === "advanced") await bindingEditor.advancedApply();
    else if (tab === "macros") await bindingEditor.macroApply();
    else if (tab === "lighting" || tab === "device" || tab === "switches") await hardwareCommit();
    else if (tab === "profiles") {
      if ("name" in draft) {
        const oldName = board.names[board.profile];
        board.names = await api("rename", { name: draft.name, originalName: oldName });
        recordDelta(["name"], oldName, board.names[board.profile]);
        for (const option of $("profile").options) option.textContent = profileLabel(+option.value);
        delete draft.name;
      }
      if ("color" in draft) {
        const slot = profileLighting.base[5];
        const previous = profileLighting.palette;
        await api("hw_light_palette", {area:0, slot, color:draft.color, original:previous});
        profileLighting = await api("hw_light", {area:0, positions:[]});
        recordDelta(["lighting", "0", "palette"], previous, profileLighting.palette);
        delete draft.color;
      }
      window.refreshShell?.();
      notice("Verified on keyboard");
    } else {
      if (tab === "quick") await saveQuickLight();
      const target = tab === "remap" ? "remap" : "tuning";
      const {quickRate, ...changes} = draft;
      const verified = Object.keys(changes).length ? await api("save_selection", {
        target,
        system: remapSystem,
        returnVerified: true,
        originals: snapshots,
        changes,
      }) : {};
      for (const [pos, after] of Object.entries(verified)) {
        const before = bytes(snapshots[pos]);
        const kept = bytes(after);
        if (target === "remap") recordDelta(["layers", layer, pos], u16(before, 5), u16(kept, 5), remapSystem);
        else {
          const tuning = (p) => [p[4], ...[5, 7, 9, 11, 13, 15, 17].map((offset) => u16(p, offset))];
          recordDelta(["keys", pos], tuning(before), tuning(kept));
        }
      }
      const done = Object.keys(verified).length;
      if (done && tab === "quick") {
        Object.assign(snapshots, verified);
        if (keyMapRecords) Object.assign(keyMapRecords, verified);
        for (const field of Object.keys(changes)) delete draft[field];
      }
      if (quickRate !== undefined) {
        await writePollingRate(quickState, quickRate);
        delete draft.quickRate;
      }
      if (target === "remap") {
        board.shortcutKeys = await api("shortcuts");
        showShortcuts();
      }
      if (done) await read();
      notice(done > 1 ? "Saved to " + done + " keys" : "Saved to keyboard");
    }
    clearTimeout(savedFeedbackTimer);
    savedFeedbackTimer = setTimeout(() => {
      savedFeedbackTimer = 0;
      syncControls();
    }, 2400);
  } catch (error) {
    brightnessPreview = null;
    updateRgbCaption();
    saveError = error.message;
    throw error;
  } finally {
    saving = false;
    syncControls();
  }
}
$("apply").onclick = () => job(saveEdits);
function openView(next, lightingZone) {
  if (tab === next || !canLeaveSwitchCalibration()) return;
  return navigate(async () => {
    if (!canLeaveSwitchCalibration()) return;
    if (lightingZone !== undefined) area = lightingZone;
    tab = next;
    if (tuningViews.has(tab)) mapControl.value = {quick:quickMapPreference(), rt:"rapid", tuning:"actuation"}[tab];
    resetGraph();
    await read();
    window.scrollTo(0, 0);
  });
}
document.querySelectorAll("nav [data-tab]").forEach(button => {
  button.onclick = () => openView(button.dataset.tab);
});
function editProfileShortcuts() {
  if (!canLeaveSwitchCalibration()) return;
  return navigate(async () => {
    if (changed()) await read();
    const dialog = $("shortcutDialog"), slot = $("shortcutSlot"), bank = $("shortcutLayer");
    const from = $("shortcutFrom"), to = $("shortcutKey"), apply = $("shortcutSave"), outcome = $("shortcutOutcome");
    let mapping, system;
    const slotCode = () => 61957 + Number(slot.value);
    const shortName = pos => $("chooseKey").querySelector('option[value="' + pos + '"]').textContent;
    const chord = pos => ["", "Fn + ", "Fn 2 + ", "Fn 3 + "][Number(bank.value)] + shortName(pos);

    function preview() {
      const destination = to.value, source = from.value;
      const occupied = mapping?.[destination]?.[0];
      const blocked = occupied >= 61696 && occupied <= 61699;
      apply.disabled = occupied === undefined || blocked || occupied === slotCode();
      if (occupied === undefined) outcome.textContent = "Choose the key to assign.";
      else if (blocked) outcome.textContent = "This key changes layers. Choose another key to keep the layer accessible.";
      else if (occupied === slotCode()) outcome.textContent = chord(destination) + " already selects " + profileLabel(+slot.value) + ".";
      else {
        const changes = [chord(destination) + " will select " + profileLabel(+slot.value) + "."];
        if (+bank.value === 0 && occupied > 1) changes.push(chord(destination) + " will no longer send " + label(occupied) + ".");
        if (source) changes.push(chord(source) + " will take its current assignment (" + label(occupied) + ").");
        else if (+bank.value !== 0 && occupied > 1) changes.push("This replaces " + label(occupied) + " on " + chord(destination) + ".");
        outcome.textContent = changes.join(" ");
      }
    }
    function showKeys() {
      const matches = Object.keys(mapping).filter(pos => mapping[pos][0] === slotCode());
      from.replaceChildren(...matches.map(pos => new Option(chord(pos), pos)));
      $("shortcutFromRow").hidden = matches.length < 2;
      to.replaceChildren(new Option("Choose a key", ""), ...Object.keys(mapping).map(pos => new Option(shortName(pos), pos)));
      to.value = from.value;
      preview();
    }
    async function loadLayer() {
      $("shortcutFields").disabled = true;
      apply.disabled = true;
      outcome.textContent = "Reading key assignments…";
      try {
        const view = await api("layer", {layer:+bank.value, withSystem:true});
        mapping = view.mapping;
        system = view.system;
        $("shortcutContext").textContent = "Applies in " + profileLabel(board.profile) + " on " + (system ? "macOS" : "Windows") + ".";
        showKeys();
      } catch (error) {
        mapping = null;
        outcome.textContent = error.message;
        to.replaceChildren();
      } finally {
        $("shortcutFields").disabled = false;
      }
    }
    const preferredLayer = () => String(board.shortcutKeys?.find(([target]) => target === +slot.value)?.[1] ?? 1);
    slot.replaceChildren(...Array.from({length:Math.min(board.count,4)}, (_, i) => new Option(profileLabel(i), i)));
    slot.value = String(board.profile);
    bank.value = preferredLayer();
    slot.onchange = () => { bank.value = preferredLayer(); job(loadLayer); };
    bank.onchange = () => job(loadLayer);
    from.onchange = () => { to.value = from.value; preview(); };
    to.onchange = preview;
    apply.onclick = () => job(async () => {
      const destination = to.value, source = from.value;
      const occupied = mapping[destination][0];
      if (+bank.value === 0 && occupied > 1 && !window.confirm(
        "Change what " + shortName(destination) + " does without Fn?\n\nPressing it will switch to " +
        profileLabel(+slot.value) + " instead of sending " + label(occupied) + ".",
      )) return;
      const codes = {[destination]:slotCode()};
      if (source) codes[source] = mapping[destination][0];
      const scope = {target:"remap", layer:+bank.value, system};
      const stale = "The keymap changed. Close and reopen Profile shortcuts to read it again.";
      let saved = false;
      const close = dialog.querySelector('form[method="dialog"] button');
      close.disabled = true;
      dialog.oncancel = event => event.preventDefault();
      $("shortcutFields").disabled = true;
      apply.disabled = true;
      try {
        const originals = await api("snapshot", {...scope, positions:Object.keys(codes).map(pos => pos.split("-").map(Number))});
        if (Object.keys(codes).some(pos => u16(bytes(originals[pos]),5) !== mapping[pos][0]))
          throw Error(stale);
        await api("save_selection", {...scope, originals, codes, returnVerified:true});
        saved = true;
        for (const [pos,value] of Object.entries(codes)) recordDelta(["layers",scope.layer,pos],mapping[pos][0],value,system);
        board.shortcutKeys = await api("shortcuts");
        showShortcuts();
        if (tab === "remap") await read();
        dialog.close();
        notice("Profile shortcut saved to keyboard");
      } catch (error) {
        outcome.textContent = error.message;
        if (error.message === stale || saved) mapping = null;
        if (dialog.open && board && mapping) {
          try {
            const fresh = await api("layer", {layer:scope.layer, withSystem:true});
            if (fresh.system !== system || Object.keys(mapping).some(pos => fresh.mapping[pos]?.[0] !== mapping[pos][0]))
              throw Error(stale);
            mapping = fresh.mapping;
            preview();
            outcome.textContent = error.message + " " + outcome.textContent;
          } catch (refreshError) {
            mapping = null;
            outcome.textContent = refreshError.message;
          }
        }
      } finally {
        $("shortcutFields").disabled = !mapping;
        close.disabled = false;
        dialog.oncancel = null;
      }
    });
    dialog.onclose = () => {
      if (board) setTimeout(() => $("profileShortcut").focus({preventScroll:true}),0);
    };
    dialog.showModal();
    await loadLayer();
  });
}
$("profileShortcut").onclick = editProfileShortcuts;
async function refreshProfile(slot) {
  board.profile = slot;
  draft = {};
  clearTimeout(saveTimer);
  clearTimeout(savedFeedbackTimer);
  savedFeedbackTimer = 0;
  saveError = "";
  brightnessPreview = null;
  quickState = null;
  rgbFrameTime = null;
  keyMapRecords = null;
  undoLog.length = 0;
  redoLog.length = 0;
  $("profile").value = slot;
  resetGraph();
  board.shortcutKeys = await api("shortcuts");
  showShortcuts();
  await read();
}
async function followOnboardProfile() {
  const change = externalProfile;
  try {
    if ($("shortcutDialog").open) $("shortcutDialog").close();
    await refreshProfile(change.slot);
    let message = "Switched to " + profileLabel(change.slot) + " on the keyboard.";
    if (change.interrupted) message += " A save was interrupted. Check " + change.previous + " before editing it again.";
    else if (change.pending) message += " Unapplied edits to " + change.previous + " were discarded.";
    notice(message);
  } finally {
    if (externalProfile === change) externalProfile = null;
  }
}
$("profile").onchange = () => {
  const slot = Number($("profile").value);
  $("profile").value = board.profile;
  if (!canLeaveSwitchCalibration()) return;
  navigate(async () => {
    if (!canLeaveSwitchCalibration()) return;
    await refreshProfile(await api("profile", { slot }));
  });
};
async function replay(from, to, backward) {
  const entry = from.at(-1);
  if (!entry) return;
  recordingHistory = false;
  try {
    const current = await api("profile_export");
    let desired = backward ? entry.before : entry.after;
    let matches = true;
    if (entry.edits) {
      desired = structuredClone(current);
      for (const edit of backward ? entry.edits.slice().reverse() : entry.edits) {
        const parent = edit.path.slice(0, -1).reduce((part, index) => part[index], desired);
        const key = edit.path.at(-1);
        const expected = backward ? edit.after : edit.before;
        if ((edit.system !== null && edit.system !== current.system) || JSON.stringify(parent[key]) !== JSON.stringify(expected)) {
          matches = false;
          break;
        }
        parent[key] = backward ? edit.before : edit.after;
      }
    } else matches = JSON.stringify(current) === JSON.stringify(backward ? entry.after : entry.before);
    if (!matches) {
      undoLog.length = 0;
      redoLog.length = 0;
      throw Error("The profile changed outside this edit history. Reload the current keyboard settings.");
    }
    const result = await importWithSwitchConsent("profile_import", {
      backup: desired, expected: current,
    });
    if (!result) return;
    if (!result.ok) {
      downloadProfile(result.recovery, "-recovery");
      throw Error(result.error);
    }
    to.push(from.pop());
    keyMapRecords = null;
    board = await api("connect");
    showShortcuts();
    for (const option of $("profile").options) option.textContent = profileLabel(+option.value);
    await read();
    notice(backward ? "Profile edit undone and verified" : "Profile edit restored and verified");
  } finally {
    recordingHistory = true;
  }
}
$("undo").onclick = () => job(() => replay(undoLog, redoLog, true));
$("redo").onclick = () => job(() => replay(redoLog, undoLog, false));
async function applySelection(entries, anchor = entries[0]) {
  selection = new Set(entries.map(posId));
  key = anchor || key;
  resetGraph();
  await read({ reuseMap: true });
}
function selectSet(entries) {
  return navigate(() => applySelection(entries));
}
function selectMatching(position) {
  return navigate(() => {
    const caps = $("keyboard").querySelectorAll(".key");
    const selected = Array.from(caps).find(cap => cap.dataset.pos === position)?.dataset;
    if (!selected?.value || !tuningViews.has(tab) || mapControl.value === "rgb") return;
    const matching = new Set(Array.from(caps).filter(cap => cap.dataset.value === selected.value && cap.dataset.secondary === selected.secondary).map(cap => cap.dataset.pos));
    return applySelection(board.keys.filter(k => matching.has(posId(k))), board.keys.find(k => posId(k) === position));
  });
}
$("matchKeys").onclick = () => selectMatching(posId(key));
// A drag previews its rectangle locally. Only releasing the pointer changes the selection.
const keybed = $("keyboard");
let drag = null, suppressClick = false;
keybed.addEventListener("pointerdown", event => {
  suppressClick = false;
  if (event.pointerType === "touch" || event.button !== 0 || !event.isPrimary || !bulkTab() || busy || !board) return;
  drag = { id:event.pointerId, x:event.clientX, y:event.clientY, additive:event.ctrlKey || event.metaKey || event.shiftKey };
});
function dragBounds(event) {
  const left = Math.min(drag.x,event.clientX), top = Math.min(drag.y,event.clientY);
  return {left, top, right:Math.max(drag.x,event.clientX), bottom:Math.max(drag.y,event.clientY)};
}
window.addEventListener("pointermove", event => {
  if (!drag || event.pointerId !== drag.id) return;
  const rect = dragBounds(event);
  if ($("selectionBox").hidden && Math.hypot(event.clientX-drag.x,event.clientY-drag.y) < 6) return;
  const box = $("selectionBox");
  if (box.hidden) keybed.setPointerCapture(drag.id);
  box.hidden = false;
  Object.assign(box.style, {left:rect.left+"px", top:rect.top+"px", width:(rect.right-rect.left)+"px", height:(rect.bottom-rect.top)+"px"});
});
function cancelDrag() {
  if (drag && keybed.hasPointerCapture(drag.id)) keybed.releasePointerCapture(drag.id);
  drag = null;
  $("selectionBox").hidden = true;
}
window.addEventListener("pointerup", event => {
  if (!drag || event.pointerId !== drag.id) return;
  if (!$("selectionBox").hidden && board && !busy && bulkTab()) {
    const rect = dragBounds(event);
    const positions = new Set(drag.additive ? selection : []);
    for (const cap of keybed.querySelectorAll(".key")) {
      const b = cap.getBoundingClientRect();
      if (b.right > rect.left && b.left < rect.right && b.bottom > rect.top && b.top < rect.bottom)
        positions.add(cap.dataset.pos);
    }
    suppressClick = true;
    selectSet(board.keys.filter(k => positions.has(posId(k))));
  }
  cancelDrag();
});
keybed.addEventListener("click", event => {
  if (suppressClick && event.detail) event.stopImmediatePropagation();
}, true);
window.addEventListener("pointercancel", cancelDrag);
window.addEventListener("blur", cancelDrag);
$("remapLayers").onclick = event => {
  const button = event.target.closest("button[data-layer]");
  if (!button || Number(button.dataset.layer) === layer) return;
  navigate(async () => {
    layer = Number(button.dataset.layer);
    await read();
  });
};
$("selectAll").onclick = () => selectSet(board.keys);
$("selectWasd").onclick = () => selectSet(board.keys.filter((k) => [26, 4, 22, 7].includes(k[2])));
$("invertSelection").onclick = () => selectSet(board.keys.filter((k) => !selection.has(posId(k))));
$("clearSelection").onclick = () => selectSet([]);
$("reload").onclick = () => {
  const reload = () => {
    keyMapRecords = null;
    return read();
  };
  if (saveError && changed()) {
    if (window.confirm("Discard the failed edit and reload the keyboard settings?")) job(reload);
  } else navigate(reload);
};
if (window.browserUSB) window.browserUSB.ondisconnect = offline;
window.addEventListener("DOMContentLoaded", async () => {
  await connect();
  tick();
});
if (!window.browserUSB) setInterval(() => fetch("/alive").catch(() => {}), 30000);
window.addEventListener("beforeunload", (event) => {
  if (changed() || saving) {
    event.preventDefault();
    event.returnValue = "";
  }
});
