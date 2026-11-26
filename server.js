const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { AqaraClient, isClimateSensorModel } = require('./aqara_client');
const { DashboardStorage } = require('./storage');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Virheellinen JSON-pyyntö.');
  }
}

function createAqaraClientFromStorage(storage) {
  const cfg = storage.getAqaraConfig(false);
  return new AqaraClient({
    ...cfg,
    onTokenRefresh: (tokens) => {
      storage.saveAqaraConfig({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        openId: tokens.openId || cfg.openId
      });
    }
  });
}

function createAppServer({
  dbPath,
  staticDir,
  enableBackgroundPoll = true,
  aqaraClientFactory = null
} = {}) {
  const storage = new DashboardStorage(dbPath);
  const resolvedStaticDir = path.resolve(staticDir || path.join(__dirname, 'static'));
  const getAqaraClient = () =>
    typeof aqaraClientFactory === 'function'
      ? aqaraClientFactory(storage)
      : createAqaraClientFromStorage(storage);

  async function syncLiveDevices() {
    try {
      const client = getAqaraClient();
      const snapshot = await client.fetchLiveSnapshot();
      storage.applyLiveSnapshot(snapshot);
      return storage.getState();
    } catch (err) {
      storage.setSetting('lastSyncError', err.message || 'Synkronointivirhe');
      throw err;
    }
  }

  let activeBackfillPromise = null;

  async function backfillCloudHistory({
    forceFull = false,
    sinceMs = null,
    prevCoverageByDevice = null
  } = {}) {
    if (storage.getMode() !== 'live') {
      return {
        ok: false,
        skipped: true,
        reason: 'Demotila käytössä',
        devicesProcessed: 0,
        insertedPoints: 0,
        updatedPoints: 0,
        errors: []
      };
    }

    const client = getAqaraClient();
    if (!client.hasCredentials() || !client.hasToken()) {
      return {
        ok: false,
        skipped: true,
        reason: 'Aqara API -tunnukset puuttuvat',
        devicesProcessed: 0,
        insertedPoints: 0,
        updatedPoints: 0,
        errors: []
      };
    }

    if (activeBackfillPromise) {
      return activeBackfillPromise;
    }

    activeBackfillPromise = (async () => {
      const now = Date.now();
      const maxLookbackStart = now - (7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000);
      const state = storage.getState();
      const targets = [
        ...state.sensors
          .filter((s) => isClimateSensorModel(s.model))
          .map((s) => ({ kind: 'climate', device: s })),
        ...state.plugs.map((p) => ({ kind: 'plug', device: p }))
      ];

      let devicesProcessed = 0;
      let insertedPoints = 0;
      let updatedPoints = 0;
      const errors = [];

      const concurrency = 3;
      let cursor = 0;

      const worker = async () => {
        while (cursor < targets.length) {
          const { kind, device } = targets[cursor++];
          try {
            const coverage =
              prevCoverageByDevice?.get(device.id) || storage.getHistoryCoverage(device.id);
            const needsFull7d =
              forceFull ||
              coverage.count < 20 ||
              !coverage.minTimestamp ||
              now - coverage.minTimestamp < 24 * 60 * 60 * 1000;

            let startTime;
            if (needsFull7d) {
              startTime = maxLookbackStart;
            } else if (sinceMs) {
              const effectiveSince = coverage.maxTimestamp
                ? Math.min(Number(sinceMs), coverage.maxTimestamp)
                : Number(sinceMs);
              startTime = Math.max(maxLookbackStart, effectiveSince - 5 * 60 * 1000);
            } else {
              startTime = Math.max(
                maxLookbackStart,
                (coverage.maxTimestamp || maxLookbackStart) - 5 * 60 * 1000
              );
            }

            if (!needsFull7d) {
              const gapStart = storage.getHistoryGapStart(
                device.id,
                24 * 60 * 60 * 1000,
                2 * 60 * 60 * 1000,
                { includeTrailingGap: Boolean(device.online) }
              );
              if (gapStart !== null) {
                const gapLookback = Math.max(maxLookbackStart, gapStart - 5 * 60 * 1000);
                startTime = Math.min(startTime, gapLookback);
              }
            }

            const points =
              kind === 'plug'
                ? await client.fetchPlugHistoryForDevice(device, { startTime, endTime: now })
                : await client.fetchClimateHistoryForDevice(device, { startTime, endTime: now });
            const merged = storage.mergeCloudHistory(device.id, points);
            devicesProcessed++;
            insertedPoints += merged.inserted;
            updatedPoints += merged.updated;
          } catch (err) {
            errors.push({ deviceId: device.id, room: device.room, error: err.message });
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, Math.max(1, targets.length)) }, () => worker())
      );

      storage.setSetting('lastHistoryBackfillAt', Date.now());
      return {
        ok: true,
        devicesProcessed,
        insertedPoints,
        updatedPoints,
        errors
      };
    })();

    try {
      return await activeBackfillPromise;
    } finally {
      activeBackfillPromise = null;
    }
  }

  const lastOnDemandBackfillByDevice = new Map();
  const inFlightDeviceBackfills = new Map();
  const ON_DEMAND_BACKFILL_COOLDOWN_MS = 2 * 60 * 1000;

  async function ensureRecentHistoryForDevice(deviceId) {
    if (!deviceId || storage.getMode() !== 'live') return;
    const now = Date.now();
    const lastAttempt = lastOnDemandBackfillByDevice.get(deviceId) || 0;
    if (now - lastAttempt < ON_DEMAND_BACKFILL_COOLDOWN_MS) return;

    if (inFlightDeviceBackfills.has(deviceId)) {
      await inFlightDeviceBackfills.get(deviceId);
      return;
    }

    const client = getAqaraClient();
    if (!client.hasCredentials() || !client.hasToken()) return;

    const state = storage.getState();
    const sensor = state.sensors.find((s) => s.id === deviceId && isClimateSensorModel(s.model));
    const plug = !sensor ? state.plugs.find((p) => p.id === deviceId) : null;
    const device = sensor || plug;
    if (!device) return;

    const gapStart = storage.getHistoryGapStart(
      deviceId,
      24 * 60 * 60 * 1000,
      2 * 60 * 60 * 1000,
      { includeTrailingGap: Boolean(device.online) }
    );
    if (gapStart === null) return;

    lastOnDemandBackfillByDevice.set(deviceId, now);
    const maxLookbackStart = now - (7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000);
    const startTime = Math.max(maxLookbackStart, gapStart - 5 * 60 * 1000);

    const promise = (async () => {
      try {
        const points = plug
          ? await client.fetchPlugHistoryForDevice(device, { startTime, endTime: now })
          : await client.fetchClimateHistoryForDevice(device, { startTime, endTime: now });
        storage.mergeCloudHistory(deviceId, points);
      } catch {
        // Return local history gracefully if cloud fetch fails
      } finally {
        inFlightDeviceBackfills.delete(deviceId);
      }
    })();

    inFlightDeviceBackfills.set(deviceId, promise);
    await promise;
  }

  let pollTimer = null;
  let lastPollAt = Date.now();
  const SLEEP_GAP_THRESHOLD_MS = 5 * 60 * 1000;

  if (enableBackgroundPoll) {
    const runPoll = async (isInitialStartup = false) => {
      const now = Date.now();
      const elapsedSinceLastPoll = now - lastPollAt;
      const detectedSleepGap = !isInitialStartup && elapsedSinceLastPoll > SLEEP_GAP_THRESHOLD_MS;
      const gapStartMs = lastPollAt;

      try {
        if (storage.getMode() === 'live') {
          const prevCoverageByDevice =
            isInitialStartup || detectedSleepGap ? storage.getHistoryCoverageMap() : null;
          await syncLiveDevices();
          lastPollAt = now;
          if (isInitialStartup) {
            backfillCloudHistory({ forceFull: false, prevCoverageByDevice }).catch((err) => {
              console.error('Pilvihistorian aloitushaku epäonnistui:', err.message);
            });
          } else if (detectedSleepGap) {
            backfillCloudHistory({ sinceMs: gapStartMs, prevCoverageByDevice }).catch((err) => {
              console.error('Lepotilan jälkeinen pilvihistorian haku epäonnistui:', err.message);
            });
          }
        } else {
          lastPollAt = now;
          storage.simulateStep();
        }
      } catch (err) {
        storage.setSetting('lastSyncError', err.message || 'Synkronointivirhe');
      }
    };
    if (storage.getMode() === 'live') {
      runPoll(true);
    }
    pollTimer = setInterval(() => runPoll(false), 60 * 1000);
    if (pollTimer.unref) pollTimer.unref();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // API Routes
      if (pathname.startsWith('/api/')) {
        if (req.method === 'GET' && pathname === '/api/state') {
          return sendJson(res, 200, storage.getState());
        }

        if (req.method === 'GET' && pathname === '/api/history') {
          const deviceId = url.searchParams.get('device_id');
          const range = url.searchParams.get('range') === '7d' ? '7d' : '24h';
          if (!deviceId) {
            return sendJson(res, 400, { error: 'device_id-parametri puuttuu.' });
          }
          if (range === '24h') {
            await ensureRecentHistoryForDevice(deviceId);
          }
          return sendJson(res, 200, storage.getHistory(deviceId, range));
        }

        if (req.method === 'GET' && pathname === '/api/sensor/stats') {
          const deviceId = url.searchParams.get('device_id');
          const period = url.searchParams.get('period') || 'week';
          if (!deviceId) {
            return sendJson(res, 400, { error: 'device_id-parametri puuttuu.' });
          }
          return sendJson(res, 200, storage.getSensorStats(deviceId, period));
        }

        if (req.method === 'GET' && pathname === '/api/plug/monthly-energy') {
          const deviceId = url.searchParams.get('device_id');
          const months = url.searchParams.get('months');
          if (!deviceId) {
            return sendJson(res, 400, { error: 'device_id-parametri puuttuu.' });
          }
          return sendJson(
            res,
            200,
            storage.getPlugMonthlyEnergy(deviceId, months !== null ? months : 12)
          );
        }

        if (req.method === 'POST' && pathname === '/api/plug/toggle') {
          const body = await readJsonBody(req);
          if (!body.deviceId) {
            return sendJson(res, 400, { error: 'deviceId puuttuu.' });
          }
          const targetState = typeof body.isOn === 'boolean' ? body.isOn : undefined;

          if (storage.getMode() === 'live') {
            const client = createAqaraClientFromStorage(storage);
            const current = storage.getState().plugs.find((p) => p.id === body.deviceId);
            const nextState = targetState !== undefined ? targetState : !(current && current.isOn);
            await client.setPlugState(body.deviceId, nextState);
            const updatedPlug = storage.togglePlug(body.deviceId, nextState);
            return sendJson(res, 200, { plug: updatedPlug, state: storage.getState() });
          }

          const updatedPlug = storage.togglePlug(body.deviceId, targetState);
          return sendJson(res, 200, { plug: updatedPlug, state: storage.getState() });
        }

        if (req.method === 'POST' && pathname === '/api/alerts/settings') {
          const body = await readJsonBody(req);
          const next = storage.updateAlertSettings(body);
          return sendJson(res, 200, { alertSettings: next, state: storage.getState() });
        }

        if (req.method === 'POST' && pathname === '/api/devices/save') {
          const body = await readJsonBody(req);
          const device = storage.saveDevice(body);
          return sendJson(res, 200, { device, state: storage.getState() });
        }

        if (req.method === 'POST' && pathname === '/api/devices/delete') {
          const body = await readJsonBody(req);
          if (!body.id) {
            return sendJson(res, 400, { error: 'id puuttuu.' });
          }
          storage.deleteDevice(body.id);
          return sendJson(res, 200, { ok: true, state: storage.getState() });
        }

        if (req.method === 'POST' && pathname === '/api/simulate-step') {
          const state = storage.simulateStep();
          return sendJson(res, 200, state);
        }

        if (req.method === 'POST' && pathname === '/api/mode') {
          const body = await readJsonBody(req);
          const nextMode = storage.setMode(body.mode);
          if (nextMode === 'live') {
            const cfg = storage.getAqaraConfig(false);
            if (cfg.appId && cfg.keyId && cfg.appKey && cfg.accessToken) {
              try {
                const prevCoverageByDevice = storage.getHistoryCoverageMap();
                await syncLiveDevices();
                backfillCloudHistory({ forceFull: false, prevCoverageByDevice }).catch(() => {});
              } catch (err) {
                storage.setSetting('lastSyncError', err.message);
              }
            }
          } else {
            // Reset back to demo data if switching back from partial live session without demo devices
            const devices = storage.getState().sensors;
            if (devices.length === 0) {
              storage.seedDemoDevicesAndHistory();
            } else if (!storage.getSetting('demo_varasto_seeded', false)) {
              storage.ensureDemoDeadBatterySensor();
            }
            storage.setSetting('lastSyncError', null);
          }
          return sendJson(res, 200, storage.getState());
        }

        if (req.method === 'POST' && pathname === '/api/aqara/config') {
          const body = await readJsonBody(req);
          storage.saveAqaraConfig(body);
          return sendJson(res, 200, {
            ok: true,
            aqaraConfig: storage.getAqaraConfig(true)
          });
        }

        if (req.method === 'POST' && pathname === '/api/aqara/auth-code') {
          const body = await readJsonBody(req);
          storage.saveAqaraConfig(body);
          const cfg = storage.getAqaraConfig(false);
          if (!cfg.account) {
            return sendJson(res, 400, { error: 'Syötä Aqara-tilisi sähköpostiosoite.' });
          }
          const client = createAqaraClientFromStorage(storage);
          await client.requestAuthCode(cfg.account, Number(body.accountType || 0), '1y');
          return sendJson(res, 200, {
            ok: true,
            message: `Vahvistuskoodi lähetetty osoitteeseen ${cfg.account}.`
          });
        }

        if (req.method === 'POST' && pathname === '/api/aqara/token') {
          const body = await readJsonBody(req);
          storage.saveAqaraConfig(body);
          const cfg = storage.getAqaraConfig(false);
          if (!cfg.account || !body.authCode) {
            return sendJson(res, 400, { error: 'Sähköposti ja vahvistuskoodi vaaditaan.' });
          }
          const client = createAqaraClientFromStorage(storage);
          await client.exchangeToken(cfg.account, String(body.authCode).trim(), Number(body.accountType || 0));
          storage.setMode('live');
          const state = await syncLiveDevices();
          backfillCloudHistory({ forceFull: true }).catch(() => {});
          return sendJson(res, 200, { ok: true, state });
        }

        if (req.method === 'POST' && pathname === '/api/sync') {
          if (storage.getMode() === 'live') {
            const prevCoverageByDevice = storage.getHistoryCoverageMap();
            await syncLiveDevices();
            let historyBackfill = null;
            try {
              historyBackfill = await backfillCloudHistory({
                forceFull: false,
                prevCoverageByDevice
              });
            } catch {
              // Keep live sync successful even if history backfill fails
            }
            const state = storage.getState();
            return sendJson(res, 200, { ...state, historyBackfill });
          }
          const state = storage.simulateStep();
          return sendJson(res, 200, state);
        }

        if (req.method === 'POST' && pathname === '/api/history/backfill') {
          const body = await readJsonBody(req);
          if (storage.getMode() !== 'live') {
            return sendJson(res, 400, {
              error: 'Pilvihistorian haku on käytettävissä vain Aqara Live -tilassa.'
            });
          }
          const result = await backfillCloudHistory({
            forceFull: body.forceFull !== false,
            sinceMs: body.sinceMs || null
          });
          return sendJson(res, 200, { ...result, state: storage.getState() });
        }

        return sendJson(res, 404, { error: 'API-reittiä ei löytynyt.' });
      }

      // Static file serving
      const safeRelPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(resolvedStaticDir, safeRelPath);
      if (!fullPath.startsWith(resolvedStaticDir)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }

      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        return res.end('Not found');
      }

      const ext = path.extname(fullPath).toLowerCase();
      const mimeType = MIME_TYPES[ext] || 'application/octet-stream';
      const content = fs.readFileSync(fullPath);
      res.writeHead(200, {
        'Content-Type': mimeType,
        'Cache-Control': 'no-cache'
      });
      return res.end(content);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Palvelinvirhe' });
    }
  });

  server.on('close', () => {
    if (pollTimer) clearInterval(pollTimer);
    storage.close();
  });

  return { server, storage };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 8080);
  const { server } = createAppServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Aqara Koti Dashboard käynnissä: http://localhost:${PORT}`);
  });
}

module.exports = {
  createAppServer
};
