"use strict";
// The published SDK owns its file envelope. Intercept the decoded document at
// its import boundary so only the validated native transactions can touch USB.
let sparkFileCodec;
async function vendorCodec() {
  if (!sparkFileCodec) {
    const { XDKeyboardV2 } = await import("./vendor-sdk.js");
    const sdk = new XDKeyboardV2({});
    sdk.exportController.setImportData = async (value) => value;
    sparkFileCodec = sdk;
  }
  return sparkFileCodec;
}
function saveRecovery(value, parent) {
  const a = document.createElement("a");
  a.href = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(value, null, 2));
  const system = value.system === 0 ? "Windows" : "Mac";
  a.download = "su66-" + system + "-recovery.json";
  a.textContent = "Download " + system + " recovery file";
  parent.append(a, document.createElement("br"));
}
export function appendVendorProfiles(parent) {
  const box = document.createElement("section");
  box.className = "vendor-profiles";
  const heading = document.createElement("h3");
  heading.textContent = "SparkLink files and share codes";
  const details = document.createElement("p");
  details.className = "hint";
  details.textContent =
    "Files include Windows and Mac Fn layers. Reading both temporarily switches the keyboard OS layout, then restores it.";
  const buttons = document.createElement("div");
  buttons.className = "profile-actions";
  const status = document.createElement("p");
  status.className = "hint";
  status.setAttribute("role", "status");
  const receipt = document.createElement("div");
  receipt.className = "vendor-receipt";
  const device = board,
    slot = board.profile;
  const active = () => box.isConnected && board === device && board.profile === slot;
  const note = (text) => {
    status.textContent = text;
    if (active()) notice(text);
  };
  function run(task) {
    if (!active()) return;
    if (changed() && !editorValid()) {
      $("profileName")?.reportValidity();
      return;
    }
    return navigate(task);
  }
  function command(name, action) {
    const button = document.createElement("button");
    button.textContent = name;
    button.type = "button";
    buttons.append(button);
    button.onclick = () =>
      run(async () => {
        try {
          await action();
        } catch (e) {
          note(e.message);
        }
      });
    return button;
  }
  async function restore(doc) {
    if (!active()) return;
    if (
      !window.confirm(
        "Save a backup and apply this SparkLink profile to the active onboard slot? This replaces its Windows and Mac mappings, switch tuning, lighting, and macro slots.",
      )
    )
      return;
    note("Backing up both OS layouts…");
    const codec = await vendorCodec();
    const previous = await api("vendor_export");
    const downloadPrevious = () => codec.exportConfiguration(previous, "su66-before-import.json");
    const backupButton = document.createElement("button");
    backupButton.type = "button";
    backupButton.textContent = "Download pre-import backup";
    backupButton.onclick = () => downloadPrevious().catch(() => {
      const message = "Backup download failed. Try again.";
      backupButton.closest(".vendor-profiles").querySelector("[role=status]").textContent = message;
      notice(message);
    });
    receipt.replaceChildren(backupButton);
    await downloadPrevious();
    note("Applying settings and checking both OS layouts…");
    const result = await importWithSwitchConsent("vendor_import", { document: doc });
    if (!result) {
      note("Import canceled");
      return;
    }
    if (!result.ok) {
      saveRecovery(result.recovery, box);
      if (result.alternateRecovery) saveRecovery(result.alternateRecovery, box);
      box.append("To restore a recovery file, select its OS layout, then choose Import profile.");
      throw Error(result.error);
    }
    if (!active()) return;
    undoLog.length = 0;
    redoLog.length = 0;
    await refreshImportedProfile();
    if (board.profile !== slot) return;
    const refreshed = $("profileFiles").querySelector(".vendor-profiles");
    refreshed.querySelector(".vendor-receipt").append(backupButton);
    refreshed.querySelector("[role=status]").textContent = "SparkLink profile imported and verified";
    notice("SparkLink profile imported and verified");
  }
  command("Export SparkLink file", async () => {
    note("Reading Windows and Mac profile settings…");
    const codec = await vendorCodec(),
      doc = await api("vendor_export");
    if (!active()) return;
    receipt.replaceChildren();
    const download = document.createElement("button");
    download.type = "button";
    download.textContent = "Download SparkLink file";
    receipt.append(download);
    download.onclick = async () => {
      try {
        await codec.exportConfiguration(doc, "keyboard_config.json");
        note("SparkLink file ready. Use Download SparkLink file to save another copy.");
      } catch {
        note("The browser could not download the file. Try Download SparkLink file again.");
      }
    };
    if (navigator.userActivation.isActive) await download.onclick();
    else note("SparkLink file ready. Choose Download SparkLink file.");
  });
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".json,application/json";
  picker.hidden = true;
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Import SparkLink file";
  buttons.append(open);
  open.onclick = () => {
    picker.value = "";
    picker.click();
  };
  picker.onchange = () =>
    run(async () => {
      try {
        const file = picker.files[0];
        if (!file) return;
        if (!active()) return;
        if (file.size > 2_000_000) throw Error("The selected file is too large.");
        const codec = await vendorCodec();
        let doc;
        try {
          doc = await codec.importConfiguration(file, [], { pid: 0x3009, vid: 0x1ca6, isAxisStatus: "v2" });
        } catch {
          throw Error("Choose a SparkLink JSON profile exported for the SU66 Max.");
        }
        await restore(doc);
      } catch (e) {
        note(e.message);
      }
    });
  command("Create share code", async () => {
    if (
      !window.confirm(
        "Publish the active profile to SparkLink Hub? The upload includes both OS keymaps, your macro keystrokes, tuning, lighting, profile name, and model. Anyone with the code can retrieve it.",
      )
    )
      return;
    note("Publishing the active profile to SparkLink Hub…");
    const code = await api("vendor_share", { publish: true });
    note("SparkLink share code: " + code);
    status.style.userSelect = "all";
  });
  command("Import share code", async () => {
    const code = window.prompt("Enter the share code to retrieve from SparkLink Hub.");
    if (!code?.trim()) return;
    note("Retrieving profile from SparkLink Hub…");
    const doc = await api("vendor_lookup", { code: code.trim() });
    note("Shared profile retrieved.");
    await restore(doc);
  });
  const cloud = document.createElement("a");
  cloud.textContent = "Open SparkLink cloud library";
  cloud.href = "https://hub.xsyd.top/";
  cloud.target = "_blank";
  cloud.rel = "noopener noreferrer";
  box.append(heading, details, buttons, picker, status, receipt, cloud);
  parent.append(box);
}
