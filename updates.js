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
  hwNode("p", app, (web ? "Web" : "Windows") + " edition" + (build ? " · Build " + build : ""));
  if (!web) hwNode("p", app, "Finish saving and close every utility tab. Once SU66 Max Utility disappears from Task Manager (usually five minutes), replace its .exe and open the new version.");
  const result = hwNode("p", app);
  result.setAttribute("role", "status");
  const check = hwButton(app, web ? "Check for app updates" : "Check installed copy", async () => {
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
        result.textContent = web ? "You're using the current build on this site." : "You're running the installed build.";
      } else {
        result.textContent = web ? "A different build is available on this site." : "The installed copy has changed. Close all utility tabs, wait about five minutes, then open the new launcher.";
        reload.hidden = !web;
      }
    } catch {
      result.textContent = web ? "Couldn't reach this site's release information. Try again." : "Couldn't read the installed copy. Open the launcher again.";
    } finally {
      check.disabled = false;
    }
  });
  const reload = hwButton(app, "Load available build", () => {
    if (busy || saving || changed()) {
      result.textContent = "Finish saving or discard your edits before reloading.";
      return;
    }
    window.location.reload();
  });
  reload.hidden = true;
}
