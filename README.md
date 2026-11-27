# Switchboard for the Everglide SU66 Max

Open **Switchboard.exe** on Windows with the keyboard connected over USB.
The launcher opens a browser tab and serves the interface on the loopback address, normally `http://127.0.0.1:37666/`.
Windows HID handles keyboard access, so the browser does not need pairing permission.
Reopening the launcher brings up the app again.
The local USB service exits after five minutes without a page heartbeat.

## Editing

Pick an onboard profile, select a key or group, and edit its settings.
Release a slider, choose a color or finish a number with Enter or Tab to save it directly to the keyboard.
The toolbar shows the save status and lets you retry a failed write.
WASD, Select all, Invert and multi-selection operate on supported group editors.
On touch screens, turn on Multi-select to select individual keys together.
The profile picker and My Profiles display shortcuts from the current keyboard layout.
Each save checks the current setting before writing and reads back the result.
Undo and Redo restore verified profile edits for the current session.
Typing a name, tuning a key, remapping, editing macros or changing an RGB control records the affected settings for Undo.
Undo rereads the keyboard and preserves changes to other settings.
Use a SparkLink profile file to back up both Windows and macOS layers.
A native backup includes the active OS layers and installed switch presets.
Device-wide operations such as calibration and factory reset sit in Device Settings.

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
To exercise hex-color autosave in desktop Chrome using a simulated keyboard, install the Python `playwright` package and run `python tests/test_rgb_autosave.py`.
