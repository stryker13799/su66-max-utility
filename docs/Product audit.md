# SU66 Max Utility product audit

November 27, 2026 · Everglide SU66 Max · Windows · firmware 0.1.3.0

SU66 Max Utility can serve as the daily editor for this keyboard's onboard profiles, Hall-effect settings, mappings, macros and lighting.
The largest issues found in this review affected what gets saved and how the user can recover an edit.
Firmware installation, account sync and EchoRGB still open the vendor tools.

## Everyday use

| Workflow | Finding and outcome |
| --- | --- |
| Connect and reconnect | The Windows launcher opens a local web app and reads the wired keyboard directly. The ten supported screens loaded in Chrome. A simulated disconnect showed the offline screen and reconnected to the selected key. |
| Switch profiles | The active keymap on this board reports Fn + G, H, J and K for profiles 1, 2, 3 and 4. The profile picker and shortcut help read the assignments from the board, so they follow remaps. |
| Edit actuation or Rapid Trigger | Tuning now edits first actuation when RT is active. Fixed mode edits the linked actuation and reset depth. An invalid four-decimal input keeps the last valid preview. A keyboard user can continue adjusting the same slider after autosave. |
| Remap or edit Fn layers | The editor shows the current OS bank. Switching between Windows and macOS with a pending remap now invalidates that edit, including when the key has the same assignment on both banks. |
| Use advanced bindings or macros | The app exposes seven advanced key modes and 16 macro slots. Paired bindings retain whole-profile Undo because both sides can change together. Ordinary macro edits record the changed slot. |
| Change lighting | Routine effect, brightness, palette and individual LED edits record just the affected settings for Undo. A verified palette write reapplies the active effect. The hardware's numbered effect slots remain difficult to choose by name. |
| Back up and restore | Native v2 files include the active OS layers and switch presets. SparkLink imports save a pre-import backup of both OS keymaps. Changing a preset during restore requires confirmation for the affected positions and flags those switches for physical calibration. |
| Select keys on a small screen | The keyboard preserves the physical layout. A labeled picker on narrow or touch layouts makes all 66 positions reachable when the rendered keycaps are too small to tap accurately. |

## Performance and verification

- In Chrome, five brightness changes took a median of 386 ms to reach idle in the previous release and 251 ms in the final Windows executable, including the autosave delay.
  The development build measured 247 ms using the same test.
  The old release made ten full-profile reads and the updated release made zero.
  The comparison used the same local USB keyboard for reads and intercepted the brightness writes.
- Six separate physical full-profile reads took 72 to 74 ms each.
  Explicit Undo rereads current settings so that an external change to the same setting can be detected.
  A Chrome regression exercised Undo, Redo, preservation of an unrelated rename and rejection of a conflicting RGB change.
- Earlier measurements on this PC recorded about 59 travel samples and 30 RGB frames per second.
  Those rates describe the browser preview.
  The keyboard's USB polling rate is a separate setting.
- Chrome checks covered Quick Setup, actuation, Rapid Trigger, remapping, advanced keys, macros, lighting, input testing, device settings and profiles.
  Layout checks covered 320, 390, 768, 1024 and 1440 px, with no horizontal overflow.
- A device simulator seeded from a physical USB read exercised changed imports, both OS keymaps, incorrect consent, preset restoration, an interrupted restore and compatibility with older backups.
  The stock file decoder accepted 528 layer assignments, 66 switch records, 16 macro slots and both lighting zones.
  Physical write-and-readback checks from earlier builds are listed in the feature coverage document.
- A shorter switch preset is refused if the configured actuation, trigger points or dead zones would exceed its travel.
  A simulated switch from 3.945 mm to 3.130 mm with an existing 3.600 mm actuation reproduced the original issue and confirmed the corrected code issued zero writes.
- A simulated OS switch after the alternate-bank mapping read stopped the import before it wrote an assignment.
  When the simulated keyboard changed OS at the instant of the HID write, SU66 Max Utility supplied both original keymaps and both were successfully restored.

## Browser release verification

- The static build opened all ten supported views in Chrome after granting access through the USB chooser on Windows.
  The browser exported a native backup with all 66 keys and 16 macro slots and a SparkLink backup covering both OS banks.
  The keyboard ended in its original OS layout.
- Browser readback confirmed that a brightness change from 80% to 79% reached the device and that restoring it to 80% succeeded.
  A second tab reported that the keyboard was in use, then connected after the first tab closed.
- Short measurements in Chrome captured about 60 travel samples per second.
  Live RGB added about 30 frames per second, while the actuation map requested zero RGB frames.
- Twelve Python protocol tests and four Chrome regression tests passed.
  Device pairing, selection-free refresh, focus after keyboard navigation, numeric previews, RGB Undo and travel rendering have regression coverage.

## Remaining work

1. Run a full physical calibration, perform a scoped reset and restore, and cycle the polling rates through reconnect on a board available for that work.
   Those operations affect the user's live setup.
2. Validate the public SparkLink share-code round trip with a profile intended for publication.
   Local backup and restore have separate coverage and work offline.
3. Improve RGB effect selection with visually verified examples of each numbered stock effect.
   The board reports the slots, and assigning animation names from appearance alone could mislabel them.
4. Check each advanced binding and macro playback mode with real key presses.
   The file codec and saved records have broader coverage than physical behavior, especially for paired keys.

The SU66 Max exposes no gamepad interface in the tested firmware.
Wooting's analog gamepad profiles and Tachyon mode therefore have no matching control on this device.
The accompanying feature coverage document lists the supported controls, device flags and stock-driver sources.
