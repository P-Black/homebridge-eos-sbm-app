'use strict';

const http = require('http');
const https = require('https');
const PLUGIN_NAME = 'homebridge-eos-sbm-app';
const PLATFORM_NAME = 'EOSSBMApp';

let Service;
let Characteristic;
let UUIDGen;

module.exports = (api) => {
  Service = api.hap.Service;
  Characteristic = api.hap.Characteristic;
  UUIDGen = api.hap.uuid;
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, EOSSBMAppPlatform);
};

class EOSSBMAppPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;
    this.accessories = [];

    this.name = this.config.name || 'EOS Sauna';
    this.host = this.normalizeHost(this.config.host || '10.0.0.186');
    this.pollInterval = Math.max(Number(this.config.pollInterval || 10), 2) * 1000;
    this.enableSaunaSwitch = this.config.enableSaunaSwitch === true;
    this.enableFinnishSaunaSwitch = this.config.enableFinnishSaunaSwitch === true;
    this.enableBioSaunaSwitch = this.config.enableBioSaunaSwitch === true;
    this.saunaSwitchStatusSource = this.config.saunaSwitchStatusSource || 'auto'; // auto, setdev, status
    this.enableVaporizerSwitch = this.config.enableVaporizerSwitch === true;
    this.enableAuxSwitch = this.config.enableAuxSwitch === true;
    this.enableAllOffSwitch = this.config.enableAllOffSwitch === true;
    this.enableThermostat = this.config.enableThermostat !== false;
    this.enableLight = this.config.enableLight !== false;
    this.enableHumiditySensor = this.config.enableHumiditySensor !== false;
    this.enableBioHumidityControl = this.config.enableBioHumidityControl === true;
    this.lightAsDimmer = this.config.lightAsDimmer === true;
    this.lightName = this.config.lightName || `${this.name} Licht`;
    this.saunaSwitchName = this.config.saunaSwitchName || `${this.name} Heizung`;
    this.finnishSaunaSwitchName = this.config.finnishSaunaSwitchName || 'Sauna Finnisch';
    this.bioSaunaSwitchName = this.config.bioSaunaSwitchName || 'Bio Sauna';
    this.vaporizerSwitchName = this.config.vaporizerSwitchName || `${this.name} Verdampfer`;
    this.auxSwitchName = this.config.auxSwitchName || `${this.name} Ausgang`;
    this.auxStatusField = this.config.auxStatusField || 'Cxd';
    this.auxCommandField = this.config.auxCommandField || 'Cxc';
    // When the EOS controller is in after-burner/after-run mode, the ventilation is considered ON
    // even if the manually switchable Cxd output reports 0. In this mode the Lüftung HomeKit switch
    // is intentionally read-only for OFF attempts; only the complete off switch should end after-burner.
    this.auxOnDuringAfterBurner = this.config.auxOnDuringAfterBurner !== false;
    this.afterBurnerStatusField = this.config.afterBurnerStatusField || 'AHxd';
    this.allOffSwitchName = this.config.allOffSwitchName || `${this.name} Alles Aus`;
    this.allOffAfterBurnerCommandField = this.config.allOffAfterBurnerCommandField || 'AHxc';
    this.temperatureSensorName = this.config.temperatureSensorName || `${this.name} Temperatur`;
    this.humiditySensorName = this.config.humiditySensorName || `${this.name} Luftfeuchte`;
    this.bioHumidityControlName = this.config.bioHumidityControlName || 'Bio Sauna Luftfeuchte';
    this.bioDefaultHumidity = clamp(Number(this.config.bioDefaultHumidity ?? 40), 0, 100);
    this.bioHumidityMin = clamp(Number(this.config.bioHumidityMin ?? 0), 0, 100);
    this.bioHumidityMax = clamp(Number(this.config.bioHumidityMax ?? 100), this.bioHumidityMin, 100);
    this.bioHumidityStep = Math.max(Number(this.config.bioHumidityStep || 5), 1);
    this.bioHumidityOnlyWhenBioSauna = this.config.bioHumidityOnlyWhenBioSauna !== false;
    this.thermostatName = this.config.thermostatName || `${this.name} Solltemperatur`;
    this.requestTimeout = Math.max(Number(this.config.requestTimeout || 5), 1) * 1000;
    this.debug = this.config.debug === true;
    this.forceHomeKitUpdates = this.config.forceHomeKitUpdates !== false;
    this.separateSwitchAccessories = this.config.separateSwitchAccessories === true;
    // When switch accessories are separated, also separate interactive climate controls by default.
    // This keeps Apple Home from hiding thermostat/humidity sliders behind the grouped climate tile.
    this.separateRegulatorAccessories = this.config.separateRegulatorAccessories !== undefined
      ? this.config.separateRegulatorAccessories === true
      : this.separateSwitchAccessories;
    // Controls what the HomeKit thermostat Heat/Off action does.
    // none: temperature-only thermostat; ignore Heat/Off silently.
    // finnish: Heat starts Finnish sauna mode, Off turns sauna/vaporizer off.
    // bio: Heat starts BIO sauna mode, Off turns sauna/vaporizer off.
    // generic: Heat/Off controls Sxc only, like the older generic sauna switch.
    this.thermostatModeControl = this.config.thermostatModeControl || (this.enableFinnishSaunaSwitch ? 'finnish' : (this.enableSaunaSwitch ? 'generic' : 'none'));

    this.state = {
      is: {},
      setdev: {},
      lastUpdated: 0,
    };
    this.refreshPromise = null;
    this.writeQueue = Promise.resolve();
    this.allOffInProgress = false;
    this.lastPublished = {};
    this.lastTransientRefreshWarningAt = 0;

    this.api.on('didFinishLaunching', () => {
      this.discoverDevices();
    });
  }

  configureAccessory(accessory) {
    this.accessories.push(accessory);
  }

  discoverDevices() {
    const uuid = UUIDGen.generate(`${PLUGIN_NAME}:${this.host}:${this.name}`);
    let accessory = this.accessories.find((cached) => cached.UUID === uuid);

    if (!accessory) {
      accessory = new this.api.platformAccessory(this.name, uuid, this.api.hap.Categories.THERMOSTAT);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.log.info(`Created accessory: ${this.name}`);
    }

    this.devices = [];

    this.device = new EOSSaunaAccessory(this, accessory);
    this.device.configureServices();
    this.devices.push(this.device);

    if (this.separateSwitchAccessories) {
      this.configureSeparateControlAccessories();
    }

    if (this.separateRegulatorAccessories) {
      this.configureSeparateRegulatorAccessories();
    }

    this.startPolling();
  }


  getOrCreateAccessory(name, key, category) {
    const uuid = UUIDGen.generate(`${PLUGIN_NAME}:${this.host}:${this.name}:separate-v2:${key}`);
    let accessory = this.accessories.find((cached) => cached.UUID === uuid);

    if (!accessory) {
      accessory = new this.api.platformAccessory(name, uuid, category || this.api.hap.Categories.SWITCH);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.accessories.push(accessory);
      this.log.info(`Created accessory: ${name}`);
    }

    accessory.displayName = name;
    return accessory;
  }

  configureSeparateRegulatorAccessories() {
    const regulators = [];

    if (this.enableThermostat) {
      regulators.push({ key: 'thermostat', name: this.thermostatName, type: 'thermostat', category: this.api.hap.Categories.THERMOSTAT });
    }
    if (this.enableBioHumidityControl) {
      const humidifierCategory = this.api.hap.Categories.HUMIDIFIER || this.api.hap.Categories.OTHER;
      regulators.push({ key: 'bio-humidity', name: this.bioHumidityControlName, type: 'bioHumidity', category: humidifierCategory });
    }

    for (const regulator of regulators) {
      const accessory = this.getOrCreateAccessory(regulator.name, `regulator:${regulator.key}`, regulator.category);
      const device = new EOSRegulatorAccessory(this, accessory, regulator.type, regulator.name);
      device.configureServices();
      if (this.debug) { this.log.info(`Separate regulator accessory active: ${regulator.name}`); }
      this.devices.push(device);
    }
  }

  configureSeparateControlAccessories() {
    const controls = [];

    if (this.enableLight) {
      controls.push({ key: 'light', name: this.lightName, type: 'light', category: this.lightAsDimmer ? this.api.hap.Categories.LIGHTBULB : this.api.hap.Categories.SWITCH });
    }
    if (this.enableSaunaSwitch) {
      controls.push({ key: 'sauna-heater', name: this.saunaSwitchName, type: 'sauna', category: this.api.hap.Categories.SWITCH });
    }
    if (this.enableFinnishSaunaSwitch) {
      controls.push({ key: 'finnish-mode', name: this.finnishSaunaSwitchName, type: 'finnish', category: this.api.hap.Categories.SWITCH });
    }
    if (this.enableBioSaunaSwitch) {
      controls.push({ key: 'bio-mode', name: this.bioSaunaSwitchName, type: 'bio', category: this.api.hap.Categories.SWITCH });
    }
    if (this.enableVaporizerSwitch) {
      controls.push({ key: 'vaporizer', name: this.vaporizerSwitchName, type: 'vaporizer', category: this.api.hap.Categories.SWITCH });
    }
    if (this.enableAuxSwitch) {
      controls.push({ key: 'aux-output', name: this.auxSwitchName, type: 'aux', category: this.api.hap.Categories.SWITCH });
    }
    if (this.enableAllOffSwitch) {
      controls.push({ key: 'all-off', name: this.allOffSwitchName, type: 'allOff', category: this.api.hap.Categories.SWITCH });
    }

    for (const control of controls) {
      const accessory = this.getOrCreateAccessory(control.name, `control:${control.key}`, control.category);
      const device = new EOSControlAccessory(this, accessory, control.type, control.name);
      device.configureServices();
      if (this.debug) { this.log.info(`Separate accessory active: ${control.name}`); }
      this.devices.push(device);
    }
  }

  startPolling() {
    this.safeRefresh('Initial refresh failed');
    this.timer = setInterval(() => {
      this.safeRefresh('Refresh failed');
    }, this.pollInterval);
  }

  async safeRefresh(prefix) {
    try {
      return await this.refreshState();
    } catch (error) {
      if (this.isTransientRefreshError(error)) {
        const now = Date.now();
        // EOS modules can temporarily reject status requests, especially after commands or while the web UI is busy.
        // Keep the last valid state and retry on the next poll instead of logging a hard refresh failure every time.
        if (this.debug || now - this.lastTransientRefreshWarningAt > 5 * 60 * 1000) {
          const statusCode = error.statusCode || 405;
          this.log.info(`Refresh skipped: EOS temporarily rejected the status request with HTTP ${statusCode}; keeping last known state and retrying on next poll.`);
          this.lastTransientRefreshWarningAt = now;
        }
        return this.state;
      }
      this.log.warn(`${prefix}: ${error.message}`);
      return this.state;
    }
  }

  isTransientRefreshError(error) {
    return Boolean(error && (error.statusCode === 405 || /HTTP 405/.test(String(error.message || ''))));
  }

  normalizeHost(host) {
    if (host.startsWith('http://') || host.startsWith('https://')) {
      return host.replace(/\/$/, '');
    }
    return `http://${host.replace(/\/$/, '')}`;
  }

  async refreshState() {
    const [is, setdev] = await Promise.all([
      this.getJson('/__/usr/eos/is'),
      this.getJson('/__/usr/eos/setdev'),
    ]);

    this.state = { is, setdev, lastUpdated: Date.now() };

    if (this.debug) {
      this.log.info(`EOS status: ${JSON.stringify(this.state)}`);
      this.log.info(`EOS derived states: sauna=${this.isSaunaOnFromState(this.state)} source=${this.saunaSwitchStatusSource} Sxd=${this.state.setdev?.Sxd} S=${this.state.is?.S} aux=${this.state.setdev?.[this.auxStatusField]} afterBurner=${this.isAfterBurnerModeFromState(this.state)} AHxd=${this.state.setdev?.[this.afterBurnerStatusField]} finnish=${this.isFinnishModeFromState(this.state)} bio=${this.isBioModeFromState(this.state)} Vxd=${this.state.setdev?.Vxd}`);
    }

    for (const device of this.devices || []) {
      device.updateCharacteristics();
    }

    return this.state;
  }

  async getFreshState() {
    // HomeKit can query many characteristics at the same time.
    // Use the polling cache for reads to avoid burst fetches against the EOS module.
    if (this.state.lastUpdated) {
      return this.state;
    }

    if (!this.refreshPromise) {
      this.refreshPromise = this.refreshState()
        .catch((error) => {
          this.log.warn(`On-demand refresh failed: ${error.message}`);
          return this.state;
        })
        .finally(() => {
          this.refreshPromise = null;
        });
    }
    return this.refreshPromise;
  }

  getCachedState() {
    return this.state || { is: {}, setdev: {}, lastUpdated: 0 };
  }

  async getJson(path) {
    const text = await this.request(path, { method: 'GET' });
    return this.parseJson(text, path);
  }

  async postJson(path, payload) {
    // The WEB@Sauna page sends JSON as a raw string plus CRLF and does not set Content-Type.
    // Use Node's http module so the EOS module receives a very small, browser-like request.
    const text = await this.rawRequest(path, 'POST', JSON.stringify(payload) + '\r\n');

    if (text && text.trim().length > 0) {
      try {
        return this.parseJson(text, path);
      } catch (error) {
        if (this.debug) {
          this.log.warn(`Non-JSON POST response from ${path}: ${text}`);
        }
      }
    }
    return null;
  }

  async request(path, options) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeout);
    const url = `${this.host}${path}`;

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });

      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`${options.method || 'GET'} ${url} failed with HTTP ${response.status}: ${text}`);
        error.statusCode = response.status;
        error.responseText = text;
        throw error;
      }
      return text;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`${options.method || 'GET'} ${url} timed out after ${this.requestTimeout / 1000}s`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  rawRequest(path, method, body) {
    return new Promise((resolve, reject) => {
      const url = new URL(`${this.host}${path}`);
      const lib = url.protocol === 'https:' ? https : http;
      const bodyBuffer = body ? Buffer.from(body, 'utf8') : null;
      const options = {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        timeout: this.requestTimeout,
        headers: bodyBuffer ? {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': bodyBuffer.length,
          'Connection': 'close',
        } : {
          'Connection': 'close',
        },
      };

      const req = lib.request(options, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            const error = new Error(`${method} ${url.toString()} failed with HTTP ${res.statusCode}: ${text}`);
            error.statusCode = res.statusCode;
            error.responseText = text;
            reject(error);
            return;
          }
          resolve(text);
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error(`${method} ${url.toString()} timed out after ${this.requestTimeout / 1000}s`));
      });
      req.on('error', reject);
      if (bodyBuffer) {
        req.write(bodyBuffer);
      }
      req.end();
    });
  }


  isSaunaOnFromState(state) {
    const setdev = state?.setdev || {};
    const is = state?.is || {};
    const setdevOn = Boolean(Number(setdev.Sxd || 0));
    const status = Number(is.S || 0);
    // EOS status values from the WEB@Sauna page: 0 inactive, 1 Finnish, 2 BIO, 3 after burner, 4 fault.
    // Treat only Finnish and BIO as active heating/cabin operation. After burner is not exposed as "Sauna Heizung ON".
    const statusOn = status === 1 || status === 2;

    if (this.saunaSwitchStatusSource === 'setdev') {
      return setdevOn;
    }
    if (this.saunaSwitchStatusSource === 'status') {
      return statusOn;
    }
    return setdevOn || statusOn;
  }


  isAfterBurnerModeFromState(state) {
    const status = Number(state?.is?.S || 0);
    const afterBurnerField = Boolean(Number(state?.setdev?.[this.afterBurnerStatusField] || 0));
    // EOS status value 3 is "After burner mode" in the WEB@Sauna page.
    // AHxd was also observed to become 1 during after-run phases.
    return status === 3 || afterBurnerField;
  }

  isAuxOnFromState(state) {
    const setdev = state?.setdev || {};
    const auxOn = Boolean(Number(setdev[this.auxStatusField] || 0));
    if (this.auxOnDuringAfterBurner && this.isAfterBurnerModeFromState(state)) {
      return true;
    }
    return auxOn;
  }

  isVaporizerOnFromState(state) {
    const setdev = state?.setdev || {};
    const is = state?.is || {};
    const setdevOn = Boolean(Number(setdev.Vxd || 0));
    const status = Number(is.S || 0);
    return setdevOn || status === 2;
  }

  isFinnishModeFromState(state) {
    const saunaOn = this.isSaunaOnFromState(state);
    const vaporOn = this.isVaporizerOnFromState(state);
    const status = Number(state?.is?.S || 0);
    return saunaOn && !vaporOn && status !== 2;
  }

  isBioModeFromState(state) {
    const saunaOn = this.isSaunaOnFromState(state);
    const vaporOn = this.isVaporizerOnFromState(state);
    const status = Number(state?.is?.S || 0);
    return saunaOn && (vaporOn || status === 2);
  }

  isHeatingFromState(state) {
    const status = Number(state?.is?.S || 0);
    return status === 1 || status === 2;
  }


  parseJson(text, path) {
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error(`Invalid JSON from ${path}: ${text}`);
    }
  }

  async setEOS(payload) {
    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        if (this.debug) {
          this.log.info(`EOS write: ${JSON.stringify(payload)}`);
        }
        await this.postJson('/__/usr/eos/setcld', payload);
        await delay(900);
        await this.refreshState();
      });
    return this.writeQueue;
  }
}

class EOSSaunaAccessory {
  constructor(platform, accessory) {
    this.platform = platform;
    this.accessory = accessory;
    this.name = platform.name;
  }

  configureServices() {
    const info = this.accessory.getService(Service.AccessoryInformation)
      || this.accessory.addService(Service.AccessoryInformation);

    info.setCharacteristic(Characteristic.Manufacturer, 'EOS')
      .setCharacteristic(Characteristic.Model, 'SBM-App / WEB@Sauna')
      .setCharacteristic(Characteristic.Name, this.name)
      .setCharacteristic(Characteristic.SerialNumber, this.platform.host.replace(/^https?:\/\//, ''));

    if (this.platform.separateSwitchAccessories) {
      this.removeControlServicesFromMainAccessory();
    }
    if (this.platform.separateRegulatorAccessories) {
      this.removeRegulatorServicesFromMainAccessory();
    }

    if (!this.platform.separateSwitchAccessories) {
      if (this.platform.enableLight) {
        this.configureLightService();
      }
      if (this.platform.enableSaunaSwitch) {
        this.configureSaunaSwitch();
      }
      if (this.platform.enableFinnishSaunaSwitch) {
        this.configureFinnishSaunaSwitch();
      }
      if (this.platform.enableBioSaunaSwitch) {
        this.configureBioSaunaSwitch();
      }
      if (this.platform.enableVaporizerSwitch) {
        this.configureVaporizerSwitch();
      }
      if (this.platform.enableAuxSwitch) {
        this.configureAuxSwitch();
      }
      if (this.platform.enableAllOffSwitch) {
        this.configureAllOffSwitch();
      }
    }
    this.configureTemperatureSensor();
    if (this.platform.enableHumiditySensor) {
      this.configureHumiditySensor();
    }
    if (this.platform.enableBioHumidityControl && !this.platform.separateRegulatorAccessories) {
      this.configureBioHumidityControl();
    }
    if (this.platform.enableThermostat && !this.platform.separateRegulatorAccessories) {
      this.configureThermostat();
    }
  }



  removeRegulatorServicesFromMainAccessory() {
    const regulatorServices = [
      [Service.HumidifierDehumidifier, 'sauna-bio-humidity-control'],
      [Service.Thermostat, 'sauna-thermostat'],
    ];

    for (const [serviceType, subtype] of regulatorServices) {
      if (!serviceType) {
        continue;
      }
      const service = this.findServiceBySubtype(serviceType, subtype);
      if (service) {
        this.accessory.removeService(service);
      }
    }
  }

  removeControlServicesFromMainAccessory() {
    const controlServices = [
      [this.platform.lightAsDimmer ? Service.Lightbulb : Service.Switch, 'sauna-light'],
      [this.platform.lightAsDimmer ? Service.Switch : Service.Lightbulb, 'sauna-light'],
      [Service.Switch, 'sauna-heater'],
      [Service.Switch, 'sauna-finnish-mode'],
      [Service.Switch, 'sauna-bio-mode'],
      [Service.Switch, 'sauna-vaporizer'],
      [Service.Switch, 'sauna-aux-output'],
      [Service.Switch, 'sauna-all-off'],
    ];

    for (const [serviceType, subtype] of controlServices) {
      const service = this.findServiceBySubtype(serviceType, subtype);
      if (service) {
        this.accessory.removeService(service);
      }
    }
  }

  configureLightService() {
    const unwantedType = this.platform.lightAsDimmer ? Service.Switch : Service.Lightbulb;
    const unwanted = this.findServiceBySubtype(unwantedType, 'sauna-light');
    if (unwanted) {
      this.accessory.removeService(unwanted);
    }

    const serviceType = this.platform.lightAsDimmer ? Service.Lightbulb : Service.Switch;
    this.lightService = this.getOrAddService(serviceType, this.platform.lightName, 'sauna-light');

    this.lightService.getCharacteristic(Characteristic.On)
      .onGet(() => Boolean(this.platform.getCachedState().setdev?.Lxd))
      .onSet(async (value) => {
        await this.platform.setEOS({ Lxc: value ? 1 : 0 });
      });

    if (this.platform.lightAsDimmer) {
      this.lightService.getCharacteristic(Characteristic.Brightness)
        .setProps({ minValue: 0, maxValue: 100, minStep: 1 })
        .onGet(() => Number(this.platform.getCachedState().setdev?.Ld ?? 0))
        .onSet(async (value) => {
          const brightness = clamp(Number(value), 0, 100);
          await this.platform.setEOS({ Lc: brightness });
        });
    }
  }

  configureSaunaSwitch() {
    this.saunaSwitch = this.getOrAddService(Service.Switch, this.platform.saunaSwitchName, 'sauna-heater');

    this.saunaSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => this.platform.isSaunaOnFromState(this.platform.getCachedState()))
      .onSet(async (value) => {
        await this.platform.setEOS({ Sxc: value ? 1 : 0 });
      });
  }


  configureFinnishSaunaSwitch() {
    this.finnishSaunaSwitch = this.getOrAddService(Service.Switch, this.platform.finnishSaunaSwitchName, 'sauna-finnish-mode');

    this.finnishSaunaSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => this.platform.isFinnishModeFromState(this.platform.getCachedState()))
      .onSet(async (value) => {
        if (value) {
          await this.platform.setEOS({ Vxc: 0 });
          await this.platform.setEOS({ Sxc: 1 });
        } else {
          await this.platform.setEOS({ Vxc: 0 });
          await this.platform.setEOS({ Sxc: 0 });
        }
      });
  }

  configureBioSaunaSwitch() {
    this.bioSaunaSwitch = this.getOrAddService(Service.Switch, this.platform.bioSaunaSwitchName, 'sauna-bio-mode');

    this.bioSaunaSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => this.platform.isBioModeFromState(this.platform.getCachedState()))
      .onSet(async (value) => {
        if (value) {
          await this.platform.setEOS({ Sxc: 1 });
          await this.platform.setEOS({ Vxc: 1 });
          await this.platform.setEOS({ Hc: this.platform.bioDefaultHumidity });
        } else {
          await this.platform.setEOS({ Vxc: 0 });
          await this.platform.setEOS({ Sxc: 0 });
        }
      });
  }

  configureVaporizerSwitch() {
    this.vaporizerSwitch = this.getOrAddService(Service.Switch, this.platform.vaporizerSwitchName, 'sauna-vaporizer');

    this.vaporizerSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => Boolean(this.platform.getCachedState().setdev?.Vxd))
      .onSet(async (value) => {
        await this.platform.setEOS({ Vxc: value ? 1 : 0 });
      });
  }

  configureAuxSwitch() {
    this.auxSwitch = this.getOrAddService(Service.Switch, this.platform.auxSwitchName, 'sauna-aux-output');

    this.auxSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => this.platform.isAuxOnFromState(this.platform.getCachedState()))
      .onSet(async (value) => {
        const state = this.platform.getCachedState();
        const afterBurner = this.platform.auxOnDuringAfterBurner && this.platform.isAfterBurnerModeFromState(state);

        if (!value && afterBurner) {
          // In after-burner mode, Lüftung must be shown as ON and should not be disabled
          // through the normal ventilation switch. Use "Sauna Alles Aus" to end after-burner.
          if (this.platform.debug) {
            this.platform.log.info(`${this.platform.auxSwitchName}: OFF ignored during after-burner; keeping ventilation ON`);
          }
          await this.platform.setEOS({ [this.platform.auxCommandField]: 1 });
          this.auxSwitch.updateCharacteristic(Characteristic.On, true);
          return;
        }

        await this.platform.setEOS({ [this.platform.auxCommandField]: value ? 1 : 0 });
      });
  }


  configureAllOffSwitch() {
    this.allOffSwitch = this.getOrAddService(Service.Switch, this.platform.allOffSwitchName, 'sauna-all-off');

    this.allOffSwitch.getCharacteristic(Characteristic.On)
      .onGet(() => false)
      .onSet(async (value) => {
        if (!value) {
          return;
        }
        if (this.platform.allOffInProgress) {
          return;
        }
        this.platform.allOffInProgress = true;
        try {
          this.platform.log.info(`${this.platform.allOffSwitchName}: sending complete off sequence`);
          await this.platform.setEOS({ Sxc: 0 });
          await this.platform.setEOS({ Vxc: 0 });
          await this.platform.setEOS({ Lxc: 0 });
          await this.platform.setEOS({ [this.platform.auxCommandField]: 0 });
          // AHxd is the observed after-burner / after-run status field.
          // Sending AHxc:0 tells the EOS module to leave after-burner mode and return to inactive.
          await this.platform.setEOS({ [this.platform.allOffAfterBurnerCommandField]: 0 });
        } finally {
          this.platform.allOffInProgress = false;
          this.allOffSwitch.updateCharacteristic(Characteristic.On, false);
        }
      });
  }

  configureTemperatureSensor() {
    this.temperatureSensor = this.getOrAddService(Service.TemperatureSensor, this.platform.temperatureSensorName, 'sauna-current-temperature');

    this.temperatureSensor.getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: -40, maxValue: 125, minStep: 0.1 })
      .onGet(() => Number(this.platform.getCachedState().is?.T ?? 0));
  }

  configureHumiditySensor() {
    this.humiditySensor = this.getOrAddService(Service.HumiditySensor, this.platform.humiditySensorName, 'sauna-humidity');

    this.humiditySensor.getCharacteristic(Characteristic.CurrentRelativeHumidity)
      .setProps({ minValue: 0, maxValue: 100, minStep: 1 })
      .onGet(() => Number(this.platform.getCachedState().is?.H ?? 0));
  }

  configureBioHumidityControl() {
    if (!Service.HumidifierDehumidifier || !Characteristic.Active || !Characteristic.RelativeHumidityHumidifierThreshold) {
      this.platform.log.warn('Bio humidity control is not supported by this Homebridge/HAP version. Update Homebridge or disable enableBioHumidityControl.');
      return;
    }

    this.bioHumidityControl = this.getOrAddService(Service.HumidifierDehumidifier, this.platform.bioHumidityControlName, 'sauna-bio-humidity-control');

    this.bioHumidityControl.getCharacteristic(Characteristic.Active)
      .onGet(() => this.platform.isBioModeFromState(this.platform.getCachedState())
        ? Characteristic.Active.ACTIVE
        : Characteristic.Active.INACTIVE)
      .onSet(async (value) => {
        const active = Number(value) === Characteristic.Active.ACTIVE || value === true;
        if (active) {
          await this.platform.setEOS({ Sxc: 1 });
          await this.platform.setEOS({ Vxc: 1 });
          await this.platform.setEOS({ Hc: this.platform.bioDefaultHumidity });
        } else {
          await this.platform.setEOS({ Vxc: 0 });
        }
      });

    if (Characteristic.CurrentHumidifierDehumidifierState) {
      this.bioHumidityControl.getCharacteristic(Characteristic.CurrentHumidifierDehumidifierState)
        .onGet(() => this.platform.isBioModeFromState(this.platform.getCachedState())
          ? Characteristic.CurrentHumidifierDehumidifierState.HUMIDIFYING
          : Characteristic.CurrentHumidifierDehumidifierState.INACTIVE);
    }

    if (Characteristic.TargetHumidifierDehumidifierState) {
      this.bioHumidityControl.getCharacteristic(Characteristic.TargetHumidifierDehumidifierState)
        .setProps({ validValues: [Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER] })
        .onGet(() => Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER)
        .onSet(() => undefined);
    }

    this.bioHumidityControl.getCharacteristic(Characteristic.CurrentRelativeHumidity)
      .setProps({ minValue: 0, maxValue: 100, minStep: 1 })
      .onGet(() => Number(this.platform.getCachedState().is?.H ?? 0));

    this.bioHumidityControl.getCharacteristic(Characteristic.RelativeHumidityHumidifierThreshold)
      .setProps({
        minValue: this.platform.bioHumidityMin,
        maxValue: this.platform.bioHumidityMax,
        minStep: this.platform.bioHumidityStep,
      })
      .onGet(() => Number(this.platform.getCachedState().setdev?.Hd ?? this.platform.bioDefaultHumidity))
      .onSet(async (value) => {
        const humidity = clamp(Number(value), this.platform.bioHumidityMin, this.platform.bioHumidityMax);
        if (this.platform.bioHumidityOnlyWhenBioSauna && !this.platform.isBioModeFromState(this.platform.getCachedState())) {
          if (this.platform.debug) {
            this.platform.log.info(`Ignoring Bio humidity target ${humidity}% because Bio Sauna is not active.`);
          }
          this.bioHumidityControl.updateCharacteristic(
            Characteristic.RelativeHumidityHumidifierThreshold,
            Number(this.platform.getCachedState().setdev?.Hd ?? this.platform.bioDefaultHumidity),
          );
          return;
        }
        await this.platform.setEOS({ Hc: humidity });
      });
  }

  configureThermostat() {
    this.thermostat = this.getOrAddService(Service.Thermostat, this.platform.thermostatName, 'sauna-thermostat');

    this.thermostat.getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: -40, maxValue: 125, minStep: 0.1 })
      .onGet(() => Number(this.platform.getCachedState().is?.T ?? 0));

    this.thermostat.getCharacteristic(Characteristic.TargetTemperature)
      .setProps({ minValue: 30, maxValue: 115, minStep: 1 })
      .onGet(() => Number(this.platform.getCachedState().setdev?.Td ?? 90))
      .onSet(async (value) => {
        const temperature = clamp(Number(value), 30, 115);
        await this.platform.setEOS({ Tc: temperature });
      });

    this.thermostat.getCharacteristic(Characteristic.CurrentHeatingCoolingState)
      .onGet(async () => {
        const status = Number(this.platform.getCachedState().is?.S ?? 0);
        return status > 0 ? Characteristic.CurrentHeatingCoolingState.HEAT : Characteristic.CurrentHeatingCoolingState.OFF;
      });

    this.thermostat.getCharacteristic(Characteristic.TargetHeatingCoolingState)
      .setProps({ validValues: [Characteristic.TargetHeatingCoolingState.OFF, Characteristic.TargetHeatingCoolingState.HEAT] })
      .onGet(() => this.platform.isSaunaOnFromState(this.platform.getCachedState())
        ? Characteristic.TargetHeatingCoolingState.HEAT
        : Characteristic.TargetHeatingCoolingState.OFF)
      .onSet(async (value) => {
        const heat = value === Characteristic.TargetHeatingCoolingState.HEAT;
        const mode = this.platform.thermostatModeControl;

        if (mode === 'none') {
          // Keep the thermostat as a temperature controller only. Apple Home may still send
          // Heat/Off writes from the thermostat tile; ignore them without warning noise.
          if (this.platform.debug) {
            this.platform.log.info(`Thermostat mode command ignored because thermostatModeControl=none: ${heat ? 'HEAT' : 'OFF'}`);
          }
          return;
        }

        if (mode === 'finnish') {
          if (heat) {
            await this.platform.setEOS({ Vxc: 0 });
            await this.platform.setEOS({ Sxc: 1 });
          } else {
            await this.platform.setEOS({ Vxc: 0 });
            await this.platform.setEOS({ Sxc: 0 });
          }
          return;
        }

        if (mode === 'bio') {
          if (heat) {
            await this.platform.setEOS({ Sxc: 1 });
            await this.platform.setEOS({ Vxc: 1 });
            await this.platform.setEOS({ Hc: this.platform.bioDefaultHumidity });
          } else {
            await this.platform.setEOS({ Vxc: 0 });
            await this.platform.setEOS({ Sxc: 0 });
          }
          return;
        }

        // generic: backwards-compatible Sxc-only control
        await this.platform.setEOS({ Sxc: heat ? 1 : 0 });
      });

    this.thermostat.getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .onGet(() => Characteristic.TemperatureDisplayUnits.CELSIUS)
      .onSet(() => undefined);
  }


  findServiceBySubtype(serviceType, subtype) {
    return this.accessory.services.find((service) => service.UUID === serviceType.UUID && service.subtype === subtype);
  }

  getOrAddService(serviceType, name, subtype) {
    let service = this.accessory.getServiceById(serviceType, subtype);
    if (!service) {
      service = this.accessory.addService(serviceType, name, subtype);
    }
    service.displayName = name;
    service.setCharacteristic(Characteristic.Name, name);
    return service;
  }

  updateCharacteristics() {
    const is = this.platform.state.is || {};
    const setdev = this.platform.state.setdev || {};

    if (this.lightService) {
      this.publishCharacteristic(this.lightService, Characteristic.On, Boolean(setdev.Lxd), this.platform.lightName);
      if (this.platform.lightAsDimmer) {
        this.publishCharacteristic(this.lightService, Characteristic.Brightness, Number(setdev.Ld ?? 0), `${this.platform.lightName} Helligkeit`);
      }
    }
    if (this.saunaSwitch) {
      this.publishCharacteristic(this.saunaSwitch, Characteristic.On, this.platform.isSaunaOnFromState(this.platform.state), this.platform.saunaSwitchName);
    }
    if (this.finnishSaunaSwitch) {
      this.publishCharacteristic(this.finnishSaunaSwitch, Characteristic.On, this.platform.isFinnishModeFromState(this.platform.state), this.platform.finnishSaunaSwitchName);
    }
    if (this.bioSaunaSwitch) {
      this.publishCharacteristic(this.bioSaunaSwitch, Characteristic.On, this.platform.isBioModeFromState(this.platform.state), this.platform.bioSaunaSwitchName);
    }
    if (this.vaporizerSwitch) {
      this.publishCharacteristic(this.vaporizerSwitch, Characteristic.On, Boolean(setdev.Vxd), this.platform.vaporizerSwitchName);
    }
    if (this.auxSwitch) {
      const auxOn = this.platform.isAuxOnFromState(this.platform.state);
      this.publishCharacteristic(this.auxSwitch, Characteristic.On, auxOn, this.platform.auxSwitchName);
    }
    if (this.allOffSwitch) {
      this.publishCharacteristic(this.allOffSwitch, Characteristic.On, false, this.platform.allOffSwitchName);
    }
    if (this.temperatureSensor) {
      this.publishCharacteristic(this.temperatureSensor, Characteristic.CurrentTemperature, Number(is.T ?? 0), this.platform.temperatureSensorName);
    }
    if (this.humiditySensor) {
      this.publishCharacteristic(this.humiditySensor, Characteristic.CurrentRelativeHumidity, Number(is.H ?? 0), this.platform.humiditySensorName);
    }
    if (this.bioHumidityControl) {
      this.publishCharacteristic(
        this.bioHumidityControl,
        Characteristic.Active,
        this.platform.isBioModeFromState(this.platform.state) ? Characteristic.Active.ACTIVE : Characteristic.Active.INACTIVE,
        `${this.platform.bioHumidityControlName} Aktiv`,
      );
      if (Characteristic.CurrentHumidifierDehumidifierState) {
        this.publishCharacteristic(
          this.bioHumidityControl,
          Characteristic.CurrentHumidifierDehumidifierState,
          this.platform.isBioModeFromState(this.platform.state)
            ? Characteristic.CurrentHumidifierDehumidifierState.HUMIDIFYING
            : Characteristic.CurrentHumidifierDehumidifierState.INACTIVE,
          `${this.platform.bioHumidityControlName} Status`,
        );
      }
      this.publishCharacteristic(this.bioHumidityControl, Characteristic.CurrentRelativeHumidity, Number(is.H ?? 0), `${this.platform.bioHumidityControlName} Istfeuchte`);
      this.publishCharacteristic(this.bioHumidityControl, Characteristic.RelativeHumidityHumidifierThreshold, Number(setdev.Hd ?? this.platform.bioDefaultHumidity), `${this.platform.bioHumidityControlName} Sollfeuchte`);
    }
    if (this.thermostat) {
      const heating = this.platform.isHeatingFromState(this.platform.state);
      const targetHeating = this.platform.isSaunaOnFromState(this.platform.state);
      this.publishCharacteristic(this.thermostat, Characteristic.CurrentTemperature, Number(is.T ?? 0), `${this.platform.thermostatName} Isttemperatur`);
      this.publishCharacteristic(this.thermostat, Characteristic.TargetTemperature, Number(setdev.Td ?? 90), `${this.platform.thermostatName} Solltemperatur`);
      this.publishCharacteristic(
        this.thermostat,
        Characteristic.CurrentHeatingCoolingState,
        heating ? Characteristic.CurrentHeatingCoolingState.HEAT : Characteristic.CurrentHeatingCoolingState.OFF,
        `${this.platform.thermostatName} Heizstatus`,
      );
      this.publishCharacteristic(
        this.thermostat,
        Characteristic.TargetHeatingCoolingState,
        targetHeating ? Characteristic.TargetHeatingCoolingState.HEAT : Characteristic.TargetHeatingCoolingState.OFF,
        `${this.platform.thermostatName} Zielmodus`,
      );
    }
  }

  publishCharacteristic(service, characteristic, value, label) {
    const key = `${service.subtype || service.displayName}:${characteristic.UUID}`;
    const oldValue = this.platform.lastPublished[key];
    if (oldValue !== value) {
      service.updateCharacteristic(characteristic, value);
      this.platform.lastPublished[key] = value;
      if (this.platform.debug) {
        this.platform.log.info(`HomeKit update: ${label} => ${value}`);
      }
      return;
    }
    if (this.platform.forceHomeKitUpdates) {
      service.updateCharacteristic(characteristic, value);
      if (this.platform.debug) {
        this.platform.log.info(`HomeKit forced update: ${label} => ${value}`);
      }
    }
  }
}



class EOSRegulatorAccessory extends EOSSaunaAccessory {
  constructor(platform, accessory, regulatorType, name) {
    super(platform, accessory);
    this.regulatorType = regulatorType;
    this.name = name;
  }

  configureServices() {
    const info = this.accessory.getService(Service.AccessoryInformation)
      || this.accessory.addService(Service.AccessoryInformation);

    info.setCharacteristic(Characteristic.Manufacturer, 'EOS')
      .setCharacteristic(Characteristic.Model, 'SBM-App / WEB@Sauna')
      .setCharacteristic(Characteristic.Name, this.name)
      .setCharacteristic(Characteristic.SerialNumber, `${this.platform.host.replace(/^https?:\/\//, '')}-${this.regulatorType}`);

    this.removeNonMatchingRegulatorServices();

    switch (this.regulatorType) {
      case 'thermostat':
        this.configureThermostat();
        break;
      case 'bioHumidity':
        this.configureBioHumidityControl();
        break;
    }
  }

  removeNonMatchingRegulatorServices() {
    const keepSubtypeByType = {
      thermostat: 'sauna-thermostat',
      bioHumidity: 'sauna-bio-humidity-control',
    };
    const keepSubtype = keepSubtypeByType[this.regulatorType];
    const removableSubtypes = new Set([
      'sauna-light',
      'sauna-heater',
      'sauna-finnish-mode',
      'sauna-bio-mode',
      'sauna-vaporizer',
      'sauna-aux-output',
      'sauna-all-off',
      'sauna-current-temperature',
      'sauna-humidity',
      'sauna-bio-humidity-control',
      'sauna-thermostat',
    ]);

    for (const service of [...this.accessory.services]) {
      if (service.UUID === Service.AccessoryInformation.UUID) {
        continue;
      }
      if (removableSubtypes.has(service.subtype) && service.subtype !== keepSubtype) {
        this.accessory.removeService(service);
      }
    }
  }
}

class EOSControlAccessory extends EOSSaunaAccessory {
  constructor(platform, accessory, controlType, name) {
    super(platform, accessory);
    this.controlType = controlType;
    this.name = name;
  }

  configureServices() {
    const info = this.accessory.getService(Service.AccessoryInformation)
      || this.accessory.addService(Service.AccessoryInformation);

    info.setCharacteristic(Characteristic.Manufacturer, 'EOS')
      .setCharacteristic(Characteristic.Model, 'SBM-App / WEB@Sauna')
      .setCharacteristic(Characteristic.Name, this.name)
      .setCharacteristic(Characteristic.SerialNumber, `${this.platform.host.replace(/^https?:\/\//, '')}-${this.controlType}`);

    this.removeNonMatchingControlServices();

    switch (this.controlType) {
      case 'light':
        this.configureLightService();
        break;
      case 'sauna':
        this.configureSaunaSwitch();
        break;
      case 'finnish':
        this.configureFinnishSaunaSwitch();
        break;
      case 'bio':
        this.configureBioSaunaSwitch();
        break;
      case 'vaporizer':
        this.configureVaporizerSwitch();
        break;
      case 'aux':
        this.configureAuxSwitch();
        break;
      case 'allOff':
        this.configureAllOffSwitch();
        break;
    }
  }

  removeNonMatchingControlServices() {
    const keepSubtypeByType = {
      light: 'sauna-light',
      sauna: 'sauna-heater',
      finnish: 'sauna-finnish-mode',
      bio: 'sauna-bio-mode',
      vaporizer: 'sauna-vaporizer',
      aux: 'sauna-aux-output',
      allOff: 'sauna-all-off',
    };
    const keepSubtype = keepSubtypeByType[this.controlType];
    const removableSubtypes = new Set([
      'sauna-light',
      'sauna-heater',
      'sauna-finnish-mode',
      'sauna-bio-mode',
      'sauna-vaporizer',
      'sauna-aux-output',
      'sauna-all-off',
      'sauna-current-temperature',
      'sauna-humidity',
      'sauna-bio-humidity-control',
      'sauna-thermostat',
    ]);

    for (const service of [...this.accessory.services]) {
      if (service.UUID === Service.AccessoryInformation.UUID) {
        continue;
      }
      if (removableSubtypes.has(service.subtype) && service.subtype !== keepSubtype) {
        this.accessory.removeService(service);
      }
    }
  }
}

function clamp(value, min, max) {
  if (Number.isNaN(value)) {
    return min;
  }
  return Math.min(Math.max(value, min), max);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
