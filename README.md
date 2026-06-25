# homebridge-eos-sbm-app

Homebridge platform plugin for EOS SBM-App / WEB@Sauna sauna modules using the local HTTP API.

This plugin exposes the most relevant sauna controls to Apple Home / HomeKit:

- Finnish sauna mode
- BIO sauna mode
- Lüftung auxiliary output
- Light control
- Complete off switch
- Temperature regulator
- BIO humidity regulator
- Current temperature and humidity sensors
- After-burner / after-run awareness

The current release is **v0.1.24**.

## Requirements

- Homebridge 1.6 or newer
- Node.js 18 or newer
- EOS SBM-App / WEB@Sauna module reachable in the local network
- Local HTTP access to the EOS module, for example `http://10.0.0.186`

## Installation from local `.tgz`

Copy the release package to the Homebridge host:

```bash
scp ~/Downloads/homebridge-eos-sbm-app-0.1.24.tgz pi@Homebridge1.local:/home/pi/
```

On Homebridge OS / Debian Trixie installations where Node/npm live under `/opt/homebridge`, install with:

```bash
sudo /opt/homebridge/bin/node /opt/homebridge/bin/npm install --prefix /var/lib/homebridge /home/pi/homebridge-eos-sbm-app-0.1.24.tgz
sudo hb-service restart
```

Check the installed version:

```bash
sudo /opt/homebridge/bin/node /opt/homebridge/bin/npm list --prefix /var/lib/homebridge --depth=0 | grep eos
```

Expected output:

```text
homebridge-eos-sbm-app@0.1.24
```

On classic installations with system npm, this may also work:

```bash
sudo npm install --prefix /var/lib/homebridge /home/pi/homebridge-eos-sbm-app-0.1.24.tgz
sudo hb-service restart
```

## Recommended configuration

```json
{
  "platform": "EOSSBMApp",
  "name": "EOS Sauna",
  "host": "10.0.0.186",
  "pollInterval": 5,

  "enableLight": true,
  "lightAsDimmer": false,
  "lightName": "Licht",

  "enableFinnishSaunaSwitch": true,
  "finnishSaunaSwitchName": "Sauna Finnisch",

  "enableBioSaunaSwitch": true,
  "bioSaunaSwitchName": "Bio Sauna",

  "enableBioHumidityControl": true,
  "bioHumidityControlName": "Bio Sauna Luftfeuchte",
  "bioDefaultHumidity": 40,
  "bioHumidityMin": 0,
  "bioHumidityMax": 100,
  "bioHumidityStep": 5,
  "bioHumidityOnlyWhenBioSauna": true,

  "enableAuxSwitch": true,
  "auxSwitchName": "Lüftung",
  "auxStatusField": "Cxd",
  "auxCommandField": "Cxc",
  "auxOnDuringAfterBurner": true,
  "afterBurnerStatusField": "AHxd",

  "enableAllOffSwitch": true,
  "allOffSwitchName": "Sauna Alles Aus",
  "allOffAfterBurnerCommandField": "AHxc",

  "enableThermostat": true,
  "thermostatName": "Sauna Solltemperatur",
  "thermostatModeControl": "finnish",

  "temperatureSensorName": "Sauna Temperatur",

  "enableHumiditySensor": true,
  "humiditySensorName": "Sauna Luftfeuchte",

  "separateSwitchAccessories": true,
  "separateRegulatorAccessories": true,

  "forceHomeKitUpdates": true,
  "debug": false
}
```

## Apple Home layout options

For a clearer Apple Home layout, enable:

```json
"separateSwitchAccessories": true,
"separateRegulatorAccessories": true
```

This creates separate HomeKit accessories for:

- `Sauna Finnisch`
- `Bio Sauna`
- `Lüftung`
- `Licht`
- `Sauna Alles Aus`
- `Sauna Solltemperatur`
- `Bio Sauna Luftfeuchte`

After changing this structure, remove old EOS/Sauna cached accessories in Homebridge UI and restart Homebridge.

## EOS field mapping

The plugin uses the following local EOS fields:

| Function | Status field | Command field |
|---|---:|---:|
| Light on/off | `Lxd` | `Lxc` |
| Light brightness | `Ld` | `Lc` |
| Sauna / heater | `Sxd` | `Sxc` |
| Vaporizer / BIO | `Vxd` | `Vxc` |
| Lüftung auxiliary output | `Cxd` | `Cxc` |
| After-burner / after-run | `AHxd` | `AHxc` |
| Current temperature | `T` | - |
| Target temperature | `Td` | `Tc` |
| Current humidity | `H` | - |
| Target humidity | `Hd` | `Hc` |
| EOS state | `S` | - |

Known EOS states:

| `S` | Meaning |
|---:|---|
| 0 | Inactive |
| 1 | Finnish sauna |
| 2 | BIO sauna |
| 3 | After Burner / after-run |
| 4 | Fault |

## Mode switches

`Sauna Finnisch` ON sends:

```text
Vxc=0
Sxc=1
```

`Bio Sauna` ON sends:

```text
Sxc=1
Vxc=1
Hc=40
```

The default BIO humidity is configurable with:

```json
"bioDefaultHumidity": 40
```

## BIO humidity behavior

The BIO humidity regulator displays the current and target humidity in all modes.

Writes to the target humidity are accepted only while BIO sauna mode is active when:

```json
"bioHumidityOnlyWhenBioSauna": true
```

In Finnish sauna mode or inactive mode, Apple Home changes are ignored and the previous EOS target humidity is restored in HomeKit.

## Lüftung and after-burner mode

With:

```json
"auxOnDuringAfterBurner": true,
"afterBurnerStatusField": "AHxd"
```

`Lüftung` is displayed as ON while the EOS module is in after-burner / after-run mode. During this state, turning the Lüftung switch off in Apple Home is not allowed; use `Sauna Alles Aus` to end the after-run state.

## Complete off switch

`Sauna Alles Aus` sends the complete off sequence:

- `Sxc=0`
- `Vxc=0`
- `Lxc=0`
- `Cxc=0`
- `AHxc=0`

The switch automatically returns to off in HomeKit after sending the sequence.

## Refresh behavior

Version 0.1.23 and later handle temporary HTTP 405 responses from the EOS module more gently. The plugin keeps the last known state and retries on the next poll.

Version 0.1.24 removes unsupported `ConfiguredName` writes to avoid Homebridge warnings.

## Notes

This plugin intentionally does not expose network settings, reboot, factory reset or bus configuration as HomeKit controls. These are maintenance functions and should not be triggered accidentally from Apple Home.
