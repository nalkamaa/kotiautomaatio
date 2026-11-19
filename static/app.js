(() => {
  const appState = {
    data: null,
    selectedSensorId: null,
    historyRange: '24h',
    showTemp: true,
    showHumidity: true,
    historyData: null,
    chartLayout: null
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTime(ts) {
    if (!ts) return '--:--:--';
    return new Date(ts).toLocaleTimeString('fi-FI', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function formatShortDateTime(ts, is7d) {
    const d = new Date(ts);
    if (is7d) {
      return d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric' }) +
        ' ' +
        d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || `Virhe (${res.status})`);
    }
    return json;
  }

  function renderTopbar(state) {
    const hub = state.hub;
    const hubBadge = document.getElementById('hub-badge');
    const hubText = document.getElementById('hub-badge-text');
    if (hub) {
      hubBadge.className = hub.online ? 'pill pill-success' : 'pill pill-danger';
      hubText.textContent = `${hub.name} • ${hub.online ? 'Yhdistetty (Zigbee 3.0)' : 'Offline'}`;
    } else {
      hubBadge.className = 'pill pill-neutral';
      hubText.textContent = state.mode === 'live' ? 'Odotetaan Aqara-yhteyttä' : 'Aqara Hub';
    }

    document.getElementById('last-updated').textContent = formatTime(state.lastUpdatedAt);

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });

    document.getElementById('btn-sync-label').textContent =
      state.mode === 'live' ? 'Päivitä laitteet' : 'Simuloi mittaus';

    const syncErrorBanner = document.getElementById('sync-error-banner');
    if (state.mode === 'live' && state.lastSyncError) {
      document.getElementById('sync-error-text').textContent =
        `Aqara Cloud -yhteysvirhe: ${state.lastSyncError}`;
      syncErrorBanner.classList.remove('hidden');
    } else {
      syncErrorBanner.classList.add('hidden');
    }
  }

  function renderAlerts(state) {
    const banner = document.getElementById('alerts-banner');
    const list = document.getElementById('alerts-list');
    const alerts = state.alerts || [];

    if (alerts.length === 0) {
      banner.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    banner.classList.remove('hidden');
    document.getElementById('alerts-banner-heading').textContent =
      `Aktiiviset huomautukset (${alerts.length})`;

    list.innerHTML = alerts
      .map(
        (a) => `<span class="alert-chip ${escapeHtml(a.severity)}">${escapeHtml(a.message)}</span>`
      )
      .join('');
  }

  function renderKpis(state) {
    const { summary } = state;
    const indoorSensors = state.sensors.filter((s) => !s.isOutdoor && s.temperature !== null);
    const minIndoor = indoorSensors.length
      ? Math.min(...indoorSensors.map((s) => s.temperature)).toFixed(1)
      : '--';
    const maxIndoor = indoorSensors.length
      ? Math.max(...indoorSensors.map((s) => s.temperature)).toFixed(1)
      : '--';

    document.getElementById('kpi-temp').textContent =
      summary.avgIndoorTemp !== null ? summary.avgIndoorTemp.toFixed(1) : '--.-';
    document.getElementById('kpi-temp-sub').textContent =
      indoorSensors.length ? `Vaihteluväli ${minIndoor}–${maxIndoor} °C` : 'Ei sisäantureita';

    document.getElementById('kpi-humidity').textContent =
      summary.avgIndoorHumidity !== null ? summary.avgIndoorHumidity.toFixed(1) : '--.-';
    const humStatus =
      summary.avgIndoorHumidity === null
        ? 'Ei tietoja'
        : summary.avgIndoorHumidity < 30
        ? 'Hieman kuiva huoneilma'
        : summary.avgIndoorHumidity > 60
        ? 'Korkea ilmankosteus'
        : 'Ihanteellinen sisäilma (30–60 %)';
    document.getElementById('kpi-humidity-sub').textContent = humStatus;

    document.getElementById('kpi-power').textContent = summary.totalPowerW.toFixed(1);
    document.getElementById('kpi-power-sub').textContent =
      `${summary.activePlugsCount} / ${summary.totalPlugsCount} päällä • Yht. ${summary.totalEnergyKwh.toFixed(2)} kWh`;

    document.getElementById('kpi-online').textContent =
      `${summary.onlineSensorsCount}/${summary.totalSensorsCount}`;
    document.getElementById('kpi-alerts-sub').textContent =
      summary.alertsCount === 0
        ? 'Kaikki arvot raja-arvojen sisällä'
        : `${summary.alertsCount} aktiivista huomautusta`;
  }

  function getFriendlyModelLabel(model = '') {
    const m = model.toLowerCase();
    if (m.includes('wleak')) return 'Vesivuotoanturi';
    if (m.includes('remote')) return 'Älypainike';
    if (m.includes('weather')) return 'Ilmanpaine-, kosteus- ja lämpötila-anturi';
    if (m.includes('sensor_ht') || m.includes('wsdcgq')) return 'Lämpötila- ja kosteusanturi';
    return model || 'Anturi';
  }

  function renderSensors(state) {
    const grid = document.getElementById('sensors-grid');
    document.getElementById('sensor-count-badge').textContent = `${state.sensors.length} anturia`;

    const climateSensors = state.sensors.filter((s) => s.temperature !== null);
    const defaultSensor = climateSensors[0] || state.sensors[0];

    if (!appState.selectedSensorId && defaultSensor) {
      appState.selectedSensorId = defaultSensor.id;
    } else if (
      appState.selectedSensorId &&
      !state.sensors.some((s) => s.id === appState.selectedSensorId) &&
      defaultSensor
    ) {
      appState.selectedSensorId = defaultSensor.id;
    }

    grid.innerHTML = state.sensors
      .map((sensor) => {
        const isSelected = sensor.id === appState.selectedSensorId;
        const isDeadBattery = !sensor.online || sensor.battery === 0 || Boolean(sensor.batteryDead);
        const lowBattery =
          !isDeadBattery && sensor.battery !== null && sensor.battery < state.alertSettings.minBattery;
        const humPct = sensor.humidity !== null ? Math.min(100, Math.max(0, sensor.humidity)) : 0;
        const modelLower = (sensor.model || '').toLowerCase();
        const isWleak = modelLower.includes('wleak');
        const isRemote = modelLower.includes('remote');
        const hasClimateData = sensor.temperature !== null;

        let statusBadge = isWleak
          ? '<span class="pill pill-success">Kuiva • OK</span>'
          : '<span class="pill pill-success">Normaali</span>';
        if (isDeadBattery) {
          statusBadge = '<span class="pill pill-danger">Paristo loppu</span>';
        } else if (sensor.alerts && sensor.alerts.length > 0) {
          const first = sensor.alerts[0];
          const cls = first.severity === 'danger' ? 'pill-danger' : 'pill-warning';
          const label =
            first.type === 'battery'
              ? 'Heikko paristo'
              : first.type === 'temp_high'
              ? 'Liian lämmin'
              : first.type === 'temp_low'
              ? 'Liian viileä'
              : first.type === 'offline'
              ? 'Offline'
              : 'Raja ylittyi';
          statusBadge = `<span class="pill ${cls}">${label}</span>`;
        }

        const batteryBadge = isDeadBattery
          ? '<span class="battery-pill dead">🪫 0% (Loppu)</span>'
          : `<span class="battery-pill ${lowBattery ? 'low' : ''}">🔋 ${
              sensor.battery !== null ? `${sensor.battery}%` : '--'
            }</span>`;

        const subtitle =
          sensor.room === sensor.name ? getFriendlyModelLabel(sensor.model) : sensor.name;

        const mainBodyHtml = !hasClimateData && (isWleak || isRemote)
          ? `
            <div class="sensor-temp-row">
              <div>
                ${isDeadBattery ? '<span class="stale-label">Ei yhteyttä (offline)</span>' : ''}
                <div style="font-size: 1.08rem; font-weight: 600; color: var(--text-primary); padding: 10px 0;">
                  ${isWleak ? '💧 Vesivuotoanturi' : '🔘 Älypainike'}
                </div>
              </div>
            </div>
          `
          : `
            <div class="sensor-temp-row">
              <div>
                ${isDeadBattery ? '<span class="stale-label">Viimeisin mittaus (offline)</span>' : ''}
                <div class="sensor-temp">
                  ${sensor.temperature !== null ? sensor.temperature.toFixed(1) : '--'}<span>°C</span>
                </div>
              </div>
              <div class="sensor-minmax">
                <div>24h min ${sensor.minTemp24h !== null ? sensor.minTemp24h.toFixed(1) : '--'}°</div>
                <div>24h max ${sensor.maxTemp24h !== null ? sensor.maxTemp24h.toFixed(1) : '--'}°</div>
              </div>
            </div>

            <div class="sensor-metrics">
              <div class="metric-line">
                <span>Ilmankosteus</span>
                <strong>${sensor.humidity !== null ? `${sensor.humidity.toFixed(1)} %` : '--'}</strong>
              </div>
              <div class="humidity-bar-track">
                <div class="humidity-bar-fill" style="width: ${humPct}%"></div>
              </div>
              <div class="metric-line">
                <span>Ilmanpaine</span>
                <strong>${sensor.pressure !== null ? `${sensor.pressure.toFixed(1)} hPa` : '--'}</strong>
              </div>
            </div>
          `;

        return `
          <article class="sensor-card ${isSelected ? 'selected' : ''} ${isDeadBattery ? 'dead-battery' : ''}" data-sensor-id="${escapeHtml(sensor.id)}">
            <div class="sensor-card-top">
              <div>
                <div class="sensor-room">${escapeHtml(sensor.room)}</div>
                <div class="sensor-name">${escapeHtml(subtitle)}</div>
              </div>
              <div class="card-actions-inline">
                ${batteryBadge}
                <button type="button" class="sensor-edit-btn" data-edit-device="${escapeHtml(sensor.id)}" title="Muokkaa nimeä tai paristoa">✏️</button>
              </div>
            </div>

            ${mainBodyHtml}

            <div class="sensor-footer">
              <span style="color: var(--text-muted)">${escapeHtml(sensor.model)}</span>
              ${statusBadge}
            </div>
          </article>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-edit-device]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDeviceModalFor(btn.dataset.editDevice);
      });
    });

    grid.querySelectorAll('.sensor-card').forEach((card) => {
      card.addEventListener('click', () => {
        const clicked = appState.data?.sensors?.find((s) => s.id === card.dataset.sensorId);
        if (clicked && clicked.temperature === null) return;
        appState.selectedSensorId = card.dataset.sensorId;
        renderSensors(appState.data);
        renderChartSensorPills(appState.data);
        loadHistory();
      });
    });
  }

  function renderPlugs(state) {
    const list = document.getElementById('plugs-list');
    document.getElementById('plug-count-badge').textContent = `${state.plugs.length} pistorasiaa`;

    if (state.plugs.length === 0) {
      list.innerHTML = '<p class="panel-sub">Ei liitettyjä etäohjattavia pistorasioita.</p>';
      return;
    }

    list.innerHTML = state.plugs
      .map(
        (plug) => `
      <article class="plug-card ${plug.isOn ? 'is-on' : ''}">
        <div class="plug-header">
          <div>
            <div class="plug-title">${escapeHtml(plug.name)}</div>
            <div class="plug-meta">${escapeHtml(plug.room)} • ${escapeHtml(plug.model)}</div>
          </div>
          <div class="card-actions-inline">
            <button type="button" class="sensor-edit-btn" data-edit-plug="${escapeHtml(plug.id)}" title="Muokkaa nimeä">✏️</button>
            <button
              class="plug-toggle-btn ${plug.isOn ? 'on' : 'off'}"
              data-plug-id="${escapeHtml(plug.id)}"
              data-next-state="${!plug.isOn}"
            >
              <span>${plug.isOn ? '● PÄÄLLÄ' : '○ POIS'}</span>
            </button>
          </div>
        </div>

        <div class="plug-stats">
          <div class="plug-stat">
            <div class="plug-stat-label">Teho nyt</div>
            <div class="plug-stat-val">${plug.powerW.toFixed(1)} W</div>
          </div>
          <div class="plug-stat">
            <div class="plug-stat-label">Kulutus</div>
            <div class="plug-stat-val">${plug.energyKwh.toFixed(2)} kWh</div>
          </div>
          <div class="plug-stat">
            <div class="plug-stat-label">Jännite</div>
            <div class="plug-stat-val">${plug.voltageV.toFixed(0)} V</div>
          </div>
        </div>
      </article>
    `
      )
      .join('');

    list.querySelectorAll('[data-edit-plug]').forEach((btn) => {
      btn.addEventListener('click', () => openDeviceModalFor(btn.dataset.editPlug));
    });

    list.querySelectorAll('.plug-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const deviceId = btn.dataset.plugId;
        const isOn = btn.dataset.nextState === 'true';
        btn.disabled = true;
        try {
          const result = await apiFetch('/api/plug/toggle', {
            method: 'POST',
            body: JSON.stringify({ deviceId, isOn })
          });
          applyState(result.state);
          showToast(
            `${result.plug.name}: ${result.plug.isOn ? 'kytketty PÄÄLLE' : 'kytketty POIS'}`
          );
        } catch (err) {
          showToast(`Virhe ohjauksessa: ${err.message}`);
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  function renderChartSensorPills(state) {
    const container = document.getElementById('chart-sensor-pills');
    const chartSensors = state.sensors.filter((s) => s.temperature !== null);
    const selected = chartSensors.find((s) => s.id === appState.selectedSensorId) || chartSensors[0];
    if (selected && selected.id !== appState.selectedSensorId) {
      appState.selectedSensorId = selected.id;
    }
    document.getElementById('chart-selected-room').textContent = selected
      ? selected.room === selected.name
        ? selected.room
        : `${selected.room} (${selected.name})`
      : '--';

    container.innerHTML = chartSensors
      .map(
        (s) => `
        <button class="chip ${s.id === appState.selectedSensorId ? 'active' : ''}" data-chart-sensor="${escapeHtml(s.id)}">
          ${escapeHtml(s.room)}
        </button>
      `
      )
      .join('');

    container.querySelectorAll('[data-chart-sensor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.selectedSensorId = btn.dataset.chartSensor;
        renderSensors(appState.data);
        renderChartSensorPills(appState.data);
        loadHistory();
      });
    });
  }

  function renderChartStats(history) {
    const bar = document.getElementById('chart-stats-bar');
    const s = history?.stats || {};
    const labelRange = history?.range === '7d' ? '7 pv' : '24 h';
    bar.innerHTML = `
      <span class="stat-pill">Lämpötila (${labelRange}) min:<strong>${s.minTemp !== null ? `${s.minTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Keskiarvo:<strong>${s.avgTemp !== null ? `${s.avgTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Max:<strong>${s.maxTemp !== null ? `${s.maxTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Kosteus min–max:<strong>${s.minHumidity !== null ? `${s.minHumidity.toFixed(0)}–${s.maxHumidity.toFixed(0)} %` : '--'}</strong></span>
    `;
  }

  function drawHistoryChart() {
    const canvas = document.getElementById('history-canvas');
    const wrap = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (!width || !height) return;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const points = appState.historyData?.points || [];
    if (points.length < 2) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Ei vielä historiadataa valitulle anturille.', width / 2, height / 2);
      appState.chartLayout = null;
      return;
    }

    const pad = { top: 20, right: 54, bottom: 34, left: 52 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const minTs = points[0].timestamp;
    const maxTs = points[points.length - 1].timestamp;
    const tsSpan = Math.max(1, maxTs - minTs);

    const temps = points.map((p) => p.temperature).filter((v) => v !== null);
    const hums = points.map((p) => p.humidity).filter((v) => v !== null);

    const minT = temps.length ? Math.floor(Math.min(...temps) - 1) : 15;
    const maxT = temps.length ? Math.ceil(Math.max(...temps) + 1) : 26;
    const spanT = Math.max(2, maxT - minT);

    const minH = hums.length ? Math.max(0, Math.floor((Math.min(...hums) - 4) / 5) * 5) : 20;
    const maxH = hums.length ? Math.min(100, Math.ceil((Math.max(...hums) + 4) / 5) * 5) : 80;
    const spanH = Math.max(10, maxH - minH);

    const xOf = (ts) => pad.left + ((ts - minTs) / tsSpan) * plotW;
    const yTemp = (t) => pad.top + plotH - ((t - minT) / spanT) * plotH;
    const yHum = (h) => pad.top + plotH - ((h - minH) / spanH) * plotH;

    // Horizontal grid lines + left/right Y axis labels
    ctx.lineWidth = 1;
    ctx.font = '11px sans-serif';
    const gridSteps = 4;
    for (let i = 0; i <= gridSteps; i++) {
      const y = pad.top + (plotH * i) / gridSteps;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      if (appState.showTemp) {
        const valT = maxT - (spanT * i) / gridSteps;
        ctx.fillStyle = '#fb923c';
        ctx.textAlign = 'right';
        ctx.fillText(`${valT.toFixed(1)}°`, pad.left - 8, y + 4);
      }
      if (appState.showHumidity) {
        const valH = maxH - (spanH * i) / gridSteps;
        ctx.fillStyle = '#22d3ee';
        ctx.textAlign = 'left';
        ctx.fillText(`${Math.round(valH)}%`, pad.left + plotW + 8, y + 4);
      }
    }

    // X axis labels
    const is7d = appState.historyRange === '7d';
    const xTicks = 5;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    for (let i = 0; i <= xTicks; i++) {
      const ts = minTs + (tsSpan * i) / xTicks;
      const x = xOf(ts);
      const label = is7d
        ? new Date(ts).toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric' })
        : new Date(ts).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
      ctx.fillText(label, x, height - 10);
    }

    // Humidity line
    if (appState.showHumidity && hums.length >= 2) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (const p of points) {
        if (p.humidity === null) continue;
        const x = xOf(p.timestamp);
        const y = yHum(p.humidity);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Temperature line + area gradient
    if (appState.showTemp && temps.length >= 2) {
      ctx.save();
      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, 'rgba(251, 146, 60, 0.32)');
      grad.addColorStop(1, 'rgba(251, 146, 60, 0.0)');

      const validPts = points.filter((p) => p.temperature !== null);
      ctx.beginPath();
      validPts.forEach((p, idx) => {
        const x = xOf(p.timestamp);
        const y = yTemp(p.temperature);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.lineTo(xOf(validPts[validPts.length - 1].timestamp), pad.top + plotH);
      ctx.lineTo(xOf(validPts[0].timestamp), pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    appState.chartLayout = { pad, plotW, plotH, points, xOf, yTemp, yHum };
  }

  async function loadHistory() {
    if (!appState.selectedSensorId) return;
    try {
      const history = await apiFetch(
        `/api/history?device_id=${encodeURIComponent(appState.selectedSensorId)}&range=${appState.historyRange}`
      );
      appState.historyData = history;
      renderChartStats(history);
      drawHistoryChart();
    } catch (err) {
      showToast(`Historiavirhe: ${err.message}`);
    }
  }

  function applyState(state) {
    appState.data = state;
    renderTopbar(state);
    renderAlerts(state);
    renderKpis(state);
    renderSensors(state);
    renderPlugs(state);
    renderChartSensorPills(state);
    renderDeviceManagerList(state);
    populateFormsFromState(state);
  }

  function toggleSensorFieldsVisibility() {
    const isSensor = document.getElementById('dev-category').value === 'sensor';
    document.getElementById('dev-sensor-fields').classList.toggle('hidden', !isSensor);
  }

  function resetDeviceForm() {
    document.getElementById('dev-id').value = '';
    document.getElementById('dev-form-heading').textContent = 'Lisää uusi laite';
    document.getElementById('dev-category').value = 'sensor';
    document.getElementById('dev-category').disabled = false;
    document.getElementById('dev-room').value = '';
    document.getElementById('dev-name').value = '';
    document.getElementById('dev-batteryDead').checked = false;
    document.getElementById('dev-isOutdoor').checked = false;
    document.getElementById('dev-battery').value = '100';
    document.getElementById('dev-battery').disabled = false;
    document.getElementById('dev-temperature').value = '';
    document.getElementById('dev-humidity').value = '';
    toggleSensorFieldsVisibility();
  }

  function loadDeviceIntoForm(device, category) {
    document.getElementById('dev-id').value = device.id;
    document.getElementById('dev-form-heading').textContent = `Muokkaa: ${device.room} (${device.name})`;
    document.getElementById('dev-category').value = category;
    document.getElementById('dev-category').disabled = true;
    document.getElementById('dev-room').value = device.room || '';
    document.getElementById('dev-name').value = device.name || '';

    if (category === 'sensor') {
      const dead = !device.online || device.battery === 0 || Boolean(device.batteryDead);
      document.getElementById('dev-batteryDead').checked = dead;
      document.getElementById('dev-isOutdoor').checked = Boolean(device.isOutdoor);
      document.getElementById('dev-battery').value = device.battery ?? 100;
      document.getElementById('dev-battery').disabled = dead;
      document.getElementById('dev-temperature').value =
        device.temperature !== null && device.temperature !== undefined ? device.temperature : '';
      document.getElementById('dev-humidity').value =
        device.humidity !== null && device.humidity !== undefined ? device.humidity : '';
    }
    toggleSensorFieldsVisibility();
    renderDeviceManagerList(appState.data);
  }

  function openDeviceModalFor(deviceId) {
    const state = appState.data;
    if (!state) return;
    if (deviceId) {
      const sensor = state.sensors.find((s) => s.id === deviceId);
      if (sensor) {
        loadDeviceIntoForm(sensor, 'sensor');
        openModal('modal-devices');
        return;
      }
      const plug = state.plugs.find((p) => p.id === deviceId);
      if (plug) {
        loadDeviceIntoForm(plug, 'plug');
        openModal('modal-devices');
        return;
      }
    }
    resetDeviceForm();
    renderDeviceManagerList(state);
    openModal('modal-devices');
  }

  function renderDeviceManagerList(state) {
    const container = document.getElementById('device-manager-list');
    if (!container || !state) return;
    const currentEditId = document.getElementById('dev-id').value;

    const allItems = [
      ...state.sensors.map((s) => ({ ...s, category: 'sensor' })),
      ...state.plugs.map((p) => ({ ...p, category: 'plug' }))
    ];

    container.innerHTML = allItems
      .map((item) => {
        const isDead = item.category === 'sensor' && (!item.online || item.battery === 0 || item.batteryDead);
        const typeLabel =
          item.category === 'plug'
            ? 'Pistorasia'
            : isDead
            ? 'Anturi • 🪫 Paristo loppu'
            : `Anturi • 🔋 ${item.battery ?? '--'}%`;

        return `
          <div class="device-manager-item ${item.id === currentEditId ? 'active' : ''}">
            <div class="device-manager-info">
              <div class="device-manager-room">${escapeHtml(item.room)}</div>
              <div class="device-manager-sub">${escapeHtml(item.name)} • ${typeLabel}</div>
            </div>
            <div class="device-manager-btns">
              <button type="button" class="btn btn-secondary btn-sm" data-mgr-edit="${escapeHtml(item.id)}">Muokkaa</button>
              <button type="button" class="btn-danger-sm" data-mgr-delete="${escapeHtml(item.id)}">Poista</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-mgr-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openDeviceModalFor(btn.dataset.mgrEdit));
    });

    container.querySelectorAll('[data-mgr-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.mgrDelete;
        try {
          const res = await apiFetch('/api/devices/delete', {
            method: 'POST',
            body: JSON.stringify({ id })
          });
          if (document.getElementById('dev-id').value === id) {
            resetDeviceForm();
          }
          applyState(res.state);
          await loadHistory();
          showToast('Laite poistettu.');
        } catch (err) {
          showToast(`Virhe poistettaessa: ${err.message}`);
        }
      });
    });
  }

  function populateFormsFromState(state) {
    if (state.alertSettings) {
      document.getElementById('input-minTemp').value = state.alertSettings.minTemp;
      document.getElementById('input-maxTemp').value = state.alertSettings.maxTemp;
      document.getElementById('input-minHumidity').value = state.alertSettings.minHumidity;
      document.getElementById('input-maxHumidity').value = state.alertSettings.maxHumidity;
      document.getElementById('input-minBattery').value = state.alertSettings.minBattery;
    }
    if (state.aqaraConfig) {
      document.getElementById('aqara-region').value = state.aqaraConfig.region || 'eu';
      document.getElementById('aqara-account').value = state.aqaraConfig.account || '';
      document.getElementById('aqara-appId').value = state.aqaraConfig.appId || '';
      document.getElementById('aqara-keyId').value = state.aqaraConfig.keyId || '';
    }
  }

  async function refreshAll() {
    const state = await apiFetch('/api/state');
    applyState(state);
    await loadHistory();
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function bindEvents() {
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mode = btn.dataset.mode;
        try {
          const state = await apiFetch('/api/mode', {
            method: 'POST',
            body: JSON.stringify({ mode })
          });
          applyState(state);
          await loadHistory();
          showToast(mode === 'live' ? 'Aqara Cloud Live -tila käytössä' : 'Demotila käytössä');
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    document.getElementById('btn-sync').addEventListener('click', async () => {
      try {
        const state = await apiFetch('/api/sync', { method: 'POST' });
        applyState(state);
        await loadHistory();
        showToast(state.mode === 'live' ? 'Laitetiedot päivitetty Aqara Cloudista' : 'Uusi mittaus generoitu');
      } catch (err) {
        showToast(`Päivitysvirhe: ${err.message}`);
      }
    });

    document.getElementById('btn-open-devices').addEventListener('click', () => openDeviceModalFor(null));
    document.getElementById('btn-add-device').addEventListener('click', () => openDeviceModalFor(null));
    document.getElementById('btn-new-device-reset').addEventListener('click', () => {
      resetDeviceForm();
      renderDeviceManagerList(appState.data);
    });
    document.getElementById('btn-reset-device-form').addEventListener('click', () => {
      resetDeviceForm();
      renderDeviceManagerList(appState.data);
    });
    document.getElementById('dev-category').addEventListener('change', toggleSensorFieldsVisibility);
    document.getElementById('dev-batteryDead').addEventListener('change', (e) => {
      const dead = e.target.checked;
      const batInput = document.getElementById('dev-battery');
      batInput.disabled = dead;
      if (dead) batInput.value = '0';
      else if (batInput.value === '0') batInput.value = '100';
    });

    document.getElementById('form-device').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('dev-id').value.trim();
      const category = document.getElementById('dev-category').value;
      const payload = {
        id: id || undefined,
        category,
        room: document.getElementById('dev-room').value.trim(),
        name: document.getElementById('dev-name').value.trim()
      };
      if (category === 'sensor') {
        const batteryDead = document.getElementById('dev-batteryDead').checked;
        payload.batteryDead = batteryDead;
        payload.online = !batteryDead;
        payload.isOutdoor = document.getElementById('dev-isOutdoor').checked;
        payload.battery = batteryDead ? 0 : Number(document.getElementById('dev-battery').value);
        const tempVal = document.getElementById('dev-temperature').value;
        const humVal = document.getElementById('dev-humidity').value;
        if (tempVal !== '') payload.temperature = Number(tempVal);
        if (humVal !== '') payload.humidity = Number(humVal);
      }

      try {
        const res = await apiFetch('/api/devices/save', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        applyState(res.state);
        if (res.device.category === 'sensor') {
          appState.selectedSensorId = res.device.id;
        }
        await loadHistory();
        resetDeviceForm();
        renderDeviceManagerList(res.state);
        showToast(`Laite '${res.device.name}' tallennettu.`);
      } catch (err) {
        showToast(`Virhe tallennuksessa: ${err.message}`);
      }
    });

    document.getElementById('btn-open-alerts').addEventListener('click', () => openModal('modal-alerts'));
    document.getElementById('btn-edit-alerts-inline').addEventListener('click', () => openModal('modal-alerts'));
    document.getElementById('btn-open-aqara').addEventListener('click', () => openModal('modal-aqara'));
    document.getElementById('btn-fix-live-config').addEventListener('click', () => openModal('modal-aqara'));

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Range & Metric buttons
    document.querySelectorAll('[data-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.historyRange = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach((b) =>
          b.classList.toggle('active', b.dataset.range === appState.historyRange)
        );
        loadHistory();
      });
    });

    document.getElementById('toggle-metric-temp').addEventListener('click', (e) => {
      appState.showTemp = !appState.showTemp;
      e.currentTarget.classList.toggle('active', appState.showTemp);
      drawHistoryChart();
    });

    document.getElementById('toggle-metric-hum').addEventListener('click', (e) => {
      appState.showHumidity = !appState.showHumidity;
      e.currentTarget.classList.toggle('active', appState.showHumidity);
      drawHistoryChart();
    });

    // Alert Settings Form
    document.getElementById('form-alerts').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        minTemp: Number(document.getElementById('input-minTemp').value),
        maxTemp: Number(document.getElementById('input-maxTemp').value),
        minHumidity: Number(document.getElementById('input-minHumidity').value),
        maxHumidity: Number(document.getElementById('input-maxHumidity').value),
        minBattery: Number(document.getElementById('input-minBattery').value)
      };
      try {
        const res = await apiFetch('/api/alerts/settings', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        applyState(res.state);
        closeModal('modal-alerts');
        showToast('Hälytysrajat tallennettu.');
      } catch (err) {
        showToast(`Virhe tallennuksessa: ${err.message}`);
      }
    });

    // Aqara API Settings
    const aqaraFeedback = document.getElementById('aqara-feedback');
    function showAqaraFeedback(msg, isError = false) {
      aqaraFeedback.textContent = msg;
      aqaraFeedback.className = `feedback-msg ${isError ? 'error' : ''}`;
      aqaraFeedback.classList.remove('hidden');
    }

    function collectAqaraPayload() {
      return {
        region: document.getElementById('aqara-region').value,
        account: document.getElementById('aqara-account').value.trim(),
        appId: document.getElementById('aqara-appId').value.trim(),
        keyId: document.getElementById('aqara-keyId').value.trim(),
        appKey: document.getElementById('aqara-appKey').value.trim(),
        accessToken: document.getElementById('aqara-accessToken').value.trim(),
        refreshToken: document.getElementById('aqara-refreshToken').value.trim()
      };
    }

    document.getElementById('form-aqara').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/aqara/config', {
          method: 'POST',
          body: JSON.stringify(collectAqaraPayload())
        });
        showAqaraFeedback('Aqara API -tunnukset tallennettu paikallisesti.');
      } catch (err) {
        showAqaraFeedback(err.message, true);
      }
    });

    document.getElementById('btn-send-auth-code').addEventListener('click', async () => {
      try {
        const res = await apiFetch('/api/aqara/auth-code', {
          method: 'POST',
          body: JSON.stringify(collectAqaraPayload())
        });
        showAqaraFeedback(res.message);
      } catch (err) {
        showAqaraFeedback(err.message, true);
      }
    });

    document.getElementById('btn-exchange-token').addEventListener('click', async () => {
      const authCode = document.getElementById('aqara-authCode').value.trim();
      try {
        const res = await apiFetch('/api/aqara/token', {
          method: 'POST',
          body: JSON.stringify({ ...collectAqaraPayload(), authCode })
        });
        applyState(res.state);
        await loadHistory();
        closeModal('modal-aqara');
        showToast('Yhdistetty Aqara Cloudiin! Laitteet päivitetty.');
      } catch (err) {
        showAqaraFeedback(err.message, true);
      }
    });

    // Canvas Tooltip & Resize
    const canvas = document.getElementById('history-canvas');
    const tooltip = document.getElementById('chart-tooltip');

    canvas.addEventListener('mousemove', (e) => {
      const layout = appState.chartLayout;
      if (!layout) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      if (mx < layout.pad.left || mx > layout.pad.left + layout.plotW) {
        tooltip.classList.add('hidden');
        return;
      }

      let nearest = layout.points[0];
      let bestDist = Infinity;
      for (const p of layout.points) {
        const d = Math.abs(layout.xOf(p.timestamp) - mx);
        if (d < bestDist) {
          bestDist = d;
          nearest = p;
        }
      }

      const px = layout.xOf(nearest.timestamp);
      tooltip.innerHTML = `
        <div class="chart-tooltip-time">${escapeHtml(formatShortDateTime(nearest.timestamp, appState.historyRange === '7d'))}</div>
        <div>Lämpötila: <strong>${nearest.temperature !== null ? `${nearest.temperature.toFixed(1)} °C` : '--'}</strong></div>
        <div>Kosteus: <strong>${nearest.humidity !== null ? `${nearest.humidity.toFixed(1)} %` : '--'}</strong></div>
        <div>Ilmanpaine: <strong>${nearest.pressure !== null ? `${nearest.pressure.toFixed(1)} hPa` : '--'}</strong></div>
      `;
      tooltip.classList.remove('hidden');

      const ttW = tooltip.offsetWidth || 150;
      const leftPos = px + ttW + 16 > rect.width ? px - ttW - 12 : px + 12;
      tooltip.style.left = `${Math.max(8, leftPos)}px`;
      tooltip.style.top = '14px';
    });

    canvas.addEventListener('mouseleave', () => {
      tooltip.classList.add('hidden');
    });

    window.addEventListener('resize', () => {
      drawHistoryChart();
    });
  }

  bindEvents();
  refreshAll().catch((err) => showToast(`Käynnistysvirhe: ${err.message}`));

  // Refresh view periodically every 30s
  setInterval(() => {
    refreshAll().catch(() => {});
  }, 30000);
})();
