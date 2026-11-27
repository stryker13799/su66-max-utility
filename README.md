# SU66 Max Configurator

Configure an Everglide SU66 Max over USB with the Windows launcher or the browser edition.
The original Everglide SU66 (non-Max) has no verified device definition in this configurator.
[Open the web app](https://su66-max-utility.vercel.app).
Quick Settings opens with the keyboard's live RGB output.
Change the key backlight effect, brightness, animation speed and USB polling rate directly on this screen.
The colored caps follow the keyboard's LEDs, and Input Tester shows physical presses.
Pause preview freezes the on-screen colors while the keyboard keeps running its effect.
RGB Settings includes previews recorded from all 20 main backlight effects on firmware 0.1.3.0.
Effects 17 through 20 produced no light during the idle recording.
Actuation Point shows the activation distance on each key.
Rapid Trigger shows re-press in the upper left and release in the lower right of each key.
Equal re-press and release distances appear once.
The map selector switches between these views and individual distances.
**Off** means that key uses fixed actuation.
On individual distance maps, the fill along a key's lower edge shows the distance as a fraction of its switch travel.
In the individual distance views, double-click a key or use **Select matching** to select other keys with the same displayed value.
In the paired view, both distances must match.
Drag a rectangle across the keyboard to select a group.
Use **Split sensitivity** for separate re-press and release controls, or turn it off to set both distances with one edit.
On small screens, select a key to read its exact values beneath the layout.

## Browser edition

Use a current desktop Chrome or Edge browser with WebHID and JavaScript Promise Integration.
Open the HTTPS site, click **Choose keyboard**, select **SU66 Max**, and click **Connect**.
The browser talks directly to the keyboard attached to that computer.
The browser runs the same Python device protocol as the Windows launcher in a local Web Worker.
The first connection downloads the Python WebAssembly runtime.
Publishing or importing a share code contacts SparkLink.

```sh
npm ci
npm run build
python -m http.server 8080 --bind 127.0.0.1 --directory dist/web
```

Open `http://127.0.0.1:8080` for local testing.
To host the repository on Vercel, import it with the **Other** framework preset.
The included configuration builds and serves `dist/web`.
Keep one editor tab open for each keyboard.
Native backups created under the former Switchboard name remain compatible.

## Windows launcher

Open **SU66 Max Utility.exe** on Windows with the keyboard connected over USB.
The launcher opens a browser tab and serves the interface on the loopback address, normally `http://127.0.0.1:37666/`.
Windows HID handles keyboard access, so the browser does not need pairing permission.
Reopening the launcher brings up the app again.
Choose **Quit launcher** in **Updates** to stop the local USB service immediately after its pending requests finish.
Updates is also accessible from the connection screen with the keyboard unplugged.
If you leave by closing all tabs, the launcher exits after about five minutes.

## Editing

Pick an onboard profile, select a key or group, and edit its settings.
Release a slider, choose a color or finish a number with Enter or Tab to save it directly to the keyboard.
The toolbar shows the save status and lets you retry a failed write.
WASD, Select all, Invert and multi-selection operate on supported group editors.
On touch screens, turn on Multi-select to select individual keys together.
Select the shortcut beside the toolbar's profile picker to change which key switches profiles.
Choose the destination profile, layer and key to see both assignments before saving.
Moving a shortcut exchanges its assignment with the new key.
The edit applies in the active onboard profile and OS layout.
Pressing an onboard profile shortcut updates the open editor to the new profile.
If you switch while an edit is unfinished, the editor names the previous profile and discards its pending edit.
Each save checks the current setting before writing and reads back the result.
Undo and Redo restore verified profile edits for the current session.
Typing a name, tuning a key, remapping, editing macros or changing an RGB control records the affected settings for Undo.
Undo rereads the keyboard and preserves changes to other settings.
Use a SparkLink profile file to back up both Windows and macOS layers.
A native backup includes the active OS layers and installed switch presets.
My Profiles lets you change the active effect's palette color for each onboard slot.
For per-key colors and underglow, choose **Edit effects and per-key colors**.
The keyboard restores the backlight and underglow effects, brightness and palettes when you select a profile or use its Fn shortcut.
On firmware 0.1.3.0, color overrides painted onto individual keys and strip LEDs carry across profiles.

## Settings

**General settings** contains polling rate, OS layout, backlight sleep, stabilization and factory reset.
**Switch selector** includes per-key switch presets and physical calibration.
**Interface** saves your preferred startup page and Quick Settings map in this browser.
**Polling rate diagnostics** reads the configured rate and, on Windows, the active keyboard USB endpoint interval.
To measure host polls on the wire, import a raw USB 2.0 protocol analyzer capture into the test.
**Updates** shows the installed keyboard firmware and opens the manufacturer's updater.
The web edition checks the currently hosted build.
The Windows edition compares the running launcher with the file on disk.
Open **Windows downloads on GitHub** and sign in with the account that has access to the private repository to see published Windows builds.

## Running from source

Use a 64-bit Windows Python 3.12 environment.

```powershell
python -m pip install -r requirements.txt
python launcher.py
```

To rebuild the single-file Windows launcher, run these commands from this source directory.

```powershell
python -m pip install pyinstaller==6.22.3
.\build.ps1
```

For a development run, `python launcher.py --no-browser --port 37667` starts the service without opening a window.
The code selects USB VID `1CA6`, PID `3009`, vendor usage `FFB0:0001` and confirms the board ID through the normal SparkLink configuration interface.

## Tests

Run `python -m unittest discover -v` from this directory for the device protocol tests.
For the Chrome regressions, install the Python `playwright` package and desktop Chrome, then run `python -m unittest discover -s tests -v`.
These tests cover per-key values, cleared selections, first-time pairing, live travel and RGB Undo.
Run `node --test tests/*.cjs` for browser disconnect recovery and USB capture parsing.

## Photo credit

The connection screen uses Keebforce’s [SU66 Max product photograph](https://keebforce.com/keebforce-everglide-su66-max/).
