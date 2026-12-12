"use strict";

const remapPicker = (() => {
  const mac = () => remapSystem === 1;
  const modifiers = (system = remapSystem) => system === 1 ? ["⌃ Ctrl", "⇧ Shift", "⌥ Option", "⌘ Cmd"] : mods;
  const standard = code => code >= 4 && code <= 115;
  const isChord = code => code >= 0x1100 && code <= 0x1fff && standard(code & 255);
  const chord = (mask, code) => 0x1000 | (mask << 8) | code;
  const storageKey = "su66.remapShortcuts";
  const choice = ":is([data-code],[data-behavior]):enabled:not([hidden])";
  let category = "Keyboard", query = "", saved = [], scroll = 0;
  function connect() {
    scroll = 0;
    category = "Keyboard";
    query = "";
    saved = [];
    if (window.su66Demo?.active) return;
    try {
      const list = JSON.parse(localStorage.getItem(storageKey));
      if (Array.isArray(list)) saved = [...new Set(list.filter(code => Number.isInteger(code) && isChord(code)))];
    } catch {}
  }

  function physicalLabel(name) {
    if (!mac()) return name;
    return ({"L Ctrl":"L ⌃", "R Ctrl":"R ⌃", "Win":"L ⌘", "R Win":"R ⌘",
      "L Alt":"L ⌥", "R Alt":"R ⌥", "L Shift":"L ⇧", "R Shift":"R ⇧"})[name] || name;
  }
  function parts(code, system) {
    if (!isChord(code)) return [label(code)];
    return [...modifiers(system).filter((_, i) => code & (1 << (8 + i))), label(code & 255)];
  }
  function assignmentName(code, system = remapSystem) {
    if (system === 1 && code >= 224 && code <= 231)
      return (code < 228 ? "L " : "R ") + modifiers(system)[code % 4];
    return isChord(code) && !names.has(code) ? parts(code, system).join(" + ") : label(code);
  }
  const shortActions = {
    1:"Thru", 4434:"Mission", 4905:"Tasks", 6151:"Desktop", 6152:"Files",
    8303:"Disp +", 8304:"Disp -", 8373:"Next", 8374:"Prev", 8375:"Stop", 8397:"Play / Ⅱ",
    8425:"Vol +", 8426:"Vol -", 16384:"Release", 16640:"L click", 16896:"R click", 17152:"M click",
    17920:"Move ←", 18176:"Move →", 18432:"Move ↑", 18688:"Move ↓", 18945:"Scroll ↑", 19201:"Scroll ↓",
    61696:"Base", 61952:"Reset", 61953:"Win OS", 61954:"Mac OS", 61955:"Calib.", 61961:"Lock ⊞", 61962:"Driver",
  };
  function compact(code) {
    if (shortActions[code]) return shortActions[code];
    if (code >= 62208 && code <= 62232) {
      const zone = code < 62224 ? "Light" : "Side";
      const action = ["FX →", "Color", zone + " +", zone + " -", "Faster", "Slower", "FX ←", "On/off", "Reverse"][code % 16];
      if (action) return action;
    }
    if (isChord(code) && !names.has(code)) {
      const glyphs = ["⌃", "⇧", "⌥", mac() ? "⌘" : "⊞"];
      const mask = (code >> 8) & 15;
      const prefix = glyphs.filter((_, i) => mask & (1 << i)).join("");
      const keyName = label(code & 255);
      const short = overviewLegends[keyName] || keyName.replace("Numpad ", "N");
      const plain = parts(code).slice(0, -1).join("+") + "+" + short;
      return !mac() && plain.length <= 7 ? plain : prefix + short;
    }
    if (code >= 61957 && code <= 61960) return "Profile " + (code - 61956);
    const name = physicalLabel(label(code));
    return overviewLegends[name] || name.replace("Numpad ", "Num ");
  }

  function keyGroups() {
    const range = (first, last) => Array.from({length:last - first + 1}, (_, i) => first + i);
    return [
      ["Letters and numbers", [...range(4, 39), 44]],
      ["Modifiers", range(224, 231)],
      ["Control and navigation", [...range(40, 43), 57, 101, ...range(70, 82)]],
      ["Punctuation", [...range(45, 56), 100]],
      ["Function keys", [...range(58, 69), ...range(104, 115)]],
      ["Number pad", [...range(83, 99), 103]],
    ];
  }

  const aliases = {
    40:"return", 41:"escape", 46:"equal", 54:"comma", 55:"dot period", 57:"caps lock",
    70:"print screen screenshot", 71:"scroll lock", 75:"page up", 76:"delete", 78:"page down",
    79:"right arrow", 80:"left arrow", 81:"down arrow", 82:"up arrow",
    224:"control", 227:"command windows meta", 228:"control", 231:"command windows meta",
    17920:"cursor", 18176:"cursor", 18432:"cursor", 18688:"cursor", 18945:"wheel", 19201:"wheel",
  };

  function library() {
    const groups = new Map();
    function add(section, title, items, hint) {
      if (!items.length) return;
      if (!groups.has(section)) groups.set(section, []);
      groups.get(section).push({title, items, hint});
    }
    const normal = codes => codes.map(code => [code, assignmentName(code)]);
    for (const [name, codes] of keyGroups()) add("Keyboard", name, normal(codes));
    const primary = mac() ? 8 : 1;
    const preset = (name, code, mask = primary) => [chord(mask, code), name, parts(chord(mask, code)).join(" + ")];
    if (saved.length) add("Shortcuts", "Saved shortcuts", saved.map(code => [code, parts(code).join(" + ")]));
    add("Shortcuts", "Editing", [
      preset("Copy", 6), preset("Paste", 25), preset("Cut", 27), preset("Undo", 29),
      mac() ? preset("Redo", 29, 10) : preset("Redo", 28), preset("Select all", 4),
      preset("Find", 9), preset("Save", 22), preset("Paste as plain text", 25, mac() ? 14 : 3),
    ]);
    add("Shortcuts", "Windows and tabs", [
      preset("Switch apps", 43, mac() ? 8 : 4), preset("New tab", 23), preset("Close tab", 26),
      preset("Reopen tab", 23, primary | 2), preset("New window", 17),
      preset("Screenshot", mac() ? 33 : 22, 10),
    ]);
    add("Shortcuts", "Discord", [preset("Toggle mute", 16, primary | 2), preset("Toggle deafen", 7, primary | 2)],
      "Uses the default shortcuts while Discord is focused.");
    add("Shortcuts", "OBS Studio", [[104, "Recording", "F13"], [105, "Streaming", "F14"],
      [106, "Microphone", "F15"], [107, "Switch scene", "F16"]],
      "Suggested bindings. Set the same F-keys in OBS Settings > Hotkeys before using them.");
    add("Symbols", "Emoji and symbols", [mac() ? preset("Emoji picker", 44, 9) : preset("Emoji picker", 55, 8)],
      "Opens the character picker on " + (mac() ? "macOS." : "Windows."));
    const symbols = [...'!@#$%^&*()_+{}|:"~<>?'];
    const positions = [30,31,32,33,34,35,36,37,38,39,45,46,47,48,49,51,52,53,54,55,56];
    add("Symbols", "US keyboard layout", symbols.map((symbol, i) => preset(symbol, positions[i], 2)),
      "These send Shift plus a key. The character depends on your typing layout.");

    const available = new Map(Object.values(board.groups).flatMap(group =>
      Object.entries(group).map(([code, name]) => [Number(code), name])));
    const take = codes => codes.filter(code => available.has(code)).map(code => {
      const item = [code, available.get(code)];
      available.delete(code);
      return item;
    });
    const groupCodes = name => Object.keys(board.groups[name] || {}).map(Number);
    add("Mouse", "Buttons", take([16640,16896,17152,17664,17408,16384]));
    add("Mouse", "Pointer movement", take([17920,18176,18432,18688]));
    add("Mouse", "Scrolling", take([18945,19201]));
    add("Media", "Volume", take([8425,8426,8418]));
    add("Media", "Playback", take([8397,8373,8374,8375]));
    add("Media", "Display and apps", take(groupCodes("Media")));
    add("Device", "Layers", take([0,1,61696,61697,61698,61699]));
    add("Device", "System", take(groupCodes("System")));
    const profiles = take([61957,61958,61959,61960]);
    add("Profiles", "Activate a profile", profiles.filter(([code]) => code - 61957 < board.count));
    add("Device", "Keyboard controls", take(groupCodes("Keyboard controls")));
    add("Lighting", "Lighting", take(groupCodes("Lighting")));
    add("Macros", "Macro slots", take(groupCodes("Macros")));
    const other = [...new Set(board.factoryCodes)].filter(code => !standard(code) &&
      (code < 224 || code > 231) && !Object.values(board.groups).some(entries => Object.hasOwn(entries, code)));
    add("Device", "Other", [...available, ...normal([102, ...other])]);
    return groups;
  }

  // A modifier keydown starts a chord. Only a non-modifier or a lone modifier release finishes it.
  function listen(button, complete, preview) {
    if (listeningRemapKey) return cancelRemapListen();
    const originalText = button.textContent;
    let pending = null;
    const modal = button.closest("dialog");
    const listeners = new AbortController();
    const options = {capture:true, signal:listeners.signal};
    function outside(event) {
      if (!button.contains(event.target)) stop();
    }
    function stop() {
      listeningRemapKey = false;
      cancelRemapListen = null;
      listeners.abort();
      button.setAttribute("aria-pressed","false");
      button.textContent = originalText;
      preview?.(0);
    }
    function capture(event) {
      if (!button.isConnected || tab !== "remap" || document.querySelector("dialog[open]") !== modal) return stop();
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape") return stop();
      if (event.repeat || event.isComposing) return;
      const code = codeToHidUsage(event.code);
      const mask = +event.ctrlKey | (event.shiftKey << 1) | (event.altKey << 2) | (event.metaKey << 3);
      if (event.type === "keyup") {
        if (pending === 0) {
          if (!mask) pending = null;
          preview?.(mask);
          return;
        }
        if (code !== pending || mask) return;
      } else if (code >= 224 && code <= 231) {
        pending = pending === null ? code : 0;
        preview?.(mask);
        return;
      }
      stop();
      if (code === null || (mask && !standard(code))) {
        const message = "That key can’t be recorded. Choose a key from the list.";
        if (modal) modal.querySelector('[role="status"]').textContent = message;
        else notice(message);
        return;
      }
      complete(mask ? chord(mask, code) : code);
    }
    cancelRemapListen = stop;
    listeningRemapKey = true;
    button.setAttribute("aria-pressed","true");
    button.textContent = "Listening… Esc to cancel";
    window.addEventListener("keydown", capture, options);
    window.addEventListener("keyup", capture, options);
    window.addEventListener("pointerdown", outside, options);
    window.addEventListener("focusin", outside, options);
    window.addEventListener("blur", stop, {signal:listeners.signal});
  }

  function persist(list) {
    try {
      if (!window.su66Demo?.active) localStorage.setItem(storageKey, JSON.stringify(list));
      saved = list;
      return true;
    } catch {
      return false;
    }
  }

  // Building or saving a shortcut does not edit the board. Only Assign advances to the normal save path.
  function openBuilder(initial, target, assign, showSaved) {
    const dialog = $("bindingDialog");
    dialog.replaceChildren();
    const heading = hwNode("h2", dialog, "Create shortcut");
    heading.id = "bindingTitle";
    hwNode("p", dialog, "Record a shortcut or pick the keys below.");
    const bar = hwNode("div", dialog, undefined, "binding-bar");
    const display = hwNode("output", bar);
    display.setAttribute("aria-label", "Shortcut preview");
    const record = hwButton(bar, "Record", () => listen(record, setCode, renderPreview));
    record.setAttribute("aria-pressed","false");
    hwButton(bar, "Clear", () => setCode(null));
    const controls = hwNode("div", dialog, undefined, "binding-controls");
    const boxes = modifiers().map(name => {
      const wrap = hwNode("label", controls);
      const box = hwNode("input", wrap);
      box.type = "checkbox";
      box.setAttribute("aria-label", name.split(" ").at(-1));
      box.onchange = () => renderPreview();
      hwNode("span", wrap, name);
      return box;
    });
    const search = hwNode("input", controls);
    search.type = "search";
    search.placeholder = "Find a key";
    search.setAttribute("aria-label","Find a key");
    const picker = hwNode("div", dialog, undefined, "remap-choices");
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", "Combination key");
    let primary;
    for (const [title, codes] of keyGroups()) {
      if (title === "Modifiers") continue;
      hwNode("h3", picker, title);
      const row = hwNode("div", picker, undefined, "remap-row");
      for (const code of codes) {
        const button = hwButton(row, label(code), () => {
          primary = code;
          renderPreview();
        });
        button.dataset.code = code;
        button.tabIndex = -1;
      }
    }
    setupNavigation(picker);
    search.oninput = () => {
      const term = search.value.toLowerCase().trim();
      for (const row of picker.querySelectorAll(".remap-row")) {
        for (const button of row.children)
          button.hidden = !(button.textContent.toLowerCase() + " " + (aliases[button.dataset.code] || "")).includes(term);
        row.hidden = row.previousElementSibling.hidden = !row.querySelector("button:not([hidden])");
      }
      picker.scrollTop = 0;
      renderPreview();
    };
    search.onkeydown = event => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      picker.querySelector("button:not([hidden])")?.focus();
    };
    const hint = hwNode("p", dialog);
    hint.setAttribute("role", "status");
    const actions = hwNode("div", dialog, undefined, "binding-actions");
    hwButton(actions, "Cancel", () => dialog.close());
    const save = hwButton(actions, "Save for reuse", () => {
      if (!persist([...saved, value])) {
        hint.textContent = "Storage is unavailable. You can still assign this shortcut.";
        return;
      }
      dialog.close();
      showSaved();
    });
    const apply = hwButton(actions, "Assign to " + target, () => {
      dialog.close();
      assign(value);
    });
    apply.hidden = !target;
    let value;
    function setCode(code) {
      boxes.forEach((box, i) => box.checked = isChord(code) && Boolean(code & (1 << (i+8))));
      primary = isChord(code) ? code & 255 : code;
      search.value = "";
      search.oninput();
      picker.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest",container:"nearest"});
    }
    function renderPreview(held = 0) {
      const code = primary;
      const mask = boxes.reduce((bits, box, i) => bits | (box.checked << i), 0);
      const invalid = mask && !standard(code);
      value = mask && !invalid ? chord(mask, code) : code;
      const labels = held ? modifiers().filter((_, i) => held & (1 << i))
        : [...modifiers().filter((_, i) => mask & (1 << i)), code ? assignmentName(code) : "Key"];
      display.replaceChildren();
      for (const name of labels) {
        if (display.childElementCount) hwNode("span", display, "+");
        hwNode("kbd", display, name);
      }
      for (const button of picker.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", Number(button.dataset.code) === code);
        button.tabIndex = -1;
      }
      const first = picker.querySelector('[aria-pressed="true"]:not([hidden])') || picker.querySelector("button:not([hidden])");
      if (first) first.tabIndex = 0;
      apply.disabled = !code || Boolean(invalid) || listeningRemapKey;
      save.disabled = apply.disabled || !isChord(value) || saved.includes(value);
      hint.textContent = !first ? "No matching keys. Clear the search to see all keys."
        : invalid && code ? "Pair modifiers with a letter, number, function or navigation key."
        : saved.includes(value) ? "Already saved in Shortcuts."
        : window.su66Demo?.active ? "Saved shortcuts reset when you leave the demo."
        : "Saved shortcuts stay on this computer. Assigned keys work with the app closed.";
    }
    dialog.onclose = () => {
      if (dialog.open) return;
      cancelRemapListen?.();
      dialog.replaceChildren();
    };
    dialog.showModal();
    setCode(initial);
    record.focus();
  }

  let dragged = null;
  function clearDrag() {
    $("keyboard").querySelector("[data-drop]")?.removeAttribute("data-drop");
    dragged = null;
  }
  function dropTarget(event) {
    if (!dragged?.source.isConnected || busy || tab !== "remap" || dragged.context !== context) return;
    const cap = event.target.closest(".key");
    if (cap) event.preventDefault();
    return cap;
  }
  $("keyboard").addEventListener("dragover", event => {
    const cap = dropTarget(event);
    if (!cap) return;
    event.dataTransfer.dropEffect = "copy";
    if (!cap.dataset.drop) cap.dataset.drop = compact(dragged.code);
  });
  $("keyboard").addEventListener("dragleave", event => {
    event.target.closest(".key")?.removeAttribute("data-drop");
  });
  $("keyboard").addEventListener("drop", async event => {
    const cap = dropTarget(event);
    if (!cap) return;
    const {code} = dragged;
    clearDrag();
    const pos = cap.dataset.pos;
    const target = board.keys.find(entry => posId(entry) === pos);
    await assignToKey(code, target);
  });

  async function assignToKey(code, target) {
    const source = tab, bank = remapSystem, before = layerMap[posId(target)][0], profile = board.profile, targetLayer = layer;
    await navigate(async () => {
      if (tab !== source || layer !== targetLayer || board.profile !== profile) return;
      tab = "remap";
      await applySelection([target]);
      if (!$("code") || !original) return; // Advanced bindings have their own editor.
      if (bank !== remapSystem || before !== mixedValue(5)) {
        notice("The keymap changed. Check the new assignment and try again.");
        return;
      }
      choose(code);
    });
  }

  function choose(code) {
    cancelRemapListen?.();
    if (!selection.size) return;
    update("code", code, mixedValue(5));
    reflectSelection();
  }
  function reflectSelection() {
    const current = selection.size ? draft.code ?? mixedValue(5) : null;
    $("code").value = !selection.size ? "Select a key" : current === null ? "Mixed assignments" : assignmentName(current);
    if ($("resetAssignment")) $("resetAssignment").disabled = current === layerMap[posId(key)][1];
    for (const button of $("fields").querySelectorAll(".remap-choices [data-code]"))
      button.setAttribute("aria-pressed", Number(button.dataset.code) === current);
  }

  const macroSlot = code => Object.hasOwn(board.groups.Macros || {}, code) ? code - 62720 : undefined;

  function frame() {
    clearDrag();
    const palette = hwNode("section", $("fields"), undefined, "remap-palette");
    const header = hwNode("div", palette, undefined, "remap-picker-head");
    header.id = "assignmentHeader";
    return {palette, header};
  }
  function actionList(palette, groups, show) {
    const categories = hwNode("div", palette, undefined, "remap-categories");
    categories.setAttribute("role","group");
    categories.setAttribute("aria-label","Assignment categories");
    const names = new Set(["Keyboard", "Shortcuts", "Key behavior", "Macros", ...groups.keys()]);
    for (const name of names) {
      const view = name === "Key behavior" ? "advanced" : name === "Macros" ? "macros" : "remap";
      const toggle = hwButton(categories, name, async () => {
        if (view === "remap" && show) return show(name);
        await openView(view);
        if (tab !== view) return;
        const button = $(toggle.id) || $("assignBehaviors") || $("assignmentEditor")?.querySelector("button");
        if (view === "remap" && $("code")) button?.click();
        button?.focus({preventScroll:true});
      });
      toggle.id = name === "Key behavior" ? "assignBehaviors" : "assign" + name;
      toggle.setAttribute("aria-pressed", tab === view && view !== "remap");
      if (selection.size !== 1 && view !== "remap") toggle.disabled = true;
    }
    return categories;
  }
  function updateHeader() {
    const box = $("currentAssignment");
    if (!box) return;
    box.replaceChildren();
    if (selection.size > 1) {
      hwNode("output", box, selection.size + " keys selected");
      return;
    }
    const layerName = layer ? "Fn " + layer : "Base";
    const mode = assignmentBindings[posId(key)];
    const assigned = assignmentName(layerMap[posId(key)][0]);
    hwNode("span", box, mode ? "Behavior for " + physical() : layerName + " assignment for " + physical());
    hwNode("output", box, mode ? advancedModes[mode] || "Custom behavior" : assigned);
    if (mode) hwNode("span", box, layerName + " assignment · " + assigned);
  }
  function renderEditor() {
    const {palette, header} = frame();
    hwNode("div", header, undefined, "remap-assignment").id = "currentAssignment";
    updateHeader();
    if (tab === "remap") {
      palette.classList.add("assignment-guard");
      if (selection.size === 1) hwButton(header, "Macros", () => openView("macros")).id = "assignMacros";
    } else actionList(palette, library());
    const editor = hwNode("div", palette);
    editor.id = "assignmentEditor";
    return editor;
  }
  function render() {
    const {palette, header} = frame();
    const target = !selection.size ? "" : selection.size === 1 ? physical() : selection.size + " keys";
    const assignment = hwNode("div", header, undefined, "remap-assignment");
    hwNode("label", assignment, target ? "Assignment for " + target : "Assignment").htmlFor = "code";
    const value = hwNode("output", assignment);
    value.id = "code";
    value.tabIndex = -1;
    if (selection.size === 1) {
      const [current, def] = layerMap[posId(key)];
      const slot = macroSlot(current);
      if (slot !== undefined) hwButton(header, "Edit " + assignmentName(current), () => openMacro(slot)).id = "editAssignedMacro";
      const reset = hwButton(header, "Reset", () => choose(def));
      reset.id = "resetAssignment";
      reset.title = "Reset to factory assignment · " + assignmentName(def);
      reset.setAttribute("aria-label", reset.title);
    }
    if (selection.size > 1) hwNode("span", header, "Select one key for behaviors and macros.", "hint");
    const tools = hwNode("div", header, undefined, "remap-search-tools");
    const search = hwNode("input", tools);
    search.type = "search";
    search.setAttribute("aria-label", "Find an assignment");
    search.placeholder = "Search actions";
    search.id = "assignmentSearch";
    search.value = query;
    const record = hwButton(tools, "Record shortcut", startShortcut);
    record.id = "remapListen";
    record.hidden = !target;
    record.setAttribute("aria-pressed", "false");
    const add = hwButton(header, "New shortcut", startShortcut);
    add.id = "newShortcut";
    let groups = library();
    const categories = actionList(palette, groups, show);
    const grid = hwNode("div", palette, undefined, "remap-choices");
    grid.setAttribute("role","group");
    grid.setAttribute("aria-label","Assignment choices");
    grid.onscroll = () => { if (grid.isConnected) scroll = grid.scrollTop; };
    const feedback = hwNode("output", tools, undefined, "remap-matches");
    if (!groups.has(category)) category = "Keyboard";

    async function startShortcut({currentTarget}) {
      if (changed()) {
        // Saving rebuilds the editor. Start recording from the new controls after verification.
        await job(saveEdits);
        if (board && !saveError && !changed()) $(currentTarget.id)?.click();
        return;
      }
      if (currentTarget === record) listen(record, builder);
      else builder(null);
    }
    function builder(initial) {
      openBuilder(initial, target, choose, () => {
        groups = library();
        show("Shortcuts");
        grid.querySelector("[data-custom]")?.focus();
      });
    }
    function show(name) {
      category = name;
      query = search.value = "";
      listChoices();
    }
    function listChoices(restore = false) {
      const term = query.trim().toLowerCase();
      const words = term.split(/\s+/);
      const seen = new Set();
      for (const button of categories.children)
        button.setAttribute("aria-pressed", !term && button.textContent === category);
      grid.replaceChildren();
      if (!restore) scroll = 0;
      if (term) {
        let behaviors;
        for (const [index, name] of advancedModes.entries()) {
          const keywords = [name, "key behavior", behaviorKeywords[index - 1]].join(" ").toLowerCase();
          if (!index || !words.every(word => keywords.includes(word))) continue;
          if (!behaviors) {
            hwNode("h3", grid, "Key behavior");
            behaviors = hwNode("div", grid, undefined, "remap-row");
          }
          const button = hwButton(behaviors, name, async () => {
            await openView("advanced");
            if (tab !== "advanced") return;
            const target = $("edit-binding") || document.querySelector('.binding-choice[data-preview-title="' + name + '"]');
            target?.focus();
          });
          button.dataset.behavior = index;
          button.tabIndex = -1;
          button.disabled = selection.size !== 1;
          seen.add(name);
        }
      }
      for (const [name, sections] of groups) {
        if (!term && name !== category) continue;
        for (const {title, items, hint} of sections) {
          let row;
          for (const [code, text, keys] of items) {
            if (term) {
              const combo = isChord(code) ? parts(code).map(key => key.split(" ").at(-1)).join("+") : "";
              const terms = [name, title, text, keys, combo, label(code), aliases[code]].join(" ").toLowerCase();
              if (!words.every(word => terms.includes(word)) || seen.has(code)) continue;
            }
            if (!row) {
              hwNode("h3", grid, title);
              if (hint) hwNode("p", grid, hint);
              row = hwNode("div", grid, undefined, "remap-row");
            }
            const custom = title === "Saved shortcuts";
            const wrap = custom ? hwNode("div", row, undefined, "saved-shortcut") : row;
            const slot = macroSlot(code);
            const button = hwButton(wrap, text, () => slot === undefined ? choose(code) : openMacro(slot));
            if (keys) hwNode("kbd", button, keys);
            if (!seen.has(code)) button.id = "assignment-" + code;
            seen.add(code);
            button.dataset.code = code;
            if (!target) button.setAttribute("aria-disabled", "true");
            button.tabIndex = -1;
            if (slot !== undefined) button.disabled = selection.size !== 1;
            button.draggable = slot === undefined;
            button.ondragstart = event => {
              cancelRemapListen?.();
              dragged = {source: button, code, context};
              event.dataTransfer.effectAllowed = "copy";
              event.dataTransfer.setData("text/plain", text);
            };
            button.ondragend = clearDrag;
            if (custom) {
              button.dataset.custom = "";
              const forget = hwButton(wrap, "×", () => {
                if (!persist(saved.filter(item => item !== code))) return notice("Couldn’t remove this saved shortcut.");
                groups = library();
                listChoices();
                add.focus();
              });
              forget.title = "Remove " + text + " from saved shortcuts";
              forget.setAttribute("aria-label", forget.title);
            }
          }
        }
      }
      reflectSelection();
      const first = grid.querySelector('[aria-pressed="true"]:enabled') || grid.querySelector(choice);
      if (first) first.tabIndex = 0;
      feedback.textContent = !term ? "" : seen.size + (seen.size === 1 ? " matching assignment" : " matching assignments");
      if (term && !seen.size) {
        hwNode("h3", grid, "No matching assignments");
        hwNode("p", grid, "Try a key name, an action like Paste, or a shortcut like " + (mac() ? "Cmd+V." : "Ctrl+V."));
      }
      grid.scrollTop = scroll;
    }
    search.oninput = () => { query = search.value; listChoices(); };
    search.onkeydown = event => {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      grid.querySelector(choice)?.focus();
    };
    setupNavigation(grid);
    listChoices(true);
  }

  function setupNavigation(grid) {
    grid.onfocusin = event => {
      if (!event.target.matches(choice)) return;
      const previous = grid.querySelector(choice + '[tabindex="0"]');
      if (previous) previous.tabIndex = -1;
      event.target.tabIndex = 0;
    };
    grid.onkeydown = event => {
      if (!event.target.matches(choice) ||
          !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...grid.querySelectorAll(choice)];
      const index = buttons.indexOf(event.target);
      const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      if (event.key === "Home") return buttons[0].focus();
      if (event.key === "End") return buttons.at(-1).focus();
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") return buttons[index + step]?.focus();
      const origin = event.target.getBoundingClientRect();
      const distance = b => Math.abs(b.getBoundingClientRect().left - origin.left);
      let next;
      for (let i = index + step; buttons[i]; i += step) {
        const button = buttons[i], top = button.getBoundingClientRect().top;
        if (top === origin.top) continue;
        if (next && top !== next.getBoundingClientRect().top) break;
        if (!next || distance(button) < distance(next)) next = button;
      }
      next?.focus();
    };
  }
  return {connect, render, renderEditor, updateHeader, assignToKey, macroSlot, label:assignmentName, compact, physicalLabel};
})();
