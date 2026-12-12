# SU66 Max Configurator

A USB configurator for the Everglide SU66 Max.
Set the actuation depth of a single key, tune Rapid Trigger, or change an onboard profile’s lighting from your browser.

**[Open the live configurator](https://su66-max-utility.vercel.app/)** · [Verified hardware and feature coverage](docs/Feature%20coverage.md)

![Quick Settings with RGB, actuation on each key and Rapid Trigger distances for WASD](docs/images/quick-settings.png)

## Why I built it

SparkLink had detected my keyboard before, then one day it couldn’t find it.
I traced one failed connection to an online device catalog request that timed out before Chrome even opened the USB chooser.
The keyboard was plugged in and answering the whole time.

What I liked about Wootility was being able to look at a key, see what it was set to, and change it in place.
I wanted that interaction on the SU66 Max, with the keyboard itself providing the layout, profile settings and live readings.
This is an independent project for that board.

## Connect your keyboard

1. Plug the **SU66 Max** into a USB data port and open the live configurator in a current desktop Chrome or Edge browser.
2. Click **Choose keyboard**, select **SU66 Max** in the browser prompt, then click **Connect**.
3. Pick an onboard profile in the top bar, open **Quick Settings**, and click a key on the map.
4. In **Actuation Point**, enter a distance and press Enter, or move the slider and release it.
   **Saved to keyboard** confirms the edit.

If the chooser is empty, check the cable and close other keyboard utilities that have the device open.
Compatibility with the original **SU66 (non-Max)** is unverified.

### Find a setting

Click **Search settings** at the top of the window or press **Ctrl+K** (**⌘K** on Mac).
On a phone, tap **Search**.
Before you connect, opening a search result starts the demo keyboard.
Try `calibrate`, `RT`, `dead zone`, `SOCD` or `backup`.
Use the arrow keys and Enter to open a result, or Escape to go back.
The [search results](docs/images/search.png) cover both **Keyboard** and **Settings**.
Opening a result takes you to that screen or control without applying a new value.

### Check calibration

Choose **Calibrate keyboard** in Quick Settings or open **Calibration** under **Setup & testing**.
The map marks keys that need calibration in amber, including keys whose switch preset has changed.

1. Release every key, choose **Start calibration** and confirm.
2. Fully press and release each installed key.
   The [progress display](docs/images/calibration.png) counts green keys for this session and lists previously saved calibration separately.
3. Choose **Finish calibration** when you’re done.
   Use **Test keys** to check the result in Input Tester.

### Try the demo

Choose **Try a demo keyboard** to edit a simulated SU66 Max without plugging one in.
The demo starts fresh each time you open it.
You can tap the keys on the map to try calibration.
In the **Key travel** panel, drag down on the demo switch to press it partway.
Ease back up to find the release point, then press down again to see Rapid Trigger register another press on the travel graph.

Choose **Compare presets** and move the depth slider to see which of the four presets would register a press.
Choose **Record a press** to compare a press on the selected key, or **Play a demo press** to try it with the demo keyboard.
Close the preview and choose a preset in the editor to save it to the selected keys.

## On the keyboard

**Reading the keyboard.**
In Quick Settings, the number under each key is its actuation depth in millimeters.
The front edge shows its RGB color.
The yellow outline marks the keys you’re editing.
As you press a key, the fill rises with its travel.
The key turns mint when the keyboard registers the press and goes dark again on release, even if it’s still partway down.
The table groups keys by actuation, re-press, release and trigger mode.
In the demo, look for the dots on W, A, S and D.
Their row shows that they actuate at 0.4 mm, release when you lift 0.15 mm and trigger again when you press down 0.15 mm.

Choose **Actuation**, **Re-press** or **Release** in the table header to compare that distance on every key.
Re-press and release distances appear only on keys with Rapid Trigger enabled.
Changing the displayed distance leaves the selected keys and their settings alone.
On a phone, tap **Enlarge keys** for a closer look.

**Actuation and Rapid Trigger.**
To tune your movement keys together, click **WASD** below the map in Quick Settings.
The **Applies to** label shows which keys you’re editing.
If their actuation distances differ, the field shows **Mixed** and the current range.
Entering a distance applies it to every selected key.
Undo and Redo name the last edit for the active profile and show the result in the toolbar.

Select a row to edit all keys with those settings.
To select keys that match a single distance, double-click a key or choose **Select matching**.
Turn on **Separate press and release** to edit the two distances independently.

![Rapid Trigger in the demo, with WASD enabled and a simulated key press on the travel graph](docs/images/rapid-trigger.png)

**Profiles and shortcuts.**
The chord beside the profile picker comes from the active onboard keymap.
In the screenshot, **Fn + G** selects slot 1 on this keyboard’s Windows layout.
Click the chord to choose a destination profile, Fn layer and key.
The dialog shows which existing assignment will move before you save.

![Profile shortcut dialog showing slot 1, Fn 1 and G on the connected keyboard](docs/images/profile-shortcut.png)

**RGB.**
Quick Settings reads the live LED frame from the board.
Switching profiles restores that slot’s effects, brightness and palettes for both the key backlight and the underglow.
On firmware `0.1.3.0`, colors painted onto individual keys or strip LEDs are shared across profiles.

**Key assignments.**
Open **Keyboard → Key assignments** and choose Base or one of the three Fn layers.
Select the keys you want to change, then click an action, or drag a key or shortcut onto one key.
Search for a key, an action like `Paste`, or a shortcut like `Ctrl+V`.
The original legend stays on the key with the new assignment underneath.

Use **Record shortcut** to try a combination before assigning it.
If Windows or macOS intercepts the shortcut, use **New shortcut** to pick the modifiers and key by hand.
**Save for reuse** adds the combination to this browser’s shortcut list without changing the keyboard.
**Assign** writes it to the active onboard profile.

![Key assignments with Paste assigned to Caps and the shortcut list open](docs/images/remap.png)

For **Key behavior**, select one key and choose how it responds.
For example, choose **Mod Tap** on Caps to send Esc when you tap it and Ctrl when you hold it.
The behavior applies across layers in that profile.
The editor shows the saved layer assignment underneath, so you can see what will remain if you remove the behavior.

For a sequence, select a key, open **Macros**, choose a slot and click **Record keystrokes**.
Stop recording and use **Assign** to put the sequence on the selected key.
Selecting a key that already uses a macro gives you a direct link to edit that slot.
Edits affect every key that uses it.

**Other controls.**
The configurator also supports switch selection, profile-file import and export, and a handoff to SparkLink for firmware updates.
The coverage notes identify which functions were exercised on hardware. [Feature coverage](docs/Feature%20coverage.md)

## How the app talks to the SU66 Max

I used the SparkLink web driver to identify the configuration interface, then checked its behavior against the connected keyboard.
For example, I changed one lighting value, switched slots, read both slots back and restored the original values.
That experiment is how I found out which colors belong to a profile and which ones the board shares.

Vercel serves the static app.
After you grant USB access, reads and writes run on your computer.
The browser opens the vendor-defined HID collection at USB ID `1CA6:3009`, usage `FFB0:0001`.
It checks the board ID `00300009` before it enables the editor.

| Path | How a request reaches the keyboard |
| --- | --- |
| Browser | The UI sends an action to a Web Worker. Pyodide runs the Python protocol there. A WebHID adapter sends and receives 64-byte reports. |
| Windows | The same UI talks to a loopback HTTP server. The same Python protocol opens the keyboard through hidapi. |

Take a brightness change from 80% to 79%.
The editor retains the lighting settings it read for the active slot, changes the brightness field, and sends the updated lighting block.
The protocol checks the active profile and reads the block back from the board.
The UI reports success after the returned values agree with the request.
If another editor changed the original settings, the stale edit is rejected.

Key travel takes the reverse path.
The firmware reports the selected switch’s depth in micrometers, and the graph displays it in millimeters.
On a physical W press, the board reported `3533` and the display reached **3.533 mm**.
Polling diagnostics distinguish the firmware’s selected rate, the Windows USB endpoint interval, and the host polls in an imported USB analyzer capture.

[Protocol implementation](protocol/studio.py) · [Lighting readback](protocol/hardware.py) · [WebHID transport](web/worker.js) · [Windows launcher](desktop/launcher.py)

## Running from source

For the browser edition, install the locked Node dependencies, build the static site and serve it on localhost.

```sh
npm ci
npm run build
python -m http.server 8080 --bind 127.0.0.1 --directory dist/web
```

Open [localhost:8080](http://127.0.0.1:8080).
For Vercel, use the **Other** framework preset.
The repository specifies the build command and output directory.
Include `[skip deploy]` in a Git commit message when updating GitHub without publishing the site.

To count visitors, enable **Web Analytics** for this project in Vercel before deploying to production.
The production web build sends page views for the configurator's root URL and respects Do Not Track and Global Privacy Control.
The Analytics tab shows daily visitor estimates, page views, available referrers, browsers and device types.
Keyboard input, profile names and USB activity are outside the analytics payload. [Vercel Web Analytics](https://vercel.com/docs/analytics)

For the Windows edition, run these commands with 64-bit Python 3.12.

```powershell
python -m pip install -r requirements.txt
python launcher.py
```

The launcher opens a local browser tab and handles USB through Windows.
To build the single-file executable, install `pyinstaller==6.22.3` and run `.\build.ps1`.

| Directory | Contents |
| --- | --- |
| `ui/` | Shared interface, keyboard layout, lighting preview and assets |
| `protocol/` | Board identification, profile storage, key records, lighting and validation |
| `web/` | Browser USB transport, worker and static-site build |
| `desktop/` | Windows launcher and executable packaging |
| `tests/` | Protocol, browser and device-fixture regression tests |
| `docs/` | Hardware evidence, design research and screenshots |

For the full test suite, install desktop Chrome and the Python `playwright` package alongside the runtime dependencies.

```sh
python -m unittest discover
node --test tests/*.test.cjs
```

The connection screen uses Keebforce’s SU66 Max product photograph. [Photo credit](https://keebforce.com/keebforce-everglide-su66-max/)
