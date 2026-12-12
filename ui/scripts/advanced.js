"use strict";
const macroModes = [
  "Repeat on press",
  "Press again to restart",
  "Press again to stop",
  "Press again to finish the cycle",
  "Repeat while held, stop on release",
  "Repeat while held, finish the cycle",
];
let advancedSnapshot, advancedBinding, initialBinding;
let selectedMacro = 0,
  macroSnapshot,
  macroRecord;
let snapshotView,
  editingNumber,
  finishRecording,
  macroPage = 0,
  editorGeneration = 0,
  explicitMacroSequence = "";
function editorView() {
  if (!board) return null;
  const target = [board.session, board.profile, tab, posId(key)];
  if (tab === "macros") target.push(remapSystem, layer, layerMap[posId(key)]?.[0], selectedMacro);
  return target.join("/");
}
function currentView(view, generation) {
  return generation === editorGeneration && view === editorView();
}
function unmatchedSteps(events) {
  const pressed = new Set(),
    released = new Set();
  for (const [code, down] of events) {
    if (down) pressed.add(code);
    else if (!pressed.delete(code)) released.add(code);
  }
  return [...released].map((code) => [code, 0]).concat([...pressed].map((code) => [code, 1]));
}
function hasNewUnmatchedSteps() {
  const before = new Set(unmatchedSteps(macroSnapshot.record.events).map((step) => step.join("/")));
  return unmatchedSteps(macroRecord.events).some((step) => !before.has(step.join("/")));
}
function editorIssue() {
  if (tab !== "advanced" && tab !== "macros") return "";
  if (!board || editorView() !== snapshotView) return "Reading keyboard settings…";
  if (finishRecording) return "Recording keystrokes…";
  if (editingNumber?.isConnected) return "Finish editing the value to save.";
  if ($("fields").querySelector(":invalid")) return "Enter a value within the displayed range.";
  if (tab === "macros") {
    if (
      !macroRecord.events.length &&
      !macroSnapshot.record.events.length &&
      (macroRecord.mode !== macroSnapshot.record.mode || macroRecord.repeat !== macroSnapshot.record.repeat)
    )
      return "Add a step or record keystrokes to save these playback settings.";
    if (hasNewUnmatchedSteps() && explicitMacroSequence !== JSON.stringify(macroRecord.events))
      return "Add the matching event or choose Save unmatched events to keep the sequence as entered.";
  }
  if (tab === "advanced") {
    const cfg = advancedBinding;
    if (cfg.mode >= 6 && cfg.partner?.length !== 2) return "Choose a partner key to save the binding.";
    if (cfg.mode === 1) {
      if (!cfg.codes.some(Boolean) || cfg.codes.some((code, i) => Boolean(code) !== Boolean(cfg.stages[i])))
        return "Choose an output and at least one stage for each active DKS row.";
    } else if (cfg.codes?.some((code) => code === null))
      return "Choose each output, or select Unassigned for unused outputs.";
    else if (cfg.codes && !cfg.codes.some(Boolean)) return "Choose an output to save the binding.";
    if (
      cfg.depths?.some(
        (v, i) =>
          !Number.isInteger(v) || v < 0 || v > advancedSnapshot.travel || (i && v <= cfg.depths[i - 1]),
      )
    )
      return "Set the trigger points in increasing order.";
  }
  return "";
}
export function editorReady() {
  return !editorIssue();
}
function commitNumber(input, update) {
  input.oninput = () => {
    editingNumber = input;
    update(input.valueAsNumber);
  };
  input.onchange = input.onblur = () => {
    if (editingNumber !== input) return;
    editingNumber = null;
    update(input.valueAsNumber);
  };
}
function editorInput(title, input, parent = $("assignmentEditor")) {
  const row = document.createElement("div"),
    text = document.createElement("label");
  row.className = "field";
  text.textContent = title;
  input.id ||= "edit-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  text.htmlFor = input.id;
  row.append(text, input);
  parent.append(row);
  return input;
}
function editorSelect(title, entries, value, change, parent) {
  const input = document.createElement("select");
  for (const [code, name] of entries) input.add(new Option(name, String(code)));
  input.value = String(value);
  input.onchange = () => change(input.value);
  return editorInput(title, input, parent);
}
function editorNumber(title, value, lo, hi, scale, change, parent) {
  const input = document.createElement("input");
  input.type = "number";
  input.required = true;
  input.min = lo / scale;
  input.max = hi / scale;
  input.step = 1 / scale;
  input.value = value / scale;
  commitNumber(input, (v) => change(Number.isFinite(v) ? Math.round(v * scale) : null));
  return editorInput(title, input, parent);
}
function editorButton(text, action, parent, accessibleName) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  if (accessibleName) {
    b.title = accessibleName;
    b.setAttribute("aria-label", accessibleName);
  }
  b.onclick = action;
  parent.append(b);
  return b;
}
function outputChoices(current, mode) {
  const values = new Set([
    0,
    ...Array.from({ length: 112 }, (_, i) => i + 4),
    ...(mode !== 5 && (mode !== 1 || advancedSnapshot.mouseDks)
      ? Array.from({ length: mode === undefined ? 8 : 7 }, (_, i) => 224 + i)
      : []),
  ]);
  if (current != null) values.add(current);
  if (mode === 1 && advancedSnapshot.mouseDks)
    for (const c of Object.keys(board.groups.Mouse)) values.add(Number(c));
  const choices = [...values].map((code) => [
    code,
    code === 0 ? "Unassigned" : (board.groups?.Mouse?.[code] ?? label(code)),
  ]);
  return current === null ? [["", "Choose an output…"], ...choices] : choices;
}
function markEditorDirty(value, initial) {
  if (snapshotView !== editorView()) return;
  draft = JSON.stringify(value) === JSON.stringify(initial) ? {} : { editor: true };
  const issue = editorIssue();
  if (changed() && !issue) {
    notice("Saving changes…");
    scheduleSave();
  } else notice(issue || "Read from keyboard");
  syncControls();
}
function decodeBinding(record) {
  const p = bytes(record),
    mode = p[0];
  const get = (n) => u16(p, n);
  if (mode === 0 || mode >= advancedModes.length) return { mode };
  if (mode === 1)
    return {
      mode,
      codes: [1, 3, 5, 7].map(get),
      stages: [...p.slice(9, 13)],
      depths: [get(13), get(15)],
    };
  if (mode === 2) return { mode, codes: [1, 3, 5].map(get), depths: [7, 9, 11].map(get) };
  if (mode === 4) return { mode, codes: [get(1)], time: get(3) };
  if (mode === 3 || mode === 5) return { mode, codes: [get(1), get(3)], time: get(5) };
  const result = { mode, partner: [p[1], p[2]], codes: [get(3), get(5)], time: get(7) };
  if (mode === 6) result.priority = p[9];
  return result;
}
function newBinding(mode) {
  const code = templateOutput(key[2], mode),
    depth = advancedSnapshot.travel;
  if (mode === 0) return { mode };
  if (mode === 1)
    return {
      mode,
      codes: [0, 0, 0, 0],
      stages: [0, 0, 0, 0],
      depths: [Math.round(depth * 0.4), Math.round(depth * 0.85)],
    };
  if (mode === 2)
    return { mode, codes: [code, null, null], depths: [0.25, 0.5, 0.75].map((f) => Math.round(depth * f)) };
  if (mode === 4) return { mode, codes: [0], time: 200 };
  if (mode === 3 || mode === 5) return { mode, codes: [code, null], time: mode === 3 ? 200 : 0 };
  const value = {
    mode,
    partner: [],
    codes: [code, 0],
    time: 0,
  };
  if (mode === 6) value.priority = 0;
  return value;
}
function templateOutput(code, mode) {
  return (code >= 4 && code <= 115) || (mode !== 5 && code >= 224 && code <= 230) ? code : null;
}
const advancedGuides = {
  1: "Assign up to four outputs across one press and release. Choose the depth for each tap and use the Hold boxes to keep an output active between points.",
  2: "Trigger up to three outputs in order as the key crosses each depth.",
  3: "Tap for one key and hold for another. For example, tap for Esc and hold for Ctrl.",
  4: "Press once to hold the output. Press again to release it.",
  5: "Send one output on press and another on release.",
  6: "Pair two keys, such as A and D. Choose which one registers when both are held.",
  7: "Pair two keys. The one pressed farther down registers.",
};
const socdPriorityHelp = [
  "The last key pressed wins. Release it to resume the first key.",
  "The selected key registers while both are held.",
  "The partner key registers while both are held.",
  "Both outputs stop until you release one key.",
];
const macroModeHelp = [
  "Plays the macro for the set number of repetitions each time you press the key.",
  "Press to play. Press again to restart from the first step.",
  "Press to play. Press again to stop.",
  "Press to play. Press again to stop after this cycle.",
  "Repeat while held. Release to stop.",
  "Repeat while held. Release to stop after this cycle.",
];
function bindingPreview(pos, cfg) {
  const partner = board.keys.find(entry => posId(entry) === cfg.partner?.join("-"));
  const positions = partner ? [pos, posId(partner)] : [pos];
  const detail = [advancedModes[cfg.mode] || "Firmware binding"];
  if (partner) detail.push("Paired with " + physical(partner));
  const outputs = cfg.codes?.filter(Boolean).map(code => label(code));
  if (cfg.mode === 3 && outputs.length === 2) detail.push("Tap " + outputs[0] + " · Hold " + outputs[1]);
  else if (outputs?.length) detail.push("Outputs " + [...new Set(outputs)].join(", "));
  return {positions: positions.join(" "), detail: detail.join("\n")};
}
function paintAdvancedBadges() {
  if (tab !== "advanced" || !advancedSnapshot?.bindings) return;
  for (const cap of $("keyboard").querySelectorAll(".key")) {
    const pos = cap.dataset.pos;
    const raw = advancedSnapshot.bindings[pos];
    const cfg = raw ? decodeBinding(raw) : {mode: 0};
    assignmentBindings[pos] = cfg.mode;
    if (cfg.mode) {
      const preview = bindingPreview(pos, cfg);
      cap.dataset.advancedDetail = preview.detail;
      cap.dataset.advancedPositions = preview.positions;
    } else {
      delete cap.dataset.advancedDetail;
      delete cap.dataset.advancedPositions;
    }
  }
  highlight();
  remapPicker.updateHeader();
  renderLayerReference();
}
function showAdvanced() {
  clearKeyPreview();
  const cfg = advancedBinding;
  paintAdvancedBadges();
  $("assignmentEditor").replaceChildren();
  const dirty = () => markEditorDirty(cfg, initialBinding);
  if (initialBinding.mode >= advancedModes.length) {
    $("assignmentEditor").textContent = "This key has a firmware-specific binding that this editor cannot modify.";
    return;
  }
  const modes = advancedModes.map((name, i) => [i, name]).filter(([i]) => i !== 7 || advancedSnapshot.rapidSwitch);
  function chooseMode(mode) {
    advancedBinding = mode === initialBinding.mode ? structuredClone(initialBinding) : newBinding(mode);
    showAdvanced();
    markEditorDirty(advancedBinding, initialBinding);
    ($("edit-binding") || $("assignmentEditor").querySelector(".binding-choice"))?.focus({preventScroll:true});
  }
  if (cfg.mode === 0) {
    const index = hwNode("div", $("assignmentEditor"), undefined, "advanced-index");
    const choices = hwNode("section", index);
    hwHeading(choices, "Choose how " + physical() + " works");
    for (const [mode, name] of modes.slice(1)) {
      const button = hwButton(choices, name, () => chooseMode(mode));
      button.className = "binding-choice";
      hwNode("small", button, mode === 1 ? "Set up to four actions at different points on the way down and up." : advancedGuides[mode]);
      button.dataset.previewTitle = name;
      button.dataset.previewDetail = "Adds a binding to " + physical();
      button.dataset.previewPositions = posId(key);
    }
    const configured = hwNode("section", index);
    hwHeading(configured, "Configured keys");
    for (const position of board.keys) {
      const raw = advancedSnapshot.bindings[position[0] + "-" + position[1]];
      const mode = raw && parseInt(raw.slice(0, 2), 16);
      if (!mode) continue;
      const button = hwButton(configured, label(position[2]), () => selectSet([position]));
      button.className = "binding-choice";
      hwNode("small", button, advancedModes[mode] || "Firmware binding");
      const preview = bindingPreview(posId(position), decodeBinding(raw));
      button.dataset.previewTitle = physical(position);
      button.dataset.previewDetail = preview.detail;
      button.dataset.previewPositions = preview.positions;
    }
    if (!configured.querySelector("button")) hwNode("p", configured, "No keys have a custom behavior yet.", "hint");
    return;
  }
  const headBar = hwNode("div", $("assignmentEditor"), undefined, "advanced-head-bar");
  editorSelect("Binding", modes.slice(1), cfg.mode, (value) => chooseMode(Number(value)), headBar);
  const removeBtn = editorButton(initialBinding.mode ? "Remove behavior" : "Cancel", () => {
    if (initialBinding.mode) {
      const partnerEntry =
        initialBinding.mode >= 6 && initialBinding.partner?.length === 2
          ? board.keys.find(([r, c]) => r === initialBinding.partner[0] && c === initialBinding.partner[1])
          : null;
      const prompt = partnerEntry
        ? "Remove this paired binding from both " + physical() + " and " + physical(partnerEntry) + "?"
        : "Remove " + advancedModes[initialBinding.mode] + " from " + physical() + "?";
      if (!window.confirm(prompt)) return;
    }
    chooseMode(0);
  }, headBar);
  removeBtn.id = "removeBehavior";
  removeBtn.className = "danger-subtle";
  if (advancedGuides[cfg.mode]) {
    hwNode("p", $("assignmentEditor"), advancedGuides[cfg.mode], "adv-explainer");
  }
  const outputs = (titles) =>
    titles.forEach((title, i) => {
      editorSelect(title, outputChoices(cfg.codes[i], cfg.mode), cfg.codes[i] ?? "", (v) => {
        cfg.codes[i] = v === "" ? null : Number(v);
        dirty();
      });
    });
  const depths = (titles) =>
    titles.forEach((title, i) => {
      editorNumber(title + " (mm)", cfg.depths[i], 0, advancedSnapshot.travel, 1000, (v) => {
        cfg.depths[i] = v;
        dirty();
      });
    });
  const timing = (title, max = 65535) =>
    editorNumber(title + " (ms)", cfg.time, 0, max, 1, (v) => {
      cfg.time = v;
      dirty();
    });
  if (cfg.mode === 1) {
    depths(["Shallow point", "Deep point"]);
    const scroller = document.createElement("div");
    scroller.style.overflowX = "auto";
    $("assignmentEditor").append(scroller);
    const table = document.createElement("table");
    table.className = "dks-timeline";
    table.style.cssText = "width:100%;text-align:center;border-spacing:2px;font-size:12px";
    const head = table.createTHead().insertRow();
    const masks = [1, 2, 4, 24, 32, 64, 128],
      names = ["↓ 1", "Hold", "↓ 2", "Hold", "↑ 2", "Hold", "↑ 1"];
    const hints = [
      "Press through shallow point",
      "Hold between press points",
      "Press through deep point",
      "Hold across bottom-out",
      "Release through deep point",
      "Hold between release points",
      "Release through shallow point",
    ];
    for (const name of ["Output", ...names]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = name;
      head.append(th);
    }
    const tbody = table.createTBody();
    for (let i = 0; i < 4; i++) {
      const row = tbody.insertRow(),
        code = document.createElement("select");
      code.setAttribute("aria-label", "DKS output " + (i + 1));
      code.style.maxWidth = "100px";
      code.replaceChildren(...options(outputChoices(cfg.codes[i], cfg.mode)));
      code.value = cfg.codes[i];
      code.onchange = () => {
        cfg.codes[i] = Number(code.value);
        if (!cfg.codes[i]) {
          cfg.stages[i] = 0;
          showAdvanced();
        }
        dirty();
      };
      row.insertCell().append(code);
      masks.forEach((mask, index) => {
        const cell = row.insertCell(),
          input = document.createElement("input");
        input.type = "checkbox";
        input.style.accentColor = "var(--accent,#ffd35b)";
        input.checked = (cfg.stages[i] & mask) === mask;
        input.title = hints[index];
        input.setAttribute("aria-label", "Output " + (i + 1) + ": " + hints[index]);
        input.onchange = () => {
          cfg.stages[i] = input.checked ? cfg.stages[i] | mask : cfg.stages[i] & ~mask;
          dirty();
        };
        cell.append(input);
      });
    }
    scroller.append(table);
  } else if (cfg.mode === 2) {
    outputs(["First output", "Second output", "Third output"]);
    depths(["First depth", "Second depth", "Third depth"]);
  } else if (cfg.mode === 3 || cfg.mode === 5) {
    outputs(cfg.mode === 3 ? ["Tap output", "Hold output"] : ["Press output", "Release output"]);
    timing(cfg.mode === 3 ? "Hold threshold" : "Trigger delay");
  } else if (cfg.mode === 4) {
    outputs(["Toggled output"]);
  } else if (cfg.mode === 6 || cfg.mode === 7) {
    const choices = board.keys.filter(([r, c]) => {
      const id = r + "-" + c;
      return (
        (r !== key[0] || c !== key[1]) &&
        (advancedSnapshot.bindings[id] === "00" || id === initialBinding.partner?.join("-"))
      );
    });
    editorSelect(
      "Partner key",
      [["", "Choose a key…"], ...choices.map(([r, c, k]) => [r + "-" + c, label(k) + " · " + r + "," + c])],
      cfg.partner.join("-"),
      (id) => {
        const partner = choices.find(([r, c]) => r + "-" + c === id);
        cfg.partner = partner?.slice(0, 2) || [];
        cfg.codes[1] = partner ? templateOutput(partner[2], cfg.mode) : 0;
        showAdvanced();
        dirty();
      },
    );
    outputs(["Selected key output", "Partner key output"]);
    if (cfg.mode === 6) {
      editorSelect(
        "Priority",
        ["Last input (Snappy Tappy)", "Selected key", "Partner key", "Neutral"].map((n, i) => [i, n]),
        cfg.priority,
        (v) => {
          cfg.priority = Number(v);
          if ($("socdPriorityHelp")) $("socdPriorityHelp").textContent = socdPriorityHelp[cfg.priority] || "";
          dirty();
        },
      );
      const help = hwNode("p", $("assignmentEditor"), socdPriorityHelp[cfg.priority] || "", "hint");
      help.id = "socdPriorityHelp";
    }
    const maxDelay = Math.max(50, cfg.time || 0);
    timing("Switch delay", maxDelay);
    hwNode("p", $("assignmentEditor"), "Delay before switching outputs, from 0 to " + maxDelay + " ms.", "hint");
  }
}
export async function advancedRender() {
  const view = editorView(),
    generation = ++editorGeneration;
  const snapshot = await api("advanced_read");
  if (!currentView(view, generation)) return;
  advancedSnapshot = snapshot;
  snapshotView = view;
  original = advancedSnapshot.bindings[key[0] + "-" + key[1]];
  initialBinding = decodeBinding(original);
  advancedBinding = structuredClone(initialBinding);
  draft = {};
  showAdvanced();
  notice("Read from keyboard");
}
export async function advancedApply() {
  const view = editorView(),
    generation = editorGeneration;
  if (!editorReady()) throw Error(editorIssue());
  await api("advanced_save", { baseline: advancedSnapshot.bindings, binding: advancedBinding });
  if (!currentView(view, generation)) return;
  const snapshot = await api("advanced_read");
  if (!currentView(view, generation)) return;
  advancedSnapshot = snapshot;
  paintAdvancedBadges();
  original = snapshot.bindings[key[0] + "-" + key[1]];
  initialBinding = decodeBinding(original);
  markEditorDirty(advancedBinding, initialBinding);
  if (!changed()) {
    if (!advancedBinding.mode) showAdvanced();
    else $("removeBehavior").textContent = "Remove behavior";
    notice("Key behavior saved and verified");
  }
}

const recordedUsages = typeof domCodeToHid !== "undefined" ? domCodeToHid : new Map();

function syncMacroTarget() {
  const button = $("assignMacro");
  if (!button) return;
  const code = 62720 + selectedMacro;
  const assigned = layerMap[posId(key)][0] === code;
  const blocked = assignmentBindings[posId(key)];
  button.disabled = assigned || Boolean(blocked) || !macroRecord.events.length || !editorReady();
  button.textContent = blocked ? (advancedModes[blocked] || "Key behavior") + " on " + physical()
    : assigned ? "Assigned to " + physical() : "Assign Macro " + (selectedMacro + 1) + " to " + physical();
}
function macroDirty() {
  const single = $("saveUnmatched");
  if (single) single.hidden = !hasNewUnmatchedSteps();
  markEditorDirty(macroRecord, macroSnapshot.record);
  syncMacroTarget();
}
function showMacro() {
  const root = $("assignmentEditor");
  root.replaceChildren();
  const cfg = macroRecord;
  const code = 62720 + selectedMacro;
  $("assignMacro")?.remove();
  hwButton($("assignmentHeader"), "", () => remapPicker.assignToKey(code, key)).id = "assignMacro";
  syncMacroTarget();
  const settings = hwNode("div", root, undefined, "macro-settings");
  editorSelect(
    "Macro slot",
    Array.from({ length: macroSnapshot.count }, (_, i) => [i, "Macro " + (i + 1)]),
    selectedMacro,
    (v) => {
      navigate(() => macroRender(Number(v)));
      if (changed()) $("edit-macro-slot").value = selectedMacro;
    }, settings,
  );
  editorSelect(
    "Playback",
    macroModes.map((name, i) => [i, name]),
    cfg.mode,
    (v) => {
      cfg.mode = Number(v);
      cfg.repeat = cfg.mode >= 4 ? 65535 : cfg.repeat === 65535 ? 1 : Math.max(cfg.repeat, 1);
      macroDirty();
      showMacro();
      $("edit-playback").focus({preventScroll:true});
    }, settings,
  );
  if (cfg.mode < 4)
    editorNumber("Repetitions", cfg.repeat || 1, 1, 9999, 1, (v) => {
      cfg.repeat = v;
      macroDirty();
    }, settings);
  if (cfg.mode && macroModeHelp[cfg.mode]) hwNode("p", root, macroModeHelp[cfg.mode], "hint macro-mode-help");
  const usedTotal = (macroSnapshot.capacity - macroSnapshot.available) + cfg.events.length;
  const memWrap = hwNode("div", root, undefined, "macro-memory");
  const memTop = hwNode("div", memWrap, undefined, "macro-memory-head");
  hwNode("span", memTop, "Onboard macro memory");
  hwNode("span", memTop, usedTotal + " / " + macroSnapshot.capacity + " steps used (" + Math.max(0, macroSnapshot.available - cfg.events.length) + " free in this slot)", "hint");
  const memBar = hwNode("div", memWrap, undefined, "macro-memory-bar");
  const memPct = Math.min(100, Math.round((100 * usedTotal) / Math.max(1, macroSnapshot.capacity)));
  memBar.setAttribute("role", "progressbar");
  memBar.setAttribute("aria-label", "Onboard macro memory usage");
  memBar.setAttribute("aria-valuemin", "0");
  memBar.setAttribute("aria-valuemax", "100");
  memBar.setAttribute("aria-valuenow", String(memPct));
  const memFill = hwNode("div", memBar, undefined, "macro-memory-fill");
  interfaceMotion.progress(memFill, memPct / 100);
  const sequence = hwNode("h3", root, "Sequence", "sequence-title");
  const tools = hwNode("div", root, undefined, "macro-actions");
  editorButton(
    "Add step",
    () => {
      const room = macroSnapshot.available - cfg.events.length;
      if (room <= 0) {
        notice("The board has no space for another complete keystroke.");
        return;
      }
      const unmatched = unmatchedSteps(cfg.events).at(-1);
      cfg.events.push(unmatched?.[1] ? [unmatched[0], 0, 0] : [key[2], 1, 0]);
      cfg.enabled = true;
      cfg.repeat ||= 1;
      macroPage = Math.floor((cfg.events.length - 1) / 12);
      macroDirty();
      showMacro();
    },
    tools,
  );
  const record = editorButton("Record keystrokes", startRecording, tools);
  tools.prepend(sequence, record);
  const single = editorButton(
    "Save unmatched events",
    () => {
      explicitMacroSequence = JSON.stringify(cfg.events);
      macroDirty();
    },
    tools,
  );
  single.id = "saveUnmatched";
  single.hidden = !hasNewUnmatchedSteps();
  if (cfg.events.length)
    editorButton(
      "Clear steps",
      () => {
        cfg.events = [];
        cfg.enabled = false;
        cfg.repeat = 0;
        macroDirty();
        showMacro();
      },
      tools,
    );
  function startRecording() {
    const view = editorView(),
      generation = editorGeneration;
    const capture = document.createElement("button");
    capture.type = "button";
    capture.textContent = "Recording · click to stop";
    capture.style.width = "100%";
    tools.after(capture);
    tools.inert = true;
    capture.focus();
    const held = new Set();
    let last = null;
    function add(code, down) {
      const now = performance.now();
      if (last !== null) cfg.events[cfg.events.length - 1][2] = Math.min(32767, Math.round(now - last));
      last = now;
      cfg.events.push([code, down, 10]);
      cfg.enabled = true;
      cfg.repeat ||= 1;
      if (finishRecording && currentView(view, generation) && !changed()) {
        draft = { editor: true };
        syncControls();
      }
      capture.textContent = "Recording " + cfg.events.length + " steps · click to stop";
    }
    for (const type of ["keydown", "keyup"])
      capture.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopPropagation();
        const code = recordedUsages.get(e.code),
          down = type === "keydown";
        if (code === undefined || e.repeat || down === held.has(code)) return;
        // Reserve space for releasing held keys if recording loses focus.
        if (down && cfg.events.length + held.size + 2 > macroSnapshot.available) {
          capture.textContent = "Memory full · click to stop";
          return;
        }
        if (down) held.add(code);
        else held.delete(code);
        add(code, down ? 1 : 0);
      });
    function finish() {
      if (finishRecording !== finish) return;
      finishRecording = null;
      window.removeEventListener("blur", finish);
      document.removeEventListener("visibilitychange", visibility);
      detached.disconnect();
      for (const code of held) add(code, 0);
      if (currentView(view, generation) && root.contains(capture)) {
        macroPage = Math.max(0, Math.floor((cfg.events.length - 1) / 12));
        showMacro();
        macroDirty();
      }
    }
    function visibility() {
      if (document.hidden) finish();
    }
    const detached = new MutationObserver(() => {
      if (!capture.isConnected) finish();
    });
    detached.observe(root, { childList: true });
    finishRecording = finish;
    window.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", visibility);
    capture.onclick = finish;
    capture.onblur = finish;
    notice("Recording keystrokes…");
    record.disabled = true;
  }
  const list = hwNode("div", root, undefined, "macro-steps");
  if (!cfg.events.length) hwNode("p", list, "Record keystrokes or add a press and release to assign this macro.", "macro-empty");
  const pages = Math.ceil(cfg.events.length / 12);
  macroPage = Math.max(0, Math.min(macroPage, pages - 1));
  if (pages > 1) {
    const pager = document.createElement("div");
    pager.className = "field";
    root.insertBefore(pager, list);
    editorButton(
      "Previous steps",
      () => {
        macroPage--;
        showMacro();
      },
      pager,
    ).disabled = macroPage === 0;
    const pageNumber = document.createElement("span");
    pageNumber.textContent = "Page " + (macroPage + 1) + " of " + pages;
    pager.append(pageNumber);
    editorButton(
      "Next steps",
      () => {
        macroPage++;
        showMacro();
      },
      pager,
    ).disabled = macroPage === pages - 1;
  }
  cfg.events.slice(12 * macroPage, 12 * (macroPage + 1)).forEach((step, offset) => {
    const i = 12 * macroPage + offset;
    const row = document.createElement("div");
    row.className = "macro-row";

    const index = document.createElement("small");
    index.textContent = String(i + 1);
    row.append(index);
    const choose = (items, value, caption, change) => {
      const sel = document.createElement("select");
      sel.replaceChildren(...options(items));
      sel.value = value;
      sel.setAttribute("aria-label", caption + " for step " + (i + 1));
      sel.onchange = () => {
        change(Number(sel.value));
        macroDirty();
      };
      row.append(sel);
    };
    choose(outputChoices(step[0]), step[0], "Key", (v) => {
      step[0] = v;
    });
    choose(
      [
        [1, "Press"],
        [0, "Release"],
      ],
      step[1],
      "Action",
      (v) => {
        step[1] = v;
      },
    );
    const delay = document.createElement("input");
    delay.type = "number";
    delay.required = true;
    delay.min = 0;
    delay.max = 32767;
    delay.step = 1;
    delay.value = step[2];
    delay.style.width = "72px";
    delay.setAttribute("aria-label", "Delay after step " + (i + 1) + " in ms");
    commitNumber(delay, (v) => {
      step[2] = v;
      macroDirty();
    });
    const timing = hwNode("label", row, undefined, "macro-delay");
    timing.append("Delay ", delay, " ms");
    if (i > 0)
      editorButton(
        "↑",
        () => {
          [cfg.events[i - 1], cfg.events[i]] = [cfg.events[i], cfg.events[i - 1]];
          macroDirty();
          showMacro();
        },
        row, "Move step " + (i + 1) + " up",
      );
    editorButton(
      "×",
      () => {
        cfg.events.splice(i, 1);
        if (!cfg.events.length) {
          cfg.enabled = false;
          cfg.repeat = 0;
        }
        macroDirty();
        showMacro();
      },
      row, "Remove step " + (i + 1),
    );
    list.append(row);
  });
  const targets = board.keys.filter(k => layerMap[posId(k)][0] === code).map(physical);
  const layerName = layer ? "Fn " + layer : "Base";
  const info = hwNode("div", root, undefined, "macro-targets");
  settings.after(info);
  if (assignmentBindings[posId(key)]) {
    hwNode("span", info, "Remove the behavior on " + physical() + " before assigning a macro.");
    hwButton(info, "Edit behavior", () => openView("advanced"));
  }
  if (targets.length) hwNode("span", info, layerName + " · " + targets.join(", "));
  if (cfg.events.length || targets.length) hwNode("span", info, "Edits affect every key that uses Macro " + (selectedMacro + 1) + ".");
  root.append(memWrap);
}
export async function macroRender(slot) {
  // Follow a new key's assignment, but keep a manually selected slot when returning.
  if (slot === undefined && snapshotView !== editorView()) slot = remapPicker.macroSlot(layerMap[posId(key)][0]);
  if (slot !== undefined) selectedMacro = slot;
  macroPage = 0;
  const view = editorView(),
    generation = ++editorGeneration;
  const snapshot = await api("macro_read", { slot: selectedMacro });
  if (!currentView(view, generation)) return;
  macroSnapshot = snapshot;
  explicitMacroSequence = "";
  snapshotView = view;
  macroRecord = structuredClone(macroSnapshot.record);
  original = macroSnapshot.stamp;
  draft = {};
  showMacro();
  notice("Read from keyboard");
}
export async function macroApply() {
  const view = editorView(),
    generation = editorGeneration;
  if (!editorReady()) throw Error(editorIssue());
  await api("macro_save", { slot: selectedMacro, baseline: macroSnapshot.stamp, record: macroRecord });
  if (!currentView(view, generation)) return;
  const snapshot = await api("macro_read", { slot: selectedMacro });
  if (!currentView(view, generation)) return;
  recordDelta(["macros", selectedMacro], macroSnapshot.record, snapshot.record);
  macroSnapshot = snapshot;
  original = snapshot.stamp;
  macroDirty();
  if (!changed()) notice("Macro saved and verified");
}
