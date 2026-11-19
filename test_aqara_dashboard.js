const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { computeSignature } = require('./aqara_client');
const { createAppServer } = require('./server');

function createTempDbPath() {
  return path.join(
    os.tmpdir(),
    `aqara-dashboard-test-${Date.now()}-${Math.random().toString(16).slice(2)}.db`
  );
}

test('computeSignature laskee Aqara Open Platform v3.0 MD5-allekirjoituksen oikein', () => {
  const params = {
    appId: 'App123',
    keyId: 'Key456',
    appKey: 'Secret789',
    accessToken: 'TokenABC',
    nonce: 'NonceXYZ',
    timestamp: '1700000000000'
  };
  const expectedRaw =
    'accesstoken=tokenabc&appid=app123&keyid=key456&nonce=noncEXYZ&time=1700000000000secret789'.toLowerCase();
  const expectedMd5 = crypto.createHash('md5').update(expectedRaw).digest('hex');

  assert.equal(computeSignature(params), expectedMd5);

  const withoutTokenRaw =
    'appid=app123&keyid=key456&nonce=noncEXYZ&time=1700000000000secret789'.toLowerCase();
  const withoutTokenMd5 = crypto.createHash('md5').update(withoutTokenRaw).digest('hex');
  assert.equal(computeSignature({ ...params, accessToken: '' }), withoutTokenMd5);
});

test('REST API: /api/state, /api/history, /api/plug/toggle, /api/alerts/settings ja /api/simulate-step', async (t) => {
  const dbPath = createTempDbPath();
  const { server } = createAppServer({ dbPath, enableBackgroundPoll: false });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  // 1. GET /api/state
  const stateRes = await fetch(`${baseUrl}/api/state`);
  assert.equal(stateRes.status, 200);
  const state = await stateRes.json();

  assert.equal(state.mode, 'demo');
  assert.equal(state.hub.name, 'Aqara Hub M1S');
  assert.equal(state.sensors.length, 6);
  assert.equal(state.plugs.length, 2);
  assert.ok(state.alerts.some((a) => a.deviceId === 'sensor.parveke' && a.type === 'battery'));
  assert.ok(state.alerts.some((a) => a.deviceId === 'sensor.varasto' && a.type === 'dead_battery'));

  // 2. GET /api/history (24h & 7d)
  const h24Res = await fetch(`${baseUrl}/api/history?device_id=sensor.olohuone&range=24h`);
  assert.equal(h24Res.status, 200);
  const h24 = await h24Res.json();
  assert.equal(h24.range, '24h');
  assert.ok(h24.points.length >= 90);
  assert.equal(typeof h24.stats.minTemp, 'number');

  const h7dRes = await fetch(`${baseUrl}/api/history?device_id=sensor.olohuone&range=7d`);
  assert.equal(h7dRes.status, 200);
  const h7d = await h7dRes.json();
  assert.equal(h7d.range, '7d');
  assert.ok(h7d.points.length >= 100);

  // 3. POST /api/plug/toggle
  const toggleOnRes = await fetch(`${baseUrl}/api/plug/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'plug.tyopiste', isOn: true })
  });
  assert.equal(toggleOnRes.status, 200);
  const toggleOnData = await toggleOnRes.json();
  assert.equal(toggleOnData.plug.isOn, true);
  assert.ok(toggleOnData.plug.powerW > 50);
  assert.equal(toggleOnData.state.summary.activePlugsCount, 2);

  const toggleOffRes = await fetch(`${baseUrl}/api/plug/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'plug.tyopiste', isOn: false })
  });
  assert.equal(toggleOffRes.status, 200);
  const toggleOffData = await toggleOffRes.json();
  assert.equal(toggleOffData.plug.isOn, false);
  assert.equal(toggleOffData.plug.powerW, 0);
  assert.equal(toggleOffData.state.summary.activePlugsCount, 1);

  // 4. POST /api/alerts/settings
  const alertsRes = await fetch(`${baseUrl}/api/alerts/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ maxTemp: 21.0 })
  });
  assert.equal(alertsRes.status, 200);
  const alertsData = await alertsRes.json();
  assert.equal(alertsData.alertSettings.maxTemp, 21.0);
  assert.ok(alertsData.state.alerts.some((a) => a.type === 'temp_high'));

  // 5. POST /api/simulate-step
  const simRes = await fetch(`${baseUrl}/api/simulate-step`, { method: 'POST' });
  assert.equal(simRes.status, 200);
  const simState = await simRes.json();
  assert.equal(simState.sensors.length, 6);

  // 6. POST /api/devices/save (rename existing + add dead-battery sensor) ja /api/devices/delete
  const renameRes = await fetch(`${baseUrl}/api/devices/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'sensor.olohuone',
      category: 'sensor',
      room: 'Tupa',
      name: 'Tuvan lämpötila-anturi'
    })
  });
  assert.equal(renameRes.status, 200);
  const renameData = await renameRes.json();
  assert.equal(renameData.device.room, 'Tupa');
  assert.equal(renameData.device.name, 'Tuvan lämpötila-anturi');

  const addDeadRes = await fetch(`${baseUrl}/api/devices/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'sensor',
      room: 'Autotalli',
      name: 'Autotallin anturi',
      batteryDead: true,
      temperature: 9.5,
      humidity: 68.0
    })
  });
  assert.equal(addDeadRes.status, 200);
  const addDeadData = await addDeadRes.json();
  assert.equal(addDeadData.device.online, false);
  assert.equal(addDeadData.device.battery, 0);
  assert.equal(addDeadData.state.sensors.length, 7);
  assert.ok(
    addDeadData.state.alerts.some((a) => a.deviceId === addDeadData.device.id && a.type === 'dead_battery')
  );

  const delRes = await fetch(`${baseUrl}/api/devices/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: addDeadData.device.id })
  });
  assert.equal(delRes.status, 200);
  const delData = await delRes.json();
  assert.equal(delData.state.sensors.length, 6);
});
