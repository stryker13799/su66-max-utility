(() => {
  "use strict";
  const trigger = $("searchSettings"), dialog = $("settingsSearch");
  const input = $("settingsQuery"), list = $("settingsResults");
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
  trigger.querySelector("kbd").textContent = shortcut;
  trigger.title = "Search settings (" + shortcut + ")";

  // Only link to views and controls. Opening a result must never activate the control.
  const entries = [
    {view:"calibration", help:"Check calibration or measure all keys", words:"calibrate recalibrate recalibration hall sensors switch setup"},
    {view:"rt", help:"Adjust release and re-press sensitivity", words:"rt rapidtrigger continuous interval sensitivity", target:"#mode"},
    {view:"tuning", help:"Set the trigger depth and dead zones", words:"activation trigger depth distance sensitivity"},
    {view:"switches", help:"Choose the switch fitted to each key", words:"switches type preset model magnetic gateron ttc", target:"#switchSearch"},
    {view:"tester", help:"Check key presses and travel", words:"input test check keys live counter strafe monitor log"},
    {view:"device", name:"Polling rate", help:"Set how often the keyboard reports over USB", words:"reporting frequency hz 8k 8000 latency", target:"#hw-rate"},
    {view:"quick", help:"Tune the selected keys", words:"home overview"},
    {view:"quick", name:"Key map", help:"Compare distances on the keyboard", words:"live rgb overview view actuation re-press release", target:"#tuningOverview [aria-pressed=true]"},
    {view:"quick", name:"Keys with matching settings", words:"groups summary overview distances", target:"#tuningOverview"},
    {view:"quick", name:"Key selection", words:"wasd arrows modifiers all group multi select", target:".selection-actions"},
    {view:"quick", name:"Tuning presets", words:"shallow medium deep compare", target:".preset-bar"},
    {view:"quick", name:"Compare presets", words:"simulate record press replay depth", target:"#comparePresets"},
    {view:"quick", name:"Key travel", words:"live graph depth auto track simulate switch", target:".meter"},
    {view:"tuning", name:"First actuation", words:"fixed depth trigger", target:"#actuation, #first"},
    {view:"tuning", name:"Top dead zone", words:"deadzone deadzones", target:"#top"},
    {view:"tuning", name:"Bottom dead zone", words:"deadzone deadzones", target:"#bottom"},
    {view:"rt", name:"Re-press and release distances", words:"rt sensitivity repress", target:"#press"},
    {view:"rt", name:"Separate press and release", words:"rt split link sensitivity", target:"#splitSensitivity"},
    {view:"lighting", help:"Adjust lighting effects and colors", words:"lighting lights led backlight rgb"},
    {view:"lighting", name:"Backlight brightness", words:"dim light led", zone:0, target:"#brightness"},
    {view:"lighting", name:"Lighting effect", words:"animation speed direction rainbow wave", zone:0, target:"#effect"},
    {view:"lighting", name:"Effect color", words:"palette colour hex", zone:0, target:".rgb-color"},
    {view:"lighting", name:"LED power", words:"upper lower banks off lights", zone:0, target:".hw-toggle-group"},
    {view:"lighting", name:"Per-key colors", words:"individual key colour custom paint", zone:0, paint:true, target:"#individualLighting"},
    {view:"lighting", name:"Underglow", words:"strip leds bottom lighting", zone:1, target:"#area"},
    {view:"lighting", name:"Individual underglow LEDs", words:"strip paint custom color", zone:1, paint:true, target:"#individualLighting"},
    {view:"remap", help:"Change key assignments and Fn layers", words:"remap keymap mapping bind rebind media", target:"#assignmentSearch"},
    {view:"remap", name:"Keyboard shortcuts", words:"copy cut paste undo redo ctrl cmd hotkey chord modifier combination", category:"Shortcuts", target:"#newShortcut"},
    {view:"remap", name:"Discord shortcuts", words:"mute deafen microphone", filter:"Discord", target:"#assignmentSearch"},
    {view:"remap", name:"OBS Studio hotkeys", words:"stream record scene shortcut", filter:"OBS", target:"#assignmentSearch"},
    {view:"remap", name:"Record shortcut", words:"record keys combination chord", target:"#remapListen"},
    {view:"remap", name:"Mouse actions", words:"cursor pointer move scroll click wheel", category:"Mouse", target:"#assignMouse"},
    {view:"remap", name:"Symbols and emoji picker", words:"emojis special characters punctuation", category:"Symbols", target:"#assignSymbols"},
    {view:"remap", name:"Layer assignments", words:"fn function layer shortcuts", target:"#layerReferenceTitle"},
    {view:"advanced", help:"Configure multi-action keys and key pairs", words:"advanced keys binding pair", target:"#assignBehaviors"},
    ...advancedModes.slice(1).map((name, i) => ({
      view:"advanced", name, target:'.binding-choice[data-preview-title="' + name + '"], #edit-binding',
      words:behaviorKeywords[i],
    })),
    {view:"macros", help:"Record and edit keystroke sequences", words:"macro repeat delays", target:"#edit-macro-slot"},
    {view:"profiles", help:"Manage onboard profile slots", words:"profile switch"},
    {view:"profiles", name:"Profile name", words:"rename", target:"#profileName"},
    {view:"profiles", name:"Profile shortcuts", words:"hotkey fn slot change", target:"#profileShortcut"},
    {view:"profiles", name:"Backup and sharing", words:"import export restore profile file json sparklink hub", target:"#profileFiles summary"},
    {view:"device", help:"Change keyboard-wide preferences", words:"device hardware"},
    {view:"device", name:"Operating system layout", words:"windows mac macos os", target:"#hw-system"},
    {view:"device", name:"Backlight sleep timer", words:"idle inactivity timeout lighting", target:"#hw-sleep"},
    {view:"device", name:"Switch stabilization", words:"stabilisation debounce shake jitter filter chatter", target:"#hw-shake"},
    {view:"device", name:"Factory reset", words:"restore settings defaults", target:"#hwScope"},
    {view:"polling", help:"Check the USB polling rate", words:"diagnostics measure test verify hz report"},
    {view:"interface", help:"Choose the startup page and distance shown on keys", words:"display preferences launch startup", target:"#startup"},
    {view:"interface", name:"Distance on keys in Quick Settings", words:"default key map startup", target:"#quickMap"},
    {view:"updates", help:"Check the app version and firmware", words:"update sparklink build upgrade"},
    {view:"updates", name:"What’s new", words:"changes release notes changelog", target:"#recentChanges"},
    {view:"gamepad", help:"Check gamepad support", words:"controller"},
  ];
  let results, selected;
  function select(index) {
    list.children[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const option = list.children[index];
    if (!option) return input.removeAttribute("aria-activedescendant");
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({block:"nearest"});
  }
  function render() {
    const query = input.value.toLowerCase().trim();
    const terms = query.split(/[\s+/-]+/).filter(Boolean);
    const matches = entries.filter(item => (item.view !== "gamepad" || board?.gamepad) &&
      (item.zone !== 1 || !board || board.effects[1]));
    results = query ? matches.filter(item => {
      const words = [titles[item.view], item.name, item.words, item.help].join(" ").toLowerCase().split(/[^a-z0-9]+/);
      return terms.length && terms.every(term => words.some(word => word.startsWith(term)));
    }).sort((a,b) => rank(b) - rank(a)) : matches.slice(0,6);
    function rank(item) {
      const label = (item.name || titles[item.view]).toLowerCase();
      if (label === query) return 4;
      if (label.startsWith(query + " ") || item.words?.split(" ").includes(query)) return 3;
      if (label.startsWith(query)) return 2;
      return label.includes(query) || terms.every(term => label.includes(term)) ? 1 : 0;
    }
    $("searchCount").textContent = !query ? "Common settings" : !results.length ? "No settings found" :
      results.length === 1 ? "1 result" : results.length + " results";
    $("searchHint").hidden = Boolean(results.length);
    list.replaceChildren();
    results.forEach((item, index) => {
      const option = hwNode("div", list);
      option.id = "search-result-" + index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.append(document.querySelector('nav [data-tab="' + navView(item.view) + '"] svg').cloneNode(true));
      const text = hwNode("div", option);
      hwNode("strong", text, item.name || titles[item.view]);
      hwNode("small", text, item.help || titles[navView(item.view)]);
      option.onclick = () => go(item);
    });
    list.scrollTop = 0;
    select(0);
  }
  async function go(item) {
    dialog.close();
    if (!board) {
      await startDemo();
      if (!board || !window.su66Demo.active) return;
    }
    await openView(item.view, item.zone, item.paint);
    if (!board || tab !== item.view || (item.zone !== undefined && (area !== item.zone || lightingPaint !== Boolean(item.paint)))) return;
    if (item.category) $("assign" + item.category)?.click();
    const target = item.target && (document.querySelector(item.target) || (item.view === "switches" ? $("hwSwitch") : null));
    if (item.filter && target) {
      target.value = item.filter;
      target.dispatchEvent(new Event("input"));
    }
    const details = target?.closest("details");
    if (details) details.open = true;
    if (!target || !target.getClientRects().length || target.disabled) {
      window.scrollTo(0, 0);
      $("panelTitle").focus({preventScroll:true});
      return;
    }
    if (target.tabIndex < 0) target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"center"});
    target.classList.add("search-target");
    target.addEventListener("blur", () => target.classList.remove("search-target"), {once:true});
  }
  function open() {
    if ($("tryDemo").disabled || calibrating() || document.querySelector("dialog[open]")) return;
    if (document.body.classList.contains("menu-open")) $("collapseNav").click();
    cancelRemapListen?.();
    $("searchDemoHint").hidden = Boolean(board);
    if (board) input.removeAttribute("aria-describedby");
    else input.setAttribute("aria-describedby", "searchDemoHint");
    input.value = "";
    dialog.showModal();
    render();
  }
  trigger.onclick = open;
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
    event.preventDefault();
    if (!event.repeat && !listeningRemapKey) open();
  });
  input.oninput = render;
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[selected]) go(results[selected]);
    } else if (results.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      select((selected + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    }
  };
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  };
})();
