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
    m.includes('lumi.')
  );
}

function parseAqaraNumber(val, divisor = 1) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (Number.isNaN(num)) return null;
  return Number((num / divisor).toFixed(2));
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
    const result = await this.callIntent('query.device.info', { pageNum, pageSize }, true);
    return Array.isArray(result?.data) ? result.data : [];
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

    const rawDevices = await this.queryDevices(1, 100);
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
    for (const item of values) {
      if (!byDevice.has(item.subjectId)) {
        byDevice.set(item.subjectId, {});
      }
      byDevice.get(item.subjectId)[item.resourceId] = item.value;
    }

    let hub = null;
    const sensors = [];
    const plugs = [];

    for (const dev of rawDevices) {
      const online = Number(dev.state) === 1;
      const name = dev.deviceName || dev.model || dev.did;
      const room =
        dev.positionName && dev.positionName !== 'Koti'
          ? dev.positionName
          : dev.deviceName || dev.model || dev.did;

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
          voltageV: 230.0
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
          parseAqaraNumber(resMap[RESOURCE_IDS.BATTERY_LEVEL]) ??
          parseAqaraNumber(resMap[RESOURCE_IDS.BATTERY_VOLTAGE_STATUS]);
        const batteryDead = !online || reportedBattery === 0;
        const battery = !online
          ? 0
          : reportedBattery !== null
          ? Math.min(100, Math.max(0, Math.round(reportedBattery)))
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
          battery
        });
      }
    }

    return { hub, sensors, plugs };
  }
}

module.exports = {
  REGIONS,
  RESOURCE_IDS,
  computeSignature,
  AqaraClient
};
