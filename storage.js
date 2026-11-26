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

function formatLocalDateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatLocalMonthKey(year, monthNumber) {
  return `${year}-${String(monthNumber).padStart(2, '0')}`;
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
        power_w REAL,
        energy_kwh REAL,
        is_on INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_history_device_time
        ON sensor_history (device_id, timestamp);
    `);

    // Migrate existing databases cleanly if new plug history columns are missing
    const cols = this.db.prepare('PRAGMA table_info(sensor_history)').all().map((c) => c.name);
    if (!cols.includes('energy_kwh')) {
      this.db.exec('ALTER TABLE sensor_history ADD COLUMN energy_kwh REAL;');
    }
    if (!cols.includes('is_on')) {
      this.db.exec('ALTER TABLE sensor_history ADD COLUMN is_on INTEGER;');
    }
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
      INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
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
          null,
          null,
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
          null,
          null,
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
      INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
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
          insertHistory.run(sensor.id, ts, t, h, p, null, null, null);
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
          insertHistory.run(sensor.id, ts, t, h, p, null, null, null);
        }
      });

      // Seed demo plug history (prior months summary + 7d hourly + 24h 15-min)
      const updateDeviceData = this.db.prepare('UPDATE devices SET data_json = ? WHERE id = ?');
      const nowDate = new Date(now);
      plugs.forEach((plug, idx) => {
        const start7d = now - 7 * dayMs;
        const start24h = now - dayMs;
        const load = Number(plug.data.defaultLoadW || 45);
        const dailyOnHours = idx === 0 ? 16 : 9;
        let energy = idx === 0 ? 112.4 : 185.6;

        // Seed 5 prior calendar months + earlier part of current month before start7d
        for (let mOffset = 5; mOffset >= 0; mOffset--) {
          const mStart = new Date(nowDate.getFullYear(), nowDate.getMonth() - mOffset, 1).getTime();
          const mEnd = new Date(nowDate.getFullYear(), nowDate.getMonth() - mOffset + 1, 1).getTime();
          const cutoffEnd = Math.min(mEnd, start7d - hourMs);
          if (mStart >= cutoffEnd) continue;

          // Seasonal factor so monthly bars vary naturally
          const monthIdx = new Date(mStart).getMonth();
          const seasonalFactor = 1 + Math.cos((monthIdx / 12) * 2 * Math.PI) * 0.22 + (idx === 1 ? 0.08 : 0);
          const stepsInRange = Math.max(2, Math.min(14, Math.floor((cutoffEnd - mStart) / (2 * dayMs))));
          const stepMs = (cutoffEnd - mStart) / stepsInRange;
          const kwhPerDay = (load / 1000) * dailyOnHours * seasonalFactor;

          for (let s = 0; s < stepsInRange; s++) {
            const ts = Math.round(mStart + s * stepMs + 12 * hourMs);
            if (ts >= cutoffEnd) break;
            const daysInStep = stepMs / dayMs;
            energy = round2(energy + kwhPerDay * daysInStep);
            const w = round1(load * (0.85 + ((s % 3) * 0.1)));
            insertHistory.run(plug.id, ts, null, null, null, w, energy, 1);
          }
        }

        for (let ts = start7d; ts < start24h; ts += hourMs) {
          const hour = new Date(ts).getHours();
          const on = idx === 0 ? hour >= 7 && hour <= 23 : hour >= 9 && hour <= 17;
          const w = on ? round1(load + Math.sin(ts / (3 * hourMs)) * (load * 0.14)) : 0;
          energy = round2(energy + w / 1000);
          insertHistory.run(plug.id, ts, null, null, null, w, energy, on ? 1 : 0);
        }

        for (let ts = start24h; ts <= now; ts += quarterMs) {
          const isFinal = ts + quarterMs > now;
          const hour = new Date(ts).getHours();
          const on = isFinal
            ? Boolean(plug.data.isOn)
            : idx === 0
            ? hour >= 7 && hour <= 23
            : hour >= 9 && hour <= 17;
          const w = isFinal
            ? Number(plug.data.powerW || 0)
            : on
            ? round1(load + Math.sin(ts / (2 * hourMs)) * (load * 0.12))
            : 0;
          energy = round2(energy + (w / 1000) * 0.25);
          insertHistory.run(plug.id, ts, null, null, null, w, energy, on ? 1 : 0);
        }

        plug.data.energyKwh = round2(energy);
        updateDeviceData.run(JSON.stringify(plug.data), plug.id);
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
      lastHistoryBackfillAt: this.getSetting('lastHistoryBackfillAt', null),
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
        SELECT timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ?
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, cutoff);

    // For 7d view, downsample to roughly ~180 points max so chart remains crisp
    let points = rows.map((r) => ({
      timestamp: r.timestamp,
      temperature: r.temperature,
      humidity: r.humidity,
      pressure: r.pressure,
      powerW: r.power_w,
      energyKwh: r.energy_kwh ?? null,
      isOn: r.is_on === null || r.is_on === undefined ? null : Boolean(r.is_on)
    }));

    if (is7d && points.length > 200) {
      const step = Math.ceil(points.length / 180);
      points = points.filter((_, i) => i % step === 0 || i === points.length - 1);
    }

    const temps = points.map((p) => p.temperature).filter((v) => v !== null);
    const hums = points.map((p) => p.humidity).filter((v) => v !== null);
    const powers = points.map((p) => p.powerW).filter((v) => v !== null);
    const energies = points.map((p) => p.energyKwh).filter((v) => v !== null);
    const states = points
      .map((p) => (p.isOn !== null ? p.isOn : p.powerW !== null ? p.powerW > 0.5 : null))
      .filter((v) => v !== null);

    let switchCount = 0;
    for (let i = 1; i < states.length; i++) {
      if (states[i] !== states[i - 1]) switchCount++;
    }
    const onPercent = states.length
      ? Math.round((states.filter(Boolean).length / states.length) * 100)
      : null;
    const energyDeltaKwh =
      energies.length >= 2
        ? round2(Math.max(0, energies[energies.length - 1] - energies[0]))
        : null;

    return {
      deviceId,
      range: is7d ? '7d' : '24h',
      stats: {
        minTemp: temps.length ? round1(Math.min(...temps)) : null,
        maxTemp: temps.length ? round1(Math.max(...temps)) : null,
        avgTemp: temps.length ? round1(temps.reduce((a, b) => a + b, 0) / temps.length) : null,
        minHumidity: hums.length ? round1(Math.min(...hums)) : null,
        maxHumidity: hums.length ? round1(Math.max(...hums)) : null,
        avgHumidity: hums.length ? round1(hums.reduce((a, b) => a + b, 0) / hums.length) : null,
        minPowerW: powers.length ? round1(Math.min(...powers)) : null,
        maxPowerW: powers.length ? round1(Math.max(...powers)) : null,
        avgPowerW: powers.length ? round1(powers.reduce((a, b) => a + b, 0) / powers.length) : null,
        energyDeltaKwh,
        onPercent,
        switchCount
      },
      points
    };
  }

  getSensorStats(deviceId, period = 'week') {
    const PERIOD_DAYS = { week: 7, month: 30, year: 365 };
    const normalizedKey = typeof period === 'string' ? period.trim().toLowerCase() : 'week';
    const normalizedPeriod = Object.prototype.hasOwnProperty.call(PERIOD_DAYS, normalizedKey)
      ? normalizedKey
      : 'week';
    const periodDays = PERIOD_DAYS[normalizedPeriod];
    const cutoff = Date.now() - periodDays * 86400000;

    const rows = this.db
      .prepare(
        `
        SELECT timestamp, temperature
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ? AND temperature IS NOT NULL
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, cutoff);

    const daysMap = new Map();
    let sampleCount = 0;
    let earliestTimestamp = null;
    let latestTimestamp = null;
    let coldestReading = null;
    let warmestReading = null;

    for (const row of rows) {
      const temp = Number(row.temperature);
      const ts = Number(row.timestamp);
      if (!Number.isFinite(temp) || !Number.isFinite(ts)) continue;

      sampleCount += 1;
      if (earliestTimestamp === null) earliestTimestamp = ts;
      latestTimestamp = ts;

      if (coldestReading === null || temp < coldestReading.rawTemp) {
        coldestReading = { rawTemp: temp, temperature: round1(temp), timestamp: ts };
      }
      if (warmestReading === null || temp > warmestReading.rawTemp) {
        warmestReading = { rawTemp: temp, temperature: round1(temp), timestamp: ts };
      }

      const dateKey = formatLocalDateKey(ts);
      let bucket = daysMap.get(dateKey);
      if (!bucket) {
        bucket = {
          date: dateKey,
          sumTemp: 0,
          minTemp: temp,
          maxTemp: temp,
          sampleCount: 0
        };
        daysMap.set(dateKey, bucket);
      }
      bucket.sumTemp += temp;
      if (temp < bucket.minTemp) bucket.minTemp = temp;
      if (temp > bucket.maxTemp) bucket.maxTemp = temp;
      bucket.sampleCount += 1;
    }

    let coldestDay = null;
    let warmestDay = null;
    let coldestAvgRaw = Infinity;
    let warmestAvgRaw = -Infinity;

    for (const bucket of daysMap.values()) {
      const avgRaw = bucket.sumTemp / bucket.sampleCount;
      const daySummary = {
        date: bucket.date,
        avgTemp: round1(avgRaw),
        minTemp: round1(bucket.minTemp),
        maxTemp: round1(bucket.maxTemp),
        sampleCount: bucket.sampleCount
      };
      if (avgRaw < coldestAvgRaw) {
        coldestAvgRaw = avgRaw;
        coldestDay = daySummary;
      }
      if (avgRaw > warmestAvgRaw) {
        warmestAvgRaw = avgRaw;
        warmestDay = daySummary;
      }
    }

    return {
      deviceId,
      period: normalizedPeriod,
      periodDays,
      sampleCount,
      dayCount: daysMap.size,
      earliestTimestamp,
      latestTimestamp,
      coldestDay,
      warmestDay,
      coldestReading: coldestReading
        ? { temperature: coldestReading.temperature, timestamp: coldestReading.timestamp }
        : null,
      warmestReading: warmestReading
        ? { temperature: warmestReading.temperature, timestamp: warmestReading.timestamp }
        : null
    };
  }

  getPlugMonthlyEnergy(deviceId, monthsCount = 12) {
    const parsedMonths = Number.parseInt(monthsCount, 10);
    const count = Number.isFinite(parsedMonths) ? clamp(parsedMonths, 1, 24) : 12;

    const nowDate = new Date();
    const buckets = [];
    const bucketByKey = new Map();

    for (let i = count - 1; i >= 0; i--) {
      const startDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1);
      const year = startDate.getFullYear();
      const monthNumber = startDate.getMonth() + 1;
      const monthKey = formatLocalMonthKey(year, monthNumber);
      const startTs = startDate.getTime();
      const endTs = new Date(year, startDate.getMonth() + 1, 1).getTime();

      const bucket = {
        month: monthKey,
        year,
        monthNumber,
        startTs,
        endTs,
        rows: []
      };
      buckets.push(bucket);
      bucketByKey.set(monthKey, bucket);
    }

    const firstMonthStart = buckets[0].startTs;
    const lastMonthEnd = buckets[buckets.length - 1].endTs;

    const prevEnergyRow = this.db
      .prepare(
        `
        SELECT energy_kwh
        FROM sensor_history
        WHERE device_id = ? AND timestamp < ? AND energy_kwh IS NOT NULL
        ORDER BY timestamp DESC
        LIMIT 1
      `
      )
      .get(deviceId, firstMonthStart);

    const rows = this.db
      .prepare(
        `
        SELECT timestamp, power_w, energy_kwh
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ? AND timestamp < ?
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, firstMonthStart, lastMonthEnd);

    for (const row of rows) {
      const d = new Date(Number(row.timestamp));
      const key = formatLocalMonthKey(d.getFullYear(), d.getMonth() + 1);
      const bucket = bucketByKey.get(key);
      if (bucket) {
        bucket.rows.push(row);
      }
    }

    const MAX_STEP_MS = 60 * 60 * 1000;
    let lastEnergyKwh =
      prevEnergyRow && prevEnergyRow.energy_kwh !== null && prevEnergyRow.energy_kwh !== undefined
        ? Number(prevEnergyRow.energy_kwh)
        : null;
    if (lastEnergyKwh !== null && !Number.isFinite(lastEnergyKwh)) {
      lastEnergyKwh = null;
    }

    const months = buckets.map((bucket) => {
      const sampleCount = bucket.rows.length;
      const activeDaySet = new Set();
      let energyDeltaKwh = 0;
      let integratedKwh = 0;
      let prevPowerRow = null;

      for (const row of bucket.rows) {
        const ts = Number(row.timestamp);
        if (!Number.isFinite(ts)) continue;
        activeDaySet.add(formatLocalDateKey(ts));

        if (row.energy_kwh !== null && row.energy_kwh !== undefined) {
          const currEnergy = Number(row.energy_kwh);
          if (Number.isFinite(currEnergy)) {
            if (lastEnergyKwh !== null && currEnergy >= lastEnergyKwh) {
              const delta = currEnergy - lastEnergyKwh;
              if (delta > 0) {
                energyDeltaKwh += delta;
              }
            }
            lastEnergyKwh = currEnergy;
          }
        }

        if (row.power_w !== null && row.power_w !== undefined) {
          const currPower = Number(row.power_w);
          if (Number.isFinite(currPower)) {
            const clampedPower = Math.max(0, currPower);
            if (prevPowerRow !== null) {
              const dtMs = Math.min(Math.max(0, ts - prevPowerRow.timestamp), MAX_STEP_MS);
              integratedKwh += (prevPowerRow.powerW * dtMs) / 3600000000;
            }
            prevPowerRow = { timestamp: ts, powerW: clampedPower };
          }
        }
      }

      const energyKwh = round2(energyDeltaKwh > 0 ? energyDeltaKwh : integratedKwh);
      return {
        month: bucket.month,
        year: bucket.year,
        monthNumber: bucket.monthNumber,
        energyKwh,
        hasData: sampleCount > 0,
        sampleCount,
        activeDays: activeDaySet.size
      };
    });

    const totalEnergyKwh = round2(months.reduce((acc, m) => acc + m.energyKwh, 0));
    const currentMonth = months[months.length - 1].month;

    return {
      deviceId,
      currentMonth,
      totalEnergyKwh,
      months
    };
  }

  getHistoryCoverage(deviceId) {
    const row = this.db
      .prepare(
        `
        SELECT COUNT(*) AS cnt,
               MIN(timestamp) AS min_ts,
               MAX(timestamp) AS max_ts
        FROM sensor_history
        WHERE device_id = ?
      `
      )
      .get(deviceId);
    return {
      count: Number(row?.cnt || 0),
      minTimestamp: row?.min_ts ?? null,
      maxTimestamp: row?.max_ts ?? null
    };
  }

  getHistoryCoverageMap() {
    const rows = this.db
      .prepare(
        `
        SELECT device_id,
               COUNT(*) AS cnt,
               MIN(timestamp) AS min_ts,
               MAX(timestamp) AS max_ts
        FROM sensor_history
        GROUP BY device_id
      `
      )
      .all();
    const map = new Map();
    for (const r of rows) {
      map.set(r.device_id, {
        count: Number(r.cnt || 0),
        minTimestamp: r.min_ts ?? null,
        maxTimestamp: r.max_ts ?? null
      });
    }
    return map;
  }

  /**
   * Detects whether `sensor_history` has a gap larger than `gapThresholdMs`
   * within the trailing `windowMs` (e.g. 24h), returning the timestamp where
   * the earliest gap begins (or null if coverage is continuous).
   */
  getHistoryGapStart(
    deviceId,
    windowMs = 24 * 60 * 60 * 1000,
    gapThresholdMs = 2 * 60 * 60 * 1000,
    { includeTrailingGap = true } = {}
  ) {
    const now = Date.now();
    const windowStart = now - windowMs;
    const maxLookbackStart = now - (7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000);

    const rows = this.db
      .prepare(
        `
        SELECT timestamp
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ?
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, windowStart);

    const prevRow = this.db
      .prepare(
        `
        SELECT MAX(timestamp) AS prev_ts
        FROM sensor_history
        WHERE device_id = ? AND timestamp < ?
      `
      )
      .get(deviceId, windowStart);
    const prevTs = prevRow?.prev_ts ?? null;

    if (rows.length === 0) {
      if (!includeTrailingGap) return null;
      return prevTs ? Math.max(maxLookbackStart, prevTs) : windowStart;
    }

    const firstTs = rows[0].timestamp;
    if (prevTs === null) {
      if (firstTs - windowStart > gapThresholdMs) {
        return windowStart;
      }
    } else if (firstTs - prevTs > gapThresholdMs && firstTs - windowStart > gapThresholdMs) {
      return Math.max(maxLookbackStart, Math.min(prevTs, windowStart));
    }

    for (let i = 1; i < rows.length; i++) {
      if (rows[i].timestamp - rows[i - 1].timestamp > gapThresholdMs) {
        return rows[i - 1].timestamp;
      }
    }

    if (includeTrailingGap && now - rows[rows.length - 1].timestamp > gapThresholdMs) {
      return rows[rows.length - 1].timestamp;
    }

    return null;
  }

  /**
   * Merges backfilled cloud history points into `sensor_history` for a device,
   * avoiding duplicates within `dedupeWindowMs` and filling any null columns on
   * matching nearby rows.
   */
  mergeCloudHistory(deviceId, points, dedupeWindowMs = 30000) {
    if (!deviceId || !Array.isArray(points) || points.length === 0) {
      return { inserted: 0, updated: 0, total: 0 };
    }

    const sorted = [...points]
      .filter((p) => Number.isFinite(Number(p.timestamp)))
      .sort((a, b) => a.timestamp - b.timestamp);

    if (sorted.length === 0) {
      return { inserted: 0, updated: 0, total: 0 };
    }

    const minTs = sorted[0].timestamp - dedupeWindowMs;
    const maxTs = sorted[sorted.length - 1].timestamp + dedupeWindowMs;

    const existingRows = this.db
      .prepare(
        `
        SELECT id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on
        FROM sensor_history
        WHERE device_id = ? AND timestamp >= ? AND timestamp <= ?
        ORDER BY timestamp ASC
      `
      )
      .all(deviceId, minTs, maxTs);

    const insertHist = this.db.prepare(
      'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const updateHist = this.db.prepare(
      'UPDATE sensor_history SET temperature = ?, humidity = ?, pressure = ?, power_w = ?, energy_kwh = ?, is_on = ? WHERE id = ?'
    );

    let inserted = 0;
    let updated = 0;
    let exIdx = 0;
    let lastInsertedTs = -Infinity;

    this.db.exec('BEGIN;');
    try {
      for (const pt of sorted) {
        const ts = Number(pt.timestamp);
        const temp = pt.temperature !== undefined && pt.temperature !== null ? round1(Number(pt.temperature)) : null;
        const hum = pt.humidity !== undefined && pt.humidity !== null ? round1(Number(pt.humidity)) : null;
        const press = pt.pressure !== undefined && pt.pressure !== null ? round1(Number(pt.pressure)) : null;
        const power = pt.powerW !== undefined && pt.powerW !== null ? round1(Number(pt.powerW)) : null;
        const energy = pt.energyKwh !== undefined && pt.energyKwh !== null ? Number(Number(pt.energyKwh).toFixed(3)) : null;
        const isOnInt =
          pt.isOn !== undefined && pt.isOn !== null ? (pt.isOn ? 1 : 0) : null;

        if (
          temp === null &&
          hum === null &&
          press === null &&
          power === null &&
          energy === null &&
          isOnInt === null
        ) {
          continue;
        }

        // Advance pointer to first existing row within lower bound
        while (exIdx < existingRows.length && existingRows[exIdx].timestamp < ts - dedupeWindowMs) {
          exIdx++;
        }

        // Look for closest existing row within ±dedupeWindowMs
        let match = null;
        let bestDist = Infinity;
        for (let j = exIdx; j < existingRows.length; j++) {
          const row = existingRows[j];
          if (row.timestamp > ts + dedupeWindowMs) break;
          const dist = Math.abs(row.timestamp - ts);
          if (dist < bestDist) {
            bestDist = dist;
            match = row;
          }
        }

        if (match) {
          const nextTemp = match.temperature !== null ? match.temperature : temp;
          const nextHum = match.humidity !== null ? match.humidity : hum;
          const nextPress = match.pressure !== null ? match.pressure : press;
          const nextPower = match.power_w !== null ? match.power_w : power;
          const nextEnergy = match.energy_kwh !== null ? match.energy_kwh : energy;
          const nextIsOn = match.is_on !== null ? match.is_on : isOnInt;

          if (
            nextTemp !== match.temperature ||
            nextHum !== match.humidity ||
            nextPress !== match.pressure ||
            nextPower !== match.power_w ||
            nextEnergy !== match.energy_kwh ||
            nextIsOn !== match.is_on
          ) {
            updateHist.run(nextTemp, nextHum, nextPress, nextPower, nextEnergy, nextIsOn, match.id);
            match.temperature = nextTemp;
            match.humidity = nextHum;
            match.pressure = nextPress;
            match.power_w = nextPower;
            match.energy_kwh = nextEnergy;
            match.is_on = nextIsOn;
            updated++;
          }
          continue;
        }

        if (ts - lastInsertedTs < dedupeWindowMs) {
          continue;
        }

        insertHist.run(deviceId, ts, temp, hum, press, power, energy, isOnInt);
        lastInsertedTs = ts;
        inserted++;
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return { inserted, updated, total: sorted.length };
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
    this.db
      .prepare(
        'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?)'
      )
      .run(deviceId, now, data.powerW, Number(data.energyKwh || 0), data.isOn ? 1 : 0);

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

  getHiddenLiveDevices() {
    const raw = this.getSetting('hiddenLiveDevices', {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  setHiddenLiveDevices(map) {
    this.setSetting('hiddenLiveDevices', map || {});
  }

  deleteDevice(id) {
    if (!id) throw new Error('Laitteen ID puuttuu.');
    this.db.prepare('DELETE FROM sensor_history WHERE device_id = ?').run(id);
    const res = this.db.prepare('DELETE FROM devices WHERE id = ?').run(id);
    if (res.changes === 0) {
      throw new Error(`Laitetta '${id}' ei löytynyt.`);
    }
    if (this.getMode() === 'live') {
      const hidden = this.getHiddenLiveDevices();
      hidden[id] = Date.now();
      this.setHiddenLiveDevices(hidden);
    }
    return true;
  }

  simulateStep() {
    const now = Date.now();
    const rows = this.db.prepare('SELECT * FROM devices').all();
    const updateDev = this.db.prepare('UPDATE devices SET data_json = ?, updated_at = ? WHERE id = ?');
    const insertHist = this.db.prepare(
      'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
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
          insertHist.run(row.id, now, data.temperature, data.humidity, data.pressure, null, null, null);
        } else if (row.category === 'plug') {
          if (data.isOn) {
            const base = Number(data.defaultLoadW || 45.0);
            data.powerW = Math.max(1.5, round1(base + (Math.random() - 0.5) * 4.5));
            data.energyKwh = round2(Number(data.energyKwh || 0) + (data.powerW / 1000) * (1 / 60));
          } else {
            data.powerW = 0.0;
          }
          updateDev.run(JSON.stringify(data), now, row.id);
          insertHist.run(row.id, now, null, null, null, data.powerW, Number(data.energyKwh || 0), data.isOn ? 1 : 0);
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
      'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );

    this.db.exec('BEGIN;');
    try {
      const allCloudIds = new Set([
        ...(snapshot.hub ? [snapshot.hub.id] : []),
        ...snapshot.sensors.map((s) => s.id),
        ...snapshot.plugs.map((p) => p.id)
      ]);
      if (allCloudIds.size === 0) {
        throw new Error('Aqara Cloud ei palauttanut yhtään laitetta tältä aluepalvelimelta.');
      }

      const hidden = { ...this.getHiddenLiveDevices() };
      let hiddenChanged = false;

      // Clean up hidden IDs that have also been removed from Aqara Cloud
      for (const hid of Object.keys(hidden)) {
        if (!allCloudIds.has(hid)) {
          delete hidden[hid];
          hiddenChanged = true;
        }
      }

      const isVisible = (dev) => {
        const deletedAt = hidden[dev.id];
        if (!deletedAt) return true;
        // Automatically unhide if the physical device was re-paired after deletion
        if (dev.createTime && Number(dev.createTime) > Number(deletedAt)) {
          delete hidden[dev.id];
          hiddenChanged = true;
          return true;
        }
        return false;
      };

      const visibleSensors = snapshot.sensors.filter(isVisible);
      const visiblePlugs = snapshot.plugs.filter(isVisible);

      // Remove demo devices and locally hidden/deleted devices
      const liveIds = [
        ...(snapshot.hub ? [snapshot.hub.id] : []),
        ...visibleSensors.map((s) => s.id),
        ...visiblePlugs.map((p) => p.id)
      ];
      if (liveIds.length > 0) {
        const placeholders = liveIds.map(() => '?').join(',');
        this.db.prepare(`DELETE FROM devices WHERE id NOT IN (${placeholders})`).run(...liveIds);
      } else {
        this.db.prepare('DELETE FROM devices').run();
      }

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
            connectedDevices: visibleSensors.length + visiblePlugs.length,
            signalStrength: h.online ? 'Yhdistetty' : 'Offline'
          }),
          now
        );
      }

      for (const s of visibleSensors) {
        const sensorUpdatedAt = s.online ? now : (s.lastReportAt || now);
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
          sensorUpdatedAt
        );
        if (
          s.online &&
          (s.temperature !== null || s.humidity !== null || s.pressure !== null)
        ) {
          insertHist.run(s.id, now, s.temperature, s.humidity, s.pressure, null, null, null);
        }
      }

      for (const p of visiblePlugs) {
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
        insertHist.run(p.id, now, null, null, null, p.isOn ? p.powerW : 0, p.energyKwh, p.isOn ? 1 : 0);
      }

      if (hiddenChanged) {
        this.setHiddenLiveDevices(hidden);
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
