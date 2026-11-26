const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  AqaraClient,
  computeSignature,
  normalizeBatteryLevel,
  aggregateHistoryRecords
} = require('./aqara_client');
const { createAppServer } = require('./server');
const { DashboardStorage } = require('./storage');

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

  // 2b. GET /api/history for smart plug (24h & 7d)
  const hp24Res = await fetch(`${baseUrl}/api/history?device_id=plug.olohuone&range=24h`);
  assert.equal(hp24Res.status, 200);
  const hp24 = await hp24Res.json();
  assert.equal(hp24.range, '24h');
  assert.ok(hp24.points.length >= 90);
  assert.equal(typeof hp24.stats.maxPowerW, 'number');
  assert.equal(typeof hp24.stats.energyDeltaKwh, 'number');
  assert.equal(typeof hp24.stats.onPercent, 'number');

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

  // 7. POST /api/history/backfill returns 400 cleanly in demo mode
  const bfDemoRes = await fetch(`${baseUrl}/api/history/backfill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forceFull: true })
  });
  assert.equal(bfDemoRes.status, 400);
});

test('aggregateHistoryRecords ryhmittelee Zigbee-raportit ja skaalaa arvot oikein', () => {
  const baseTs = 1795108594799;
  const raw = [
    // Newest burst (identical timestamp)
    { timeStamp: baseTs + 3000000, resourceId: '0.3.85', value: '98910' },
    { timeStamp: baseTs + 3000000, resourceId: '0.2.85', value: '9124' },
    { timeStamp: baseTs + 3000000, resourceId: '0.1.85', value: '82' },
    // Older burst (6-13ms apart, duplicate pressure where later value wins)
    { timeStamp: baseTs + 13, resourceId: '0.3.85', value: '98910' },
    { timeStamp: baseTs + 7, resourceId: '0.3.85', value: '98870' },
    { timeStamp: baseTs, resourceId: '0.2.85', value: '9110' },
    { timeStamp: baseTs + 2, resourceId: '0.1.85', value: '2235' }
  ];

  const points = aggregateHistoryRecords(raw);
  assert.equal(points.length, 2);
  assert.equal(points[0].temperature, 22.4);
  assert.equal(points[0].humidity, 91.1);
  assert.equal(points[0].pressure, 989.1);
  assert.equal(points[1].temperature, 0.8);
  assert.equal(points[1].humidity, 91.2);
  assert.equal(points[1].pressure, 989.1);
  assert.ok(points[0].timestamp < points[1].timestamp);
});

test('DashboardStorage.mergeCloudHistory poistaa duplikaatit ja täydentää puuttuvat sarakkeet', (t) => {
  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  const devId = 'sensor.test_cloud_merge';
  const now = Date.now();
  const firstBatch = [
    { timestamp: now - 3600_000, temperature: 21.1, humidity: 43.0, pressure: null },
    { timestamp: now - 1800_000, temperature: 21.4, humidity: 42.5, pressure: 1012.3 }
  ];

  const r1 = storage.mergeCloudHistory(devId, firstBatch);
  assert.equal(r1.inserted, 2);
  assert.equal(r1.updated, 0);

  // Re-merging within 30s deduplicates, fills missing pressure, and inserts 1 new point
  const secondBatch = [
    { timestamp: now - 3600_000 + 5000, temperature: 21.1, humidity: 43.0, pressure: 1011.8 },
    { timestamp: now - 1800_000 - 4000, temperature: 21.4, humidity: 42.5, pressure: 1012.3 },
    { timestamp: now - 600_000, temperature: 21.7, humidity: 42.0, pressure: 1012.6 }
  ];

  const r2 = storage.mergeCloudHistory(devId, secondBatch);
  assert.equal(r2.inserted, 1);
  assert.equal(r2.updated, 1);

  const coverage = storage.getHistoryCoverage(devId);
  assert.equal(coverage.count, 3);
  const hist = storage.getHistory(devId, '24h');
  assert.equal(hist.points[0].pressure, 1011.8);
});

test('aggregateHistoryRecords ja mergeCloudHistory käsittelevät pistorasian teho-, energia- ja kytkinhistorian', (t) => {
  const baseTs = Date.now() - 2 * 60 * 60 * 1000;
  const raw = [
    { timeStamp: baseTs, resourceId: '0.12.85', value: '48.500000' },
    { timeStamp: baseTs + 5, resourceId: '0.13.85', value: '1527723.125000' },
    { timeStamp: baseTs + 8, resourceId: '4.1.85', value: '1' },
    { timeStamp: baseTs + 3600_000, resourceId: '0.12.85', value: '0.000000' },
    { timeStamp: baseTs + 3600_000, resourceId: '0.13.85', value: '1527823.125000' },
    { timeStamp: baseTs + 3600_000, resourceId: '4.1.85', value: '0' }
  ];

  const points = aggregateHistoryRecords(raw);
  assert.equal(points.length, 2);
  assert.equal(points[0].powerW, 48.5);
  assert.equal(points[0].energyKwh, 1527.723);
  assert.equal(points[0].isOn, true);
  assert.equal(points[1].powerW, 0);
  assert.equal(points[1].energyKwh, 1527.823);
  assert.equal(points[1].isOn, false);

  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  const plugId = 'plug.cloud_test';
  const r1 = storage.mergeCloudHistory(plugId, points);
  assert.equal(r1.inserted, 2);
  const r2 = storage.mergeCloudHistory(plugId, points);
  assert.equal(r2.inserted, 0);

  const hist = storage.getHistory(plugId, '24h');
  assert.equal(hist.points.length, 2);
  assert.equal(hist.stats.maxPowerW, 48.5);
  assert.equal(hist.stats.energyDeltaKwh, 0.1);
  assert.equal(hist.stats.onPercent, 50);
  assert.equal(hist.stats.switchCount, 1);
});

test('normalizeBatteryLevel muuntaa millivoltit (CR2032) ja prosentit oikein', () => {
  assert.equal(normalizeBatteryLevel(null), null);
  assert.equal(normalizeBatteryLevel(0), 0);
  assert.equal(normalizeBatteryLevel(85), 85);
  assert.equal(normalizeBatteryLevel(3275), 100);
  assert.equal(normalizeBatteryLevel(3005), 100);
  assert.equal(normalizeBatteryLevel(2925), 70);
  assert.equal(normalizeBatteryLevel(2835), 41);
  assert.equal(normalizeBatteryLevel(2815), 35);
  assert.equal(normalizeBatteryLevel(2700), 1);
});

test('AqaraClient.fetchLiveSnapshot selvittää huonenimet query.position.info-kutsulla ja tallentaa lastReportAt', async () => {
  const client = new AqaraClient({
    region: 'eu',
    appId: 'app',
    keyId: 'key',
    appKey: 'secret',
    accessToken: 'token'
  });

  client.callIntent = async (intent, data) => {
    if (intent === 'query.device.info') {
      return {
        totalCount: 4,
        data: [
          {
            did: 'lumi1.hub',
            model: 'lumi.gateway.aeu01',
            deviceName: 'Aqara Hub M1S',
            positionId: 'real2.eteinen',
            state: 1,
            firmwareVersion: '4.5.20'
          },
          {
            did: 'lumi.makkari',
            model: 'lumi.sensor_ht.v1',
            deviceName: 'Makkari',
            positionId: 'real2.mt_makuuhuone',
            state: 1
          },
          {
            did: 'lumi.default_room_dev',
            model: 'lumi.sensor_ht.v1',
            deviceName: 'Vierashuone',
            positionId: 'real2.default',
            state: 0
          },
          {
            did: 'lumi.plug1',
            model: 'lumi.plug.maeu01',
            deviceName: 'Outlet',
            positionId: 'real2.varasto',
            state: 1
          }
        ]
      };
    }
    if (intent === 'query.position.info' && !data.parentPositionId) {
      return {
        totalCount: 1,
        data: [{ positionId: 'real1.home', positionName: 'Niilolandia' }]
      };
    }
    if (intent === 'query.position.info' && data.parentPositionId === 'real1.home') {
      return {
        totalCount: 4,
        data: [
          { positionId: 'real2.eteinen', positionName: 'Eteinen' },
          { positionId: 'real2.mt_makuuhuone', positionName: 'M&T makuuhuone' },
          { positionId: 'real2.default', positionName: 'Default Room' },
          { positionId: 'real2.varasto', positionName: 'Toimiston varasto' }
        ]
      };
    }
    if (intent === 'query.resource.value') {
      return [
        { subjectId: 'lumi.makkari', resourceId: '0.1.85', value: '2110', timeStamp: 1795190000000 },
        { subjectId: 'lumi.makkari', resourceId: '0.2.85', value: '4450', timeStamp: 1795190000000 },
        { subjectId: 'lumi.makkari', resourceId: '8.0.2008', value: '3275', timeStamp: 1795190000000 },
        { subjectId: 'lumi.default_room_dev', resourceId: '0.1.85', value: '1950', timeStamp: 1795000000000 },
        { subjectId: 'lumi.plug1', resourceId: '4.1.85', value: '0', timeStamp: 1795190000000 }
      ];
    }
    throw new Error(`Unexpected intent: ${intent}`);
  };

  const snap = await client.fetchLiveSnapshot();
  assert.equal(snap.hub.room, 'Eteinen');

  const makkari = snap.sensors.find((s) => s.id === 'lumi.makkari');
  assert.equal(makkari.room, 'M&T makuuhuone');
  assert.equal(makkari.name, 'Makkari');
  assert.equal(makkari.battery, 100);
  assert.equal(makkari.lastReportAt, 1795190000000);

  const fallbackDev = snap.sensors.find((s) => s.id === 'lumi.default_room_dev');
  assert.equal(fallbackDev.room, 'Vierashuone');
  assert.equal(fallbackDev.online, false);
  assert.equal(fallbackDev.battery, 0);
  assert.equal(fallbackDev.lastReportAt, 1795000000000);

  assert.equal(snap.plugs[0].room, 'Toimiston varasto');
  assert.equal(snap.plugs[0].name, 'Outlet');
});

test('DashboardStorage.applyLiveSnapshot ei kirjoita valehistoriaa offline-antureille ja getHistoryCoverageMap säilyttää edeltävän kattavuuden', (t) => {
  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  const oldTs = Date.now() - 12 * 60 * 60 * 1000;
  storage.mergeCloudHistory('lumi.online', [{ timestamp: oldTs, temperature: 21.0, humidity: 42.0, pressure: null }]);
  const beforeMap = storage.getHistoryCoverageMap();
  assert.equal(beforeMap.get('lumi.online').maxTimestamp, oldTs);

  const offlineReportTs = Date.now() - 48 * 60 * 60 * 1000;
  storage.applyLiveSnapshot({
    hub: { id: 'lumi1.hub', name: 'Hub', room: 'Eteinen', model: 'lumi.gateway.aeu01', online: true },
    sensors: [
      {
        id: 'lumi.online',
        name: 'Makkari',
        room: 'M&T makuuhuone',
        model: 'lumi.sensor_ht.v1',
        online: true,
        batteryDead: false,
        isOutdoor: false,
        temperature: 21.3,
        humidity: 44.0,
        pressure: null,
        battery: 100,
        lastReportAt: Date.now()
      },
      {
        id: 'lumi.offline',
        name: 'Sauna',
        room: 'Sauna',
        model: 'lumi.sensor_ht.v1',
        online: false,
        batteryDead: true,
        isOutdoor: true,
        temperature: 25.0,
        humidity: 47.0,
        pressure: null,
        battery: 0,
        lastReportAt: offlineReportTs
      }
    ],
    plugs: []
  });

  assert.equal(storage.getHistoryCoverage('lumi.online').count, 2);
  assert.equal(storage.getHistoryCoverage('lumi.offline').count, 0);
  // Pre-sync snapshot map still points to oldTs so startup backfill covers the 12h gap
  assert.equal(beforeMap.get('lumi.online').maxTimestamp, oldTs);

  const state = storage.getState();
  const offlineSensor = state.sensors.find((s) => s.id === 'lumi.offline');
  assert.equal(offlineSensor.updatedAt, offlineReportTs);
});

test('Live-tilassa poistettu laite pysyy piilossa synkronoinnin yli, mutta palaa uudelleenparituksessa', (t) => {
  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  storage.setMode('live');
  const oldCreateTime = Date.now() - 365 * 24 * 60 * 60 * 1000;
  const makeSnapshot = (createTime, online = false) => ({
    hub: { id: 'lumi1.hub', name: 'Hub', room: 'Eteinen', model: 'lumi.gateway.aeu01', online: true },
    sensors: [
      {
        id: 'lumi.keep',
        name: 'Olohuone',
        room: 'Olohuone',
        model: 'lumi.sensor_ht.v1',
        online: true,
        batteryDead: false,
        isOutdoor: false,
        temperature: 21.5,
        humidity: 42.0,
        pressure: null,
        battery: 80,
        lastReportAt: Date.now(),
        createTime: oldCreateTime
      },
      {
        id: 'lumi.removed',
        name: 'Niilon huone',
        room: 'Niilon huone',
        model: 'lumi.weather.v1',
        online,
        batteryDead: !online,
        isOutdoor: false,
        temperature: 22.0,
        humidity: 60.0,
        pressure: 1002.0,
        battery: online ? 100 : 0,
        lastReportAt: oldCreateTime,
        createTime
      }
    ],
    plugs: []
  });

  storage.applyLiveSnapshot(makeSnapshot(oldCreateTime, false));
  assert.equal(storage.getState().sensors.length, 2);

  // User deletes Niilon huone in dashboard
  storage.deleteDevice('lumi.removed');
  assert.equal(storage.getState().sensors.length, 1);

  // Next 60s cloud sync still returns the old device -> stays hidden
  storage.applyLiveSnapshot(makeSnapshot(oldCreateTime, false));
  assert.equal(storage.getState().sensors.length, 1);
  assert.equal(storage.getState().sensors[0].id, 'lumi.keep');

  // If the physical sensor is later re-paired (newer createTime) -> automatically reappears
  storage.applyLiveSnapshot(makeSnapshot(Date.now() + 5000, true));
  assert.equal(storage.getState().sensors.length, 2);
});

test('getHistoryGapStart ja /api/history täyttävät 24h aukon vaikka maxTimestamp olisi tuore', async (t) => {
  const dbPath = createTempDbPath();
  const now = Date.now();
  const hourMs = 60 * 60 * 1000;

  // Seed DB with old 7d..25h data and only last 45min of recent data (simulating sleep gap)
  const seedStorage = new DashboardStorage(dbPath);
  seedStorage.setMode('live');
  seedStorage.saveAqaraConfig({
    region: 'eu',
    appId: 'app',
    keyId: 'key',
    appKey: 'secret',
    accessToken: 'token'
  });
  seedStorage.applyLiveSnapshot({
    hub: { id: 'lumi1.hub', name: 'Hub', room: 'Eteinen', model: 'lumi.gateway.aeu01', online: true },
    sensors: [
      {
        id: 'lumi.olohuone',
        name: 'Olohuone',
        room: 'Olohuone',
        model: 'lumi.sensor_ht.v1',
        online: true,
        batteryDead: false,
        isOutdoor: false,
        temperature: 21.5,
        humidity: 44.0,
        pressure: null,
        battery: 90,
        lastReportAt: now
      }
    ],
    plugs: []
  });

  // Insert old points (7d..25h ago) and recent 45min points
  const oldPoints = [];
  for (let h = 160; h >= 25; h -= 1) {
    oldPoints.push({ timestamp: now - h * hourMs, temperature: 21.0, humidity: 43.0, pressure: null });
  }
  for (let m = 45; m >= 1; m -= 1) {
    oldPoints.push({ timestamp: now - m * 60 * 1000, temperature: 21.4, humidity: 44.0, pressure: null });
  }
  seedStorage.mergeCloudHistory('lumi.olohuone', oldPoints);

  const gapStart = seedStorage.getHistoryGapStart('lumi.olohuone', 24 * hourMs, 2 * hourMs);
  assert.ok(gapStart !== null && gapStart <= now - 24 * hourMs);
  seedStorage.close();

  const fetchedRanges = [];
  const fakeClient = {
    hasCredentials: () => true,
    hasToken: () => true,
    fetchClimateHistoryForDevice: async (device, { startTime, endTime }) => {
      fetchedRanges.push({ deviceId: device.id, startTime, endTime });
      const pts = [];
      for (let h = 24; h >= 1; h -= 1) {
        pts.push({
          timestamp: now - h * hourMs,
          temperature: 20.5 + (h % 3) * 0.2,
          humidity: 42.0,
          pressure: null
        });
      }
      return pts;
    },
    fetchPlugHistoryForDevice: async () => []
  };

  const { server } = createAppServer({
    dbPath,
    enableBackgroundPoll: false,
    aqaraClientFactory: () => fakeClient
  });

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

  const histRes = await fetch(`${baseUrl}/api/history?device_id=lumi.olohuone&range=24h`);
  assert.equal(histRes.status, 200);
  const hist = await histRes.json();

  assert.equal(fetchedRanges.length, 1);
  assert.ok(fetchedRanges[0].startTime <= now - 24 * hourMs);
  // Span in 24h view should now be ~24 hours instead of 45 minutes
  const spanHours = (hist.points[hist.points.length - 1].timestamp - hist.points[0].timestamp) / hourMs;
  assert.ok(spanHours >= 23, `Expected >= 23h span, got ${spanHours.toFixed(2)}h`);
});

test('DashboardStorage.getSensorStats laskee kylmimmän/lämpimimmän päivän ja ääriarvot viikko/kuukausi/vuosi-jaksoilla', (t) => {
  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  const devId = 'sensor.takapiha_stats';
  const now = new Date();
  const localDayTs = (daysAgo, hour, minute = 0) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute, 0, 0).getTime();
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Seed points across week, month, and year boundaries:
  // - 2 days ago: cold average (-4.0 C avg: -5.0, -3.0)
  // - 1 day ago: warm average (2.0 C avg: 1.5, 2.5), plus one extreme spike/dip test
  // - 3 days ago: moderate average (-1.0 C avg: -7.2 single coldest reading in week, +5.2 single warmest reading in week)
  // - 15 days ago (within month, outside week): very warm average (12.0 C: 10.0, 14.0)
  // - 120 days ago (within year, outside month): very cold average (-14.5 C: -18.3, -10.7)
  // - 400 days ago (outside year): should be excluded
  const points = [
    { timestamp: localDayTs(400, 12), temperature: -30.0 },
    { timestamp: localDayTs(120, 6), temperature: -18.3 },
    { timestamp: localDayTs(120, 14), temperature: -10.7 },
    { timestamp: localDayTs(15, 10), temperature: 10.0 },
    { timestamp: localDayTs(15, 15), temperature: 14.0 },
    { timestamp: localDayTs(3, 4), temperature: -7.2 },
    { timestamp: localDayTs(3, 15), temperature: 5.2 },
    { timestamp: localDayTs(2, 8), temperature: -5.0 },
    { timestamp: localDayTs(2, 16), temperature: -3.0 },
    { timestamp: localDayTs(1, 9), temperature: 1.5 },
    { timestamp: localDayTs(1, 14), temperature: 2.5 }
  ];

  const insertStmt = storage.db.prepare(
    'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL)'
  );
  for (const p of points) {
    insertStmt.run(devId, p.timestamp, p.temperature);
  }
  // Also insert a row with NULL temperature to ensure it is ignored
  insertStmt.run(devId, localDayTs(1, 12), null);

  // 1. Week stats (and invalid period defaults to week)
  const weekStats = storage.getSensorStats(devId, 'week');
  assert.equal(weekStats.deviceId, devId);
  assert.equal(weekStats.period, 'week');
  assert.equal(weekStats.periodDays, 7);
  assert.equal(weekStats.sampleCount, 6);
  assert.equal(weekStats.dayCount, 3);
  assert.equal(weekStats.earliestTimestamp, localDayTs(3, 4));
  assert.equal(weekStats.latestTimestamp, localDayTs(1, 14));
  // Coldest day by avg is 2 days ago (-4.0 C), even though 3 days ago had the single coldest reading (-7.2 C)
  assert.deepEqual(weekStats.coldestDay, {
    date: fmtDate(localDayTs(2, 8)),
    avgTemp: -4.0,
    minTemp: -5.0,
    maxTemp: -3.0,
    sampleCount: 2
  });
  // Warmest day by avg is 1 day ago (2.0 C), even though 3 days ago had single warmest reading (5.2 C)
  assert.deepEqual(weekStats.warmestDay, {
    date: fmtDate(localDayTs(1, 9)),
    avgTemp: 2.0,
    minTemp: 1.5,
    maxTemp: 2.5,
    sampleCount: 2
  });
  assert.deepEqual(weekStats.coldestReading, {
    temperature: -7.2,
    timestamp: localDayTs(3, 4)
  });
  assert.deepEqual(weekStats.warmestReading, {
    temperature: 5.2,
    timestamp: localDayTs(3, 15)
  });

  const invalidPeriodStats = storage.getSensorStats(devId, 'invalid_period');
  assert.equal(invalidPeriodStats.period, 'week');
  assert.equal(invalidPeriodStats.periodDays, 7);
  assert.equal(invalidPeriodStats.sampleCount, 6);

  // 2. Month stats (includes 15 days ago)
  const monthStats = storage.getSensorStats(devId, 'month');
  assert.equal(monthStats.period, 'month');
  assert.equal(monthStats.periodDays, 30);
  assert.equal(monthStats.sampleCount, 8);
  assert.equal(monthStats.dayCount, 4);
  assert.equal(monthStats.warmestDay.avgTemp, 12.0);
  assert.equal(monthStats.warmestReading.temperature, 14.0);
  assert.equal(monthStats.coldestDay.avgTemp, -4.0);

  // 3. Year stats (includes 120 days ago, excludes 400 days ago)
  const yearStats = storage.getSensorStats(devId, 'year');
  assert.equal(yearStats.period, 'year');
  assert.equal(yearStats.periodDays, 365);
  assert.equal(yearStats.sampleCount, 10);
  assert.equal(yearStats.dayCount, 5);
  assert.equal(yearStats.coldestDay.avgTemp, -14.5);
  assert.equal(yearStats.coldestReading.temperature, -18.3);
  assert.equal(yearStats.warmestReading.temperature, 14.0);

  // 4. Empty sensor stats
  const emptyStats = storage.getSensorStats('sensor.nonexistent', 'month');
  assert.deepEqual(emptyStats, {
    deviceId: 'sensor.nonexistent',
    period: 'month',
    periodDays: 30,
    sampleCount: 0,
    dayCount: 0,
    earliestTimestamp: null,
    latestTimestamp: null,
    coldestDay: null,
    warmestDay: null,
    coldestReading: null,
    warmestReading: null
  });
});

test('DashboardStorage.getPlugMonthlyEnergy laskee kuukausikulutukset, nollaukset ja power_w-varalaskennan oikein', (t) => {
  const dbPath = createTempDbPath();
  const storage = new DashboardStorage(dbPath);
  t.after(() => {
    storage.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${dbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  const now = new Date();
  const monthTs = (monthsAgo, day, hour = 12, minute = 0) =>
    new Date(now.getFullYear(), now.getMonth() - monthsAgo, day, hour, minute, 0, 0).getTime();
  const monthKey = (monthsAgo) => {
    const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  const insertStmt = storage.db.prepare(
    'INSERT INTO sensor_history (device_id, timestamp, temperature, humidity, pressure, power_w, energy_kwh, is_on) VALUES (?, ?, NULL, NULL, NULL, ?, ?, ?)'
  );

  // Plug 1: multi-month energy_kwh deltas + pre-window reading + counter reset
  const plug1 = 'plug.monthly_delta_test';
  // Reading before 3-month window (4 months ago): 100.0 kWh
  insertStmt.run(plug1, monthTs(4, 25, 10), 50, 100.0, 1);
  // 2 months ago: 100.0 -> 104.5 (+4.5), then 104.5 -> 110.25 (+5.75) => total 10.25 kWh across 2 active days
  insertStmt.run(plug1, monthTs(2, 5, 10), 100, 104.5, 1);
  insertStmt.run(plug1, monthTs(2, 18, 15), 100, 110.25, 1);
  // 1 month ago: 110.25 -> 112.25 (+2.0), counter reset to 0.5 (ignored), then 0.5 -> 3.0 (+2.5) => total 4.50 kWh
  insertStmt.run(plug1, monthTs(1, 3, 10), 80, 112.25, 1);
  insertStmt.run(plug1, monthTs(1, 10, 10), 80, 0.5, 1);
  insertStmt.run(plug1, monthTs(1, 10, 18), 80, 3.0, 1);
  // Current month: 3.0 -> 5.75 (+2.75) => total 2.75 kWh
  insertStmt.run(plug1, monthTs(0, 1, 8), 60, 5.75, 1);

  const res1 = storage.getPlugMonthlyEnergy(plug1, 3);
  assert.equal(res1.deviceId, plug1);
  assert.equal(res1.currentMonth, monthKey(0));
  assert.equal(res1.months.length, 3);
  assert.equal(res1.months[0].month, monthKey(2));
  assert.equal(res1.months[0].energyKwh, 10.25);
  assert.equal(res1.months[0].hasData, true);
  assert.equal(res1.months[0].sampleCount, 2);
  assert.equal(res1.months[0].activeDays, 2);

  assert.equal(res1.months[1].month, monthKey(1));
  assert.equal(res1.months[1].energyKwh, 4.5);
  assert.equal(res1.months[1].sampleCount, 3);
  assert.equal(res1.months[1].activeDays, 2);

  assert.equal(res1.months[2].month, monthKey(0));
  assert.equal(res1.months[2].energyKwh, 2.75);
  assert.equal(res1.months[2].sampleCount, 1);
  assert.equal(res1.months[2].activeDays, 1);
  assert.equal(res1.totalEnergyKwh, 17.5);

  // Plug 2: legacy power_w fallback integration (energy_kwh = NULL) with 1h step cap
  const plug2 = 'plug.power_fallback_test';
  // 1000W at 10:00, 1000W at 10:30 (0.5h => 0.5 kWh), 500W at 14:30 (4h gap capped at 1h => 1.0 kWh), 0W at 15:30 (1h * 500W => 0.5 kWh)
  // Total = 2.0 kWh
  insertStmt.run(plug2, monthTs(0, 1, 10, 0), 1000, null, 1);
  insertStmt.run(plug2, monthTs(0, 1, 10, 30), 1000, null, 1);
  insertStmt.run(plug2, monthTs(0, 1, 14, 30), 500, null, 1);
  insertStmt.run(plug2, monthTs(0, 1, 15, 30), 0, null, 0);

  const res2 = storage.getPlugMonthlyEnergy(plug2, 6);
  assert.equal(res2.months.length, 6);
  const currM = res2.months[res2.months.length - 1];
  assert.equal(currM.month, monthKey(0));
  assert.equal(currM.energyKwh, 2.0);
  assert.equal(currM.hasData, true);
  assert.equal(currM.sampleCount, 4);
  assert.equal(currM.activeDays, 1);
  assert.equal(res2.months[0].hasData, false);
  assert.equal(res2.months[0].energyKwh, 0);

  // Clamping monthsCount (0 -> 1, 99 -> 24, default -> 12)
  assert.equal(storage.getPlugMonthlyEnergy(plug2, 0).months.length, 1);
  assert.equal(storage.getPlugMonthlyEnergy(plug2, 99).months.length, 24);
  assert.equal(storage.getPlugMonthlyEnergy(plug2).months.length, 12);

  // Demo plug should have realistic multi-month data seeded
  const demoPlugEnergy = storage.getPlugMonthlyEnergy('plug.olohuone', 12);
  assert.equal(demoPlugEnergy.months.length, 12);
  assert.ok(demoPlugEnergy.totalEnergyKwh > 10, `Expected demo plug total > 10 kWh, got ${demoPlugEnergy.totalEnergyKwh}`);
  assert.ok(demoPlugEnergy.months.filter((m) => m.hasData).length >= 5);
});

test('REST API: /api/sensor/stats ja /api/plug/monthly-energy validoivat parametrit ja palauttavat oikean rakenteen', async (t) => {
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

  // 400 when device_id missing
  const stats400 = await fetch(`${baseUrl}/api/sensor/stats`);
  assert.equal(stats400.status, 400);

  const plug400 = await fetch(`${baseUrl}/api/plug/monthly-energy`);
  assert.equal(plug400.status, 400);

  // GET /api/sensor/stats for seeded demo sensor
  for (const [period, expectedDays] of [
    ['week', 7],
    ['month', 30],
    ['year', 365]
  ]) {
    const res = await fetch(`${baseUrl}/api/sensor/stats?device_id=sensor.parveke&period=${period}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.deviceId, 'sensor.parveke');
    assert.equal(data.period, period);
    assert.equal(data.periodDays, expectedDays);
    assert.ok(data.sampleCount > 0);
    assert.ok(data.dayCount >= 1);
    assert.equal(typeof data.earliestTimestamp, 'number');
    assert.equal(typeof data.latestTimestamp, 'number');
    assert.equal(typeof data.coldestDay.avgTemp, 'number');
    assert.equal(typeof data.warmestDay.avgTemp, 'number');
    assert.equal(typeof data.coldestReading.temperature, 'number');
    assert.equal(typeof data.warmestReading.temperature, 'number');
    assert.ok(data.coldestReading.temperature <= data.warmestReading.temperature);
    assert.ok(data.coldestDay.avgTemp <= data.warmestDay.avgTemp);
  }

  // GET /api/plug/monthly-energy for seeded demo plug
  const plugRes = await fetch(`${baseUrl}/api/plug/monthly-energy?device_id=plug.olohuone&months=12`);
  assert.equal(plugRes.status, 200);
  const plugData = await plugRes.json();
  assert.equal(plugData.deviceId, 'plug.olohuone');
  assert.match(plugData.currentMonth, /^\d{4}-\d{2}$/);
  assert.equal(plugData.months.length, 12);
  assert.equal(plugData.months[11].month, plugData.currentMonth);
  assert.equal(typeof plugData.totalEnergyKwh, 'number');
  assert.ok(plugData.totalEnergyKwh > 0);
  assert.equal(plugData.months[11].hasData, true);
  assert.ok(plugData.months[11].sampleCount > 0);
  assert.ok(plugData.months[11].activeDays >= 1);
});
