(() => {
  "use strict";
  const node = (id) => document.getElementById(id);
  const body = document.body;
  const small = matchMedia("(max-width: 960px)");
  const touch = matchMedia("(pointer: coarse), (max-width: 650px)");
  const nav = document.querySelector("nav[aria-label='Keyboard configuration']");
  const menuButton = node("expandNav");
  const sidebar = node("sidebar");

  function showMenu(show) {
    if (small.matches) {
      body.classList.toggle("menu-open", show);
      node("menuShade").hidden = !show;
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

  function updateNavigation() {
    const active = nav.querySelector("button[aria-pressed=true]")?.dataset.tab || "quick";
    body.dataset.view = active;
    const multiple = ["quick", "tuning", "rt", "remap", "device"].includes(active) || (active === "lighting" && area === 0);
    document.querySelector(".selection").hidden = !board || !multiple;
    node("profileSlots").hidden = !board || active !== "profiles";
    node("stage").hidden = ["profiles", "macros", "gamepad"].includes(active) || (active === "lighting" && area === 1);
    if (!multiple || !touch.matches) node("touchSelect").setAttribute("aria-pressed", "false");
    const additive = node("touchSelect").getAttribute("aria-pressed") === "true";
    node("stageLabel").textContent = multiple && touch.matches
      ? (additive ? "Tap keys to add or remove them" : "Tap a key to edit it")
      : multiple ? "Ctrl or Shift + click to select more"
      : (active === "tester" ? "Press a key to see its travel" : "Choose a key to edit its assignment");
  }

  window.refreshShell = () => {
    updateNavigation();
    const offline = !board && node("status").textContent === "Keyboard offline";
    body.dataset.connection = board ? "online" : offline ? "offline" : "connecting";
    nav.querySelector('[data-tab="gamepad"]').hidden = !board?.gamepad;
    node("offlinePanel").hidden = !offline;
    if (offline) node("offlineReason").textContent = node("keyboard").textContent.trim();
    if (board) node("slotNumber").textContent = String(board.profile + 1).padStart(2, "0");
    else node("slotNumber").textContent = "·";
    const shortcuts = board?.shortcuts || {};
    const active = shortcuts[board?.profile] || [];
    node("profileShortcut").hidden = !active.length;
    node("profileShortcut").textContent = active[0] || "";
    node("profileShortcut").title = active.join(" / ");
    const slots = node("profileSlots");
    slots.replaceChildren();
    for (let slot = 0; slot < (board?.count || 0); slot++) {
      const button = document.createElement("button");
      const selected = slot === board.profile;
      button.type = "button";
      button.setAttribute("aria-pressed", String(selected));
      const name = document.createElement("strong");
      name.textContent = profileLabel(slot);
      const chord = document.createElement("small");
      chord.textContent = (shortcuts[slot] || []).join(" / ");
      button.append(name, chord);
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
    updateNavigation();
    highlight();
  };
  node("retryConnection").onclick = async () => {
    const button = node("retryConnection");
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true;
    try {
      if (window.browserUSB) {
        button.textContent = "Choosing keyboard…";
        node("offlineReason").textContent = "Select the SU66 Max in your browser's USB dialog.";
        await window.browserUSB.pair();
        button.textContent = "Connecting…";
        node("offlineReason").textContent = "Opening the keyboard. The first connection downloads USB support.";
      }
      if (busy) await activeJob;
      if (!board) await connect();
    } catch (error) {
      offline(error.message);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };
  new MutationObserver(window.refreshShell).observe(node("status"), { childList: true, attributes: true });
  new MutationObserver(updateNavigation).observe(node("fields"), { childList: true });
  new MutationObserver(() => {
    const line = node("message");
    line.parentElement.hidden = ["Read from keyboard", "Saved and verified on keyboard", "Verified on keyboard"].includes(line.textContent);
  }).observe(node("message"), { childList: true });

  menuButton.setAttribute("aria-controls", "sidebar");
  menuButton.setAttribute("aria-expanded", String(!small.matches));
  node("collapseNav").onclick = closeMenu;
  menuButton.onclick = () => showMenu(true);
  node("menuShade").onclick = closeMenu;
  small.addEventListener("change", () => {
    body.classList.remove("menu-open");
    node("menuShade").hidden = true;
    menuButton.setAttribute(
      "aria-expanded",
      String(!small.matches && !body.classList.contains("nav-collapsed")),
    );
  });

  nav.addEventListener("click", (e) => {
    if (small.matches && e.target.closest("[data-tab]")) closeMenu();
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

  const help = node("helpDialog");
  node("railHelp").onclick = () => help.showModal();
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

  // The device picker uses a miniature of the loaded matrix and its current key colours.
  const keyboard = node("keyboard"),
    mini = node("deviceMini"),
    pen = mini.getContext("2d");
  let scheduled = false;
  function paintMini() {
    scheduled = false;
    pen.clearRect(0, 0, mini.width, mini.height);
    const rows = keyboard.querySelectorAll(".keyrow");
    if (!rows.length) {
      pen.strokeStyle = "#777c81";
      pen.lineWidth = 2;
      pen.strokeRect(6, 11, 88, 34);
      return;
    }
    const width = 95,
      height = 34,
      top = 11;
    pen.fillStyle = "#36383a";
    pen.fillRect(1, top - 2, 98, height + 4);
    rows.forEach((row, r) => {
      const keys = [...row.querySelectorAll(".key")];
      const units = keys.map((k) => Number(k.style.getPropertyValue("--units")) || 1);
      const total = units.reduce((a, b) => a + b, 0);
      let x = 2;
      keys.forEach((key, i) => {
        const w = (width * units[i]) / total;
        pen.fillStyle = getComputedStyle(key).backgroundColor;
        pen.fillRect(x, top + (height * r) / rows.length, Math.max(1, w - 1), height / rows.length - 1);
        x += w;
      });
    });
  }
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      setTimeout(paintMini, 250);
    }
  }).observe(keyboard, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  paintMini();
})();
