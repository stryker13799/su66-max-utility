# SU66 Max feature coverage

SU66 Max Utility configures the Everglide SU66 Max through its wired USB interface.
The Windows launcher uses hidapi, and the HTTPS browser edition uses WebHID with the same configuration code running on the user's computer.
This comparison uses the connected keyboard, SparkLink's deployed November 27, 2026 web driver and Wootility v5.4.3.

## What the keyboard reports

| Device property | Direct USB read |
| --- | --- |
| Identity | SU66 Max, USB `1CA6:3009`, SparkLink board `00300009` |
| Versions | Application firmware `0.1.3.0`, configuration protocol `1.3.0.0` |
| Layout and storage | 66 switch positions, four onboard profiles, 16 macro slots |
| Hall-effect resolution | 0.001 mm setting increments within the installed switch's travel |
| Lighting | 20 main-zone effect slots, dual LED banks, five underglow effect slots and 38 underglow LEDs |
| Polling choices | 250, 500, 1,000, 2,000, 4,000 and 8,000 Hz |
| Feature flags | Magnetic switches, wired USB and RGB |

## Controls in the web app

| Area | What you can do |
| --- | --- |
| Search settings | Find a screen or control by keyword with Search settings, Ctrl+K or ⌘K, even before connecting a keyboard. |
| Calibration | Check which keys need calibration, track the current session on the keyboard map and verify key presses in Input Tester. |
| Quick Settings | Adjust the key backlight's brightness, animation speed, effect and LED banks, and choose a supported USB polling rate. Pause the on-screen RGB preview independently of the keyboard. |
| Selection and key map | Each key shows its distance and live RGB color. Choose a column heading to compare actuation, re-press or release across the keyboard. Select a row to edit a group, or drag across keys. |
| Actuation Point | Set the fixed trigger depth and top/bottom dead zones for the selected keys, apply quick presets, or expand the inline tuning guide. Fixed actuation and reset use one linked depth on this firmware. |
| Rapid Trigger | Select continuous or interval triggering and set the initial actuation, with plain-English explanations, stability tips for ultra-low values, and one-click presets. Edit both distances together or turn on Separate press and release. |
| Input Tester | Watch any pressed key live across the whole board without selecting it first, track 66-key switch coverage, measure A/D counter-strafe overlap or gap, and inspect peak travel and hold duration in the keystroke log. |
| Key assignments | Choose a key and layer, then search or drag keyboard, media, mouse, device, profile and lighting actions onto the map. |
| Key assignments → Shortcuts | Record or build a combination, review it, then assign it to the keyboard or save it locally for reuse. |
| Key assignments → Key behavior | Configure Dynamic Keystroke, Multi-Point Trigger, Mod Tap, Toggle, End Trigger, SOCD and Rapid Switch. The map identifies keys with custom behaviors. The editor shows the saved layer assignment. |
| Key assignments → Macros | Record or edit key-down and key-up events, delays, repetitions and playback in 16 slots. Check which keys on the current layer share a slot, then assign it to the selected key. |
| RGB Settings | Set effects, brightness, speed, direction, palette, color correction and custom colors for the key backlight or underglow. The key backlight's upper/lower banks have separate power controls. |
| General settings and Switch selector | Configure polling rate, Windows/Mac layout, stabilization and lighting sleep, find switch presets by brand or English or Chinese name, start calibration or request a scoped factory reset. |
| Demo Mode | Explore the full configurator using an interactive 66-key virtual SU66 Max without connecting physical hardware, including simulated live travel and RGB. |
| Polling rate diagnostics | Read the firmware setting and active Windows USB keyboard endpoint descriptors. Import raw USB 2.0 analyzer captures to measure host IN-token frequency. |
| Updates and Interface | Check the hosted deployment or installed launcher, open the manufacturer’s firmware updater, and choose the startup page and the distance shown on keys in Quick Settings. |
| Profiles | Switch or rename onboard profiles, edit a profile hotkey from the top bar, undo or redo supported edits, and export or import SU66 Max Utility and SparkLink profile files. |

Shortcuts follow the keyboard’s active Windows or macOS layout.
A combination holds one ordinary key and up to four modifiers, without separate left and right sides.
The symbol shortcuts use US key positions, and the emoji shortcut opens the operating system’s picker.
Discord shortcuts need the app in focus, and the suggested OBS bindings require matching hotkeys in OBS.
The four SOCD choices are last-input priority, first-key priority, second-key priority and neutral output.
The macro editor shows how much onboard memory remains.

The local switch catalogue includes 77 manufacturer entries from four groups for this board.
SU66 Max Utility's native v2 backup includes the current Windows or macOS keymap's four layers, per-key tuning and switch presets, advanced bindings, RGB and macros.
SparkLink files include both OS keymaps.
Existing v1 SU66 Max Utility files preserve the installed switch presets when restored.
Calibration is specific to the physical keyboard.
Restoring a different preset asks for confirmation and marks only the affected switches for recalibration.

## What was tested

- Chrome connected to the physical SU66 Max, populated all 66 positions and read the active profile.
- Switching between onboard profiles 1 and 2 restored each lighting zone's brightness and palette.
  Individual key and strip pixel overrides remained shared across slots on firmware 0.1.3.0.
  Both test colors, both brightness values and the active slot were restored.
- On this PC, Chrome received about 59 selected-key travel readings and 30 RGB frames per second with the editor visible, up from 9 and about 2 respectively.
  Repeated RGB colors depend on the active onboard effect.
- Chrome checks covered moving between keys by arrow key, live actuation previews during a slider drag, reduced motion, and layouts from 320 to 1440 pixels wide.
- Hardware write-and-readback tests covered fixed actuation and linked reset, Rapid Trigger, an Fn2 remap, RGB brightness, Mod Tap with undo/redo and a recorded two-step macro.
- On both lighting zones, a browser test changed brightness, selected an effect and palette slot, edited the color, applied and cleared an individual LED override, and reread the saved values after a page reload.
- The L1 effect returned the selected RGB value in the board's live frame; optical LED brightness was not measured.
- Browser tests with simulated devices covered recording a shortcut, saving it for reuse, assigning to one key by dragging and protecting advanced bindings.
- Profile shortcuts come from the active onboard keymap.
- Simulated-device tests switched OS layouts between remap reads and writes, restored changed presets from both file types, and checked that a v1 file preserved the installed presets.
- Both native SU66 Max Utility and SparkLink profile files went through export/import tests against the connected device.
- The remaining editors have different levels of verification.
  Factory reset, a full manual calibration, firmware flashing and public cloud sharing were outside those tests.

The current SparkLink driver checks the **configuration protocol version** to enable continuous RT (1.3.0.0), shake optimization (1.2.1.0), mouse outputs in DKS (1.1.3.0), Rapid Switch (1.0.9.0) and mouse remapping (1.0.7.0).
This board passes all five version gates.
The deployed advanced-key editor offers seven modes and has no Turbo editor. [SparkLink adapter](https://hub.xsyd.top/keyboard/js/tooltip-JtOcB_Tv.js) · [advanced-key panel](https://hub.xsyd.top/keyboard/js/advanced-key-Dy-2gaNL.js)

In a fresh Chrome session on this PC, SparkLink Hub's **Add Device** action timed out after five seconds while requesting its online device catalogue.
The browser had yet to offer a keyboard chooser.
In a separate diagnostic session with a longer request limit, the catalogue loaded and the official driver supplied the matching SU66 Max USB filter.
SU66 Max Utility obtained the same keyboard's identity and settings directly over USB.

## Vendor services and hardware differences

- **Firmware** opens the official SparkLink updater, which offers online releases and a local `.bin` flow.
  Bootloader enforcement of cryptographic signatures remains unverified. [SparkLink Hub](https://hub.xsyd.top/) · [firmware panel](https://hub.xsyd.top/keyboard/js/firmware-CLuftrOw.js)
- **SparkLink account and cloud sync** open the vendor service.
  Local profile files work offline.
  A real share code was not published during testing. [SparkLink configuration panel](https://hub.xsyd.top/keyboard/js/config-CIARzVS7.js)
- **EchoRGB** opens the separate SparkLink lighting application. [EchoRGB](https://lighting.xsyd.top/)
- **Onboard lighting effects** use SU66 Max firmware animations.
  Their numbers identify effect slots.
  The unit answered the dual-bank power query, while separate upper/lower color configuration queries timed out.
- **Gamepad output and analog curves** require a gamepad interface.
  This SU66 Max reports no onboard gamepad, so Wooting's Xbox/DirectInput profiles are unavailable.
  Tachyon mode and Wootility profile files are also specific to Wooting devices. [Wooting gamepad documentation](https://help.wooting.io/article/100-how-to-change-your-keyboard-gamepad-mode) · [Wootility](https://wootility.io/)
