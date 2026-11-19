const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { AqaraClient } = require('./aqara_client');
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

function createAppServer({ dbPath, staticDir, enableBackgroundPoll = true } = {}) {
  const storage = new DashboardStorage(dbPath);
  const resolvedStaticDir = path.resolve(staticDir || path.join(__dirname, 'static'));

  async function syncLiveDevices() {
    try {
      const client = createAqaraClientFromStorage(storage);
      const snapshot = await client.fetchLiveSnapshot();
      storage.applyLiveSnapshot(snapshot);
      return storage.getState();
    } catch (err) {
      storage.setSetting('lastSyncError', err.message || 'Synkronointivirhe');
      throw err;
    }
  }

  let pollTimer = null;
  if (enableBackgroundPoll) {
    const runPoll = async () => {
      try {
        if (storage.getMode() === 'live') {
          await syncLiveDevices();
        } else {
          storage.simulateStep();
        }
      } catch (err) {
        storage.setSetting('lastSyncError', err.message || 'Synkronointivirhe');
      }
    };
    if (storage.getMode() === 'live') {
      runPoll();
    }
    pollTimer = setInterval(runPoll, 60 * 1000);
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
          return sendJson(res, 200, storage.getHistory(deviceId, range));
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
                await syncLiveDevices();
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
          return sendJson(res, 200, { ok: true, state });
        }

        if (req.method === 'POST' && pathname === '/api/sync') {
          if (storage.getMode() === 'live') {
            const state = await syncLiveDevices();
            return sendJson(res, 200, state);
          }
          const state = storage.simulateStep();
          return sendJson(res, 200, state);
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
      res.writeHead(200, { 'Content-Type': mimeType });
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
