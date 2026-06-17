# homebridge-eos-sbm-app

This plugin works with Homebridge and the EOS sauna control system using the SBM-App module.

Homebridge platform plugin for **EOS SBM-App / WEB@Sauna** sauna modules using the local HTTP API.

This plugin exposes an EOS sauna controller to Apple Home via Homebridge. It supports Finnish sauna mode, BIO sauna mode, light, auxiliary output / Lüftung, temperature target, humidity display and BIO humidity target control.

IMPORTANT: The host's IP address in the config.json file must match the IP address of the EOS SMB module. For illustrative purposes, 10.0.0.186 was chosen.

> Version: **0.1.19**

## Features

- Finnish sauna mode switch
- BIO sauna mode switch
- Sauna light switch or optional dimmer
- Auxiliary output as **Lüftung** switch
- After-burner / Nachlauf display logic for Lüftung
- Complete off momentary switch: **Sauna Alles Aus**
- Temperature thermostat: **Sauna Solltemperatur**
- Temperature sensor: **Sauna Temperatur**
- Humidity sensor: **Sauna Luftfeuchte**
- BIO humidity controller: **Bio Sauna Luftfeuchte**
- Default BIO humidity value, for example 40 %
- Optional separated HomeKit accessories for clearer Apple Home room tiles

## Tested / discovered EOS fields

The EOS module provides local HTTP endpoints such as:

```text
GET  /__/usr/eos/is
GET  /__/usr/eos/setdev
POST /__/usr/eos/setcld
```

Relevant fields used by the plugin:

| Field | Meaning |
|---|---|
| `S` | EOS operating state. `0` inactive, `1` Finnish, `2` BIO, `3` after burner, `4` fault |
| `T` | Current temperature |
| `H` | Current humidity |
| `Sxd` | Sauna / heater status |
| `Vxd` | Vaporizer / BIO status |
| `Lxd` | Light status |
| `Cxd` | Lüftung / auxiliary output status |
| `AHxd` | After-burner / Nachlauf status |
| `Td` | Target temperature |
| `Hd` | Target humidity |
| `Sxc` | Sauna / heater command |
| `Vxc` | Vaporizer / BIO command |
| `Lxc` | Light command |
| `Cxc` | Lüftung / auxiliary output command |
| `AHxc` | After-burner off command |
| `Tc` | Target temperature command |
| `Hc` | Target humidity command |

Commands are sent to `/__/usr/eos/setcld` as raw JSON plus CRLF, for example:

```bash
curl -X POST http://10.0.0.186/__/usr/eos/setcld --data-binary $'{"Sxc":1}\r\n'
```

## Recommended Homebridge configuration

Add this block inside the `platforms` array of your Homebridge `config.json`.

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

## Apple Home layout recommendation

For the clearest Apple Home layout, enable:

```json
"separateSwitchAccessories": true,
"separateRegulatorAccessories": true
```

Expected structure:

| Apple Home item | Type |
|---|---|
| Sauna Finnisch | Switch |
| Bio Sauna | Switch |
| Lüftung | Switch |
| Licht | Switch or Lightbulb |
| Sauna Alles Aus | Momentary switch |
| Sauna Solltemperatur | Thermostat / climate regulator |
| Bio Sauna Luftfeuchte | Humidity regulator |
| Sauna Temperatur | Temperature sensor |
| Sauna Luftfeuchte | Humidity sensor |

Apple Home still decides the exact visual grouping. The plugin can expose proper HomeKit service types, but cannot force Apple's app to use a specific tile order or layout.

After changing `separateSwitchAccessories` or `separateRegulatorAccessories`, clear the old Homebridge cached accessories for this plugin and restart Homebridge.

## Mode switch behavior

### Sauna Finnisch

ON sends:

```text
Vxc=0
Sxc=1
```

OFF sends:

```text
Vxc=0
Sxc=0
```

### Bio Sauna

ON sends:

```text
Sxc=1
Vxc=1
Hc=<bioDefaultHumidity>
```

With the recommended config this means:

```text
Hc=40
```

OFF sends:

```text
Vxc=0
Sxc=0
```

## BIO humidity control

The optional **Bio Sauna Luftfeuchte** regulator uses:

| Field | Meaning |
|---|---|
| `H` | Current humidity |
| `Hd` | Target humidity |
| `Hc` | Target humidity command |

With:

```json
"bioHumidityOnlyWhenBioSauna": true
```

humidity values are always displayed, but changing the target humidity from Apple Home is only accepted while BIO sauna mode is active. In Finnish mode or inactive mode, the value is display-only.

## Lüftung and after-burner behavior

With:

```json
"auxOnDuringAfterBurner": true,
"afterBurnerStatusField": "AHxd"
```

**Lüftung** is displayed as ON if either the actual auxiliary output is on or the EOS controller reports after-burner / Nachlauf.

During after-burner mode, the Lüftung switch is used as a state indicator. Trying to turn it off from Apple Home will immediately restore the ON state. To stop after-burner, use **Sauna Alles Aus**.

When the sauna is inactive and `Cxd=0`, the Lüftung switch returns to OFF.

## Sauna Alles Aus

The optional complete-off momentary switch sends:

```text
Sxc=0
Vxc=0
Lxc=0
Cxc=0
AHxc=0
```

The switch resets itself to OFF after use.

## Thermostat behavior

With:

```json
"thermostatModeControl": "finnish"
```

setting the thermostat to heat starts Finnish sauna mode. Setting the thermostat to off stops sauna mode.

With:

```json
"thermostatModeControl": "none"
```

the thermostat only changes target temperature and ignores heat/off commands.

## Installation from local package

Copy the package to the Homebridge host:

```bash
scp homebridge-eos-sbm-app-0.1.19.tgz pi@homebridge.local:/home/pi/
```

Install it in the Homebridge prefix and globally:

```bash
ssh pi@homebridge.local
sudo npm install --prefix /var/lib/homebridge /home/pi/homebridge-eos-sbm-app-0.1.19.tgz
sudo npm install -g --unsafe-perm /home/pi/homebridge-eos-sbm-app-0.1.19.tgz
sudo hb-service restart
```

Check installed version:

```bash
sudo npm list --prefix /var/lib/homebridge --depth=0 | grep eos
```

Expected:

```text
homebridge-eos-sbm-app@0.1.19
```

## Installation from GitHub source

```bash
git clone https://github.com/P-Black/homebridge-eos-sbm-app.git
cd homebridge-eos-sbm-app
npm install
npm pack
```

Then copy and install the generated `.tgz` file on your Homebridge host.

## Publishing to npm

Before publishing, update the GitHub placeholder URLs in `package.json`.

```bash
npm login
npm publish --access public
```

After publishing, the plugin can be installed with:

```bash
sudo npm install --prefix /var/lib/homebridge homebridge-eos-sbm-app
sudo npm install -g --unsafe-perm homebridge-eos-sbm-app
sudo hb-service restart
```

## Troubleshooting

### Apple Home still shows the old combined tile

Clear old cached accessories:

```text
Homebridge UI → Settings → Cached Accessories → remove old EOS/Sauna accessories → restart Homebridge
```

If Apple Home still keeps the old structure, it may be necessary to remove and re-add the Homebridge bridge in Apple Home.

### Live logs

```bash
sudo journalctl -u homebridge -f
```

EOS-specific logs:

```bash
sudo journalctl -u homebridge -b --no-pager | grep -i "EOS"
```

### Direct API check

```bash
curl -s http://10.0.0.186/__/usr/eos/is
curl -s http://10.0.0.186/__/usr/eos/setdev
```

## Security notes

This plugin talks to the EOS module on the local network. It does not require cloud credentials. Do not expose the EOS module directly to the internet.
