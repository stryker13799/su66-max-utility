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
  calibration: "Calibration",
  switches: "Switch selector",
  polling: "Polling rate diagnostics",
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
  lightingPaint = false,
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
  ["quick", "tuning", "rt", "remap"].includes(tab) || (tab === "switches" && !calibrating()) ||
  (tab === "lighting" && area === 0 && lightingPaint);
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
const profileHistories = new Map();
let undoLog = [], redoLog = [];
function useProfileHistory(slot) {
  if (!profileHistories.has(slot)) profileHistories.set(slot, {undo:[], redo:[]});
  ({undo:undoLog, redo:redoLog} = profileHistories.get(slot));
}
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
  if (entry.slot !== board?.profile) return;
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
const physical = (entry = key) =>
  entry[2] === 44
    ? { 4: "Left space", 6: "Center space", 8: "Right space" }[entry[1]] || "Space"
    : label(entry[2]);
const options = (entries) => entries.map(([v, n]) => new Option(n, v));
function historyKeyNames(positions) {
  const keys = [...new Set(positions)];
  if (keys.length > 4) return keys.length + " keys";
  return keys.map((pos) => {
    const entry = board.keys.find((key) => posId(key) === pos);
    return entry ? physical(entry) : "key " + pos;
  }).join(", ");
}
function historyDescription(entry, backward) {
  const { edits, action } = entry;
  const profile = " (" + profileLabel(entry.slot) + ")";
  const lightZone = (zone) => +zone === 0 ? "backlight" : "side strip";
  if (!edits) {
    if (action === "profile_import") return "Profile import" + profile;
    if (action === "hw_light_clear") return "Clearing " + lightZone(entry.area) + " custom colors" + profile;
    if (action === "advanced_save") {
      const positions = Object.keys(entry.after.advanced || {}).filter(
        (pos) => entry.before.advanced?.[pos] !== entry.after.advanced[pos],
      );
      return "Advanced binding" + (positions.length ? " on " + historyKeyNames(positions) : "") + profile;
    }
    return "Profile edit" + profile;
  }

  const paths = edits.map((edit) => edit.path);
  const [kind, index, part] = paths[0];
  const changeDetail = (pick, format) => {
    const values = edits.map((edit) => [pick(edit.before), pick(edit.after)]);
    const [before, after] = values[0];
    if (values.some(([start, end]) => start !== before || end !== after)) return "";
    return ", " + (backward ? [after, before] : [before, after]).map(format).join(" to ");
  };
  const scoped = (positions) => " on " + historyKeyNames(positions);
  if (paths.some(([root]) => root !== kind)) {
    const positions = paths.flatMap(([root, key, tail, pos]) => {
      if (root === "keys" || root === "switches") return [key];
      if (root === "layers") return [tail];
      return root === "lighting" && key === "0" && tail === "custom" ? [pos] : [];
    });
    return "Grouped profile edit" + (positions.length ? " including " + historyKeyNames(positions) : "") + profile;
  }
  if (kind === "layers") {
    const bank = edits[0].system === 1 ? "macOS" : "Windows";
    const name = ["Base", "Fn 1", "Fn 2", "Fn 3"][index];
    return "Remap" + scoped(paths.map((path) => path[2])) + " in " + bank + " " + name +
      changeDetail((code) => code, label) + profile;
  }
  if (kind === "keys") {
    const names = ["Trigger mode", "Actuation", "Reset depth", "First actuation", "Re-press distance",
      "Release distance", "Top dead zone", "Bottom dead zone"];
    const fields = names.map((_, field) => field).filter((field) => {
      if (field === 2 && edits.every(({ before, after }) => before[1] === before[2] && after[1] === after[2])) return false;
      return edits.some(({ before, after }) => before[field] !== after[field]);
    });
    const linkedRT = fields.length === 2 && fields[0] === 4 && fields[1] === 5 &&
      edits.every(({ before, after }) => before[4] === before[5] && after[4] === after[5]);
    const field = fields[0];
    const single = fields.length === 1 || linkedRT;
    const detail = single ? changeDetail((record) => record[field], field === 0
      ? (mode) => ["Fixed", "Continuous", "Interval"][mode]
      : (depth) => depth / 1000 + " mm") : "";
    return (linkedRT ? "Rapid Trigger distance" : single ? names[field] : "Tuning") +
      scoped(paths.map((path) => path[1])) + detail + profile;
  }
  if (kind === "switches") return "Switch preset" + scoped(paths.map((path) => path[1])) + profile;
  if (kind === "macros") return "Macro slot " + (index + 1) + profile;
  if (kind === "name") return "Profile name" + changeDetail((name) => name || "Unnamed", String) + profile;
  if (kind === "lighting") {
    if (paths.some(([, zone, field]) => zone !== index || field !== part)) return "Lighting settings" + profile;
    if (part === "custom" && index === "0") {
      return "Key color" + scoped(paths.map((path) => path[3])) + profile;
    }
    if (part === "base" && edits.every(({ before, after }) =>
      before.every((value, index) => index === 2 || value === after[index]))) {
      return "Brightness on " + lightZone(index) + changeDetail((values) => values[2], (value) => value + "%") + profile;
    }
    return (part === "palette" ? "Palette on " : "Lighting on ") + lightZone(index) + profile;
  }
  return "Profile edit" + profile;
}
let historyFeedbackTimer;
function notice(text, historyFeedback = false) {
  $("message").textContent = text;
  clearTimeout(historyFeedbackTimer);
  const feedback = $("historyFeedback");
  feedback.hidden = !historyFeedback;
  if (historyFeedback) {
    feedback.textContent = text;
    historyFeedbackTimer = setTimeout(() => { feedback.hidden = true; }, 6000);
  }
}
let saveTimer,
  saving = false,
  saveError = "",
  interruptedEdit = null,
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
function saveDestination() {
  return window.su66Demo?.active ? "Saved in demo" : "Saved to keyboard";
}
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

      saved: savedFeedbackTimer ? saveDestination() : window.su66Demo?.active ? "Demo" : "Connected",
    }[state];
    if (status.textContent !== text) status.textContent = text;
    status.title = saveError || text;
  }
  $("apply").disabled = busy || !board || !changed() || !editorValid();
  $("reviewRecovery").disabled = busy || !board || changed();
  $("profile").disabled = busy || !board || calibrating();
  $("profileShortcut").disabled = busy || !board || calibrating();
  for (const slot of $("profileSlots").querySelectorAll("button")) slot.setAttribute("aria-disabled", String(busy || !board));
  $("chooseKey").disabled = busy || !board;
  if ($("comparePresets")) $("comparePresets").disabled = busy || !board;
  $("fields").inert = busy || !board;
  $("quickHardware").inert = busy || !board;
  syncBoardSize();
  if (busy || !board) clearKeyPreview(true);
  else if (keyPreview) renderKeyPreview();
  updateSelectedKeyDetail();
  $("remapLayers").inert = busy || !board;
  $("layerReference").inert = busy || !board;
  $("mapTools").inert = busy || !board;
  $("tuningOverview").inert = busy || !board;
  $("matchKeys").disabled = busy || !board || !selection.size || !keyMapRecords || mapControl.value === "rgb";
  document.querySelector("nav").inert = busy || !board;
  $("apply").hidden = !saveError || !changed();
  for (const id of ["selectAll", "selectWasd", "selectMods", "selectArrows", "invertSelection", "clearSelection"])
    if ($(id)) $(id).disabled = busy || !board || !bulkTab();
  $("reload").disabled = busy || !board || calibrating();
  $("searchSettings").disabled = calibrating();
  for (const [id, items, verb] of [
    ["undo", undoLog, "Undo"],
    ["redo", redoLog, "Redo"],
  ]) {
    const button = $(id);
    const entry = items.at(-1);
    const available = board && entry?.slot === board.profile;
    button.disabled = busy || changed() || !available || calibrating();
    const description = available ? verb + " " + historyDescription(entry, id === "undo") : verb + " profile edit";
    button.title = description;
    button.setAttribute("aria-label", description);
  }
}
let autoTrackKey = readPreference("autoTrack", ["on", "off"]) === "on",
  liveTrackedPos = null,
  liveTrackHoldUntil = 0,
  lastScanTime = 0,
  cancelRemapListen = null;
function syncAutoTrackButton() {
  const toggle = $("autoTrackKey");
  if (!toggle) return;
  toggle.setAttribute("aria-pressed", String(autoTrackKey));
  toggle.textContent = "Auto-track any key";
}
function clearLiveKeyStates() {
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    cap.classList.remove("live-active", "live-pressed");
    cap.style.removeProperty("--live-depth");
  }
}
const demoPress = $("demoPress");
function releaseDemoPress() {
  demoPress.value = "0";
  demoPress.setAttribute("aria-valuetext", "0 mm");
  window.su66Demo?.setPress(null);
}
demoPress.oninput = () => {
  if (!window.su66Demo?.active || demoPress.hidden) return;
  demoPress.setAttribute("aria-valuetext", demoPress.value + " mm");
  window.su66Demo.setPress(posId(key), Math.round(demoPress.valueAsNumber * 1000));
  wakeTick();
};
demoPress.onpointerup = demoPress.onpointercancel = demoPress.onblur = releaseDemoPress;
window.addEventListener("blur", releaseDemoPress);
$("trySwitch").onclick = () => {
  demoPress.focus({preventScroll:true});
  demoPress.closest(".motion-stage").scrollIntoView({block:"center"});
};
function resetGraph() {
  strokeComparison.reset();
  releaseDemoPress();
  demoPress.hidden = $("demoPressHint").hidden = $("trySwitch").hidden = true;
  travelSettings = null;
  liveTrackedPos = null;
  liveTrackHoldUntil = 0;
  if ($("selectTrackedKey")) $("selectTrackedKey").hidden = true;
  clearLiveKeyStates();
  window.travelMotion?.reset();
}
function parseTravelRecord(raw, entry = key) {
  const p = bytes(raw);
  return {
    max: u16(p, 23),
    mode: p[4],
    actuation: u16(p, 5),
    first: u16(p, 9),
    press: u16(p, 11),
    release: u16(p, 13),
    top: u16(p, 15),
    bottom: u16(p, 17),
    label: physical(entry),
  };
}
function readTravelSettings(raw) {
  travelSettings = parseTravelRecord(raw, key);
  if (window.su66Demo?.active && travelSettings.max > 0) {
    releaseDemoPress();
    demoPress.max = travelSettings.max / 1000;
    demoPress.setAttribute("aria-label", "Simulate " + travelSettings.label + " press depth");
    demoPress.hidden = $("demoPressHint").hidden = $("trySwitch").hidden = false;
  }
  window.travelMotion?.select(travelSettings.label);
}
function reportTravel(depth, pressed, trackedPos = posId(key)) {
  const isSelected = trackedPos === posId(key);
  const entry = isSelected ? key : board?.keys.find((k) => posId(k) === trackedPos) || key;
  const cachedRaw = isSelected ? null : snapshots?.[trackedPos] || keyMapRecords?.[trackedPos];
  const base = isSelected
    ? travelSettings
    : cachedRaw
      ? parseTravelRecord(cachedRaw, entry)
      : {
          max: travelSettings?.max || 3600,
          mode: 0,
          actuation: null,
          first: null,
          press: null,
          release: null,
          top: 0,
          bottom: 0,
          label: physical(entry),
        };
  if (!base?.max) return;
  if (isSelected && $("strokeCompare").open) strokeComparison.sample(depth, performance.now());
  const edits = selection.has(trackedPos) ? draft : {};
  const activeMode = edits.mode ?? base.mode;
  const field = activeMode === 0 ? "actuation" : "first";
  const pick = (name, floor = board.minimum) => {
    const edited = edits[name];
    return Number.isInteger(edited) && edited >= floor && edited <= base.max ? edited : base[name];
  };
  const threshold = base[field] != null || Number.isInteger(edits[field]) ? pick(field) : undefined;
  const rtPress = base.press != null || Number.isInteger(edits.press) ? pick("press") : undefined;
  const rtRelease = base.release != null || Number.isInteger(edits.release) ? pick("release") : undefined;
  const topDead = base.top != null || Number.isInteger(edits.top) ? pick("top", 0) : 0;
  const bottomDead = base.bottom != null || Number.isInteger(edits.bottom) ? pick("bottom", 0) : 0;
  const preview =
    (threshold !== undefined && threshold !== base[field]) ||
    activeMode !== base.mode ||
    (activeMode > 0 && (rtPress !== base.press || rtRelease !== base.release));
  const jump = $("selectTrackedKey");
  if (jump) {
    const showJump = !isSelected && keyTabs.has(tab);
    jump.hidden = !showJump;
    if (showJump) {
      jump.textContent = "Edit " + base.label;
      jump.dataset.targetPos = trackedPos;
    }
  }
  const prefix = $("trackingPrefix");
  if (prefix) {
    if (!isSelected) {
      prefix.textContent = "Live · ";
      prefix.hidden = false;
    } else {
      prefix.textContent = "Tracking ";
      prefix.hidden = selection.size <= 1;
    }
  }
  window.travelMotion?.sample({
    time: performance.now(),
    depth,
    pressed,
    label: base.label,
    max: base.max,
    threshold,
    topDead,
    bottomDead,
    rtMode: activeMode,
    rtPress,
    rtRelease,
    preview,
  });
}
function recoveryField(input) {
  if (!input?.labels?.length) return "";
  const value = input.type === "checkbox" ? (input.checked ? "On" : "Off") : input.selectedOptions?.[0]?.text ?? input.value;
  const unit = input.closest(".field")?.querySelector(".unit")?.textContent;
  return value ? input.labels[0].textContent.trim() + " " + value + (unit ? " " + unit : input.type === "range" ? "%" : "") : "";
}
function changedQuickLights() {
  return ["quickPower","quickEffect","quickBrightness","quickSpeed"].filter((_,i) => draft.quickLight[i] !== quickState.base[i]);
}
function recoveryScope(shortcut) {
  const profile = profileLabel(board.profile);
  if (clearingOverrideZone) return "All profiles · " + clearingOverrideZone + " · Clear all individual color overrides";
  if (shortcut) return [profile, "Profile shortcuts", $("shortcutDialog").dataset.os, $("shortcutLayer").selectedOptions[0].text,
    $("shortcutKey").selectedOptions[0].text + " → " + $("shortcutSlot").selectedOptions[0].text].join(" · ");
  if (!recordingHistory) return profile + " · Undo or redo";
  if (draft.hardware && hardwareEdits.size) return Array.from(hardwareEdits.values(), edit => edit.describe()).join("\n");
  const lines = [];
  if (draft.quickLight && quickState) {
    const fields = changedQuickLights();
    lines.push([profile,"Key backlight",...fields.map(id => recoveryField($(id)))].join(" · "));
  }
  if ("quickRate" in draft) lines.push("Keyboard-wide · " + recoveryField($("quickRate")));
  const fields = Object.keys(draft).filter(id => id !== "quickLight" && id !== "quickRate");
  if (fields.length || !lines.length) {
    const scope = [tab === "device" ? "Keyboard-wide" : profile, titles[tab]];
    if (tab === "remap") scope.push(remapSystem === 1 ? "macOS" : "Windows", ["Base","Fn 1","Fn 2","Fn 3"][layer]);
    if (keyTabs.has(tab) && selection.size && (tab !== "quick" || fields.length))
      scope.push(selection.size === 1 ? physical() : selection.size + " selected keys");
    const profileInputs = {name:"profileName", color:"profileColor", incompleteColor:"profileColorHex"};
    for (const id of fields) {
      const detail = recoveryField($(tab === "profiles" ? profileInputs[id] || id : id));
      if (detail) scope.push(detail);
    }
    lines.push(scope.join(" · "));
  }
  return lines.join("\n");
}
function offline(message) {
  interfaceMotion.stopGallery();
  const shortcut = $("shortcutDialog").open &&
    (!$("shortcutSave").disabled || $("shortcutDialog").querySelector('form[method="dialog"] button').disabled);
  if (board && !window.su66Demo?.active && (changed() || saving || saveError || pendingHistory || !recordingHistory || shortcut || clearingOverrideZone)) {
    const draftFields = Object.keys(draft);
    const selectedKey = shortcut ? $("shortcutKey").value : posId(key);
    const shared = tab === "device" || (tab === "lighting" && lightingPaint) ||
      (tab === "quick" && draftFields.length === 1 && draftFields[0] === "quickRate");
    let control = draftFields.find(id => $(id));
    if (shortcut) control = "code";
    else if (draft.quickLight && quickState) control = changedQuickLights()[0];
    else if (tab === "device" && hardwareEdits.size) control = "hw-" + hardwareEdits.keys().next().value;
    else if (tab === "lighting") {
      const pending = hardwareEdits.values().next().value;
      control = clearingOverrideZone ? "individualLighting" : pending?.control || (lightingPaint ? "hwOverride" : "effect");
    }
    if (tab === "profiles") control = "color" in draft ? "profileColor" : "profileName";
    interruptedEdit = {
      text:"Check these values on the keyboard you were editing and reapply any missing changes.\n" + recoveryScope(shortcut),
      tab:shortcut ? "remap" : tab, slot:board.profile, profile:profileLabel(board.profile), shared:shared && !shortcut,
      os:shortcut ? $("shortcutDialog").dataset.os : remapSystem === 1 ? "macOS" : "Windows",
      layer:shortcut ? Number($("shortcutLayer").value) : layer, area, lightingPaint, led:hardwareStripLed,
      positions:shortcut ? [selectedKey] : [...selection], selectedKey, control,
    };
  }
  $("saveRecovery").hidden = true;
  if (window.su66Demo?.active) window.su66Demo.stop();
  if ($("demoBanner")) $("demoBanner").hidden = true;
  cancelRemapListen?.();
  resetTesterStats();
  externalProfile = null;
  if ($("shortcutDialog").open) $("shortcutDialog").close();
  if (board && $("settingsSearch").open) $("settingsSearch").close();
  keyMapRecords = null;
  quickState = null;
  brightnessPreview = null;
  rgbPaused = false;
  clearRgbFrames();
  $("quickHardware").hidden = true;
  clearTimeout(saveTimer);
  clearTimeout(savedFeedbackTimer);
  savedFeedbackTimer = 0;
  saveError = "";
  board = null;
  original = "";
  draft = {};
  context++;
  profileHistories.clear();
  undoLog = [];
  redoLog = [];
  editDeltas = [];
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
  clearFields();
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
    pendingHistory = { before: await api("profile_export"), action, area: more.area ?? area };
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
    if (window.su66Demo?.active) reply = await window.su66Demo.request(action, data);
    else if (window.browserUSB) reply = await window.browserUSB.request(action,data);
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
  if (action === "connect") {
    if (board?.session !== reply.value.session) {
      profileHistories.clear();
      rgbPaused = false;
      clearRgbFrames();
    } else if (board.profile !== reply.value.profile) clearRgbFrames();
    useProfileHistory(reply.value.profile);
  }
  return reply.value;
}
async function job(task) {
  if (busy) return;
  const focused = document.activeElement;
  const focusTab = tab;
  const refocus = focused?.closest("#keyboard, #fields, #comparePresets, #mapTools, #tuningOverview, #remapLayers, #quickHardware");
  const navTarget = focused?.closest("nav [data-tab]");
  const historyButton = focused?.matches("#undo, #redo");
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
      const { before, action, area } = pendingHistory;
      pendingHistory = null;
      try {
        const after = await api("profile_export");
        if (after.sourceSlot === before.sourceSlot && JSON.stringify(before) !== JSON.stringify(after)) {
          pushHistory({ slot: before.sourceSlot, before, after, action, area });
        }
      } catch (e) {
        notice(e.message);
      }
    } else if (board && editDeltas.length) pushHistory({ slot: board.profile, edits: editDeltas });
    editDeltas = [];
    busy = false;
    syncControls();
    if (((refocus && tab === focusTab) || navTarget?.dataset.tab === tab || historyButton) && document.activeElement === document.body) {
      const control = focused.isConnected ? focused : focused.id ? $(focused.id) : null;
      const next = historyButton && control?.disabled ? $(control.id === "undo" ? "redo" : "undo") : control;
      next?.focus({ preventScroll: true });
    }
    finish();
    activeJob = null;
    if (externalProfile && board) void job(followOnboardProfile);
  }
}
const overviewLegends = {
  "Backspace": "⌫", "Tab": "⇥", "Caps": "⇪", "Enter": "↵", "L Shift": "⇧", "R Shift": "⇧",
  "L Ctrl": "Ctrl", "L Alt": "Alt", "R Alt": "Alt", "Space L": "Sp L", "Space": "Sp", "Space R": "Sp R", "Fn 1": "Fn",
};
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
      const legend = document.createElement("span");
      legend.className = "key-legend";
      legend.textContent = text;
      const mark = document.createElement("span");
      mark.className = "key-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.append(document.createElement("span"), document.createElement("span"));
      button.append(legend, mark);
      button.dataset.legend = text;
      button.dataset.pos = row + "-" + col;
      const rgb = rgbFrames[0]?.colors[button.dataset.pos];
      if (rgb) button.style.setProperty("--key-rgb",rgb);
      picker.add(new Option(text, button.dataset.pos));
      button.onclick = (event) => {
        if (tab === "calibration" || calibrating()) {
          if (window.su66Demo?.active) window.su66Demo.calibrateKey(button.dataset.pos);
          key = entry;
          selection = new Set([posId(key)]);
          highlight();
          return;
        }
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
  if (!cap) {
    highlight();
    return;
  }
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
    const active = selection.has(b.dataset.pos) && (tab !== "lighting" || lightingPaint);
    b.classList.toggle("selected", active);
    b.setAttribute("aria-pressed", active);
    b.tabIndex = b.dataset.pos === posId(key) ? 0 : -1;
    b.classList.remove("pressed", "live-active", "live-pressed");
    b.style.removeProperty("--live-depth");
    if (tab !== "tester") b.classList.remove("tested");
    if (tab !== "calibration" && !calibrating()) {
      b.classList.remove("needs-calibration", "calibrated-new");
      b.removeAttribute("aria-description");
    }
    if (tab !== "advanced") b.removeAttribute("data-adv-badge");
    const mapped = layerMap[b.dataset.pos];
    const remapped = tab === "remap" && mapped && mapped[0] !== mapped[1];
    b.classList.toggle("remapped", Boolean(remapped));
    delete b.dataset.layerAction;
    if (tab === "remap" && mapped) {
      const assignment = label(mapped[0]);
      const space = mapped[0] === 44 && b.dataset.legend.startsWith("Space");
      b.firstElementChild.textContent = layer || space ? b.dataset.legend : assignment;
      if (layer && mapped[0] !== 1) b.dataset.layerAction = assignment.replace(/^Activate profile /, "Profile ");
      b.setAttribute("aria-label", b.dataset.legend + " mapped to " + assignment + (remapped ? " (factory: " + label(mapped[1]) + ")" : ""));
      b.removeAttribute("title");
    } else {
      b.firstElementChild.textContent = b.dataset.legend;
      if (keyTabs.has(tab) || tab === "lighting") b.removeAttribute("title");
      else b.title = b.dataset.legend;
    }
    const shortLegend = overviewLegends[b.firstElementChild.textContent];
    if (shortLegend) b.firstElementChild.dataset.compact = shortLegend;
    else delete b.firstElementChild.dataset.compact;
  });
  $("selected").textContent =
    selection.size === 1 ? physical() + " selected" : selection.size + " keys selected";
  $("selected").hidden = keyTabs.has(tab);
  $("trackingPrefix").hidden = selection.size <= 1;
  const picker = $("chooseKey");
  picker.value = selection.size === 1 && $("touchSelect").getAttribute("aria-pressed") !== "true" ? posId(key) : "";
  if (picker.options.length) picker.options[0].textContent = picker.value ? "Choose a key…" : $("selected").textContent;
  drawKeyMap();
}
const tuningViews = new Set(["quick", "rt", "tuning"]);
let keyMapRecords = null;
let rgbPaused = false;
const rgbFrames = [null,null];
let rgbFreshnessTimer = 0;
function currentRgbFrame() {
  return rgbFrames[tab === "lighting" && area === 1 ? 1 : 0];
}
function clearRgbFrames() {
  rgbFrames.fill(null);
  clearTimeout(rgbFreshnessTimer);
  rgbFreshnessTimer = 0;
  const keyboard = $("keyboard"), strip = $("hwStrip");
  interfaceMotion.settleRgb(keyboard);
  if (strip) interfaceMotion.settleRgb(strip);
  for (const element of document.querySelectorAll("#keyboard .key, #hwStrip i")) {
    delete element.dataset.rgb;
    element.style.removeProperty("--key-rgb");
    element.style.removeProperty("--rgb-before");
  }
  updateRgbCaption();
}
function updateRgbCaption() {
  const caption = $("stripCaption") || $("rgbCaption");
  const frame = currentRgbFrame();
  const waiting = !frame || performance.now() - frame.time >= 750;
  const pause = $("stripPause") || $("pauseRgb");
  const action = rgbPaused ? "Resume preview" : waiting ? "Waiting for RGB" : "Pause preview";
  if (pause.textContent !== action) pause.textContent = action;
  pause.disabled = !rgbPaused && waiting;
  let text;
  if (rgbPaused) text = frame ? "Preview paused. Keyboard lighting continues." : "No frame from this zone yet. Resume to read its lighting.";
  else if (tab === "quick" && brightnessPreview !== null) text = "Brightness preview · " + brightnessPreview + "%";
  else if (!frame) text = "Waiting for keyboard lighting.";
  else if (waiting) text = "Showing the last lighting frame from your keyboard.";
  else if (tab === "lighting" && area === 1) text = "Receiving live lighting from your keyboard.";
  else if (tab === "lighting") text = "Key backlight";
  else if (tab === "quick" && quickState) {
    const [power, effect, brightness] = quickState.base;
    const name = hasEffectSamples(0) && observedEffects[effect] || effectName(effect, 0);
    text = power ? "Live RGB · " + name + " · " + brightness + "% brightness" : "Backlight off";
  } else if (tuningViews.has(tab)) text = window.su66Demo?.active ? "Live RGB" : "Live RGB · Edits save automatically.";
  else text = "";
  if (caption.textContent !== text) caption.textContent = text;
}
function checkRgbFrameAge() {
  rgbFreshnessTimer = 0;
  updateRgbCaption();
  const frame = currentRgbFrame();
  if (!frame) return;
  const remaining = 750 - (performance.now() - frame.time);
  if (remaining > 0) rgbFreshnessTimer = setTimeout(checkRgbFrameAge, Math.ceil(remaining));
}
function receivedRgbFrame(zone, colors) {
  const now = performance.now();
  const wasStale = !rgbFrames[zone] || now - rgbFrames[zone].time >= 750;
  rgbFrames[zone] = {colors,time:now};
  if (wasStale) updateRgbCaption();
  if (!rgbFreshnessTimer) rgbFreshnessTimer = setTimeout(checkRgbFrameAge, 750);
}
function toggleRgbPreview() {
  rgbPaused = !rgbPaused;
  if (rgbPaused) {
    interfaceMotion.settleRgb($("keyboard"));
    const strip = $("hwStrip");
    if (strip) interfaceMotion.settleRgb(strip);
  } else for (const frame of rgbFrames) if (frame) frame.time = -Infinity;
  drawKeyMap();
}
$("pauseRgb").onclick = toggleRgbPreview;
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
    ["quickMap", "Default Quick Settings map", [...mapControl.options].map(option => [option.value, option.text])],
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
const mapControl = $("mapMetric");
const narrowBoard = matchMedia("(max-width: 650px)");
const fittedViews = new Set(["quick", "tuning", "rt", "tester", "lighting", "remap", "advanced", "switches", "calibration"]);
function boardSizeView() {
  return tab === "lighting" && lightingPaint ? "per-key-colors" : tab;
}
function syncBoardSize() {
  const available = board && narrowBoard.matches && (keyTabs.has(tab) || ["lighting","tester","switches","calibration"].includes(tab));
  const fit = available && fittedViews.has(boardSizeView());
  const button = $("quickBoardSize");
  button.hidden = !available;
  button.disabled = busy || !board;
  button.textContent = fit ? "Enlarge keys" : "Fit keyboard";
  if (available) $("stage").dataset.boardSize = fit ? "fit" : "large";
  else delete $("stage").dataset.boardSize;
  $("keyboard").inert = busy || !board || (tab === "lighting" && !lightingPaint);
}
$("quickBoardSize").onclick = () => {
  const view = boardSizeView();
  const enlarge = fittedViews.has(view);
  if (enlarge) fittedViews.delete(view);
  else fittedViews.add(view);
  drawKeyMap();
  window.refreshShell?.();
  if (enlarge) $("keyboard").querySelector('[tabindex="0"]')?.scrollIntoView({block:"nearest", inline:"nearest", container:"nearest"});
};
narrowBoard.addEventListener("change", () => {
  placeQuickCompare();
  drawKeyMap();
  window.refreshShell?.();
});
if (tuningViews.has(tab)) mapControl.value = tab === "quick" ? quickMapPreference() : tab === "rt" ? "rapid" : "actuation";
const mapMetrics = {
  actuation: "Actuation",
  press: "Re-press",
  release: "Release",
};
const mapHints = {
  actuation: "Press depth in mm. Bars show how far the key travels before it registers.",
  rapid: "Re-press at top left, release at bottom right if different (mm). Gray means RT is off.",
  press: "Re-press distance (mm). Gray keys have RT off.",
  release: "Release distance (mm). Gray keys have RT off.",
};
const keyReadout = $("keyPreview");
const touchKeyDetail = matchMedia("(any-pointer: coarse)");
const scopeSelector = "[data-key-scope], [data-preview-positions], #keyboard .key";
let keyPreview = null, previewTimer = 0, leavePreviewTimer = 0, previewTouch = false;
const firstActuationDepth = (settings) => settings.mode ? settings.first : settings.actuation;
function tuningKeyData(pos, saved) {
  if (!saved) {
    const raw = keyMapRecords?.[pos];
    if (!raw) return null;
    saved = parseTravelRecord(raw);
  }
  if (!selection.has(pos)) return saved;
  const values = {...saved};
  for (const [name, value] of Object.entries(draft)) {
    if (Number.isInteger(value) && Object.hasOwn(values, name)) values[name] = value;
  }
  return values;
}
function distanceDescription(values) {
  const mm = value => formatTravelDistance(value) + " mm";
  const first = "Actuation " + mm(firstActuationDepth(values));
  if (!values.mode) return first + " · Rapid Trigger off";
  const interval = values.mode === 2 ? " · Interval RT" : "";
  return first + interval + " · Re-press " + mm(values.press) + " · Release " + mm(values.release);
}
function inspectKey(cap) {
  const pos = cap.dataset.pos;
  const title = cap.dataset.legend;
  if (tuningViews.has(tab)) {
    const values = tuningKeyData(pos);
    if (!values) return null;
    if (!values.max) return {title, detail: "No travel range configured", positions: []};
    const deadZones = tab === "tuning" ? " · Dead zones " + formatTravelDistance(values.top) + "/" + formatTravelDistance(values.bottom) + " mm" : "";
    return {title, detail: distanceDescription(values) + deadZones, positions: []};
  }
  if (tab === "remap") {
    const mapping = layerMap[pos];
    if (!mapping) return null;
    const [saved, factory] = mapping;
    const assigned = selection.has(pos) ? draft.code ?? saved : saved;
    const layerName = layer ? "Fn " + layer : "Base";
    let detail = layerName + " · " + label(assigned);
    if (assigned === 0) detail += " · No input";
    if (assigned !== factory) detail += " · Factory " + label(factory);
    return {title, detail, positions: []};
  }
  if (tab === "advanced") {
    return {title, detail: cap.dataset.advancedDetail || "No advanced binding", positions: cap.dataset.advancedPositions?.split(" ") || []};
  }
  if (tab === "lighting" && area === 0 && lightingPaint) {
    const color = currentRgbFrame()?.colors[pos];
    return {title, detail: color ? "Preview color · " + color.toUpperCase() : "Individual key lighting", positions: []};
  }
  return null;
}
function tuningScope(source, scope) {
  const title = (source.querySelector("label") || source).firstChild.textContent;
  const positions = [...selection];
  const active = positions.filter(pos => {
    const mode = tuningKeyData(pos)?.mode;
    if (scope === "actuation") return mode === 0;
    if (["first", "press", "release", "rapid-card"].includes(scope)) return Boolean(mode);
    return true;
  });
  const saved = historyKeyNames(positions);
  let detail = "Applies to " + saved;
  if (scope === "activation-card") detail = "Depth in mm";
  else if (scope === "rapid-card") {
    detail = "Re-press / release in mm";
  }
  else if (active.length !== positions.length) {
    detail = active.length ? "Active on " + historyKeyNames(active) + ". Saved for " + saved + "."
      : (scope === "actuation" ? "Used in Fixed actuation mode. " : "Rapid Trigger is off. ") + "Saved for " + saved + ".";
  }
  const card = scope.endsWith("-card");
  const metric = card ? (scope === "activation-card" ? "actuation" : "rapid") : null;
  const stored = scope === "rapid-card" ? [] : positions.filter(pos => !active.includes(pos));
  // Keep the keycaps clear and point to the matching distances below the keyboard.
  if (mapControl.value === "rgb" && (card || ["first", "actuation", "press", "release"].includes(scope))) {
    let reading = metric || scope;
    if (scope === "first") reading = "actuation";
    if (scope === "press" && !$("splitSensitivity")?.checked) reading = "rapid";
    return {title, detail, positions: active, stored, reading};
  }
  const values = new Map();
  if (scope !== "mode") {
    for (const pos of card ? Object.keys(keyMapRecords || {}) : active) {
      const keyData = tuningKeyData(pos);
      if (!keyData?.max || (scope === "rapid-card" && !keyData.mode)) continue;
      const id = scope === "rapid-card" ? "press" : scope;
      const value = formatTravelDistance(scope === "activation-card" ? firstActuationDepth(keyData) : keyData[id]);
      const paired = id === "press" && (scope === "rapid-card" || !$("splitSensitivity")?.checked);
      values.set(pos, paired && keyData.press !== keyData.release ? [value, formatTravelDistance(keyData.release)] : [value]);
    }
  }
  return {title, detail, positions: active, stored, values, metric};
}
function previewContent(source) {
  if (!board || busy || source.closest("[inert]") || source.matches(":disabled")) return null;
  if (source.matches(".key")) return inspectKey(source);
  if (source.dataset.previewPositions) {
    return {title: source.dataset.previewTitle || source.firstElementChild.textContent, detail: source.dataset.previewDetail || source.lastElementChild.textContent, positions: source.dataset.previewPositions.split(" ")};
  }
  const scope = source.dataset.keyScope;
  if (Object.hasOwn(selectionTools, scope)) {
    const positions = selectionTools[scope]().map(posId);
    const detail = positions.length ? (scope === "clearSelection" ? "Deselects " : "Selects ") + historyKeyNames(positions) : "No keys to select";
    return {title: source.textContent, detail, positions};
  }
  if (scope === "preset") {
    const verb = source.hasAttribute("aria-current") ? "Already matches " : "Applies to ";
    return {title: source.firstElementChild.textContent, detail: verb + historyKeyNames(selection), positions: [...selection]};
  }
  return tuningViews.has(tab) && selection.size ? tuningScope(source, scope) : null;
}
function showKeyDetail({title, detail}) {
  const line = detail.replaceAll("\n", " · ");
  if (keyReadout.firstElementChild.textContent !== title) keyReadout.firstElementChild.textContent = title;
  if (keyReadout.lastElementChild.textContent !== line) keyReadout.lastElementChild.textContent = line;
  keyReadout.hidden = false;
}
function updateSelectedKeyDetail() {
  if (keyPreview?.ready) return;
  const cap = touchKeyDetail.matches && board && selection.has(posId(key)) && $("keyboard").querySelector('[data-pos="' + posId(key) + '"]');
  const content = cap && inspectKey(cap);
  if (content) showKeyDetail(content);
  else keyReadout.hidden = true;
}
touchKeyDetail.addEventListener("change", updateSelectedKeyDetail);
function clearKeyPreview(immediate = false) {
  clearTimeout(previewTimer);
  clearTimeout(leavePreviewTimer);
  if (!keyPreview) return;
  $("tuningGroups").querySelector("[data-inspected]")?.removeAttribute("data-inspected");
  paintKeyPreview({}, immediate);
  const anchor = keyPreview.anchor;
  const describedBy = (anchor.getAttribute("aria-describedby") || "").split(/\s+/).filter(id => id && id !== keyReadout.id);
  if (describedBy.length) anchor.setAttribute("aria-describedby", describedBy.join(" "));
  else anchor.removeAttribute("aria-describedby");
  keyPreview = null;
  updateSelectedKeyDetail();
}
function paintKeyPreview({positions, stored, values, metric, reading}, immediate) {
  const active = new Set(positions), inactive = new Set(stored);
  const motion = {show: [], hide: [], showMap: [], hideMap: []};
  const keyboard = $("keyboard");
  if (reading) $("tuningGroups").dataset.highlight = reading;
  else delete $("tuningGroups").dataset.highlight;
  const hasMap = keyboard.classList.contains("value-map");
  const replacesMap = hasMap && metric && metric !== mapControl.value;
  const compact = $("stage").dataset.boardSize === "fit";
  const dim = !compact && !hasMap && Boolean(values?.size);
  if (keyboard.hasAttribute("data-reading-keys") !== dim) {
    keyboard.toggleAttribute("data-reading-keys", dim);
    interfaceMotion.keyPreviewLighting(keyboard, dim, immediate);
  }
  for (const cap of keyboard.querySelectorAll(".key")) {
    const pos = cap.dataset.pos;
    if (active.has(pos) || inactive.has(pos)) cap.dataset.scopePreview = active.has(pos) ? "active" : "stored";
    else delete cap.dataset.scopePreview;
    const [primary, secondary] = hasMap && metric === mapControl.value ? [] : values?.get(pos) || [];
    const wasPrimary = cap.hasAttribute("data-scope-value");
    const wasSecondary = cap.hasAttribute("data-scope-secondary");
    const showPrimary = primary !== undefined;
    const showSecondary = secondary !== undefined;
    const hideMap = !compact && hasMap && (Boolean(replacesMap && values) || showPrimary);
    if (cap.hasAttribute("data-preview-map") !== hideMap) {
      cap.toggleAttribute("data-preview-map", hideMap);
      motion[hideMap ? "hideMap" : "showMap"].push(cap);
    }
    const mark = cap.lastElementChild;
    if (showPrimary) {
      if (mark.firstElementChild.textContent !== String(primary)) mark.firstElementChild.textContent = primary;
      cap.dataset.scopeValue = primary;
    }
    else delete cap.dataset.scopeValue;
    if (showSecondary) {
      if (mark.lastElementChild.textContent !== String(secondary)) mark.lastElementChild.textContent = secondary;
      cap.dataset.scopeSecondary = secondary;
    }
    else delete cap.dataset.scopeSecondary;
    if (wasPrimary !== showPrimary) motion[showPrimary ? "show" : "hide"].push(mark.firstElementChild);
    if (wasSecondary !== showSecondary) motion[showSecondary ? "show" : "hide"].push(mark.lastElementChild);
  }
  interfaceMotion.keyPreview(motion, immediate);
}
function renderKeyPreview() {
  if (!keyPreview?.source.isConnected) return clearKeyPreview();
  const {source, anchor, focus, ready} = keyPreview;
  if (!ready) return;
  const content = previewContent(source);
  if (!content) return clearKeyPreview();
  paintKeyPreview(content);
  showKeyDetail(content);
  if (source.matches(".key") && !$("tuningOverview").hidden) {
    const row = $("tuningGroups").querySelector('[data-preview-positions~="' + source.dataset.pos + '"]');
    row?.setAttribute("data-inspected", "");
    if ($("tuningOverview").scrollHeight > $("tuningOverview").clientHeight)
      row?.scrollIntoView({block:"nearest", container:"nearest"});
  }
  if (focus && !anchor.hasAttribute("aria-description")) {
    const describedBy = new Set((anchor.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
    describedBy.add(keyReadout.id);
    anchor.setAttribute("aria-describedby", [...describedBy].join(" "));
  }
}
function startKeyPreview(source, anchor, focus) {
  if (keyPreview?.source === source && keyPreview.anchor === anchor && keyPreview.focus === focus) return;
  clearKeyPreview();
  keyPreview = {source, anchor, focus, ready: focus};
  renderKeyPreview();
  if (focus || !keyPreview) return;
  previewTimer = setTimeout(() => {
    keyPreview.ready = true;
    renderKeyPreview();
  }, 130);
}
document.addEventListener("pointerover", event => {
  if (event.pointerType === "touch" || event.buttons) return;
  const source = event.target.closest(scopeSelector);
  if (!source) return;
  clearTimeout(leavePreviewTimer);
  startKeyPreview(source, source, false);
});
document.addEventListener("pointerout", event => {
  if (event.pointerType === "touch" || !keyPreview || keyPreview.focus) return;
  const {source} = keyPreview;
  if (source.contains(event.relatedTarget)) return;
  if (source.contains(event.target)) leavePreviewTimer = setTimeout(clearKeyPreview, 80);
});
document.addEventListener("focusin", event => {
  if (previewTouch || !event.target.matches(":focus-visible")) return;
  const source = event.target.closest(scopeSelector);
  if (source) startKeyPreview(source, event.target, true);
});
document.addEventListener("focusout", event => {
  if (keyPreview?.focus && keyPreview.anchor === event.target) clearKeyPreview();
});
document.addEventListener("pointerdown", event => {
  previewTouch = event.pointerType === "touch";
  if (previewTouch || event.target.closest("#keyboard .key")) clearKeyPreview();
}, true);
document.addEventListener("keydown", event => {
  previewTouch = false;
  if (event.key === "Escape") clearKeyPreview();
}, true);
document.addEventListener("scroll", () => {
  if (!keyPreview) return;
  if (!keyPreview.focus && !keyPreview.source.matches(":hover")) clearKeyPreview();
}, true);
window.addEventListener("resize", () => clearKeyPreview(true));
window.addEventListener("blur", () => clearKeyPreview(true));
function compactDistanceHint() {
  const caps = [...$("keyboard").querySelectorAll(".key")];
  const groups = new Map();
  for (const cap of caps) {
    const {value, secondary} = cap.dataset;
    let setting = value || "";
    if (value && value !== "Off") {
      setting = value + " mm";
      if (secondary) setting += " re-press / " + secondary + " mm release";
    }
    if (!groups.has(setting)) groups.set(setting, []);
    groups.get(setting).push(cap);
  }
  const ready = groups.size > 0 && !groups.has("");
  let reference = "";
  if (ready) {
    let most = 0;
    for (const [setting, keys] of groups) {
      if (keys.length > most) {
        reference = setting;
        most = keys.length;
      }
    }
  }
  for (const [setting, keys] of groups) {
    for (const cap of keys) cap.toggleAttribute("data-map-difference", ready && setting !== reference);
  }
  if (!ready) return "Reading key distances…";
  if (reference === "Off") return groups.size === 1 ? "Rapid Trigger is off on every key." : "Stripes mark keys with Rapid Trigger on.";
  return groups.size === 1 ? "All keys use " + reference + "." : "Striped keys differ from " + reference + ".";
}
function clearOverviewKeys() {
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    cap.removeAttribute("data-different");
    cap.removeAttribute("data-preview");
    cap.removeAttribute("aria-description");
  }
}
function drawTuningOverview(overview) {
  const rows = $("tuningGroups");
  const groups = new Map();
  const caps = new Map([...$("keyboard").querySelectorAll(".key")].map(cap => [cap.dataset.pos, cap]));
  for (const entry of board.keys) {
    const pos = posId(entry);
    const raw = keyMapRecords?.[pos];
    if (!raw) {
      rows.replaceChildren();
      hwNode("td", hwNode("tr", rows), "Reading key settings…").colSpan = 5;
      if (overview) clearOverviewKeys();
      return;
    }
    const saved = parseTravelRecord(raw);
    const settings = tuningKeyData(pos, saved);
    const {mode, press, release} = settings;
    const actuation = firstActuationDepth(settings);
    // In fixed mode the saved Rapid Trigger distances have no effect.
    const signature = [actuation, mode, mode && press, mode && release].join("/");
    if (!groups.has(signature)) groups.set(signature, {actuation, mode, press, release, keys: [], edits: new Set()});
    const group = groups.get(signature);
    group.keys.push(entry);
    if (overview) {
      const cap = caps.get(pos);
      const actuationEdited = actuation !== firstActuationDepth(saved);
      const pressEdited = mode && press !== saved.press;
      const releaseEdited = mode && release !== saved.release;
      if (actuationEdited) group.edits.add("actuation");
      if (pressEdited) group.edits.add("press");
      if (releaseEdited) group.edits.add("release");
      const preview = actuationEdited || pressEdited || releaseEdited || mode !== saved.mode;
      cap.toggleAttribute("data-preview", preview);
      cap.setAttribute("aria-description", distanceDescription(settings) + (preview ? ", unsaved preview" : ""));
    }
  }
  const ordered = [...groups.values()].sort((a, b) => a.keys.length - b.keys.length);
  const largest = ordered.at(-1)?.keys;
  const majority = largest?.length > board.keys.length / 2 ? largest : null;
  const fragment = document.createDocumentFragment();
  let current;
  for (const {keys, actuation, mode, press, release, edits} of ordered) {
    const positions = keys.map(posId);
    const row = hwNode("tr", fragment);
    const head = hwNode("th", row);
    head.scope = "row";
    const different = majority && keys !== majority;
    row.toggleAttribute("data-different", different);
    if (overview) for (const pos of positions) caps.get(pos).toggleAttribute("data-different", different);
    const labels = positions.map(pos => caps.get(pos).dataset.legend);
    let name = labels.join(", ");
    if (keys === majority && keys.length > 1) name = (groups.size === 1 ? "All " : "Other ") + keys.length + " keys";
    else if (keys.length > 4) name = labels.slice(0, 3).join(", ") + " + " + (keys.length - 3) + " more";
    const button = hwButton(head, name, () => selectSet(keys));
    button.id = "group-" + positions[0];
    button.setAttribute("aria-label", "Select " + name);
    row.dataset.previewPositions = positions.join(" ");
    row.dataset.previewTitle = name;
    row.dataset.previewDetail = keys.length === 1 ? "Select this key" : "Select all " + keys.length + " keys in this row";
    if (selection.size && positions.includes(posId(key))) {
      current = row;
      row.setAttribute("data-current", "");
    }
    row.toggleAttribute("data-selected", positions.every(pos => selection.has(pos)));
    row.toggleAttribute("data-target", positions.some(pos => selection.has(pos)));
    const distance = (value, field) => {
      const cell = hwNode("td", row, formatTravelDistance(value), field);
      hwNode("span", cell, " mm");
      cell.toggleAttribute("data-edited", edits.has(field));
    };
    distance(actuation, "actuation");
    if (mode) {
      const trigger = mode === 2 ? "Interval RT" : "Continuous RT";
      hwNode("small", head, trigger);
      distance(press, "press");
      distance(release, "release");
      hwNode("td", row, trigger, "trigger-mode");
    } else {
      hwNode("td", row, "Rapid Trigger off", "trigger-off").colSpan = 3;
    }
  }
  // A drag can split or merge a group above the editor on a narrow screen.
  const control = document.activeElement.closest("#fields input");
  const top = control?.getBoundingClientRect().top;
  rows.replaceChildren(fragment);
  if (current && groups.size > 3) current.scrollIntoView({block:"nearest", container:"nearest"});
  if (control) {
    const shift = control.getBoundingClientRect().top - top;
    if (shift) window.scrollBy(0, shift);
  }
}
function drawKeyMap({selectedOnly = false} = {}) {
  syncBoardSize();
  const tuning = tuningViews.has(tab);
  const lighting = tab === "lighting";
  $("mapTools").hidden = (!tuning && !lighting) || !board;
  mapControl.parentElement.hidden = lighting;
  const metric = mapControl.value;
  $("tuningOverview").hidden = !tuning || !board;
  const overview = tuning && metric === "rgb";
  if (!overview && $("keyboard").classList.contains("overview-map")) clearOverviewKeys();
  $("keyboard").classList.toggle("overview-map", overview);
  if (tuning && board) drawTuningOverview(overview);
  const visible = tuning && metric !== "rgb";
  $("pauseRgb").hidden = (!lighting && (!tuning || metric !== "rgb")) || !board;
  $("rgbCaption").hidden = $("pauseRgb").hidden;
  updateRgbCaption();

  $("pauseRgb").title = "Pause or resume the on-screen backlight preview";
  const paired = metric === "rapid";
  $("keyboard").classList.toggle("paired-map", visible && paired);
  $("matchKeys").hidden = !visible || !board;
  $("matchKeys").disabled = !visible || !selection.size || !keyMapRecords || busy;
  $("keyboard").classList.toggle("value-map", visible);
  $("mapScale").hidden = !visible;
  $("mapDetail").hidden = !visible;
  if (!visible || !board) return;
  let selectedDetail = "";
  let preview = false;
  for (const cap of $("keyboard").querySelectorAll(selectedOnly ? ".key.selected" : ".key")) {
    const pos = cap.dataset.pos;
    const raw = keyMapRecords?.[pos];
    if (!raw) {
      cap.dataset.value = "";
      cap.dataset.secondary = "";
      cap.removeAttribute("data-preview");
      cap.style.removeProperty("--depth-fill");
      continue;
    }
    const saved = parseTravelRecord(raw);
    const values = tuningKeyData(pos, saved);
    const {press, release} = values;
    const rt = values.mode !== 0;
    const actuation = firstActuationDepth(values);
    const field = paired ? "press" : metric;
    const depth = metric === "actuation" ? actuation : values[field];
    const active = metric === "actuation" || rt;
    const savedActive = metric === "actuation" || saved.mode !== 0;
    const savedDepth = metric === "actuation" ? firstActuationDepth(saved) : saved[field];
    const unsaved = active !== savedActive || (active && (depth !== savedDepth || (paired && release !== saved.release)));
    cap.toggleAttribute("data-preview", unsaved);
    cap.toggleAttribute("data-equal-depth", paired && rt && press === release);
    if (unsaved) preview = true;
    cap.dataset.value = active ? formatTravelDistance(depth) : "Off";
    cap.dataset.secondary = paired && active ? formatTravelDistance(release) : "";
    cap.style.setProperty("--depth-fill", (active ? Math.min(100, 100 * depth / Math.max(1, values.max)) : 0) + "%");
    const spoken = paired ? distanceDescription(values) : mapMetrics[metric] + " " + (active ? cap.dataset.value + " mm" : "off");
    cap.setAttribute("aria-label", cap.dataset.legend + ", " + spoken + (unsaved ? ", unsaved preview" : ""));
    if (pos === posId(key) && selection.has(pos)) {
      selectedDetail = paired ? (active ? "Re-press " + cap.dataset.value + " / release " + cap.dataset.secondary + " mm" : "Rapid Trigger off") : spoken;
    }
  }
  $("mapDetail").textContent = selectedDetail && selection.size > 1 ? "Reading " + physical() + " · " + selectedDetail : selectedDetail;
  const mapHint = $("stage").dataset.boardSize === "fit" ? compactDistanceHint() : mapHints[metric];
  $("mapScale").textContent = (preview ? "Preview · " : "") + mapHint;
}
$("mapTools").onchange = () => {
  highlight();
  if (keyPreview?.ready) renderKeyPreview();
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
    $("status").textContent = window.su66Demo?.active ? "Demo keyboard" : "Connected via USB";
    $("status").className = "status on";
    $("keyCount").textContent = board.keys.length + " switch positions";
    $("firmware").textContent = "Firmware " + board.firmware;
    layout();
    resetGraph();
    await read();
    if (interruptedEdit && !window.su66Demo?.active) {
      $("saveRecoveryText").textContent = interruptedEdit.text;
      $("recoveryHint").textContent = "";
      $("saveRecovery").hidden = false;
    }
    if (autoReason) {
      notice(autoReason + " Settings reloaded.");
      autoReason = "";
    }
  });
  wakeTick();
}
$("reviewRecovery").onclick = async () => {
  const edit = interruptedEdit;
  if (!edit || !board || busy || changed() || !canLeaveSwitchCalibration()) return;
  const hint = $("recoveryHint");
  hint.textContent = "";
  if (board.profile !== edit.slot) {
    if (!edit.shared) {
      hint.textContent = "To compare this edit, select " + edit.profile + " on the original keyboard.";
      return;
    }
    hint.textContent = "This setting is shared across profiles. The edit began in " + edit.profile + ".";
  }
  let ready = false;
  await job(async () => {
    tab = edit.tab;
    if (tab === "lighting") { area = edit.area; lightingPaint = edit.lightingPaint; hardwareStripLed = edit.led; }
    if (tab === "remap") layer = edit.layer;
    const keys = board.keys.filter(k => edit.positions.includes(posId(k)));
    selection = new Set(keys.map(posId));
    key = keys.find(k => posId(k) === edit.selectedKey) || keys[0] || board.keys[0];
    if (tuningViews.has(tab)) mapControl.value = {quick:quickMapPreference(), rt:"rapid", tuning:"actuation"}[tab];
    resetGraph();
    await read();
    ready = true;
  });
  if (!ready || !board || edit !== interruptedEdit) return;
  if (edit.tab === "remap" && edit.os !== (remapSystem === 1 ? "macOS" : "Windows")) {
    hint.textContent = "To compare this assignment, select the " + edit.os + " layout on the original keyboard.";
    return;
  }
  const control = edit.control && $(edit.control);
  const details = control?.closest("details");
  if (details) details.open = true;
  if (control?.closest("#quickLightOptions") && !control.getClientRects().length) {
    document.querySelector('[aria-controls="quickLightOptions"][aria-expanded="false"]')?.click();
  }
  const target = control?.getClientRects().length ? control : $("panelTitle");
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:"center"});
};
$("dismissRecovery").onclick = () => {
  interruptedEdit = null;
  $("saveRecovery").hidden = true;
  syncControls();
  $("profile").focus({preventScroll:true});
};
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
function filterLayerAssignments() {
  const normalize = text => text.toLowerCase().replace(/\s+/g, "");
  const query = normalize($("layerSearch").value);
  let matches = 0;
  for (const button of $("layerAssignments").querySelectorAll("button")) {
    button.hidden = !normalize(button.textContent).includes(query);
    if (!button.hidden) matches++;
  }
  $("layerMatches").textContent = query ? matches === 1 ? "1 match" : matches + " matches" : "";
  $("layerNoMatches").hidden = !query || matches > 0;
}
$("layerSearch").oninput = filterLayerAssignments;
function renderLayerReference() {
  const list = $("layerAssignments");
  const search = $("layerSearch");
  const scope = [board.session, board.profile, remapSystem, layer].join("/");
  if (search.dataset.scope !== scope) search.value = "";
  search.dataset.scope = scope;
  list.replaceChildren();
  const layerName = layer ? "Fn " + layer : "Base";
  for (const entry of board.keys) {
    const mapping = layerMap[posId(entry)];
    if (!mapping) continue;
    const [assigned, factory] = mapping;
    if (layer ? assigned === 1 : assigned === factory) continue;
    const shortcut = layer ? layerName + " + " + physical(entry) : physical(entry);
    const button = hwButton(list, undefined, async () => {
      let target;
      await navigate(async () => {
        await applySelection([entry]);
        target = $("code") || $("fields").querySelector("button");
      });
      if (target?.isConnected) {
        target.focus({preventScroll:true});
        target.scrollIntoView({block:"center"});
      }
    });
    hwNode("kbd", button, shortcut);
    hwNode("span", button, label(assigned));
    button.setAttribute("aria-label", "Edit " + shortcut + ", assigned to " + label(assigned));
    button.dataset.previewPositions = posId(entry);
  }
  const count = list.childElementCount;
  search.hidden = !count;
  if (!count) search.value = "";
  $("layerReferenceTitle").textContent = (layer ? layerName + " assignments" : "Changed keys on Base") + " (" + count + ")";
  if (!count) hwNode("p", list, layer ? "Every key on this layer passes through." : "Every key has its factory assignment.");
  filterLayerAssignments();
}
function placeQuickCompare() {
  const header = document.querySelector(".tuning-head");
  if (!header) return;
  if (narrowBoard.matches) $("quickBoardSize").after($("comparePresets"));
  else header.append($("comparePresets"));
}
function clearFields() {
  $("fields").replaceChildren();
  // On small screens the editor's comparison button sits beside the key picker.
  $("comparePresets")?.remove();
}
async function read({ reuseMap = false } = {}) {
  clearKeyPreview(true);
  interfaceMotion.stopGallery();
  strokeComparison.reset();
  cancelRemapListen?.();
  if (tab !== "tester") testerState.active.clear();
  clearTimeout(saveTimer);
  saveError = "";
  draft = {};
  original = "";
  snapshots = {};
  if (!tuningViews.has(tab)) keyMapRecords = null;
  clearFields();
  if (tab !== "lighting" && !bulkTab() && selection.size !== 1) selection = new Set([posId(key)]);
  $("remapLayers").hidden = tab !== "remap";
  $("layerReference").hidden = true;
  if (tab === "remap") {
    for (const button of $("remapLayers").querySelectorAll("button"))
      button.setAttribute("aria-pressed", Number(button.dataset.layer) === layer);
    const current = await api("layer", { withSystem: true });
    layerMap = current.mapping;
    remapSystem = current.system;
    $("remapBank").textContent = remapSystem === 1 ? "macOS keymap" : "Windows keymap";
    renderLayerReference();
    $("layerReference").hidden = false;
  }
  highlight();
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === tab));
  $("panelTitle").textContent = titles[tab];
  $("scope").textContent = keyTabs.has(tab) ? $("selected").textContent : "";
  notice("Read from keyboard");
  $("quickHardware").hidden = tab !== "quick";
  if (tab === "quick" && (!reuseMap || !quickState)) await loadQuickHardware();
  if (tab === "remap") {
    const keys = selection.size === 1 ? physical() : selection.size + " keys";
    $("scope").textContent = keys + (remapSystem === 1 ? " · macOS" : " · Windows");
  }
  if (tab === "advanced" || tab === "macros") {
    bindingEditor ??= await loadPanelModule("./advanced.js",
      ["advancedRender", "advancedApply", "macroRender", "macroApply", "editorReady"], $("fields"), titles[tab]);
    if (!bindingEditor) return;
    return tab === "advanced" ? bindingEditor.advancedRender() : bindingEditor.macroRender();
  }
  if (["lighting", "device", "switches", "calibration"].includes(tab)) return await hardwareRender();
  if (tab === "polling") {
    const module = await loadPanelModule("./polling.js", ["renderPollingDiagnostic"], $("fields"), titles[tab]);
    return module?.renderPollingDiagnostic($("fields"));
  }
  if (tab === "updates") return renderUpdates($("fields"));
  if (tab === "interface") return renderInterface();
  if (tab === "profiles") return profilesPanel();
  if (tab === "tester") {
    readTravelSettings(await api("read", { target: "tuning" }));
    renderTesterPanel();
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
  const firstMap = tuningViews.has(tab) && board.keys.some(k => !keyMapRecords?.[posId(k)]);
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
function describeSetting(control, description) {
  const row = control.closest(".field");
  const text = hwNode("small", row, description, "setting-help");
  text.id = control.id + "-help";
  control.setAttribute("aria-describedby", text.id);
  row.querySelector("input[type=range]")?.setAttribute("aria-describedby", text.id);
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
function syncStabilityTip() {
  const tip = $("stabilityTip");
  if (!tip || !board || !Object.keys(snapshots).length) return;
  const mode = draft.mode ?? mixedValue(4, 1);
  const press = draft.press ?? mixedValue(11);
  const release = draft.release ?? mixedValue(13);
  const top = draft.top ?? mixedValue(15);
  const bottom = draft.bottom ?? mixedValue(17);
  const ultraLowRt =
    mode !== 0 &&
    mode !== null &&
    ((press !== null && press < 50) || (release !== null && release < 50));
  const zeroDeadZone = mode !== 0 && mode !== null && (top === 0 || bottom === 0);
  tip.hidden = !(ultraLowRt || zeroDeadZone);
}
function update(field, value, initial, commit = true) {
  if (value === initial) delete draft[field];
  else draft[field] = value;
  if (tuningViews.has(tab)) {
    drawKeyMap({selectedOnly:true});
    syncStabilityTip();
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
function numeric(name, id, values, min, max, scale, unit, linked = false) {
  const low = Math.min(...values), high = Math.max(...values);
  const initial = low === high ? low : null;
  const midpoint = Math.round((low + high) / 2) / scale;
  const rangeText = low / scale + " to " + high / scale + " " + unit;
  const [row, text] = field(name),
    slider = document.createElement("input"),
    box = document.createElement("input");
  text.htmlFor = id;
  box.id = id;
  slider.id = id + "-slider";
  slider.type = "range";
  slider.className = "level-slider";
  box.type = "number";
  box.required = true;
  for (const input of [slider, box]) {
    input.min = min / scale;
    input.max = max / scale;
    input.step = 1 / scale;
    const v = Object.hasOwn(draft, id) ? draft[id] : initial;
    input.value = v == null ? (input === slider ? midpoint : "") : v / scale;
  }
  const percent = value => 100 * (value - min) / Math.max(1, max - min) + "%";
  if (initial === null) {
    box.placeholder = "Mixed";
    box.required = false;
    const span = document.createElement("span");
    span.className = "mixed-range";
    span.textContent = " · " + rangeText;
    text.append(span);
    slider.style.setProperty("--mixed-low", percent(low));
    slider.style.setProperty("--mixed-high", percent(high));
  }
  const showMixed = () => {
    slider.style.setProperty("--fill", percent(slider.valueAsNumber * scale));
    const mixed = initial === null && !box.value;
    const state = "Mixed values, " + rangeText;
    slider.setAttribute("aria-label", name + " slider" + (mixed ? ". " + state : ""));
    if (mixed) slider.setAttribute("aria-valuetext", state);
    else slider.removeAttribute("aria-valuetext");
  };
  showMixed();
  const change = (input) => {
    const raw = input.valueAsNumber * scale,
      value = input.validity.valid && Number.isFinite(raw) ? Math.round(raw) : null;
    if (input === slider) box.value = slider.value;
    else if (box.validity.valid) slider.value = box.value || midpoint;
    showMixed();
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
  // Chrome sends range input on touch-down, before it knows whether the user is scrolling.
  let touchStart = null;
  slider.onpointerdown = (event) => {
    if (event.pointerType === "touch" && event.isPrimary) touchStart = {slider:slider.value, box:box.value};
  };
  slider.onpointercancel = () => {
    if (touchStart === null) return;
    slider.value = touchStart.slider;
    box.value = touchStart.box;
    showMixed();
    touchStart = null;
  };
  slider.onpointerup = (event) => {
    if (touchStart === null || !event.isPrimary) return;
    touchStart = null;
    change(slider);
    scheduleSave();
  };
  slider.oninput = () => {
    if (touchStart === null) change(slider);
    else {
      box.value = slider.value;
      showMixed();
    }
  };
  box.oninput = () => change(box);
  // Choosing the native slider's current position emits no input event.
  const commitMixed = () => {
    if (!slider.hasAttribute("aria-valuetext")) return;
    change(slider);
    scheduleSave();
  };
  slider.onclick = commitMixed;
  slider.onkeyup = (event) => {
    if (["Home", "End", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "PageUp", "PageDown"].includes(event.key)) commitMixed();
  };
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
let assignmentCategory = "Keyboard", assignmentQuery = "";
const tuningPresets = [
  {
    id: "ultra",
    name: "Very shallow",
    mode: 1,
    actuation: 100,
    first: 100,
    press: 100,
    release: 100,
    top: 50,
    bottom: 50,
  },
  {
    id: "fps",
    name: "Shallow",
    mode: 1,
    actuation: 400,
    first: 400,
    press: 150,
    release: 150,
    top: 150,
    bottom: 150,
  },
  {
    id: "balanced",
    name: "Medium",
    mode: 1,
    actuation: 1200,
    first: 1200,
    press: 300,
    release: 300,
    top: 200,
    bottom: 200,
  },
  {
    id: "typing",
    name: "Deep",
    mode: 0,
    actuation: 2000,
    first: 2000,
    press: 300,
    release: 300,
    top: 200,
    bottom: 200,
  },
];
function buildTuningGuide(parent) {
  const details = document.createElement("details");
  details.className = "guide-card";
  const summary = document.createElement("summary");
  summary.textContent = "How trigger distances work";
  details.append(summary);
  const grid = document.createElement("div");
  grid.className = "guide-grid";
  const items = [
    [
      "Actuation Point",
      "At 1.5 mm, the key registers when you press it 1.5 mm from rest. In fixed mode it releases when you lift back past that point.",
    ],
    [
      "Rapid Trigger (Continuous)",
      "After the first press, direction matters. With both distances set to 0.2 mm, lifting 0.2 mm releases the key. Pressing down 0.2 mm activates it again.",
    ],
    [
      "Interval Rapid Trigger",
      "Rapid Trigger works in the part of the stroke past first actuation. Lift above that point and the next press must cross it again.",
    ],
    [
      "Dead zones",
      "If a held key releases when your finger shifts, increase the bottom dead zone. If a resting key registers a light touch, increase the top dead zone.",
    ],
  ];
  for (const [title, body] of items) {
    const item = document.createElement("div");
    item.className = "guide-item";
    const h = document.createElement("strong");
    h.textContent = title;
    const p = document.createElement("p");
    p.textContent = body;
    item.append(h, p);
    grid.append(item);
  }
  details.append(grid);
  parent.append(details);
}
function presetSettings(preset, min, max) {
  const depth = value => Math.min(max, Math.max(min, value));
  const dead = value => Math.min(Math.floor((max - 1) / 2), Math.max(0, value));
  const settings = {mode:preset.mode, top:dead(preset.top), bottom:dead(preset.bottom)};
  if (preset.mode === 0) settings.actuation = depth(preset.actuation);
  else Object.assign(settings, {first:depth(preset.first), press:depth(preset.press), release:depth(preset.release)});
  return settings;
}
function renderTuningPresets(parent, min, max, initialMode, compareHost) {
  const wrap = document.createElement("div");
  wrap.className = "preset-bar";
  const labelEl = document.createElement("span");
  labelEl.className = "preset-label";
  labelEl.id = "presetScope";
  labelEl.textContent = "Presets apply to the selected keys immediately.";
  const group = document.createElement("div");
  group.className = "preset-buttons";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Quick tuning presets");
  group.setAttribute("aria-describedby", labelEl.id);
  const saved = {mode: initialMode, actuation: mixedValue(5), first: mixedValue(9), press: mixedValue(11),
    release: mixedValue(13), top: mixedValue(15), bottom: mixedValue(17)};
  for (const preset of tuningPresets) {
    const settings = presetSettings(preset, min, max);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "preset-" + preset.id;
    btn.className = "preset-chip";
    btn.dataset.preset = preset.id;
    btn.dataset.keyScope = "preset";
    const strong = document.createElement("strong");
    strong.textContent = preset.name;
    const sub = document.createElement("small");
    const depth = (settings.first ?? settings.actuation) / 1000;
    sub.textContent = depth + " mm · " + (preset.mode ? "RT " + settings.press / 1000 + " mm" : "Fixed");
    if (Object.entries(settings).every(([field, value]) => saved[field] === value)) {
      btn.setAttribute("aria-current", "true");
    }
    btn.append(strong, sub);
    btn.onclick = () => {
      saveError = "";
      for (const field of Object.keys(saved)) {
        if (settings[field] === undefined || settings[field] === saved[field]) delete draft[field];
        else draft[field] = settings[field];
      }
      drawKeyMap({ selectedOnly: true });
      render();
      $("fields").querySelector('.preset-chip[data-preset="' + preset.id + '"]')?.focus({ preventScroll: true });
      if (changed()) scheduleSave(0);
      else {
        syncControls();
        notice("Selected keys already match " + preset.name);
      }
    };
    group.append(btn);
  }
  const head = hwNode("div", wrap, undefined, "preset-head");
  hwNode("h2", head, "Tuning presets");
  const compare = hwButton(compareHost || head, "Compare presets", () => strokeComparison.open(max));
  compare.id = "comparePresets";
  compare.className = "compare-presets";
  compare.setAttribute("aria-haspopup", "dialog");
  wrap.append(labelEl, group);
  parent.append(wrap);
}
let listeningRemapKey = false;
function render() {
  clearKeyPreview();
  const p = bytes(original);
  clearFields();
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
        [1, "Rapid Trigger (Continuous)"],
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
        const [row, label] = field("Separate press and release");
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
      const values = Object.values(snapshots).flatMap(raw => {
        const p = bytes(raw);
        return linked ? [u16(p,offset), u16(p,13)] : [u16(p,offset)];
      });
      numeric(linked ? "Re-press and release" : name, id, values,
        offset >= 15 ? 0 : min, max, 1000, "mm", linked);
    }
    const explanations = {
      actuation: "Press past this depth to register a key. Lift above it to release.",
      first: "A shorter distance registers the press sooner.",
      top: "Ignore this much travel at the top of the stroke.",
      bottom: "Ignore this much travel at the bottom of the stroke.",
      press: split
        ? "Travel needed to register another press."
        : "Lift this far to release, then press the same distance to trigger again.",
      release: "How far you lift a held key before it releases.",
      mode: mode === 0
        ? tab === "rt" ? "Rapid Trigger is off. Choose a Rapid Trigger mode to use the distances below." : "The key presses and releases at the same depth."
        : mode === 1
          ? "Release and re-press anywhere after first actuation."
          : mode === 2
            ? "Rapid Trigger works only past first actuation. Lift above that point to reset."
            : "The selected keys use different trigger modes. Pick one mode to apply it across the selection.",
    };
    for (const [id, text] of Object.entries(explanations)) {
      const control = $(id);
      if (!control) continue;
      describeSetting(control, text);
      control.closest(".field").dataset.keyScope = id;
    }
    const warn = document.createElement("p");
    warn.id = "stabilityTip";
    warn.className = "stability-tip";
    warn.textContent =
      "If a key repeats or releases while held, try 0.1 to 0.2 mm for the affected distance or dead zone.";
    $("fields").append(warn);
    syncStabilityTip();
    if (tab === "quick") {
      const host = $("fields"),
        card = (heading) => {
          const section = document.createElement("section");
          section.className = "quick-card";
          const h = document.createElement("h2");
          h.textContent = heading;
          section.append(h);
          return section;
        };
      const activation = card("Actuation Point"),
        rapid = card("Rapid Trigger");
      activation.firstElementChild.dataset.keyScope = "activation-card";
      rapid.firstElementChild.dataset.keyScope = "rapid-card";
      const trigger = $("actuation") || $("first"),
        modeSelector = $("mode");
      if (trigger) activation.append(trigger.closest(".field"));
      if (modeSelector) rapid.append(modeSelector.closest(".field"));
      for (const id of ["splitSensitivity", "press", "release", "first"])
        if ($(id) && !activation.contains($(id))) rapid.append($(id).closest(".field"));
      const warnEl = host.querySelector(".stability-tip");
      const tuning = document.createElement("fieldset");
      tuning.className = "quick-tuning";
      const header = hwNode("div", tuning, undefined, "tuning-head");
      const legend = hwNode("strong", header, "Applies to ");
      legend.id = "tuningScope";
      tuning.setAttribute("aria-labelledby", legend.id);
      hwNode("span", legend, selection.size <= 4 ? selectedKeys().map(physical).join(", ") : selection.size + " keys");
      tuning.append(activation, rapid);
      if (warnEl) tuning.append(warnEl);
      renderTuningPresets(tuning, min, max, initial, header);
      host.replaceChildren(tuning);
      placeQuickCompare();
    } else {
      renderTuningPresets($("fields"), min, max, initial);
      buildTuningGuide($("fields"));
    }
  } else if (tab === "remap") {
    const current = mixedValue(5);
    const palette = hwNode("section", $("fields"), undefined, "remap-palette");
    const header = hwNode("div", palette, undefined, "remap-picker-head");
    const assignment = hwNode("div", header, undefined, "remap-assignment");
    hwNode("label", assignment, "Assignment for " + (selection.size === 1 ? physical() : selection.size + " keys")).htmlFor = "code";
    const value = hwNode("output", assignment);
    value.id = "code";
    value.tabIndex = -1;
    const searchTools = hwNode("div", header, undefined, "remap-search-tools");
    const search = hwNode("input", searchTools);
    search.type = "search";
    search.setAttribute("aria-label","Find an assignment");
    search.placeholder = "Find an assignment…";
    search.id = "assignmentSearch";
    search.value = assignmentQuery;
    const listenButton = hwButton(searchTools, "Press key to assign", () => {
      if (listeningRemapKey) {
        cancelRemapListen?.();
        return;
      }
      const stop = () => {
        if (!listeningRemapKey && cancelRemapListen !== stop) return;
        listeningRemapKey = false;
        if (cancelRemapListen === stop) cancelRemapListen = null;
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("blur", stop);
        if (listenButton.isConnected) {
          listenButton.setAttribute("aria-pressed", "false");
          listenButton.textContent = "Press key to assign";
        }
      };
      const onKey = (event) => {
        if (!listenButton.isConnected || tab !== "remap" || document.querySelector("dialog[open]")) {
          stop();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.code === "Escape") {
          stop();
          return;
        }
        const hidCode = codeToHidUsage(event.code);
        stop();
        if (hidCode !== null && base.includes(hidCode)) {
          selectCode(hidCode);
          notice("Assigned " + label(hidCode));
        } else {
          notice("That key isn’t in the standard keyboard assignment list.");
        }
      };
      listeningRemapKey = true;
      cancelRemapListen = stop;
      listenButton.setAttribute("aria-pressed", "true");
      listenButton.textContent = "Press any key… (Esc or click to cancel)";
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("blur", stop);
    });
    listenButton.id = "remapListen";
    listenButton.setAttribute("aria-pressed", "false");
    const special = new Set(Object.values(board.groups).flatMap((group) => Object.keys(group).map(Number)));
    const base = [...new Set([...names.keys(), ...board.factoryCodes])]
      .filter((c) => !special.has(c))
      .sort((a, b) => a - b);
    const groups = {Keyboard:base.map(code => [code,label(code)])};
    for (const [name, entries] of Object.entries(board.groups)) {
      for (const [raw,title] of Object.entries(entries)) {
        const code = Number(raw);
        let category = name;
        if (code >= 61957 && code <= 61960) {
          if (code - 61957 >= board.count) continue;
          category = "Profiles";
        }
        (groups[category] ||= []).push([code,title]);
      }
    }
    if (!groups[assignmentCategory]) assignmentCategory = "Keyboard";
    const categories = hwNode("div", palette, undefined, "remap-categories");
    categories.setAttribute("role","group");
    categories.setAttribute("aria-label","Assignment categories");
    const grid = hwNode("div", palette, undefined, "remap-choices");
    grid.setAttribute("role","group");
    grid.setAttribute("aria-label","Assignment choices");
    const feedback = hwNode("output", palette, undefined, "remap-matches");
    function reflectSelection() {
      const selected = draft.code ?? current;
      value.value = selected === null ? "Mixed assignments" : label(selected);
      for (const button of grid.children) button.setAttribute("aria-pressed",Number(button.dataset.code) === selected);
    }
    function selectCode(code) {
      update("code",code,current);
      reflectSelection();
    }
    function listChoices() {
      const term = assignmentQuery.trim().toLowerCase();
      for (const button of categories.children)
        button.setAttribute("aria-pressed",!term && button.textContent === assignmentCategory);
      grid.replaceChildren();
      grid.classList.toggle("keyboard-choices", !term && assignmentCategory === "Keyboard");
      for (const [name, entries] of Object.entries(groups)) {
        if (!term && name !== assignmentCategory) continue;
        for (const [code,title] of entries) {
          if (term && !(name + " " + title).toLowerCase().includes(term)) continue;
          const button = hwButton(grid, title, () => selectCode(code));
          button.id = "assignment-" + code;
          button.dataset.code = code;
          button.tabIndex = -1;
        }
      }
      reflectSelection();
      const entry = grid.querySelector('[aria-pressed="true"]') || grid.firstElementChild;
      if (entry) entry.tabIndex = 0;
      const count = grid.childElementCount;
      feedback.textContent = !term ? "" : count === 0 ? "No matching assignments" : count === 1 ? "1 matching assignment" : count + " matching assignments";
    }
    for (const name of Object.keys(groups)) hwButton(categories,name,() => {
      assignmentCategory = name;
      assignmentQuery = search.value = "";
      listChoices();
    });
    search.oninput = () => { assignmentQuery = search.value; listChoices(); };
    search.onkeydown = event => {
      if (event.key === "ArrowDown" && grid.firstElementChild) {
        event.preventDefault();
        grid.firstElementChild.focus();
      }
    };
    grid.onfocusin = event => {
      const previous = grid.querySelector('[tabindex="0"]');
      if (previous) previous.tabIndex = -1;
      event.target.tabIndex = 0;
    };
    grid.onkeydown = event => {
      if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key)) return;
      event.preventDefault();
      const items = Array.from(grid.children), index = items.indexOf(event.target);
      const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
      const next = {ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index-columns,ArrowDown:index+columns,Home:0,End:items.length-1};
      items[Math.max(0,Math.min(next[event.key],items.length-1))].focus();
    };
    listChoices();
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
      selectCode(code);
    };
    if (selection.size === 1) {
      const def = layerMap[posId(key)][1];
      actionButton("Use factory assignment · " + label(def), () => {
        selectCode(def);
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
        " keys? You will need to recalibrate those switches in Calibration.",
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
  hwNode("p", section, "Switching profiles changes the effect and palette. Individual key and underglow colors are shared.", "hint");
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
      notice("Imported settings verified");
    });
  const module = await loadPanelModule("./vendor-profile.js", ["appendVendorProfiles"], formats, "SparkLink profiles");
  module?.appendVendorProfiles(formats);
}
const domCodeToHid = new Map(
  Object.entries({
    Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44, Minus: 45, Equal: 46,
    BracketLeft: 47, BracketRight: 48, Backslash: 49, Semicolon: 51, Quote: 52, Backquote: 53,
    Comma: 54, Period: 55, Slash: 56, CapsLock: 57, PrintScreen: 70, ScrollLock: 71, Pause: 72,
    Insert: 73, Home: 74, PageUp: 75, Delete: 76, End: 77, PageDown: 78,
    ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82, NumLock: 83,
    NumpadDivide: 84, NumpadMultiply: 85, NumpadSubtract: 86, NumpadAdd: 87, NumpadEnter: 88,
    Numpad0: 98, NumpadDecimal: 99, IntlBackslash: 100, ContextMenu: 101,
    ControlLeft: 224, ShiftLeft: 225, AltLeft: 226, MetaLeft: 227,
    ControlRight: 228, ShiftRight: 229, AltRight: 230, MetaRight: 231,
  }),
);
for (let i = 0; i < 26; i++) domCodeToHid.set("Key" + String.fromCharCode(65 + i), 4 + i);
for (let i = 0; i < 10; i++) domCodeToHid.set("Digit" + ((i + 1) % 10), 30 + i);
for (let i = 1; i <= 9; i++) domCodeToHid.set("Numpad" + i, 88 + i);
for (let i = 1; i <= 24; i++) domCodeToHid.set("F" + i, i <= 12 ? 57 + i : 91 + i);
function codeToHidUsage(code) {
  return domCodeToHid.has(code) ? domCodeToHid.get(code) : null;
}

const testerState = {
  tested: new Set(),
  active: new Map(),
  log: [],
  strafe: { lastCode: null, lastUp: 0, text: "Alternate A and D to measure strafe overlap or gap" },
};
function resetTesterStats() {
  testerState.tested.clear();
  testerState.active.clear();
  testerState.log.length = 0;
  testerState.strafe = { lastCode: null, lastUp: 0, text: "Alternate A and D to measure strafe overlap or gap" };
  for (const cap of $("keyboard").querySelectorAll(".key.tested")) cap.classList.remove("tested");
  syncTesterWidgets();
}
function syncTesterWidgets() {
  const total = board?.keys?.length || 66;
  const count = testerState.tested.size;
  const pct = Math.round((100 * count) / Math.max(1, total));
  const covText = $("testerCoverageText");
  if (covText) covText.textContent = count + " / " + total + " keys tested";
  const covBar = $("testerCoverageFill");
  if (covBar) {
    interfaceMotion.progress(covBar, pct / 100);
    covBar.parentElement?.setAttribute("aria-valuenow", String(pct));
  }
  const strafe = $("testerStrafe");
  if (strafe && strafe.textContent !== testerState.strafe.text) strafe.textContent = testerState.strafe.text;
  const logEl = $("testerLog");
  if (logEl) {
    if (!testerState.log.length) {
      if (!logEl.querySelector(".tester-empty")) {
        logEl.replaceChildren();
        hwNode("p", logEl, "Press keys to record peak travel depth and hold duration.", "hint tester-empty");
      }
    } else {
      logEl.replaceChildren();
      for (const item of testerState.log) {
        const row = hwNode("div", logEl, undefined, "tester-log-row");
        hwNode("strong", row, item.name);
        hwNode("span", row, (item.peak / 1000).toFixed(3) + " mm peak");
        hwNode("span", row, item.holdMs + " ms");
      }
    }
  }
}
function renderTesterPanel() {
  const host = $("fields");
  host.replaceChildren();
  const heading = document.createElement("h2");
  heading.textContent = "Pressed keys";
  host.append(heading);
  const live = document.createElement("output");
  live.id = "pressedKeys";
  live.textContent = "Waiting for keyboard scan…";
  host.append(live);

  const tools = hwNode("div", host, undefined, "tester-tools");
  const cov = hwNode("div", tools, undefined, "tester-block");
  const covHead = hwNode("div", cov, undefined, "tester-block-head");
  hwNode("h3", covHead, "Switch check");
  hwNode("span", covHead, "", "hint").id = "testerCoverageText";
  const bar = hwNode("div", cov, undefined, "tester-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", "Switch test coverage");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", "0");
  hwNode("div", bar, undefined, "tester-bar-fill").id = "testerCoverageFill";
  hwButton(cov, "Reset switch check", resetTesterStats);

  const strafe = hwNode("div", tools, undefined, "tester-block");
  hwNode("h3", strafe, "Counter-strafe monitor (A ↔ D)");
  const strafeOut = hwNode("output", strafe, testerState.strafe.text, "tester-strafe");
  strafeOut.id = "testerStrafe";

  const logWrap = hwNode("div", tools, undefined, "tester-block");
  const logHead = hwNode("div", logWrap, undefined, "tester-block-head");
  hwNode("h3", logHead, "Recent keystrokes");
  hwButton(logHead, "Clear log", () => {
    testerState.log.length = 0;
    syncTesterWidgets();
  });
  const logList = hwNode("div", logWrap, undefined, "tester-log");
  logList.id = "testerLog";

  for (const pos of testerState.tested) {
    $("keyboard").querySelector('.key[data-pos="' + pos + '"]')?.classList.add("tested");
  }
  syncTesterWidgets();
}
function updateTesterStats(scan, now) {
  let dirty = false;
  const keyByPos = new Map(board.keys.map((k) => [posId(k), k]));
  const aPos = board.keys.find((k) => k[2] === 4);
  const dPos = board.keys.find((k) => k[2] === 7);
  const aId = aPos ? posId(aPos) : null;
  const dId = dPos ? posId(dPos) : null;
  const entries = Object.entries(scan);
  // Process releases before presses so same-scan A<->D switches are symmetric in both directions.
  for (const [pos, [depth, pressed]] of entries) {
    const prev = testerState.active.get(pos);
    if (!pressed && prev) {
      const entry = keyByPos.get(pos);
      const code = entry?.[2];
      const holdMs = Math.max(1, Math.round(now - prev.downAt));
      testerState.log.unshift({ name: prev.name, peak: prev.peak, holdMs });
      if (testerState.log.length > 16) testerState.log.length = 16;
      testerState.active.delete(pos);
      if (code === 4 || code === 7) {
        const oppId = code === 4 ? dId : aId;
        const opp = oppId ? testerState.active.get(oppId) : null;
        if (opp) {
          const overlap = Math.max(0, Math.round(now - Math.max(prev.downAt, opp.downAt)));
          testerState.strafe.text = "Overlap · " + overlap + " ms (both A + D held)";
        }
        testerState.strafe.lastCode = code;
        testerState.strafe.lastUp = now;
      }
      dirty = true;
    } else if (pressed && prev && depth > prev.peak) {
      prev.peak = depth;
    }
  }
  for (const [pos, [depth, pressed]] of entries) {
    if (!pressed || testerState.active.has(pos)) continue;
    const entry = keyByPos.get(pos);
    const code = entry?.[2];
    const name = entry ? physical(entry) : pos;
    if (!testerState.tested.has(pos)) {
      testerState.tested.add(pos);
      $("keyboard").querySelector('.key[data-pos="' + pos + '"]')?.classList.add("tested");
      dirty = true;
    }
    testerState.active.set(pos, { downAt: now, peak: depth, name, code });
    if (code === 4 || code === 7) {
      const oppCode = code === 4 ? 7 : 4;
      const oppId = code === 4 ? dId : aId;
      if (!oppId || !testerState.active.has(oppId)) {
        if (testerState.strafe.lastCode === oppCode && testerState.strafe.lastUp > 0) {
          const gap = Math.round(now - testerState.strafe.lastUp);
          if (gap <= 600) {
            testerState.strafe.text =
              gap <= 2
                ? "Clean switch (<1 scan)"
                : "Clean switch · " + gap + " ms gap";
            dirty = true;
          }
        }
      }
    }
  }
  if (dirty) syncTesterWidgets();
}
function checkTesterScanAge(live) {
  if (!live.isConnected || tab !== "tester") return;
  const remaining = live.lastScanTime + 750 - performance.now();
  if (remaining > 0) {
    live.scanTimer = setTimeout(checkTesterScanAge, Math.ceil(remaining), live);
    return;
  }
  live.scanTimer = 0;
  testerState.active.clear();
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    cap.classList.remove("pressed", "live-active", "live-pressed");
    cap.style.removeProperty("--live-depth");
    cap.title = cap.dataset.legend;
  }
  live.textContent = "No recent keyboard scan";
}
let tickTimer = 0, tickRaf = 0, tickRunning = false;
function wakeTick() {
  if (tickRunning) return;
  if (tickTimer) {
    clearTimeout(tickTimer);
    tickTimer = 0;
  }
  if (tickRaf) {
    cancelAnimationFrame(tickRaf);
    tickRaf = 0;
  }
  tick();
}
async function tick() {
  if (tickRunning) return;
  tickRunning = true;
  if (tickTimer) {
    clearTimeout(tickTimer);
    tickTimer = 0;
  }
  if (tickRaf) {
    cancelAnimationFrame(tickRaf);
    tickRaf = 0;
  }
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
      if (window.su66Demo?.active || $("settingsSearch").open) return;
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
    const searching = $("settingsSearch").open;
    const travel = !searching && Boolean(travelSettings?.max) && (strokeComparison.capturing || visible(document.querySelector(".meter")));
    const keysVisible = visible($("keyboard"));
    const tester = !searching && tab === "tester" && (keysVisible || travel || visible($("pressedKeys")));
    const wantsTuningScan = !searching && autoTrackKey && !strokeComparison.capturing && tuningViews.has(tab) && (keysVisible || travel);
    const scanDue = tester || wantsTuningScan;
    const wantsRGB = !rgbPaused && (tab === "lighting" || (tuningViews.has(tab) && mapControl.value === "rgb"));
    const zone = !wantsRGB ? null : visible($("hwStrip")) ? 1 : keysVisible ? 0 : null;
    const inputsVisible = travel || tester || wantsTuningScan;
    if (!inputsVisible) interval = zone === null ? 100 : 1000 / 30;
    else if (wantsTuningScan && !tester) interval = 1000 / 30;
    if (!inputsVisible && zone === null) {
      if (start - (tick.lastHeartbeat ?? -Infinity) < 750) return;
      tick.lastHeartbeat = start;
    }
    const frameDue = zone !== null && (!inputsVisible || start - lastFrame >= 31);
    const { depth, pressed, scan, frame } = await api("telemetry", {
      travel: travel && !scanDue,
      scan: scanDue,
      frameZone: frameDue ? zone : null,
    });
    if (version !== context || !board || busy || document.hidden) return;
    if (scan) {
      lastScanTime = start;
      const now = performance.now();
      let activePos = null,
        activePressed = false,
        activeDepth = 0;
      const down = [];
      for (const cap of $("keyboard").querySelectorAll(".key")) {
        const pos = cap.dataset.pos;
        const reading = scan[pos];
        if (!reading) continue;
        const [keyDepth, keyPressed] = reading;
        const rec = keyMapRecords?.[pos] || snapshots?.[pos];
        const capMax = rec ? u16(bytes(rec), 23) : travelSettings?.max || 3600;
        const pct = keyDepth > 40 ? Math.min(100, (100 * keyDepth) / Math.max(1, capMax)) : 0;
        if (pct > 0) {
          cap.style.setProperty("--live-depth", pct.toFixed(1) + "%");
          cap.classList.add("live-active");
        } else {
          cap.style.removeProperty("--live-depth");
          cap.classList.remove("live-active");
        }
        if (tab === "tester") {
          cap.classList.toggle("pressed", keyPressed);
          const title = cap.dataset.legend + " · " + (keyDepth / 1000).toFixed(3) + " mm";
          if (cap.title !== title) cap.title = title;
          if (keyPressed) down.push(cap.dataset.legend);
        } else {
          cap.classList.toggle("live-pressed", keyPressed);
        }
        if (
          (keyPressed && (!activePressed || keyDepth > activeDepth)) ||
          (!activePressed && keyDepth >= 150 && keyDepth > activeDepth)
        ) {
          activePos = pos;
          activePressed = keyPressed;
          activeDepth = keyDepth;
        }
      }
      if (activePos) {
        liveTrackedPos = activePos;
        liveTrackHoldUntil = now + 1800;
      } else if (liveTrackedPos && now > liveTrackHoldUntil) {
        liveTrackedPos = null;
      }
      const tracked = autoTrackKey && !strokeComparison.capturing && document.activeElement !== demoPress && liveTrackedPos && scan[liveTrackedPos] ? liveTrackedPos : posId(key);
      if (scan[tracked]) reportTravel(scan[tracked][0], scan[tracked][1], tracked);
      else if (depth !== null) reportTravel(depth, null, posId(key));

      const live = $("pressedKeys");
      if (live) {
        live.lastScanTime = now;
        if (!live.scanTimer) live.scanTimer = setTimeout(checkTesterScanAge, 750, live);
        const message = down.length ? "Pressed · " + down.join(" + ") : "All keys released";
        if (live.textContent !== message) live.textContent = message;
        updateTesterStats(scan, now);
      }
    } else {
      if (depth !== null) reportTravel(depth, pressed ?? null, posId(key));
    }
    if (frame) {
      lastFrame = start;
      if (!rgbPaused) await hardwareFrame(frame);
    }
  } catch (e) {
    if (version === context || !board) notice(e.message);
    interval = 150;
  } finally {
    tickRunning = false;
    // One request in flight. Deduct USB/HTTP time from the sample period.
    if ((window.browserUSB || window.su66Demo?.active) && interval <= 1000 / 60 && !document.hidden) {
      const due = start + interval - 1;
      const nextFrame = time => {
        tickRaf = 0;
        if (time >= due) tick();
        else tickRaf = requestAnimationFrame(nextFrame);
      };
      tickRaf = requestAnimationFrame(nextFrame);
    } else tickTimer = setTimeout(tick, Math.max(4, interval - (performance.now() - start)));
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
      notice(done > 1 ? "Saved to " + done + " keys" : saveDestination());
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
function openView(next, lightingZone, paint = false) {
  if (tab === next && (lightingZone === undefined || (area === lightingZone && lightingPaint === paint))) return;
  if (!canLeaveSwitchCalibration()) return;
  return navigate(async () => {
    if (!canLeaveSwitchCalibration()) return;
    if (lightingZone !== undefined) { area = lightingZone; lightingPaint = paint; }
    tab = next;
    if (tuningViews.has(tab)) mapControl.value = {quick:quickMapPreference(), rt:"rapid", tuning:"actuation"}[tab];
    resetGraph();
    await read();
    window.scrollTo(0, 0);
    interfaceMotion.panel($("fields"));
  });
}
document.querySelectorAll("nav [data-tab]").forEach(button => {
  button.onclick = () => openView(button.dataset.tab);
});
$("openCalibration").onclick = () => openView("calibration");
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
        dialog.dataset.os = system ? "macOS" : "Windows";
        $("shortcutContext").textContent = "Applies in " + profileLabel(board.profile) + " on " + dialog.dataset.os + ".";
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
        notice("Profile shortcut saved");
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
  if (slot !== board.profile) clearRgbFrames();
  board.profile = slot;
  draft = {};
  clearTimeout(saveTimer);
  clearTimeout(savedFeedbackTimer);
  savedFeedbackTimer = 0;
  saveError = "";
  brightnessPreview = null;
  quickState = null;
  keyMapRecords = null;
  useProfileHistory(slot);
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
  if (!entry || entry.slot !== board?.profile) return;
  recordingHistory = false;
  try {
    const current = await api("profile_export");
    if (current.sourceSlot !== entry.slot) throw Error("The active profile changed. Check the selected profile and try again.");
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
    const resultText = backward ? "Profile edit undone and verified" : "Profile edit restored and verified";
    notice(resultText + ". " + historyDescription(entry, backward), true);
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
function matchingKeys(position) {
  const caps = [...$("keyboard").querySelectorAll(".key")];
  const selected = caps.find(cap => cap.dataset.pos === position)?.dataset;
  if (!selected?.value || !tuningViews.has(tab) || mapControl.value === "rgb") return [];
  const matching = new Set(caps.filter(cap => cap.dataset.value === selected.value && cap.dataset.secondary === selected.secondary).map(cap => cap.dataset.pos));
  return board.keys.filter(k => matching.has(posId(k)));
}
function selectMatching(position) {
  return navigate(() => {
    const matching = matchingKeys(position);
    if (matching.length) return applySelection(matching, board.keys.find(k => posId(k) === position));
  });
}
const selectionTools = {
  selectAll: () => board.keys,
  selectWasd: () => board.keys.filter(k => [26, 4, 22, 7].includes(k[2])),
  selectMods: () => board.keys.filter(k => [224, 225, 226, 227, 228, 229, 230, 231, 61697].includes(k[2])),
  selectArrows: () => board.keys.filter(k => [79, 80, 81, 82].includes(k[2])),
  invertSelection: () => board.keys.filter(k => !selection.has(posId(k))),
  clearSelection: selectedKeys,
  matchKeys: () => matchingKeys(posId(key)),
};
for (const [id, entries] of Object.entries(selectionTools)) {
  const button = $(id);
  button.dataset.keyScope = id;
  button.onclick = () => id === "matchKeys" ? selectMatching(posId(key)) : selectSet(id === "clearSelection" ? [] : entries());
}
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
if ($("autoTrackKey")) {
  syncAutoTrackButton();
  $("autoTrackKey").onclick = () => {
    autoTrackKey = !autoTrackKey;
    try { localStorage.setItem("su66.autoTrack", autoTrackKey ? "on" : "off"); } catch {}
    if (!autoTrackKey) {
      liveTrackedPos = null;
      liveTrackHoldUntil = 0;
      clearLiveKeyStates();
      if ($("selectTrackedKey")) $("selectTrackedKey").hidden = true;
      if ($("trackingPrefix")) {
        $("trackingPrefix").textContent = "Tracking ";
        $("trackingPrefix").hidden = selection.size <= 1;
      }
      if (travelSettings?.label) window.travelMotion?.select(travelSettings.label);
    }
    syncAutoTrackButton();
  };
}
if ($("selectTrackedKey")) {
  $("selectTrackedKey").onclick = () => {
    const pos = $("selectTrackedKey").dataset.targetPos;
    const target = board?.keys.find((k) => posId(k) === pos);
    if (target) selectSet([target]);
  };
}
async function startDemo() {
  if (busy) await activeJob;
  if (busy || board || !window.su66Demo) return;
  window.su66Demo.start();
  $("demoBanner").hidden = false;
  await connect();
  if (window.su66Demo.active) $("panelTitle").focus();
}
$("tryDemo").onclick = startDemo;
if ($("exitDemo")) {
  $("exitDemo").onclick = async () => {
    if (!window.su66Demo || !canLeaveSwitchCalibration()) return;
    if (busy) await activeJob;
    if (busy) return;
    clearTimeout(saveTimer);
    draft = {};
    hardwareEdits.clear();
    saveError = "";
    pendingHistory = null;
    editDeltas = [];
    clearingOverrideZone = "";
    window.su66Demo.stop();
    if ($("demoBanner")) $("demoBanner").hidden = true;
    const message = window.browserUSB
      ? window.browserUSB.supported === false
        ? "Use current desktop Chrome or Edge over HTTPS, or open the Windows launcher."
        : "Choose your SU66 Max to allow USB access on this computer."
      : "Waiting for the SU66 Max. Connect it with a USB data cable.";
    offline(message);
    window.refreshShell?.();
    $("tryDemo").focus();
  };
}
document.addEventListener("keydown", (event) => {
  if (!board || busy || listeningRemapKey) return;
  if (document.body.dataset.space === "settings" || document.querySelector("dialog[open]")) return;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) return;
  const k = event.key.toLowerCase();
  if (k === "z" && !event.shiftKey) {
    if (!$("undo").disabled) {
      event.preventDefault();
      $("undo").click();
    }
  } else if (k === "y" || (k === "z" && event.shiftKey)) {
    if (!$("redo").disabled) {
      event.preventDefault();
      $("redo").click();
    }
  }
});
$("reload").onclick = () => {
  const reload = () => {
    keyMapRecords = null;
    return read();
  };
  if (saveError && changed()) {
    if (window.confirm("Discard the failed edit and reload the keyboard settings?")) job(reload);
  } else navigate(reload);
};
if (window.browserUSB) window.browserUSB.ondisconnect = (message) => {
  if (!window.su66Demo?.active) offline(message);
};
window.addEventListener("DOMContentLoaded", async () => {
  await connect();
  wakeTick();
});
if (!window.browserUSB) setInterval(() => fetch("/alive").catch(() => {}), 30000);
window.addEventListener("beforeunload", (event) => {
  if (changed() || saving || calibrating()) {
    event.preventDefault();
    event.returnValue = "";
  }
});
