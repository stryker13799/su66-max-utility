"use strict";

function renderUpdates(container) {
  const firmware = hwCard(container, "Keyboard firmware");
  hwNode("p", firmware, board ? "Installed version " + board.firmware : "Connect the SU66 Max to see its installed version.");
  hwNode("p", firmware, "Open SparkLink Hub, select SU66 Max and choose Firmware to see releases for this keyboard.");
  const updater = hwNode("a", firmware, "Open SparkLink updater");
  updater.href = "https://hub.xsyd.top/keyboard";
  updater.target = "_blank";
  updater.rel = "noopener noreferrer";

  const web = Boolean(window.browserUSB);
  const app = hwCard(container, "SU66 Max Configurator");
  const build = document.querySelector('meta[name="su66-build"]')?.content;
  hwNode("p", app, (web ? "Web" : "Windows") + " edition");
  if (build) {
    const details = hwNode("details", app, undefined, "build-details");
    hwNode("summary", details, "Build details");
    const row = hwNode("div", details, undefined, "field");
    const id = hwNode("code", row, build);
    const copy = hwButton(row, "Copy build ID", async () => {
      try {
        await navigator.clipboard.writeText(build);
        copy.textContent = "Copied";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(id);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        copy.textContent = "Build ID selected";
      }
    });
  }
  if (!web) {
    const downloads = hwNode("a", app, "Windows downloads on GitHub");
    downloads.href = "https://github.com/stryker13799/su66-max-utility/releases";
    downloads.target = "_blank";
    downloads.rel = "noopener noreferrer";
    hwNode("p", app, "Sign in to the private repository for releases. To install a downloaded build, quit the launcher and replace the executable.");
    const source = hwNode("a", app.querySelector("details") || app, "Build the Windows edition from source");
    source.href = "https://github.com/stryker13799/su66-max-utility#running-from-source";
    source.target = "_blank";
    source.rel = "noopener noreferrer";
  }
  const changes = hwNode("details", app, undefined, "build-details");
  hwNode("summary", changes, "What’s new").id = "recentChanges";
  hwNode("p", changes, "Remap, Advanced Keys and Macros are now under Key assignments. Select a key to change its shortcut, set a tap or hold action, or edit its assigned macro.");
  hwNode("p", changes, "In Quick Settings, the fill shows travel and the key turns mint when a press registers. Select a distance in the table to compare all 66 keys.");
  const result = hwNode("p", app);
  result.setAttribute("role", "status");
  const actions = hwNode("div", app, undefined, "update-actions");
  const check = hwButton(actions, web ? "Check for app updates" : "Compare with file on disk", async () => {
    check.disabled = true;
    reload.hidden = true;
    result.textContent = "Checking…";
    try {
      const response = await fetch("./release.json", {cache: "no-store", signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw Error();
      const release = await response.json();
      if (!/^[a-f0-9]{12}$/.test(build || "") || release.product !== "su66-max-utility" ||
          release.edition !== (web ? "web" : "desktop") || !/^[a-f0-9]{12}$/.test(release.build)) throw Error();
      if (release.build === build) {
        result.textContent = web ? "You're using the current build on this site." : "This session matches the executable on disk.";
      } else {
        result.textContent = web ? "A different build is available on this site." : "The installed copy has changed. Quit this launcher, then open the new copy.";
        reload.hidden = !web;
      }
    } catch {
      result.textContent = web ? "Couldn't reach this site's release information. Try again." : "Couldn't read the installed copy. Open the launcher again.";
    } finally {
      check.disabled = false;
    }
  });
  const reload = hwButton(actions, "Load available build", () => {
    if (busy || saving || changed()) {
      result.textContent = "Finish saving or discard your edits before reloading.";
      return;
    }
    window.location.reload();
  });
  reload.hidden = true;
  if (!web && window.quitNativeLauncher) {
    const quit = hwButton(actions, "Quit launcher", async () => {
      quit.disabled = true;
      result.textContent = "Finishing keyboard requests…";
      try {
        if (activeJob) await activeJob;
        if (busy || saving || changed()) throw Error("Finish saving or discard your edits before quitting.");
        await window.quitNativeLauncher();
      } catch (error) {
        result.textContent = error.message;
        quit.disabled = false;
      }
    });
  }
  const details = app.querySelector(".build-details");
  if (details) app.append(details);
}
