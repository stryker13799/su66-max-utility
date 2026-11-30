# What makes a keyboard configurator easy to use

## Pairing and first impressions

Wooting surveyed 6,378 people, most of whom had used an earlier Wootility.
Respondents rated v5 4.5 out of 5 overall and favored its design, usability and stability.
They gave feature explanations and discoverability the lowest ratings, and keyboard detection was a common bug report.
These results describe Wooting’s own audience. [Wooting survey](https://wooting.io/post/wootility-v5-what-you-told-us)

The old SU66 welcome screen devoted most of a desktop dialog to a product photograph, repeated USB instructions, and hid the editor until pairing.
On opening the app, the owner needs to identify and authorize the supported keyboard.
Keep the model and the connection action together, with troubleshooting within reach if the browser’s picker is empty.
A previously authorized keyboard should reconnect without requiring the person to repeat the welcome flow.

## Profiles and remapping

Wooting’s designers placed commonly used settings in Quick Settings and profile switching in the top bar.
A keyboard owner separately called out the ability to change onboard profiles with a hotkey as a reason to prefer Wootility.
Another user described losing an hour trying to remap keys owned by advanced bindings.
These accounts informed the shortcut and remapping tasks used in the review. [Wooting’s design rationale](https://wooting.io/post/beta-of-wootility-v5-is-here) · [Top-bar profile switching](https://wooting.io/wootility/changelogs/5.0.0) · [Onboard shortcut feedback](https://www.reddit.com/r/keyboards/comments/1q6oick/tkl75_wooting_alternative_with_good_software/) · [Advanced binding conflict](https://www.reddit.com/r/WootingKB/comments/1aims2z/confused_by_advanced_key_remapping/)

VIA makes the layer and physical key explicit before assigning an action, then stores supported changes on the keyboard.
Its available configuration menus depend on the device definition and firmware.
For SU66 Max this suggests showing the actual shortcut beside the active profile, disclosing both affected assignments before a move, and reading back the saved map.
If an advanced binding owns a selected key, explain that on the Remap page and link to its binding. [Keebio’s VIA guide](https://docs.keeb.io/via) · [VIA configuration](https://www.caniusevia.com/docs/configuring_qmk/) · [VIA device menus](https://www.caniusevia.com/docs/custom_ui/)

## Hardware and vendor integrations

The stock driver is the reference for SU66 Max capabilities.
Its supported workflows include remapping, magnetic-switch tuning, lighting and calibration.
The configurator accesses the keyboard directly for those tasks, uses SparkLink for its share-code service, and links to the manufacturer’s updater for firmware and EchoRGB for lighting sync.
QMK’s dynamic-keymap protocol and Wooting’s device-specific features cannot be inferred from a similar-looking keyboard. [Everglide software walkthrough](https://keebforce.com/everglide-keyboard-software-user-guide/) · [SU66 Max product](https://keebforce.com/keebforce-everglide-su66-max/) · [SparkLink Hub](https://hub.xsyd.top/keyboard)

Some Wootility users want application-linked profiles.
Wooting uses a desktop background service to detect the active application.
Onboard shortcuts continue to work after closing the configurator. [Wooting background service](https://wooting.io/post/wootility-update-introducing-the-background-service)


## What changed and what was verified

The first screen now opens the browser’s device picker from one action.
The top bar shows the active onboard profile shortcut and lets you change it.
The editor previews the two affected assignments before saving, and Remap identifies keys owned by an advanced binding before you edit them.
A physical SU66 Max test swapped Fn+G and Fn+H, verified the other profile was independent, and restored the original assignments.

The tested Max reports USB ID 1CA6:3009, usage FFB0:0001 and device model 00300009.
The SparkLink catalog entry exposes USB identifiers without a matching marketing name for an original SU66.
The original SU66 (non-Max) remains unverified. [SparkLink device catalog](https://api.sparklinkplayjoy.com/api/v1/getAllDevices)

Five cold Chrome loads per revision under the same simulated 75 ms latency and 1.5 Mbps bandwidth yielded a median DOMContentLoaded of 1.66 s before the changes and 1.48 s after.
Startup JavaScript requests fell from nine to six by loading advanced controls, polling analysis and SparkLink profile sharing when opened.
This measures the page starting up.
The first USB connection also downloads the local protocol runtime.

## November 30 · Finding an existing shortcut

VIA's remapping flow starts with the layer and the physical key.
It works well when you already know which key you want to change.
Keychron documents a common source of confusion when the selected layer belongs to a different OS. [VIA remapping guide](https://www.keychron.com/blogs/archived/how-to-use-via-to-program-your-keyboard) · [Keychron layer guide](https://www.keychron.com/pages/choose-the-correct-layer-in-via)

In Wootility's 60HE v2 demo, Quick Settings asks you to select keys before enabling the actuation controls.
Its Remap screen keeps the profile and layer visible.
The SU66 editor already preserves the selected keys when moving from tuning to Remap. [Wootility demo](https://wootility.io/) · [Wooting's per-key actuation guide](https://help.wooting.io/article/97-how-to-adjust-your-actuation-point)

Finding the physical keys already assigned to an action was harder on the SU66 Max.
The demo had four assignments on Fn 1, and the full names were clipped on the keycaps.
A connected board had 50 assignments on the same layer.
Remap now keeps the physical legends on the Fn map and provides a searchable list for the current OS, profile and layer.
Selecting a result opens its assignment.
The Base list shows overrides relative to the factory map.

The hardware check found both volume-up assignments by searching once.
In the demo, removing a shortcut and undoing the edit updated the list and the active search results.
The next tuning experiment worth testing is replaying one sampled keystroke at two actuation settings, so an owner can see where the same stroke would register under each.
