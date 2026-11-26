const crypto = require('node:crypto');

const REGIONS = {
  eu: 'https://open-ger.aqara.com/v3.0/open/api',
  us: 'https://open-usa.aqara.com/v3.0/open/api',
  cn: 'https://open-cn.aqara.com/v3.0/open/api',
  kr: 'https://open-kr.aqara.com/v3.0/open/api',
  ru: 'https://open-ru.aqara.com/v3.0/open/api',
  sg: 'https://open-sg.aqara.com/v3.0/open/api'
};

const RESOURCE_IDS = {
  TEMPERATURE: '0.1.85',
  HUMIDITY: '0.2.85',
  PRESSURE: '0.3.85',
  PLUG_SWITCH: '4.1.85',
  POWER_W: '0.12.85',
  ENERGY_KWH: '0.13.85',
  BATTERY_LEVEL: '8.0.2008',
  BATTERY_VOLTAGE_STATUS: '8.0.2001'
};

/**
 * Computes Aqara Open Platform v3.0 MD5 request signature.
 */
function computeSignature({ appId, keyId, appKey, accessToken = '', nonce, timestamp }) {
  const parts = [];
  if (accessToken) {
    parts.push(`Accesstoken=${accessToken}`);
  }
  parts.push(`Appid=${appId}`);
  parts.push(`Keyid=${keyId}`);
  parts.push(`Nonce=${nonce}`);
  parts.push(`Time=${timestamp}`);
  const raw = `${parts.join('&')}${appKey}`.toLowerCase();
  return crypto.createHash('md5').update(raw).digest('hex');
}

function generateNonce(length = 16) {
  return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length);
}

function isHubModel(model = '') {
  const m = model.toLowerCase();
  return m.includes('gateway') || m.includes('hub') || m.includes('hm2') || m.includes('hm1s');
}

function isPlugModel(model = '') {
  const m = model.toLowerCase();
  return m.includes('plug') || m.includes('outlet') || m.includes('sp-euc');
}

function isSensorModel(model = '') {
  const m = model.toLowerCase();
  if (isHubModel(m) || isPlugModel(m)) return false;
  return (
    m.includes('sensor_ht') ||
    m.includes('wsdcgq') ||
    m.includes('weather') ||
    m.includes('th-s') ||
    m.includes('temp') ||
    m.includes('sensor') ||
    m.includes('lumi.') ||
    m.includes('aqara.')
  );
}

function parseAqaraNumber(val, divisor = 1) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (Number.isNaN(num)) return null;
  return Number((num / divisor).toFixed(2));
}

/**
 * Converts Aqara battery readings to 0–100%.
 * Aqara Zigbee sensors report `8.0.2008` in millivolts (CR2032, ~2700–3315 mV),
 * while `8.0.2001` reports Aqara's computed percentage directly (0–100).
 * Piecewise curve calibrated against Aqara Cloud's official `8.0.2001` values:
 * 2700 mV -> 0 %, 2900 mV -> 60 %, 3005 mV -> 100 %.
 */
function normalizeBatteryLevel(rawVal) {
  if (rawVal === undefined || rawVal === null || Number.isNaN(Number(rawVal))) {
    return null;
  }
  const num = Number(rawVal);
  if (num <= 0) return 0;
  if (num <= 100) {
    return Math.min(100, Math.max(0, Math.round(num)));
  }
  if (num >= 3005) return 100;
  if (num <= 2700) return 1;
  const pct =
    num <= 2900
      ? Math.round(((num - 2700) / (2900 - 2700)) * 60)
      : Math.round(60 + ((num - 2900) / (3005 - 2900)) * 40);
  return Math.min(100, Math.max(1, pct));
}

function isClimateSensorModel(model = '') {
  const m = model.toLowerCase();
  if (isHubModel(m) || isPlugModel(m)) return false;
  if (m.includes('wleak') || m.includes('remote')) return false;
  return (
    m.includes('sensor_ht') ||
    m.includes('wsdcgq') ||
    m.includes('weather') ||
    m.includes('th-s') ||
    m.includes('temp')
  );
}

/**
 * Aggregates raw Aqara `fetch.resource.history` records (which emit temperature,
 * humidity, and pressure as separate entries a few milliseconds apart) into
 * unified chronological measurement points.
 */
function aggregateHistoryRecords(records, bucketMs = 10000) {
  if (!Array.isArray(records) || records.length === 0) return [];

  const parsed = [];
  for (const item of records) {
    const ts = Number(item.timeStamp ?? item.timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const rid = String(item.resourceId || '');
    const rawVal = parseAqaraNumber(item.value);
    if (rawVal === null) continue;
    parsed.push({ ts, rid, rawVal });
  }

  if (parsed.length === 0) return [];
  parsed.sort((a, b) => a.ts - b.ts);

  const clusters = [];
  let current = null;

  for (const entry of parsed) {
    if (!current || entry.ts - current.startTs > bucketMs) {
      current = {
        startTs: entry.ts,
        timestamp: entry.ts,
        temperature: null,
        humidity: null,
        pressure: null,
        powerW: null,
        energyKwh: null,
        isOn: null
      };
      clusters.push(current);
    } else {
      current.timestamp = entry.ts;
    }

    if (entry.rid === RESOURCE_IDS.TEMPERATURE) {
      current.temperature = Number((entry.rawVal / 100).toFixed(1));
    } else if (entry.rid === RESOURCE_IDS.HUMIDITY) {
      current.humidity = Number((entry.rawVal / 100).toFixed(1));
    } else if (entry.rid === RESOURCE_IDS.PRESSURE) {
      current.pressure = Number((entry.rawVal / 100).toFixed(1));
    } else if (entry.rid === RESOURCE_IDS.POWER_W) {
      current.powerW = Number(entry.rawVal.toFixed(1));
    } else if (entry.rid === RESOURCE_IDS.ENERGY_KWH) {
      current.energyKwh = Number((entry.rawVal / 1000).toFixed(3));
    } else if (entry.rid === RESOURCE_IDS.PLUG_SWITCH) {
      current.isOn = entry.rawVal === 1;
    }
  }

  return clusters
    .filter(
      (c) =>
        c.temperature !== null ||
        c.humidity !== null ||
        c.pressure !== null ||
        c.powerW !== null ||
        c.energyKwh !== null ||
        c.isOn !== null
    )
    .map(({ timestamp, temperature, humidity, pressure, powerW, energyKwh, isOn }) => ({
      timestamp,
      temperature,
      humidity,
      pressure,
      powerW,
      energyKwh,
      isOn
    }));
}

class AqaraClient {
  constructor(config = {}) {
    this.region = config.region && REGIONS[config.region] ? config.region : 'eu';
    this.appId = config.appId || '';
    this.keyId = config.keyId || '';
    this.appKey = config.appKey || '';
    this.accessToken = config.accessToken || '';
    this.refreshTokenValue = config.refreshToken || '';
    this.onTokenRefresh = typeof config.onTokenRefresh === 'function' ? config.onTokenRefresh : null;
  }

  getEndpoint() {
    return REGIONS[this.region] || REGIONS.eu;
  }

  hasCredentials() {
    return Boolean(this.appId && this.keyId && this.appKey);
  }

  hasToken() {
    return Boolean(this.accessToken);
  }

  buildHeaders(includeToken = true) {
    if (!this.hasCredentials()) {
      throw new Error('Aqara App ID, Key ID tai App Key puuttuu asetuksista.');
    }
    const timestamp = String(Date.now());
    const nonce = generateNonce(16);
    const token = includeToken ? this.accessToken : '';
    const sign = computeSignature({
      appId: this.appId,
      keyId: this.keyId,
      appKey: this.appKey,
      accessToken: token,
      nonce,
      timestamp
    });

    const headers = {
      'Content-Type': 'application/json',
      Appid: this.appId,
      Keyid: this.keyId,
      Nonce: nonce,
      Time: timestamp,
      Sign: sign,
      Lang: 'en'
    };
    if (token) {
      headers.Accesstoken = token;
    }
    return headers;
  }

  async callIntent(intent, data = {}, includeToken = true, retryOnAuth = true) {
    const headers = this.buildHeaders(includeToken);
    const response = await fetch(this.getEndpoint(), {
      method: 'POST',
      headers,
      body: JSON.stringify({ intent, data })
    });

    if (!response.ok) {
      throw new Error(`Aqara API HTTP-virhe ${response.status}`);
    }

    const payload = await response.json();
    if (payload.code !== 0) {
      // 108/109 often signal expired token; try refreshing once if refreshToken exists
      if (retryOnAuth && includeToken && this.refreshTokenValue && (payload.code === 108 || payload.code === 109)) {
        await this.refreshToken(this.refreshTokenValue);
        return this.callIntent(intent, data, includeToken, false);
      }
      const detail = payload.messageDetail || payload.msgDetail || payload.msgDetails || '';
      if (payload.code === 106) {
        throw new Error(
          `Aqara API virhe (106 - ${detail || 'Illegal sign'}): Avaimet eivät ole aktiivisia alueella '${this.region.toUpperCase()}'. Demo Project on oletuksena aktivoitu vain Kiinan (CN) palvelimelle, ja Euroopan palvelin (open-ger.aqara.com) vaatii, että projektiin on valittu Europe-alue ja sen auditointi on hyväksytty (Approved).`
        );
      }
      const baseMsg = payload.message || 'Tuntematon virhe';
      const fullMsg = detail ? `${baseMsg} (${detail})` : baseMsg;
      throw new Error(`Aqara API virhe (${payload.code}): ${fullMsg}`);
    }
    return payload.result;
  }

  async requestAuthCode(account, accountType = 0, accessTokenValidity = '1y') {
    return this.callIntent(
      'config.auth.getAuthCode',
      { account, accountType, accessTokenValidity },
      false,
      false
    );
  }

  async exchangeToken(account, authCode, accountType = 0) {
    const result = await this.callIntent(
      'config.auth.getToken',
      { authCode, account, accountType },
      false,
      false
    );
    this.accessToken = result.accessToken || '';
    this.refreshTokenValue = result.refreshToken || '';
    if (this.onTokenRefresh) {
      this.onTokenRefresh({
        accessToken: this.accessToken,
        refreshToken: this.refreshTokenValue,
        expiresIn: result.expiresIn,
        openId: result.openId
      });
    }
    return result;
  }

  async refreshToken(refreshToken) {
    const tokenToUse = refreshToken || this.refreshTokenValue;
    if (!tokenToUse) {
      throw new Error('Refresh token puuttuu.');
    }
    const result = await this.callIntent(
      'config.auth.refreshToken',
      { refreshToken: tokenToUse },
      false,
      false
    );
    this.accessToken = result.accessToken || '';
    this.refreshTokenValue = result.refreshToken || tokenToUse;
    if (this.onTokenRefresh) {
      this.onTokenRefresh({
        accessToken: this.accessToken,
        refreshToken: this.refreshTokenValue,
        expiresIn: result.expiresIn,
        openId: result.openId
      });
    }
    return result;
  }

  async queryDevices(pageNum = 1, pageSize = 100) {
    const all = [];
    let currentPage = pageNum;
    const maxPages = 20;

    for (let i = 0; i < maxPages; i++) {
      const result = await this.callIntent(
        'query.device.info',
        { pageNum: currentPage, pageSize },
        true
      );
      const batch = Array.isArray(result?.data) ? result.data : [];
      all.push(...batch);
      const totalCount = Number(result?.totalCount || 0);
      if (batch.length === 0 || batch.length < pageSize || (totalCount > 0 && all.length >= totalCount)) {
        break;
      }
      currentPage++;
    }
    return all;
  }

  async queryPositions() {
    const positionMap = new Map();
    const fetchPageList = async (parentPositionId = '') => {
      const items = [];
      let pageNum = 1;
      const pageSize = 100;
      for (let i = 0; i < 10; i++) {
        const params = { pageNum, pageSize };
        if (parentPositionId) {
          params.parentPositionId = parentPositionId;
        }
        const result = await this.callIntent('query.position.info', params, true);
        const batch = Array.isArray(result?.data) ? result.data : [];
        items.push(...batch);
        const totalCount = Number(result?.totalCount || 0);
        if (batch.length === 0 || batch.length < pageSize || (totalCount > 0 && items.length >= totalCount)) {
          break;
        }
        pageNum++;
      }
      return items;
    };

    const homes = await fetchPageList('');
    for (const home of homes) {
      if (home?.positionId && home?.positionName) {
        positionMap.set(home.positionId, home.positionName);
      }
      if (home?.positionId) {
        const rooms = await fetchPageList(home.positionId);
        for (const room of rooms) {
          if (room?.positionId && room?.positionName) {
            positionMap.set(room.positionId, room.positionName);
          }
        }
      }
    }
    return positionMap;
  }

  async queryResourceValues(resources) {
    if (!resources.length) return [];
    const chunks = [];
    for (let i = 0; i < resources.length; i += 50) {
      chunks.push(resources.slice(i, i + 50));
    }
    const all = [];
    for (const chunk of chunks) {
      const result = await this.callIntent('query.resource.value', { resources: chunk }, true);
      if (Array.isArray(result)) {
        all.push(...result);
      }
    }
    return all;
  }

  async setPlugState(subjectId, isOn) {
    return this.callIntent(
      'write.resource.device',
      {
        subjectId,
        resources: [
          {
            resourceId: RESOURCE_IDS.PLUG_SWITCH,
            value: isOn ? '1' : '0'
          }
        ]
      },
      true
    );
  }

  async fetchLiveSnapshot() {
    if (!this.hasCredentials() || !this.hasToken()) {
      throw new Error('Aqara API -tunnukset tai Access Token puuttuvat.');
    }

    const [rawDevices, positionMap] = await Promise.all([
      this.queryDevices(1, 100),
      this.queryPositions().catch(() => new Map())
    ]);
    if (rawDevices.length === 0) {
      throw new Error(
        `Kirjautuminen alueelle '${this.region.toUpperCase()}' onnistui, mutta tältä palvelimelta löytyi 0 laitetta (totalCount: 0). Oikeat laitteesi ovat Euroopan (EU) palvelimella eivätkä näy Kiinan (CN) palvelimella.`
      );
    }
    const resourceRequests = [];

    for (const dev of rawDevices) {
      if (isPlugModel(dev.model)) {
        resourceRequests.push({
          subjectId: dev.did,
          resourceIds: [RESOURCE_IDS.PLUG_SWITCH, RESOURCE_IDS.POWER_W, RESOURCE_IDS.ENERGY_KWH]
        });
      } else if (isSensorModel(dev.model)) {
        resourceRequests.push({
          subjectId: dev.did,
          resourceIds: [
            RESOURCE_IDS.TEMPERATURE,
            RESOURCE_IDS.HUMIDITY,
            RESOURCE_IDS.PRESSURE,
            RESOURCE_IDS.BATTERY_LEVEL,
            RESOURCE_IDS.BATTERY_VOLTAGE_STATUS
          ]
        });
      }
    }

    const values = await this.queryResourceValues(resourceRequests);
    const byDevice = new Map();
    const lastReportByDevice = new Map();
    for (const item of values) {
      if (!byDevice.has(item.subjectId)) {
        byDevice.set(item.subjectId, {});
      }
      byDevice.get(item.subjectId)[item.resourceId] = item.value;
      const ts = Number(item.timeStamp ?? item.timestamp);
      if (Number.isFinite(ts) && ts > 0) {
        const prevTs = lastReportByDevice.get(item.subjectId) || 0;
        if (ts > prevTs) {
          lastReportByDevice.set(item.subjectId, ts);
        }
      }
    }

    let hub = null;
    const sensors = [];
    const plugs = [];

    for (const dev of rawDevices) {
      const online = Number(dev.state) === 1;
      const name = dev.deviceName || dev.model || dev.did;
      const resolvedPositionName =
        dev.positionName || (dev.positionId ? positionMap.get(dev.positionId) : '') || '';
      const room =
        resolvedPositionName &&
        resolvedPositionName !== 'Koti' &&
        resolvedPositionName !== 'Default Room'
          ? resolvedPositionName
          : dev.deviceName || dev.model || dev.did;
      const lastReportAt = lastReportByDevice.get(dev.did) || null;
      const createTime = Number(dev.createTime) || null;

      if (isHubModel(dev.model) && !hub) {
        hub = {
          id: dev.did,
          name,
          room,
          category: 'hub',
          model: dev.model,
          online,
          firmware: dev.firmwareVersion || '',
          connectedDevices: rawDevices.length - 1
        };
        continue;
      }

      const resMap = byDevice.get(dev.did) || {};
      if (isPlugModel(dev.model)) {
        const isOn = String(resMap[RESOURCE_IDS.PLUG_SWITCH] || '0') === '1';
        const powerW = parseAqaraNumber(resMap[RESOURCE_IDS.POWER_W]) ?? 0;
        const energyRaw = parseAqaraNumber(resMap[RESOURCE_IDS.ENERGY_KWH]);
        const energyKwh = energyRaw !== null ? Number((energyRaw / 1000).toFixed(2)) : 0;

        plugs.push({
          id: dev.did,
          name,
          room,
          category: 'plug',
          model: dev.model,
          online,
          isOn,
          powerW: isOn ? powerW : 0,
          energyKwh,
          voltageV: 230.0,
          lastReportAt,
          createTime
        });
      } else if (isSensorModel(dev.model)) {
        // Aqara reports temperature/humidity in hundredths (e.g. 2165 -> 21.65 °C, 82 -> 0.82 °C) and pressure in Pa (101420 -> 1014.2 hPa)
        const rawTemp = parseAqaraNumber(resMap[RESOURCE_IDS.TEMPERATURE]);
        const temperature =
          rawTemp !== null ? Number((rawTemp / 100).toFixed(1)) : null;
        const rawHum = parseAqaraNumber(resMap[RESOURCE_IDS.HUMIDITY]);
        const humidity =
          rawHum !== null ? Number((rawHum / 100).toFixed(1)) : null;
        const rawPressure = parseAqaraNumber(resMap[RESOURCE_IDS.PRESSURE]);
        const pressure =
          rawPressure !== null ? Number((rawPressure / 100).toFixed(1)) : null;
        const reportedBattery =
          parseAqaraNumber(resMap[RESOURCE_IDS.BATTERY_VOLTAGE_STATUS]) ??
          parseAqaraNumber(resMap[RESOURCE_IDS.BATTERY_LEVEL]);
        const normalizedBattery = normalizeBatteryLevel(reportedBattery);
        const batteryDead = !online || normalizedBattery === 0;
        const battery = !online
          ? 0
          : normalizedBattery !== null
          ? normalizedBattery
          : 100;
        const labelLower = `${name} ${room}`.toLowerCase();
        const isOutdoor = [
          'ulko',
          'parveke',
          'piha',
          'takapiha',
          'etupiha',
          'terassi',
          'varasto',
          'autotalli',
          'sauna'
        ].some((kw) => labelLower.includes(kw));

        sensors.push({
          id: dev.did,
          name,
          room,
          category: 'sensor',
          model: dev.model,
          online,
          batteryDead,
          isOutdoor,
          temperature,
          humidity,
          pressure,
          battery,
          lastReportAt,
          createTime
        });
      }
    }

    return { hub, sensors, plugs };
  }

  /**
   * Fetches raw historical resource logs via `fetch.resource.history` (up to last 7 days),
   * paging through `scanId` automatically.
   */
  async fetchResourceHistory(
    subjectId,
    { resourceIds, startTime, endTime = Date.now(), pageSize = 300, maxPages = 15 } = {}
  ) {
    if (!this.hasCredentials() || !this.hasToken()) {
      throw new Error('Aqara API -tunnukset tai Access Token puuttuvat.');
    }
    if (!subjectId || !Array.isArray(resourceIds) || resourceIds.length === 0) {
      return [];
    }

    const now = Date.now();
    // Aqara API enforces a 7-day lookback limit; stay 5 minutes inside to avoid clock-skew rejections.
    const earliestAllowed = now - (7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000);
    const clampedStart = Math.max(earliestAllowed, Math.floor(Number(startTime) || earliestAllowed));
    const clampedEnd = Math.max(clampedStart + 1000, Math.floor(Number(endTime) || now));
    const size = Math.min(300, Math.max(1, Math.floor(pageSize)));

    const allRecords = [];
    let scanId = null;

    for (let page = 0; page < maxPages; page++) {
      const payload = {
        subjectId,
        resourceIds,
        startTime: String(clampedStart),
        endTime: String(clampedEnd),
        size
      };
      if (scanId) {
        payload.scanId = scanId;
      }

      const result = await this.callIntent('fetch.resource.history', payload, true);
      const batch = Array.isArray(result)
        ? result
        : Array.isArray(result?.data)
        ? result.data
        : [];
      if (batch.length === 0) break;

      allRecords.push(...batch);

      const nextScanId = result && !Array.isArray(result) ? result.scanId : null;
      if (!nextScanId || nextScanId === '-1' || nextScanId === scanId || batch.length < size) {
        break;
      }
      scanId = String(nextScanId);
    }

    return allRecords;
  }

  /**
   * Fetches and aggregates climate history (temperature, humidity, optional pressure)
   * for a single sensor device.
   */
  async fetchClimateHistoryForDevice(device, { startTime, endTime = Date.now(), maxPages = 15 } = {}) {
    if (!device || !device.id || !isClimateSensorModel(device.model)) {
      return [];
    }
    const modelLower = (device.model || '').toLowerCase();
    const resourceIds = [RESOURCE_IDS.TEMPERATURE, RESOURCE_IDS.HUMIDITY];
    if (!modelLower.includes('sensor_ht')) {
      resourceIds.push(RESOURCE_IDS.PRESSURE);
    }
    const rawRecords = await this.fetchResourceHistory(device.id, {
      resourceIds,
      startTime,
      endTime,
      pageSize: 300,
      maxPages
    });
    return aggregateHistoryRecords(rawRecords);
  }

  /**
   * Fetches and aggregates smart plug history (power W, cumulative energy kWh, and switch state).
   * Queries power/energy separately from switch heartbeats so frequent switch reports never
   * crowd out power/energy samples.
   */
  async fetchPlugHistoryForDevice(device, { startTime, endTime = Date.now(), maxPages = 15 } = {}) {
    if (!device || !device.id) {
      return [];
    }
    const [powerEnergyRecords, switchRecords] = await Promise.all([
      this.fetchResourceHistory(device.id, {
        resourceIds: [RESOURCE_IDS.POWER_W, RESOURCE_IDS.ENERGY_KWH],
        startTime,
        endTime,
        pageSize: 300,
        maxPages
      }),
      this.fetchResourceHistory(device.id, {
        resourceIds: [RESOURCE_IDS.PLUG_SWITCH],
        startTime,
        endTime,
        pageSize: 300,
        maxPages
      })
    ]);
    return aggregateHistoryRecords([...powerEnergyRecords, ...switchRecords]);
  }
}

module.exports = {
  REGIONS,
  RESOURCE_IDS,
  computeSignature,
  normalizeBatteryLevel,
  isClimateSensorModel,
  aggregateHistoryRecords,
  AqaraClient
};
