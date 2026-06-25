# Changelog

## 0.1.24

- Removed unsupported `ConfiguredName` characteristic assignments from HomeKit services.
- Fixes Homebridge warnings such as `Characteristic not in required or optional characteristic section` for Switch, Thermostat, HumiditySensor, TemperatureSensor and HumidifierDehumidifier services.
- No functional behavior changes compared with 0.1.23.

## 0.1.23

- Improved logging for temporary EOS HTTP 405 refresh responses.
- Known temporary 405 refresh responses are now logged as `Refresh skipped` instead of `Refresh failed`.

## 0.1.22

- Added graceful handling for temporary HTTP 405 responses during refresh.
- The plugin keeps the last known state and retries on the next polling cycle.

## 0.1.21

- Added extended package metadata for author, maintainers and contributors.
- No functional behavior changes compared with 0.1.19/0.1.20.

## 0.1.20

- Added GitHub metadata for repository, bugs, homepage and author.
- No functional behavior changes compared with 0.1.19.

## 0.1.19

- Added separated regulator accessory support via `separateRegulatorAccessories`.
- Intended Apple Home structure:
  - Finnish sauna, BIO sauna, Lüftung, light and all-off as separate switches.
  - Sauna target temperature and BIO humidity control as separate regulator accessories.
- Keeps `forceHomeKitUpdates` focused on state refresh only.

## 0.1.18

- Improved separate switch accessory IDs and categories.

## 0.1.17

- Added `separateSwitchAccessories` option for clearer Apple Home layout.

## 0.1.16

- BIO humidity regulator displays values in all modes.
- Humidity changes are accepted only in BIO mode when `bioHumidityOnlyWhenBioSauna` is enabled.

## 0.1.15

- Added BIO humidity regulator using `H`, `Hd` and `Hc`.
- Added `bioDefaultHumidity`, recommended value 40 %.

## 0.1.14

- Added Lüftung ON display during after-burner / Nachlauf mode.
- Added `auxOnDuringAfterBurner` and `afterBurnerStatusField`.

## 0.1.13

- Improved immediate HomeKit state updates when thermostat heat/off controls Finnish sauna mode.

## 0.1.12

- Added `thermostatModeControl`.

## 0.1.11

- Added Finnish sauna and BIO sauna mode switches.

## 0.1.10 and earlier

- Initial EOS SBM-App Homebridge integration.
- Added light, sauna switch, vaporizer switch, Lüftung, thermostat, temperature and humidity sensors.
