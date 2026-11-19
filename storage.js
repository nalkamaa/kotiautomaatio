const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_ALERT_SETTINGS = {
  minTemp: 18.0,
  maxTemp: 25.5,
  minHumidity: 25.0,
  maxHumidity: 65.0,
  minBattery: 20
};

const DEFAULT_AQARA_CONFIG = {
  region: 'eu',
  appId: '',
  keyId: '',
  appKey: '',
  account: '',
  accessToken: '',
  refreshToken: '',
  openId: '',
  pollIntervalSec: 60
};

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

class DashboardStorage {
  constructor(dbPath = path.join(__dirname, 'dashboard.db')) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
    this.seedDefaults();
  }

  close() {
    this.db.close();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        room TEXT NOT NULL,
        category TEXT NOT NULL,
        model TEXT NOT NULL,
        online INTEGER NOT NULL DEFAULT 1,
        is_outdoor INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sensor_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        temperature REAL,
        humidity REAL,
        pressure REAL,
        power_w REAL
      );

      CREATE INDEX IF NOT EXISTS idx_history_device_time
        ON sensor_history (device_id, timestamp);
    `);
  }

  getSetting(key, fallback) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value);
    } catch {
      return fallback;
    }
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(key, JSON.stringify(value));
  }

  seedDefaults() {
    if (!this.getSetting('mode', null)) {
      this.setSetting('mode', 'demo');
    }
    if (!this.getSetting('alertSettings', null)) {
      this.setSetting('alertSettings', DEFAULT_ALERT_SETTINGS);
    }
    if (!this.getSetting('aqaraConfig', null)) {
      this.setSetting('aqaraConfig', DEFAULT_AQARA_CONFIG);
    }

    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM devices').get();
    if (countRow.cnt === 0) {
      this.seedDemoDevicesAndHistory();
    } else if (!this.getSetting('demo_varasto_seeded', false)) {
      this.ensureDemoDeadBatterySensor();
    }
  }

  ensureDemoDeadBatterySensor() {
    const existing = this.db.prepare('SELECT id FROM devices WHERE id = ?').get('sensor.varasto');
    if (!existing) {
      const now = Date.now();
      const data = {
        temperature: 14.8,
        humidity: 58.0,
        pressure: 1014.0,
        battery: 0,
        batteryDead: true,
        tempAmp: 0.6,
        humAmp: 2.0
      };
      this.db
        .prepare(
          'INSERT INTO devices (id, name, room, category, model, online, is_outdoor, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          'sensor.varasto',
          'Varaston anturi',
          'Varasto',
          'sensor',
          'Aqara WSDCGQ11LM',
          0,
          0,
          JSON.stringify(data),
          now - 4 * 60 * 60 * 1000
        );
      this.seedInitialHistoryForSensor('sensor.varasto', data.temperature, data.humidity, data.pressure, 4);
    }
    this.setSetting('demo_varasto_seeded', true);
  }

  seedInitialHistoryForSensor(deviceId, baseTemp, baseHum, basePressure, hoursAgoEnd = 0) {
    const now = Date.now() - hoursAgoEnd * 60 * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;
    const hourMs = 60 * 60 * 1000;
    const quarterMs = 15 * 60 * 1000;
    const insertHistory = this.db.prepare(`
      INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const start7d = now - 7 * dayMs;
    const start24h = now - dayMs;
    this.db.exec('BEGIN;');
    try {
      for (let ts = start7d; ts < start24h; ts += hourMs) {
        const wave = Math.sin(((ts / hourMs) * 2 * Math.PI) / 24);
        insertHistory.run(
          deviceId,
          ts,
          round1(baseTemp + wave * 0.6),
          round1(clamp(baseHum - wave * 2.0, 15, 95)),
          round1(basePressure + wave * 0.5),
          null
        );
      }
      for (let ts = start24h; ts <= now; ts += quarterMs) {
        const wave = Math.sin(((ts / hourMs) * 2 * Math.PI) / 24);
        insertHistory.run(
          deviceId,
          ts,
          ts + quarterMs > now ? baseTemp : round1(baseTemp + wave * 0.5),
          ts + quarterMs > now ? baseHum : round1(clamp(baseHum - wave * 1.8, 15, 95)),
          ts + quarterMs > now ? basePressure : round1(basePressure + wave * 0.4),
          null
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  seedDemoDevicesAndHistory() {
    const now = Date.now();
    const hub = {
      id: 'lumi1.54ef442fedef',
      name: 'Aqara Hub M1S',
      room: 'Eteinen',
      category: 'hub',
      model: 'HM1S-G01 (lumi.gateway.aeu01)',
      online: 1,
      is_outdoor: 0,
      data: {
        zigbeeChannel: 20,
        connectedDevices: 7,
        firmware: '4.5.20',
        ip: '192.168.1.19',
        hostname: 'Aqara-Hub-M1S-EDEF',
        signalStrength: 'Lähiverkossa (192.168.1.19)'
      }
    };

    const sensors = [
      {
        id: 'sensor.olohuone',
        name: 'Olohuoneen anturi',
        room: 'Olohuone',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 1,
        is_outdoor: 0,
        data: {
          temperature: 21.6,
          humidity: 44.2,
          pressure: 1014.2,
          battery: 94,
          tempAmp: 0.9,
          humAmp: 2.5
        }
      },
      {
        id: 'sensor.makuuhuone',
        name: 'Makuuhuoneen anturi',
        room: 'Makuuhuone',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 1,
        is_outdoor: 0,
        data: {
          temperature: 19.7,
          humidity: 46.8,
          pressure: 1014.0,
          battery: 89,
          tempAmp: 0.7,
          humAmp: 3.1
        }
      },
      {
        id: 'sensor.tyohuone',
        name: 'Työhuoneen anturi',
        room: 'Työhuone',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 1,
        is_outdoor: 0,
        data: {
          temperature: 22.5,
          humidity: 41.0,
          pressure: 1014.1,
          battery: 78,
          tempAmp: 1.2,
          humAmp: 2.2
        }
      },
      {
        id: 'sensor.keittio',
        name: 'Keittiön anturi',
        room: 'Keittiö',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 1,
        is_outdoor: 0,
        data: {
          temperature: 23.1,
          humidity: 49.5,
          pressure: 1013.9,
          battery: 65,
          tempAmp: 1.4,
          humAmp: 5.5
        }
      },
      {
        id: 'sensor.parveke',
        name: 'Lasitettu parveke (Ulko)',
        room: 'Parveke',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 1,
        is_outdoor: 1,
        data: {
          temperature: 5.4,
          humidity: 74.0,
          pressure: 1015.1,
          battery: 16,
          tempAmp: 3.2,
          humAmp: 8.5
        }
      },
      {
        id: 'sensor.varasto',
        name: 'Varaston anturi',
        room: 'Varasto',
        category: 'sensor',
        model: 'Aqara WSDCGQ11LM',
        online: 0,
        is_outdoor: 0,
        data: {
          temperature: 14.8,
          humidity: 58.0,
          pressure: 1014.0,
          battery: 0,
          batteryDead: true,
          tempAmp: 0.6,
          humAmp: 2.0
        }
      }
    ];

    const plugs = [
      {
        id: 'plug.olohuone',
        name: 'Etäohjattava pistorasia (Olohuone)',
        room: 'Olohuone',
        category: 'plug',
        model: 'Aqara Smart Plug EU (SP-EUC01)',
        online: 1,
        is_outdoor: 0,
        data: {
          isOn: true,
          powerW: 48.5,
          energyKwh: 1.64,
          voltageV: 231.2,
          defaultLoadW: 48.5
        }
      },
      {
        id: 'plug.tyopiste',
        name: 'Etäohjattava pistorasia (Työpiste / Lämmitys)',
        room: 'Työhuone',
        category: 'plug',
        model: 'Aqara Smart Plug EU (SP-EUC01)',
        online: 1,
        is_outdoor: 0,
        data: {
          isOn: false,
          powerW: 0.0,
          energyKwh: 2.38,
          voltageV: 230.9,
          defaultLoadW: 125.0
        }
      }
    ];

    const insertDevice = this.db.prepare(`
      INSERT INTO devices (id, name, room, category, model, online, is_outdoor, data_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertHistory = this.db.prepare(`
      INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN;');
    try {
      for (const dev of [hub, ...sensors, ...plugs]) {
        insertDevice.run(
          dev.id,
          dev.name,
          dev.room,
          dev.category,
          dev.model,
          dev.online,
          dev.is_outdoor,
          JSON.stringify(dev.data),
          now
        );
      }

      const dayMs = 24 * 60 * 60 * 1000;
      const hourMs = 60 * 60 * 1000;
      const quarterMs = 15 * 60 * 1000;

      sensors.forEach((sensor, idx) => {
        const baseTemp = sensor.data.temperature;
        const baseHum = sensor.data.humidity;
        const basePressure = sensor.data.pressure;
        const tempAmp = sensor.data.tempAmp;
        const humAmp = sensor.data.humAmp;
        const phase = idx * 0.9;

        // 7d..1d ago: hourly samples
        const start7d = now - 7 * dayMs;
        const start24h = now - dayMs;

        for (let ts = start7d; ts < start24h; ts += hourMs) {
          const hourWave = Math.sin(((ts / hourMs + phase) * 2 * Math.PI) / 24);
          const multiDayWave = Math.cos(((ts / dayMs + idx * 0.4) * 2 * Math.PI) / 3.5);
          const t = round1(baseTemp + hourWave * tempAmp + multiDayWave * (tempAmp * 0.4));
          const h = round1(clamp(baseHum - hourWave * humAmp + multiDayWave * 1.5, 15, 95));
          const p = round1(basePressure + multiDayWave * 4.2 + hourWave * 0.6);
          insertHistory.run(sensor.id, ts, t, h, p, null);
        }

        // Last 24h: 15-minute samples ending right at current reading
        for (let ts = start24h; ts <= now; ts += quarterMs) {
          const progress = (now - ts) / dayMs;
          const hourWave = Math.sin(((ts / hourMs + phase) * 2 * Math.PI) / 24);
          const t =
            ts + quarterMs > now
              ? baseTemp
              : round1(baseTemp + hourWave * tempAmp * 0.85 * progress);
          const h =
            ts + quarterMs > now
              ? baseHum
              : round1(clamp(baseHum - hourWave * humAmp * 0.85 * progress, 15, 95));
          const p =
            ts + quarterMs > now ? basePressure : round1(basePressure + hourWave * 0.8);
          insertHistory.run(sensor.id, ts, t, h, p, null);
        }
      });

      this.db.exec('COMMIT;');
      this.setSetting('demo_varasto_seeded', true);
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  getMode() {
    return this.getSetting('mode', 'demo');
  }

  setMode(mode) {
    const normalized = mode === 'live' ? 'live' : 'demo';
    this.setSetting('mode', normalized);
    return normalized;
  }

  getAlertSettings() {
    return {
      ...DEFAULT_ALERT_SETTINGS,
      ...this.getSetting('alertSettings', DEFAULT_ALERT_SETTINGS)
    };
  }

  updateAlertSettings(partial) {
    const current = this.getAlertSettings();
    const next = {
      minTemp: partial.minTemp !== undefined ? Number(partial.minTemp) : current.minTemp,
      maxTemp: partial.maxTemp !== undefined ? Number(partial.maxTemp) : current.maxTemp,
      minHumidity:
        partial.minHumidity !== undefined ? Number(partial.minHumidity) : current.minHumidity,
      maxHumidity:
        partial.maxHumidity !== undefined ? Number(partial.maxHumidity) : current.maxHumidity,
      minBattery:
        partial.minBattery !== undefined ? Number(partial.minBattery) : current.minBattery
    };
    this.setSetting('alertSettings', next);
    return next;
  }

  getAqaraConfig(masked = false) {
    const cfg = {
      ...DEFAULT_AQARA_CONFIG,
      ...this.getSetting('aqaraConfig', DEFAULT_AQARA_CONFIG)
    };
    if (!masked) return cfg;
    return {
      ...cfg,
      appKeyMasked: cfg.appKey ? `${cfg.appKey.slice(0, 4)}••••${cfg.appKey.slice(-2)}` : '',
      hasAppKey: Boolean(cfg.appKey),
      hasAccessToken: Boolean(cfg.accessToken),
      hasRefreshToken: Boolean(cfg.refreshToken),
      appKey: undefined,
      accessToken: undefined,
      refreshToken: undefined
    };
  }

  saveAqaraConfig(partial) {
    const current = this.getAqaraConfig(false);
    const next = { ...current };
    for (const key of [
      'region',
      'appId',
      'keyId',
      'appKey',
      'account',
      'accessToken',
      'refreshToken',
      'openId',
      'pollIntervalSec'
    ]) {
      if (partial[key] !== undefined && partial[key] !== null) {
        if ((key === 'appKey' || key === 'accessToken' || key === 'refreshToken') && partial[key] === '') {
          // Allow keeping existing secret if empty string wasn't explicit clear
          continue;
        }
        next[key] = key === 'pollIntervalSec' ? Number(partial[key]) : String(partial[key]).trim();
      }
    }
    this.setSetting('aqaraConfig', next);
    return next;
  }

  computeSensorAlerts(sensor, alertSettings) {
    const alerts = [];
    const isDeadOrOffline = !sensor.online || sensor.battery === 0 || Boolean(sensor.batteryDead);

    if (isDeadOrOffline) {
      alerts.push({
        id: `${sensor.id}:dead_battery`,
        deviceId: sensor.id,
        room: sensor.room,
        deviceName: sensor.name,
        severity: 'danger',
        type: 'dead_battery',
        message: `${sensor.room} (${sensor.name}): Paristo loppu / Ei yhteyttä (0 %)`
      });
      return alerts;
    }

    if (sensor.battery !== null && sensor.battery !== undefined && sensor.battery < alertSettings.minBattery) {
      alerts.push({
        id: `${sensor.id}:battery`,
        deviceId: sensor.id,
        room: sensor.room,
        deviceName: sensor.name,
        severity: 'warning',
        type: 'battery',
        message: `${sensor.room}: Heikko paristo (${sensor.battery} % < ${alertSettings.minBattery} %)`
      });
    }

    // Apply indoor temperature & humidity thresholds only to indoor sensors
    if (!sensor.isOutdoor) {
      if (sensor.temperature !== null && sensor.temperature < alertSettings.minTemp) {
        alerts.push({
          id: `${sensor.id}:temp_low`,
          deviceId: sensor.id,
          room: sensor.room,
          deviceName: sensor.name,
          severity: 'info',
          type: 'temp_low',
          message: `${sensor.room}: Lämpötila alle alarajan (${sensor.temperature.toFixed(1)} °C < ${alertSettings.minTemp.toFixed(1)} °C)`
        });
      }
      if (sensor.temperature !== null && sensor.temperature > alertSettings.maxTemp) {
        alerts.push({
          id: `${sensor.id}:temp_high`,
          deviceId: sensor.id,
          room: sensor.room,
          deviceName: sensor.name,
          severity: 'danger',
          type: 'temp_high',
          message: `${sensor.room}: Lämpötila yli ylärajan (${sensor.temperature.toFixed(1)} °C > ${alertSettings.maxTemp.toFixed(1)} °C)`
        });
      }
      if (sensor.humidity !== null && sensor.humidity < alertSettings.minHumidity) {
        alerts.push({
          id: `${sensor.id}:hum_low`,
          deviceId: sensor.id,
          room: sensor.room,
          deviceName: sensor.name,
          severity: 'info',
          type: 'hum_low',
          message: `${sensor.room}: Kuiva huoneilma (${sensor.humidity.toFixed(1)} % < ${alertSettings.minHumidity.toFixed(0)} %)`
        });
      }
      if (sensor.humidity !== null && sensor.humidity > alertSettings.maxHumidity) {
        alerts.push({
          id: `${sensor.id}:hum_high`,
          deviceId: sensor.id,
          room: sensor.room,
          deviceName: sensor.name,
          severity: 'warning',
          type: 'hum_high',
          message: `${sensor.room}: Korkea ilmankosteus (${sensor.humidity.toFixed(1)} % > ${alertSettings.maxHumidity.toFixed(0)} %)`
        });
      }
    }

    return alerts;
  }

  get24hBoundsMap() {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const rows = this.db
      .prepare(
        `
        SELECT device_id,
               MIN(temperature) AS min_temp,
               MAX(temperature) AS max_temp
        FROM sensor_history
        WHERE timestamp >= ?
        GROUP BY device_id
      `
      )
      .all(cutoff);
    const map = new Map();
    for (const r of rows) {
      map.set(r.device_id, {
        minTemp24h: r.min_temp !== null ? round1(r.min_temp) : null,
        maxTemp24h: r.max_temp !== null ? round1(r.max_temp) : null
      });
    }
    return map;
  }

  getState() {
    const mode = this.getMode();
    const alertSettings = this.getAlertSettings();
    const aqaraConfig = this.getAqaraConfig(true);
    const rows = this.db.prepare('SELECT * FROM devices ORDER BY category, room, name').all();
    const bounds24h = this.get24hBoundsMap();

    let hub = null;
    const sensors = [];
    const plugs = [];
    const alerts = [];
    let latestUpdatedAt = 0;

    for (const row of rows) {
      const data = JSON.parse(row.data_json);
      if (row.updated_at > latestUpdatedAt) {
        latestUpdatedAt = row.updated_at;
      }

      if (row.category === 'hub') {
        hub = {
          id: row.id,
          name: row.name,
          room: row.room,
          model: row.model,
          online: Boolean(row.online),
          updatedAt: row.updated_at,
          ...data
        };
      } else if (row.category === 'sensor') {
        const b = bounds24h.get(row.id) || {};
        const online = Boolean(row.online);
        const battery = data.battery ?? null;
        const batteryDead = Boolean(data.batteryDead) || !online || battery === 0;
        const sensor = {
          id: row.id,
          name: row.name,
          room: row.room,
          model: row.model,
          online,
          batteryDead,
          isOutdoor: Boolean(row.is_outdoor),
          temperature: data.temperature ?? null,
          humidity: data.humidity ?? null,
          pressure: data.pressure ?? null,
          battery: batteryDead && battery === null ? 0 : battery,
          minTemp24h: b.minTemp24h ?? data.temperature ?? null,
          maxTemp24h: b.maxTemp24h ?? data.temperature ?? null,
          updatedAt: row.updated_at
        };
        const sensorAlerts = this.computeSensorAlerts(sensor, alertSettings);
        sensor.alerts = sensorAlerts;
        sensor.status = sensorAlerts.length > 0 ? sensorAlerts[0].severity : 'ok';
        alerts.push(...sensorAlerts);
        sensors.push(sensor);
      } else if (row.category === 'plug') {
        plugs.push({
          id: row.id,
          name: row.name,
          room: row.room,
          model: row.model,
          online: Boolean(row.online),
          isOn: Boolean(data.isOn),
          powerW: data.isOn ? Number(data.powerW || 0) : 0,
          energyKwh: Number(data.energyKwh || 0),
          voltageV: Number(data.voltageV || 230.0),
          defaultLoadW: Number(data.defaultLoadW || 45.0),
          updatedAt: row.updated_at
        });
      }
    }

    const indoorSensors = sensors.filter((s) => !s.isOutdoor && s.online && s.temperature !== null);
    const avgIndoorTemp =
      indoorSensors.length > 0
        ? round1(indoorSensors.reduce((acc, s) => acc + s.temperature, 0) / indoorSensors.length)
        : null;
    const avgIndoorHumidity =
      indoorSensors.length > 0
        ? round1(indoorSensors.reduce((acc, s) => acc + (s.humidity || 0), 0) / indoorSensors.length)
        : null;

    const totalPowerW = round1(plugs.reduce((acc, p) => acc + (p.isOn ? p.powerW : 0), 0));
    const totalEnergyKwh = round2(plugs.reduce((acc, p) => acc + p.energyKwh, 0));
    const activePlugsCount = plugs.filter((p) => p.isOn).length;

    return {
      mode,
      lastUpdatedAt: latestUpdatedAt || Date.now(),
      lastSyncError: this.getSetting('lastSyncError', null),
      hub,
      sensors,
      plugs,
      alerts,
      alertSettings,
      aqaraConfig,
      summary: {
        avgIndoorTemp,
        avgIndoorHumidity,
        totalPowerW,
        totalEnergyKwh,
        activePlugsCount,
        totalPlugsCount: plugs.length,
        onlineSensorsCount: sensors.filter((s) => s.online).length,
        totalSensorsCount: sensors.length,
        alertsCount: alerts.length
      }
    };
  }

  getHistory(deviceId, range = '24h') {
    const now = Date.now();
    const is7d = range === '7d';
    const windowMs = (is7d ? 7 : 1) * 24 * 60 * 60 * 1000;
    const cutoff = now - windowMs;

    const rows = this.db
      .prepare(
        `
        SELECT timestamp, temperature, humidity, pressure, power_w
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ?
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, cutoff);

    // For 7d view, downsample to roughly ~168 points max so chart remains crisp
    let points = rows.map((r) => ({
      timestamp: r.timestamp,
      temperature: r.temperature,
      humidity: r.humidity,
      pressure: r.pressure,
      powerW: r.power_w
    }));

    if (is7d && points.length > 200) {
      const step = Math.ceil(points.length / 180);
      points = points.filter((_, i) => i % step === 0 || i === points.length - 1);
    }

    const temps = points.map((p) => p.temperature).filter((v) => v !== null);
    const hums = points.map((p) => p.humidity).filter((v) => v !== null);

    return {
      deviceId,
      range: is7d ? '7d' : '24h',
      stats: {
        minTemp: temps.length ? round1(Math.min(...temps)) : null,
        maxTemp: temps.length ? round1(Math.max(...temps)) : null,
        avgTemp: temps.length ? round1(temps.reduce((a, b) => a + b, 0) / temps.length) : null,
        minHumidity: hums.length ? round1(Math.min(...hums)) : null,
        maxHumidity: hums.length ? round1(Math.max(...hums)) : null,
        avgHumidity: hums.length ? round1(hums.reduce((a, b) => a + b, 0) / hums.length) : null
      },
      points
    };
  }

  togglePlug(deviceId, targetState) {
    const row = this.db.prepare("SELECT * FROM devices WHERE id = ? AND category = 'plug'").get(deviceId);
    if (!row) {
      throw new Error(`Pistorasiaa '${deviceId}' ei löytynyt.`);
    }
    const data = JSON.parse(row.data_json);
    const nextIsOn = typeof targetState === 'boolean' ? targetState : !Boolean(data.isOn);
    const defaultLoad = Number(data.defaultLoadW || 45.0);
    const jitter = round1((Math.random() - 0.5) * 3.0);
    data.isOn = nextIsOn;
    data.powerW = nextIsOn ? Math.max(2.0, round1(defaultLoad + jitter)) : 0.0;

    const now = Date.now();
    this.db
      .prepare('UPDATE devices SET data_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(data), now, deviceId);

    return {
      id: row.id,
      name: row.name,
      room: row.room,
      isOn: data.isOn,
      powerW: data.powerW,
      energyKwh: data.energyKwh,
      updatedAt: now
    };
  }

  saveDevice(payload) {
    const now = Date.now();
    const category = payload.category === 'plug' ? 'plug' : 'sensor';
    const rawId = payload.id ? String(payload.id).trim() : '';
    const existing = rawId
      ? this.db.prepare('SELECT * FROM devices WHERE id = ?').get(rawId)
      : null;

    const id = existing
      ? existing.id
      : rawId || `${category}.custom_${now}_${Math.random().toString(36).slice(2, 6)}`;

    const prevData = existing ? JSON.parse(existing.data_json) : {};
    const name = String(payload.name || existing?.name || (category === 'plug' ? 'Uusi pistorasia' : 'Uusi anturi')).trim();
    const room = String(payload.room || existing?.room || 'Koti').trim();
    const model = String(
      payload.model ||
        existing?.model ||
        (category === 'plug' ? 'Aqara Smart Plug EU (SP-EUC01)' : 'Aqara WSDCGQ11LM')
    ).trim();
    const isOutdoor =
      payload.isOutdoor !== undefined
        ? (payload.isOutdoor ? 1 : 0)
        : (existing ? existing.is_outdoor : 0);

    if (category === 'plug') {
      const online = payload.online !== undefined ? (payload.online ? 1 : 0) : (existing ? existing.online : 1);
      const isOn = payload.isOn !== undefined ? Boolean(payload.isOn) : Boolean(prevData.isOn ?? false);
      const defaultLoadW =
        payload.powerW !== undefined && payload.powerW !== '' && Number(payload.powerW) > 0
          ? Number(payload.powerW)
          : Number(prevData.defaultLoadW || 45.0);
      const data = {
        ...prevData,
        isOn,
        powerW: isOn ? (payload.powerW !== undefined && payload.powerW !== '' ? Number(payload.powerW) : (prevData.powerW || defaultLoadW)) : 0.0,
        energyKwh: Number(prevData.energyKwh ?? 0),
        voltageV: Number(prevData.voltageV ?? 230.0),
        defaultLoadW
      };

      this.db
        .prepare(`
          INSERT INTO devices (id, name, room, category, model, online, is_outdoor, data_json, updated_at)
          VALUES (?, ?, ?, 'plug', ?, ?, 0, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            room = excluded.room,
            model = excluded.model,
            online = excluded.online,
            data_json = excluded.data_json,
            updated_at = excluded.updated_at
        `)
        .run(id, name, room, model, online, JSON.stringify(data), now);

      return { id, name, room, category: 'plug', model, online: Boolean(online), ...data };
    }

    // Sensor
    const batteryDead = Boolean(payload.batteryDead);
    let battery =
      payload.battery !== undefined && payload.battery !== ''
        ? clamp(Math.round(Number(payload.battery)), 0, 100)
        : (prevData.battery ?? 100);
    let online = payload.online !== undefined ? (payload.online ? 1 : 0) : (existing ? existing.online : 1);

    if (batteryDead) {
      online = 0;
      battery = 0;
    } else if (payload.batteryDead === false) {
      online = 1;
      if (battery === 0) battery = 100;
    }

    const parsedTemp =
      payload.temperature !== undefined && payload.temperature !== '' && payload.temperature !== null
        ? round1(Number(payload.temperature))
        : (prevData.temperature ?? 21.0);
    const parsedHum =
      payload.humidity !== undefined && payload.humidity !== '' && payload.humidity !== null
        ? round1(Number(payload.humidity))
        : (prevData.humidity ?? 45.0);
    const parsedPressure =
      payload.pressure !== undefined && payload.pressure !== '' && payload.pressure !== null
        ? round1(Number(payload.pressure))
        : (prevData.pressure ?? 1013.2);

    const data = {
      ...prevData,
      temperature: Number.isFinite(parsedTemp) ? parsedTemp : prevData.temperature ?? null,
      humidity: Number.isFinite(parsedHum) ? parsedHum : prevData.humidity ?? null,
      pressure: Number.isFinite(parsedPressure) ? parsedPressure : prevData.pressure ?? null,
      battery,
      batteryDead: batteryDead || battery === 0 || !online
    };

    this.db
      .prepare(`
        INSERT INTO devices (id, name, room, category, model, online, is_outdoor, data_json, updated_at)
        VALUES (?, ?, ?, 'sensor', ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          room = excluded.room,
          model = excluded.model,
          online = excluded.online,
          is_outdoor = excluded.is_outdoor,
          data_json = excluded.data_json,
          updated_at = excluded.updated_at
      `)
      .run(id, name, room, model, online, isOutdoor, JSON.stringify(data), now);

    if (!existing && data.temperature !== null) {
      this.seedInitialHistoryForSensor(
        id,
        data.temperature,
        data.humidity ?? 45.0,
        data.pressure ?? 1013.2,
        online ? 0 : 4
      );
    }

    return {
      id,
      name,
      room,
      category: 'sensor',
      model,
      online: Boolean(online),
      isOutdoor: Boolean(isOutdoor),
      ...data
    };
  }

  deleteDevice(id) {
    if (!id) throw new Error('Laitteen ID puuttuu.');
    this.db.prepare('DELETE FROM sensor_history WHERE device_id = ?').run(id);
    const res = this.db.prepare('DELETE FROM devices WHERE id = ?').run(id);
    if (res.changes === 0) {
      throw new Error(`Laitetta '${id}' ei löytynyt.`);
    }
    return true;
  }

  simulateStep() {
    const now = Date.now();
    const rows = this.db.prepare('SELECT * FROM devices').all();
    const updateDev = this.db.prepare('UPDATE devices SET data_json = ?, updated_at = ? WHERE id = ?');
    const insertHist = this.db.prepare(
      'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w) VALUES (?, ?, ?, ?, ?, ?)'
    );

    this.db.exec('BEGIN;');
    try {
      for (const row of rows) {
        const data = JSON.parse(row.data_json);
        if (row.category === 'sensor') {
          if (row.online === 0 || data.batteryDead || data.battery === 0) {
            continue;
          }
          const dTemp = (Math.random() - 0.48) * 0.4;
          const dHum = (Math.random() - 0.5) * 1.1;
          const dPress = (Math.random() - 0.5) * 0.4;

          data.temperature = round1(clamp((data.temperature ?? 21) + dTemp, -25, 40));
          data.humidity = round1(clamp((data.humidity ?? 45) + dHum, 15, 95));
          data.pressure = round1(clamp((data.pressure ?? 1013) + dPress, 960, 1050));

          updateDev.run(JSON.stringify(data), now, row.id);
          insertHist.run(row.id, now, data.temperature, data.humidity, data.pressure, null);
        } else if (row.category === 'plug') {
          if (data.isOn) {
            const base = Number(data.defaultLoadW || 45.0);
            data.powerW = Math.max(1.5, round1(base + (Math.random() - 0.5) * 4.5));
            data.energyKwh = round2(Number(data.energyKwh || 0) + (data.powerW / 1000) * (1 / 60));
          } else {
            data.powerW = 0.0;
          }
          updateDev.run(JSON.stringify(data), now, row.id);
        } else if (row.category === 'hub') {
          updateDev.run(JSON.stringify(data), now, row.id);
        }
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return this.getState();
  }

  applyLiveSnapshot(snapshot) {
    const now = Date.now();
    const upsertDevice = this.db.prepare(`
      INSERT INTO devices (id, name, room, category, model, online, is_outdoor, data_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        room = excluded.room,
        model = excluded.model,
        online = excluded.online,
        is_outdoor = excluded.is_outdoor,
        data_json = excluded.data_json,
        updated_at = excluded.updated_at
    `);
    const insertHist = this.db.prepare(
      'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w) VALUES (?, ?, ?, ?, ?, ?)'
    );

    this.db.exec('BEGIN;');
    try {
      // Remove demo devices if live devices arrive
      const liveIds = [
        ...(snapshot.hub ? [snapshot.hub.id] : []),
        ...snapshot.sensors.map((s) => s.id),
        ...snapshot.plugs.map((p) => p.id)
      ];
      if (liveIds.length === 0) {
        throw new Error('Aqara Cloud ei palauttanut yhtään laitetta tältä aluepalvelimelta.');
      }
      const placeholders = liveIds.map(() => '?').join(',');
      this.db.prepare(`DELETE FROM devices WHERE id NOT IN (${placeholders})`).run(...liveIds);

      if (snapshot.hub) {
        const h = snapshot.hub;
        upsertDevice.run(
          h.id,
          h.name,
          h.room,
          'hub',
          h.model,
          h.online ? 1 : 0,
          0,
          JSON.stringify({
            firmware: h.firmware || '',
            connectedDevices: h.connectedDevices || 0,
            signalStrength: h.online ? 'Yhdistetty' : 'Offline'
          }),
          now
        );
      }

      for (const s of snapshot.sensors) {
        upsertDevice.run(
          s.id,
          s.name,
          s.room,
          'sensor',
          s.model,
          s.online ? 1 : 0,
          s.isOutdoor ? 1 : 0,
          JSON.stringify({
            temperature: s.temperature,
            humidity: s.humidity,
            pressure: s.pressure,
            battery: s.battery,
            batteryDead: Boolean(s.batteryDead)
          }),
          now
        );
        if (s.temperature !== null || s.humidity !== null || s.pressure !== null) {
          insertHist.run(s.id, now, s.temperature, s.humidity, s.pressure, null);
        }
      }

      for (const p of snapshot.plugs) {
        upsertDevice.run(
          p.id,
          p.name,
          p.room,
          'plug',
          p.model,
          p.online ? 1 : 0,
          0,
          JSON.stringify({
            isOn: p.isOn,
            powerW: p.powerW,
            energyKwh: p.energyKwh,
            voltageV: p.voltageV,
            defaultLoadW: p.powerW || 45
          }),
          now
        );
      }

      this.db.exec('COMMIT;');
      this.setSetting('lastSyncError', null);
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }
}

module.exports = {
  DashboardStorage,
  DEFAULT_ALERT_SETTINGS
};
