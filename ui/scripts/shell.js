(() => {
  "use strict";
  const node = (id) => document.getElementById(id);
  const body = document.body;
  const demoOnly = window.browserUSB?.supported === false;
  const permissionPrompt = "Choose your SU66 Max to allow USB access on this computer.";
  let chooserError = "";
  if (window.browserUSB) {
    node("retryConnection").hidden = demoOnly;
    node("retryConnection").textContent = "Choose keyboard";
    node("usbHelp").textContent = "Use desktop Chrome or Edge over HTTPS, or open the SU66 Max Utility launcher on Windows. If the keyboard is missing, check that the cable carries data, close other keyboard utilities and reconnect it.";
    if (demoOnly) {
      node("offlineTitle").textContent = "Try the SU66 Max";
      node("connectInstructions").textContent = "You can try the demo on this device. To connect over USB, use desktop Chrome or Edge over HTTPS, or the Windows launcher.";
    } else {
      node("connectInstructions").textContent = "Plug in your keyboard with a USB data cable. Choose SU66 Max in the browser prompt, then click Connect.";
    }
  }
  const small = matchMedia("(max-width: 960px)");
  const touch = matchMedia("(pointer: coarse), (max-width: 650px)");
  const compactTools = matchMedia("(max-width: 650px)");
  const selectionTools = document.querySelector(".selection");
  const sizeSelectionTools = () => { selectionTools.open = !compactTools.matches; };
  sizeSelectionTools();
  compactTools.addEventListener("change", sizeSelectionTools);
  selectionTools.addEventListener("click", event => {
    if (compactTools.matches && event.target.closest("button[data-key-scope]")) {
      selectionTools.open = false;
      selectionTools.querySelector("summary").focus({preventScroll:true});
    }
  });
  const nav = document.querySelector("nav[aria-label='Keyboard configuration']");
  const menuButton = node("expandNav");
  const sidebar = node("sidebar");
  const profilePicker = node("profile");
  new IntersectionObserver(([entry]) => {
    profilePicker.closest(".toolbar").toggleAttribute("data-profile-clipped",
      entry.intersectionRatio < 1 && entry.boundingClientRect.top < 0);
  }, {threshold: 1}).observe(profilePicker);

  function showMenu(show) {
    if (small.matches) {
      body.classList.toggle("menu-open", show);
      node("menuShade").hidden = !show;
      interfaceMotion.menu(sidebar, node("menuShade"), show);
    } else {
      body.classList.toggle("nav-collapsed", !show);
    }
    menuButton.setAttribute("aria-expanded", String(show));
    if (show && small.matches) {
      (nav.querySelector("[aria-pressed=true]") || node("collapseNav")).focus();
    }
  }

  function closeMenu() {
    showMenu(false);
    menuButton.focus();
  }

  const lastView = {keyboard:"quick", settings:"device"};
  const workspaceButtons = [...document.querySelectorAll("[data-space]")];
  for (const button of workspaceButtons) button.onclick = () => openView(lastView[button.dataset.space]);

  function updateNavigation() {
    const active = nav.querySelector("button[aria-pressed=true]")?.dataset.tab || "quick";
    body.dataset.view = active;
    const settings = Boolean(nav.querySelector("[data-settings] [data-tab='" + active + "']"));
    const space = settings ? "settings" : "keyboard";
    if (navView(tab) === active) lastView[space] = tab;
    for (const group of nav.querySelectorAll(".nav-group")) group.hidden = group.hasAttribute("data-settings") !== settings;
    for (const button of workspaceButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.space === space));
      button.disabled = !board;
    }
    const multiple = bulkTab();
    node("openCalibration").hidden = !["quick", "tuning", "rt", "tester", "device"].includes(active);
    body.dataset.lightingScope = lightingPaint ? "individual" : "effects";
    document.querySelector(".selection").hidden = !board || !multiple;
    node("profileSlots").hidden = !board || active !== "profiles";
    node("stage").hidden = ["profiles", "gamepad", "device", "polling", "updates", "interface"].includes(active) || (active === "lighting" && area === 1);
    body.dataset.space = space;
    document.querySelector(".settings-context").hidden = !settings;
    document.querySelector(".toolbar .profile").hidden = settings;
    if (!multiple || !touch.matches) node("touchSelect").setAttribute("aria-pressed", "false");
    const additive = node("touchSelect").getAttribute("aria-pressed") === "true";
    selectionTools.querySelector("summary").textContent = additive ? "Multi-select on" : "Selection tools";
    node("stageLabel").textContent = active === "calibration" || calibrating() ? "Calibration applies to all keys"
      : active === "lighting" && !lightingPaint ? "" : multiple && touch.matches
      ? (additive ? "Tap keys to add or remove them" : tuningViews.has(active) ? "Tap a key or a row to edit it" : "Tap a key to edit it")
      : tuningViews.has(active) ? "Drag across keys or select a row. Hold Ctrl or Shift to add keys."
      : tab === "advanced" || (active === "remap" && document.querySelector(".assignment-guard")) ? "Key behaviors apply across layers in this profile."
      : tab === "macros" ? "Choose the key that will play the macro."
      : active === "remap" ? "Choose an action below or drag it onto a key."
      : multiple ? "Drag to select keys. Hold Ctrl or Shift to add more."
      : active === "tester" ? (window.su66Demo?.active ? "Press a key to simulate its travel" : "Press a key to see its travel and actuation")
      : "Choose a key to edit its assignment";
  }

  let renderedProfiles;
  window.refreshShell = () => {
    updateNavigation();
    const offline = !board && node("status").textContent === "Keyboard offline";
    body.dataset.connection = board ? "online" : offline ? "offline" : "connecting";
    nav.querySelector('[data-tab="gamepad"]').hidden = !board?.gamepad;
    node("offlinePanel").hidden = Boolean(board);
    const search = node("searchSettings");
    const next = board ? document.querySelector(".toolbar .primary-actions") : node("offlineHelp");
    if (search.nextElementSibling !== next) next.before(search);
    if (board) chooserError = "";
    if (offline) {
      const reason = node("keyboard").textContent.trim();
      const message = reason === permissionPrompt && chooserError ? chooserError : reason;
      node("offlineReason").hidden = demoOnly || [
        "Waiting for the SU66 Max. Connect it with a USB data cable.",
        permissionPrompt,
      ].includes(message) && !node("retryConnection").disabled;
      if (node("offlineReason").textContent !== message) node("offlineReason").textContent = message;
      body.classList.remove("menu-open");
      node("menuShade").hidden = true;
    }
    const shortcuts = board?.shortcuts || {};
    node("pinnedProfile").textContent = board ? profileLabel(board.profile).replace(/^\d+ · /, "Profile $&") : "";
    const active = shortcuts[board?.profile] || [];
    node("profileShortcut").hidden = !board;
    node("shortcutCaption").textContent = active[0] || "Shortcuts";
    const shortcutName = active.length ? "Edit profile shortcuts (" + active.join(" / ") + ")" : "Edit profile shortcuts";
    node("profileShortcut").title = shortcutName;
    node("profileShortcut").setAttribute("aria-label", node("shortcutCaption").textContent + ", edit profile shortcuts");
    const slots = node("profileSlots");
    const profileState = JSON.stringify([board?.profile, board?.count, board?.names, shortcuts]);
    if (profileState === renderedProfiles) return;
    renderedProfiles = profileState;
    const focusedSlot = [...slots.querySelectorAll("button")].indexOf(document.activeElement);
    slots.replaceChildren();
    if (board) {
      const heading = document.createElement("h2");
      heading.className = "profile-slots-heading";
      heading.textContent = "Onboard profiles";
      const caption = document.createElement("p");
      caption.className = "profile-slots-caption";
      caption.textContent = "Shortcuts shown for " + profileLabel(board.profile) + ".";
      slots.append(heading, caption);
    }
    for (let slot = 0; slot < (board?.count || 0); slot++) {
      const button = document.createElement("button");
      const selected = slot === board.profile;
      button.type = "button";
      button.setAttribute("aria-pressed", String(selected));
      const name = document.createElement("strong");
      name.textContent = profileLabel(slot).replace(/^\d+ · /, "");
      const index = document.createElement("span");
      index.className = "slot-index";
      index.setAttribute("aria-hidden", "true");
      index.textContent = String(slot + 1).padStart(2, "0");
      button.append(index, name);
      if (shortcuts[slot]?.length) {
        const chord = document.createElement("kbd");
        chord.textContent = shortcuts[slot].join(" / ");
        button.append(chord);
      }
      if (selected) {
        const mark = document.createElement("span");
        mark.textContent = "Active";
        button.append(mark);
      }
      button.onclick = () => {
        const picker = node("profile");
        if (picker.disabled || selected) return;
        picker.value = String(slot);
        picker.dispatchEvent(new Event("change", { bubbles: true }));
      };
      slots.append(button);
    }
    if (focusedSlot >= 0) slots.querySelectorAll("button")[focusedSlot]?.focus({preventScroll:true});
    const list = node("profileShortcuts");
    list.replaceChildren();
    Object.entries(shortcuts).forEach(([slot, mapped]) => {
      if (!mapped.length) return;
      const name = document.createElement("dt");
      name.textContent = profileLabel(Number(slot));
      const keys = document.createElement("dd");
      keys.textContent = mapped.join(" / ");
      list.append(name, keys);
    });
    list.hidden = !list.childElementCount;
  };
  touch.addEventListener("change", updateNavigation);
  node("touchSelect").onclick = () => {
    const control = node("touchSelect");
    control.setAttribute("aria-pressed", String(control.getAttribute("aria-pressed") !== "true"));
    if (control.getAttribute("aria-pressed") === "true" && node("stage").dataset.boardSize === "fit") node("quickBoardSize").click();
    updateNavigation();
    highlight();
  };
  node("retryConnection").onclick = async () => {
    const button = node("retryConnection");
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true;
    node("tryDemo").disabled = true;
    node("offlineReason").hidden = false;
    try {
      if (window.browserUSB) {
        chooserError = "";
        button.textContent = "Choosing keyboard…";
        node("offlineReason").textContent = "Select the SU66 Max in your browser's USB dialog.";
        await window.browserUSB.pair();
        button.textContent = "Connecting…";
        node("offlineReason").textContent = "Opening the keyboard. The first connection downloads USB support.";
      }
      if (busy) await activeJob;
      if (!board) await connect();
    } catch (error) {
      if (window.browserUSB) chooserError = error.message;
      offline(error.message);
    } finally {
      button.disabled = false;
      node("tryDemo").disabled = false;
      button.textContent = label;
    }
  };
  new MutationObserver(window.refreshShell).observe(node("status"), { childList: true, attributes: true });
  new MutationObserver(updateNavigation).observe(node("fields"), { childList: true });
  new MutationObserver(() => {
    const line = node("message");
    line.parentElement.hidden = ["Read from keyboard", "Saved and verified on keyboard", "Verified on keyboard"].includes(line.textContent)
      || (tab === "remap" && line.textContent === saveDestination());
  }).observe(node("message"), { childList: true });

  menuButton.setAttribute("aria-controls", "sidebar");
  menuButton.setAttribute("aria-expanded", String(!small.matches));
  node("collapseNav").onclick = closeMenu;
  menuButton.onclick = () => showMenu(true);
  node("menuShade").onclick = closeMenu;
  small.addEventListener("change", () => {
    body.classList.remove("menu-open");
    node("menuShade").hidden = true;
    interfaceMotion.menu(sidebar, node("menuShade"), false);
    menuButton.setAttribute(
      "aria-expanded",
      String(!small.matches && !body.classList.contains("nav-collapsed")),
    );
  });

  nav.addEventListener("click", (e) => {
    if (small.matches && e.target.closest("[data-tab]")) {
      closeMenu();
      if (calibrating()) node("hwCalibrate").focus();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!body.classList.contains("menu-open")) return;
    if (e.key === "Escape") closeMenu();
    if (e.key === "Tab") {
      const buttons = [...sidebar.querySelectorAll("button:not(:disabled)")].filter(
        (b) => !b.closest("[inert]") && b.getClientRects().length,
      );
      if (!buttons.length) return;
      const first = buttons[0],
        last = buttons[buttons.length - 1];
      if (document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
  });
  new MutationObserver(updateNavigation).observe(nav, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-pressed"],
  });
  window.refreshShell();

  node("offlineUpdates").onclick = () => {
    const content = node("offlineUpdateContent");
    content.replaceChildren();
    renderUpdates(content);
    node("offlineUpdateDialog").showModal();
  };
  const help = node("helpDialog");
  function openHelp(editor) {
    node("helpTitle").textContent = editor ? "Keyboard help" : "Connection help";
    node("editorHelp").hidden = !editor;
    help.showModal();
  }
  node("railHelp").onclick = () => openHelp(true);
  node("offlineHelp").onclick = () => openHelp(false);
  node("closeHelp").onclick = () => help.close();
  help.addEventListener("click", (e) => {
    if (e.target !== help) return;
    const rect = help.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      help.close();
  });
})();
