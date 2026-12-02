# Changelog

## Unreleased

- Performance hub: runs name the sensors they used (motion sensors and barometer), the shared card shows the website
- Performance hub PDF: a readable pull chart (speed and G axes, time axis, gear shifts, end speed)

## 1.0.0-rc28

- Bug fixes and performance improvements

## 1.0.0-rc27

- Performance hub: UI fixes
- Fix bug preventing Android Auto from displaying values in some cases

## 1.0.0-rc26

- Fix small UI and UX bugs

## 1.0.0-rc25

- Fix small UI and UX bugs

## 1.0.0-rc24

- Added performance hub: Pulls and dyno
- Android Auto UX fixes

## 1.0.0-rc23

- First production release 🎉
- Android Bundle improvements

## 1.0.0-rc22

- Massively improved the main menus UX
- Fix vsp (procedure files) opening from other apps
- Measure value blocks/DIDs picker: UX improvements

## 1.0.0-rc21

- Procedures: UI improvements and logic fixes (support multiple limits and show calculated values in table).
- Autoscan after connection.

## 1.0.0-rc20

- UDS 29-bit CAN support across MEB and MQB-evo vehicles, including 4-hex control unit addresses (`800B`-`C003`), `F1B7` wide gateway installation lists, dual-homed 11-bit/29-bit unit probing, and ODX/XPA dataset resolution.
- Gateway (`19`) installation list editor and long coding byte/field editor on UDS control units.
- Demo VW ID.4 GTX (2023 MEB 29-bit UDS simulator) and bundled 12 V DC/DC converter guided procedure.
- UDS Adaptation, coding and basic settings fixes
- More fault code descriptions

## 1.0.0-rc19

- Introduced Control units Advanced Identification screen
- Coding: Fix TP 2.0 units without service 1A (e.g. some instrument clusters) now open and write their long and short coding.
- UDS compatibility fixes.

## 1.0.0-rc18

- Commonize PDF exports
- Share VAG Scope: in Settings › About, and after a finished mileage check, VIN check or procedure.
- Mileage check: past checks are hidden while a check runs.
- Introduce health check, in Smart checks.
- Smart checks: each check shows how many times it ran on this car instead of its last result.
- Charts: UX improvements.
- Fault codes: UX improvements.

## 1.0.0-rc17

- Smart checks page.
- VIN check: compares the VIN on the car's markings with the VIN stored in the control units.
- Fix incorrect MVBs formats in some cases.
- Commonize code & pave the way for an iOS version.
- Control unit: Allow loading a custom mapping in lab mode.

## 1.0.0-rc15

- Android Auto: Safety fixes
- UDS Fixes
- Adaptation: Allow writing the same value
- Protocol log: Add VIN in file names

## 1.0.0-rc13

- UI/UX improvements
- Mappings logic updates

## 1.0.0-rc12

- Dashboards: Fix gauge display issue
- ALPHA: Guided functions are bundled for basic settings.
- ALPHA: Output tests and basic settings (UDS units).
- ALPHA: Coding and long coding (UDS units).
- ALPHA: Adaptation (UDS units).
- ALPHA: SRI (UDS units).
- ALPHA: Login numbers (UDS units).
- ALPHA: Security access (UDS units).
- SRI: Remove requirement for workshop code (use defaults if empty)
- SRI/Procedures: Simplify units scan requirements

## 1.0.0-rc11

- Dashboards: Rich customization.

## 1.0.0-rc10
- TP 2.0: Answers sent in several messages are read whole.
- TP 2.0: Control units parallel scanning.
- TP 2.0: Fault memory scan: a control unit that misses one request is asked again.
- TP 2.0: SRI: Increase cluster values request timeouts
- TP 2.0: Output tests: Improve live data display.
- Demo RS6: closer to the real car (my own experience).

## 1.0.0-rc9
- UDS read ops compatibility fixes

## 1.0.0-rc8
- New Control unit screen, paving the way for more features.
- ALPHA: Guided functions are bundled for basic settings.
- ALPHA: Output tests and basic settings (TP 2.0 units).
- ALPHA: Coding and long coding (TP 2.0 units).
- ALPHA: Adaptation (TP 2.0 units).
- ALPHA: Service reset (TP 2.0 instrument clusters), on the home screen.
- ALPHA: Login numbers (TP 2.0 units).
- ALPHA: Security access (TP 2.0 units).

## 1.0.0-rc7

- Android Auto selection: The limit of 4 values now applies per dashboard, not to the whole app.
- Android Auto selection: More realistic preview of the car screen with a dashboard selector.

## 1.0.0-rc6

- Procedures: new **Create with AI** entry in Add a procedure.
- Procedures are available without a connection. Running them offline is not supported.
- UDS compatibility fixes.
- Recommended adapters: the vGate iCar Pro 2S is listed as an affordable alternative.
- Improve strings for improved UX.

## 1.0.0-rc5

- First Alpha release
- Update for the latest adapter compatibility and minor bug fixes.

## 1.0.0-rc4

- TP2.0 protocol fixes
- Stability: fix a possible crash when the connection ended right after it was made (background service); sharing, opening Bluetooth or app settings and picking a file never crash the app any more on a phone that lacks the needed screen or storage.
- Saved procedures, runs, mileage checks and fault backups are written safely: an app killed while saving keeps the previous version, and procedures whose list entry was lost are listed again (as imported).
- Saved user data now using Jetpack DataStore. Existing settings, profiles, values and dashboards are moved over on the first start; nothing to do.
- Harden file handling (procedures, values, fault-text files).
- Fix issues in non-alphabetic locales.
- UI performance improvements.
- Plurals handling improvements.
- Log traces improvements.
- Various other stability, and privacy improvements.

## 1.0.0-rc3

- Android Auto: opens on the last opened dashboard (phone or car) and shows only its values enabled for Android Auto; the Back arrow goes to the list of dashboards. The phone's Dashboards screen also reopens on that dashboard.

## 1.0.0-rc2

- Dashboards: Add value tells you to scan the control units when none has a value list yet.
- Android Auto: never reconnects to the demo car, only to the last real adapter.
- The app opens on home screen with Connect, Mileage reports and Procedure runs: saved results of every car can be browsed offline, newest first, with search and filters.

## 1.0.0-rc1

- Fix missing connection notification after permission approval.
- Fix wrong gear value and fuel pressure in the RS6 example procedure.
- Fault scan: fix progress label when the control unit list has not been scanned yet.
- Keep screen on while scanning faults.
- Add a Recommended adapters page, opened from the Connect screen and Settings.
- Procedures: hide the ones that do not fit the connected car by default; none are listed until the control units are scanned.
- Keep the adapter connection for 5 minutes (was 30 s) when the app is in the background.
- Settings: More readable.
