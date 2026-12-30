# Changelog

## 1.0.5

- Offline SFD protection screen (Tier-1): request a one-time SFD1 unlock challenge, submit an externally signed Base64/Hex token, view live unlock timer, protected item badges (`[SFD]` / `[SFD2]`) and audit log, re-lock a single unit or broadcast vehicle-wide re-lock, and temporarily deactivate the Gateway (`19`) diagnostic filter once unlocked with the hood open (with full Demo ID.4 SFD walkthrough)
- Free numeric entry for adaptation, basic settings and output tests
- `Retry`, `Check logs` and `Report to developer (.zip)` actions on error cards
- Google Play In-App Review prompt on calm return to Home after real-car sessions
- TP 2.0 keep-alive ACK deadlock fix on simultaneous ECU `A3` / pending frames (e.g. 5F adaptation save) and routine busy NRC retries

## 1.0.4

- Extensive CAN and K-line protocol parity fixes across TP 2.0, UDS, KWP1281, KWP2000 K-line, gateway mileage fallback, fault decoding and write reliability
- UX polish across home chrome, dashboards, search, disclaimer CTA and Performance Hub

## 1.0.3

- Bluetooth KWP2000 K-line (good ELM327/vGate adapters) and experimental KWP1281 (vGate MIC3X2X vLinker FS BT / MS BT) protocol support, with automatic Airbag 15 skip on 1J/9C chassis
- Golf 4 1.8T K-line demo car
- Offline Dashboards access and "Forget the last car" option in Settings
- CAN, UDS live-data picker/ROD parsing, KWP2000 MVB > 127 upper-bank mapping, and mileage timer fixes

## 1.0.2

- Dashboards: Show the coolant temperature by default on the default dashboard

## 1.0.1

- German language throughout the app, reports and bundled procedures
- Conditional `until` and `during` measuring windows in procedures
- Stronger TP 2.0 channel keep-alive, monitor-mode slice timing, BLE foreground-service hold during connect, and clean handling when low-power adapters sleep
- Complete freeze-frame header display (priority, frequency, reset counter, status bits) and model-year date validation on fault detail sheets
- Edge-to-edge display on every Android version without the window settings Android 15 deprecates; the status bar icons follow the app's own theme

## 1.0.0

Initial Production Release (Android)