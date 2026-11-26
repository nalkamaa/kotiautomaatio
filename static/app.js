(() => {
  const THEME_STORAGE_KEY = 'aqara_theme';

  const appState = {
    data: null,
    selectedSensorId: null,
    sensorFilter: 'all',
    alertsExpanded: null,
    offlineExpanded: null,
    pendingDeleteId: null,
    detailDeviceId: null,
    mainChart: {
      range: '24h',
      showTemp: true,
      showHumidity: true,
      showPressure: false,
      showPower: true,
      showSwitch: true,
      historyData: null,
      layout: null,
      hoverIndex: null
    },
    detailChart: {
      range: '24h',
      showTemp: true,
      showHumidity: true,
      showPressure: false,
      showPower: true,
      showSwitch: true,
      historyData: null,
      layout: null,
      hoverIndex: null
    }
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function svgIcon(name, extraClass = '') {
    const cls = extraClass ? ` class="${extraClass}"` : '';
    const base = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    switch (name) {
      case 'thermometer':
        return `<svg${cls} ${base}><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/></svg>`;
      case 'sun':
        return `<svg${cls} ${base}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
      case 'droplet':
        return `<svg${cls} ${base}><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>`;
      case 'button':
        return `<svg${cls} ${base}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/></svg>`;
      case 'plug':
        return `<svg${cls} ${base}><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a6 6 0 0 1-12 0V8z"/></svg>`;
      case 'bolt':
        return `<svg${cls} ${base}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
      case 'wifiOff':
        return `<svg${cls} ${base}><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>`;
      case 'batteryFull':
        return `<svg${cls} ${base}><rect x="2" y="7" width="16" height="10" rx="2"/><line x1="22" y1="11" x2="22" y2="13"/><rect x="5" y="10" width="9" height="4" rx="0.5" fill="currentColor" stroke="none"/></svg>`;
      case 'batteryLow':
        return `<svg${cls} ${base}><rect x="2" y="7" width="16" height="10" rx="2"/><line x1="22" y1="11" x2="22" y2="13"/><rect x="5" y="10" width="3" height="4" rx="0.5" fill="currentColor" stroke="none"/></svg>`;
      case 'batteryDead':
        return `<svg${cls} ${base}><rect x="2" y="7" width="16" height="10" rx="2"/><line x1="22" y1="11" x2="22" y2="13"/><line x1="6" y1="5" x2="14" y2="19"/></svg>`;
      case 'edit':
        return `<svg${cls} ${base}><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
      case 'chevronRight':
        return `<svg${cls} ${base}><polyline points="9 18 15 12 9 6"/></svg>`;
      case 'chevronDown':
        return `<svg${cls} ${base}><polyline points="6 9 12 15 18 9"/></svg>`;
      case 'alertTriangle':
        return `<svg${cls} ${base}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
      case 'checkCircle':
        return `<svg${cls} ${base}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`;
      default:
        return '';
    }
  }

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function syncThemeUI() {
    const isDark = getTheme() === 'dark';
    const moon = document.getElementById('theme-icon-moon');
    const sun = document.getElementById('theme-icon-sun');
    const btn = document.getElementById('btn-theme-toggle');
    if (moon && sun) {
      moon.classList.toggle('hidden', isDark);
      sun.classList.toggle('hidden', !isDark);
    }
    if (btn) {
      const label = isDark ? 'Vaihda vaaleaan teemaan' : 'Vaihda tummaan teemaan';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }

  function setTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch (_) {
      // Ignore storage failures
    }
    syncThemeUI();
    drawChart('main');
    if (appState.detailDeviceId) {
      drawChart('detail');
    }
  }

  function formatTime(ts) {
    if (!ts) return '--:--:--';
    return new Date(ts).toLocaleTimeString('fi-FI', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function formatFullDateTime(ts) {
    if (!ts) return '--';
    return new Date(ts).toLocaleString('fi-FI', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatShortDateTime(ts, is7d) {
    const d = new Date(ts);
    if (is7d) {
      return (
        d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric' }) +
        ' ' +
        d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' })
      );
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

  function cleanAlertMessage(msg) {
    return String(msg ?? '').replace(/^(.+?)\s*\(\1\):/i, '$1:');
  }

  function hasBarometerData(sensor, history) {
    if (sensor && sensor.pressure !== null && sensor.pressure !== undefined) return true;
    return Boolean(history?.points?.some((p) => p.pressure !== null && p.pressure !== undefined));
  }

  /* Sensor classification helpers */
  function isSensorOffline(sensor) {
    return !sensor.online || sensor.battery === 0 || Boolean(sensor.batteryDead);
  }

  function isWleakSensor(sensor) {
    return (sensor.model || '').toLowerCase().includes('wleak');
  }

  function isRemoteSensor(sensor) {
    return (sensor.model || '').toLowerCase().includes('remote');
  }

  function isClimateSensor(sensor) {
    const m = (sensor.model || '').toLowerCase();
    if (m.includes('wleak') || m.includes('remote')) return false;
    return (
      sensor.temperature !== null ||
      m.includes('sensor_ht') ||
      m.includes('weather') ||
      m.includes('wsdcgq')
    );
  }

  function isSecuritySensor(sensor) {
    return !isClimateSensor(sensor);
  }

  function getFriendlyModelLabel(model = '') {
    const m = model.toLowerCase();
    if (m.includes('wleak')) return 'Vesivuotoanturi';
    if (m.includes('remote')) return 'Älypainike';
    if (m.includes('weather')) return 'Ilmanpaine-, kosteus- ja lämpötila-anturi';
    if (m.includes('sensor_ht') || m.includes('wsdcgq')) return 'Lämpötila- ja kosteusanturi';
    if (m.includes('plug') || m.includes('sp-euc')) return 'Etäohjattava pistorasia';
    return model || 'Anturi';
  }

  function getDeviceTypeLabel(device, category = 'sensor') {
    if (category === 'plug') return 'Etäohjattava pistorasia';
    if (isWleakSensor(device)) return 'Vesivuotoanturi';
    if (isRemoteSensor(device)) return 'Älypainike';
    if (device.isOutdoor) return 'Ulko- / aputilan lämpötila-anturi';
    if (isClimateSensor(device)) return 'Sisäilma-anturi';
    return 'Älyanturi';
  }

  function getHumidityComfortText(humidity) {
    if (humidity === null || humidity === undefined) return 'Ei mittausta';
    if (humidity < 30) return 'Kuiva huoneilma';
    if (humidity > 60) return 'Kostea huoneilma';
    return 'Ihanteellinen (30–60 %)';
  }

  function getSensorVisualMeta(sensor) {
    const offline = isSensorOffline(sensor);
    if (isWleakSensor(sensor)) {
      return {
        icon: 'droplet',
        tintClass: offline ? 'tint-red' : 'tint-cyan'
      };
    }
    if (isRemoteSensor(sensor)) {
      return {
        icon: 'button',
        tintClass: offline ? 'tint-red' : 'tint-blue'
      };
    }
    if (sensor.isOutdoor) {
      return {
        icon: 'sun',
        tintClass: offline ? 'tint-red' : 'tint-green'
      };
    }
    return {
      icon: 'thermometer',
      tintClass: offline ? 'tint-red' : 'tint-orange'
    };
  }

  function getSensorStatusInfo(sensor) {
    const offline = isSensorOffline(sensor);
    if (offline) {
      return {
        pillClass: 'pill-danger',
        label: sensor.battery === 0 || sensor.batteryDead ? 'Paristo loppu' : 'Offline'
      };
    }
    if (sensor.alerts && sensor.alerts.length > 0) {
      const first = sensor.alerts[0];
      const pillClass =
        first.severity === 'danger'
          ? 'pill-danger'
          : first.severity === 'info'
          ? 'pill-info'
          : 'pill-warning';
      const labelMap = {
        battery: 'Heikko paristo',
        temp_high: 'Liian lämmin',
        temp_low: 'Liian viileä',
        hum_high: 'Korkea kosteus',
        hum_low: 'Kuiva ilma',
        offline: 'Offline'
      };
      return {
        pillClass,
        label: labelMap[first.type] || 'Huomautus'
      };
    }
    if (isWleakSensor(sensor)) {
      return { pillClass: 'pill-success', label: 'Kuiva • OK' };
    }
    if (isRemoteSensor(sensor)) {
      return { pillClass: 'pill-success', label: 'Valmiustilassa' };
    }
    return { pillClass: 'pill-success', label: 'Normaali' };
  }

  /* Topbar, Alerts, KPIs */
  function renderTopbar(state) {
    const hub = state.hub;
    const hubBadge = document.getElementById('hub-badge');
    const hubText = document.getElementById('hub-badge-text');
    if (hub) {
      hubBadge.className = hub.online ? 'pill pill-success' : 'pill pill-danger';
      hubText.textContent = `${hub.name} • ${hub.online ? 'Yhdistetty' : 'Offline'}`;
    } else {
      hubBadge.className = 'pill pill-neutral';
      hubText.textContent = state.mode === 'live' ? 'Odotetaan Aqara-yhteyttä' : 'Paikallinen demotila';
    }

    document.getElementById('last-updated').textContent = formatTime(state.lastUpdatedAt);

    document.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });

    document.getElementById('btn-sync-label').textContent =
      state.mode === 'live' ? 'Päivitä' : 'Simuloi mittaus';

    const backfillBtn = document.getElementById('btn-backfill-history');
    if (backfillBtn) {
      backfillBtn.classList.toggle('hidden', state.mode !== 'live');
    }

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
    const heading = document.getElementById('alerts-banner-heading');
    const toggleBtn = document.getElementById('btn-alerts-toggle');
    const toggleText = document.getElementById('btn-alerts-toggle-text');
    const alerts = state.alerts || [];

    if (alerts.length === 0) {
      banner.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    banner.classList.remove('hidden');
    const uniqueDevices = new Set(alerts.map((a) => a.deviceId)).size;
    heading.textContent =
      uniqueDevices === 1
        ? '1 huomiota vaativa laite'
        : `${uniqueDevices} huomiota vaativaa laitetta`;

    const isExpanded =
      appState.alertsExpanded !== null ? appState.alertsExpanded : alerts.length <= 2;

    list.classList.toggle('hidden', !isExpanded);
    toggleBtn.setAttribute('aria-expanded', String(isExpanded));
    toggleText.textContent = isExpanded ? 'Piilota' : `Näytä kaikki (${alerts.length})`;

    list.innerHTML = alerts
      .map(
        (a) => `
          <button type="button" class="alert-chip ${escapeHtml(a.severity)}" data-alert-device="${escapeHtml(a.deviceId)}">
            <span class="alert-chip-dot" aria-hidden="true"></span>
            <span>${escapeHtml(cleanAlertMessage(a.message))}</span>
            ${svgIcon('chevronRight', 'alert-chip-chevron')}
          </button>
        `
      )
      .join('');

    list.querySelectorAll('[data-alert-device]').forEach((chip) => {
      chip.addEventListener('click', () => {
        openDeviceDetail(chip.dataset.alertDevice);
      });
    });
  }

  function renderKpis(state) {
    const { summary } = state;
    // Compute indoor min/max ONLY from ONLINE indoor climate sensors, matching backend avgIndoorTemp
    const onlineIndoorSensors = state.sensors.filter(
      (s) => !s.isOutdoor && s.online && s.temperature !== null
    );
    const minIndoor = onlineIndoorSensors.length
      ? Math.min(...onlineIndoorSensors.map((s) => s.temperature)).toFixed(1)
      : '--';
    const maxIndoor = onlineIndoorSensors.length
      ? Math.max(...onlineIndoorSensors.map((s) => s.temperature)).toFixed(1)
      : '--';

    document.getElementById('kpi-temp').textContent =
      summary.avgIndoorTemp !== null ? summary.avgIndoorTemp.toFixed(1) : '--.-';
    document.getElementById('kpi-temp-sub').textContent = onlineIndoorSensors.length
      ? `Vaihteluväli ${minIndoor}–${maxIndoor} °C`
      : 'Ei online-sisäantureita';

    document.getElementById('kpi-humidity').textContent =
      summary.avgIndoorHumidity !== null ? summary.avgIndoorHumidity.toFixed(1) : '--.-';
    const humStatus =
      summary.avgIndoorHumidity === null
        ? 'Ei mittaustietoja'
        : summary.avgIndoorHumidity < 30
        ? 'Hieman kuiva huoneilma'
        : summary.avgIndoorHumidity > 60
        ? 'Korkea ilmankosteus'
        : 'Ihanteellinen (30–60 %)';
    document.getElementById('kpi-humidity-sub').textContent = humStatus;

    document.getElementById('kpi-power').textContent = summary.totalPowerW.toFixed(1);
    document.getElementById('kpi-power-sub').textContent =
      `${summary.activePlugsCount} / ${summary.totalPlugsCount} päällä • ${summary.totalEnergyKwh.toFixed(2)} kWh`;

    document.getElementById('kpi-online').textContent =
      `${summary.onlineSensorsCount}/${summary.totalSensorsCount}`;
    document.getElementById('kpi-alerts-sub').textContent =
      summary.alertsCount === 0
        ? 'Kaikki rajojen sisällä'
        : `${summary.alertsCount} aktiivista huomautusta`;
  }

  /* Sensor Cards & Categorization */
  function buildSensorCardHtml(sensor, state) {
    const isSelected = sensor.id === appState.selectedSensorId;
    const isDeadBattery = isSensorOffline(sensor);
    const lowBattery =
      !isDeadBattery && sensor.battery !== null && sensor.battery < state.alertSettings.minBattery;
    const humPct = sensor.humidity !== null ? Math.min(100, Math.max(0, sensor.humidity)) : 0;
    const isWleak = isWleakSensor(sensor);
    const isRemote = isRemoteSensor(sensor);
    const hasClimateData = sensor.temperature !== null;
    const visual = getSensorVisualMeta(sensor);
    const statusInfo = getSensorStatusInfo(sensor);

    const batteryIcon = isDeadBattery
      ? svgIcon('batteryDead')
      : lowBattery
      ? svgIcon('batteryLow')
      : svgIcon('batteryFull');

    const batteryBadge = isDeadBattery
      ? `<span class="battery-pill dead">${batteryIcon}<span>0%</span></span>`
      : `<span class="battery-pill ${lowBattery ? 'low' : ''}">${batteryIcon}<span>${
          sensor.battery !== null ? `${sensor.battery}%` : '--'
        }</span></span>`;

    const hasDistinctName = Boolean(sensor.name && sensor.name !== sensor.room);
    const ariaSummary = hasDistinctName ? `${sensor.room} — ${sensor.name}` : sensor.room;

    let mainBodyHtml;
    if (!hasClimateData && (isWleak || isRemote)) {
      const stateTitle = isDeadBattery
        ? 'Ei yhteyttä (offline)'
        : isWleak
        ? 'Kuiva — ei vuotoa'
        : 'Yhdistetty — valmiustilassa';
      const stateSub = `Päivitetty ${formatTime(sensor.updatedAt)}`;
      const stateIconBg = isDeadBattery
        ? 'tint-red'
        : isWleak
        ? 'tint-cyan'
        : 'tint-blue';
      mainBodyHtml = `
        <div class="sensor-state-body">
          <div class="sensor-state-icon ${stateIconBg}">
            ${svgIcon(isDeadBattery ? 'wifiOff' : isWleak ? 'droplet' : 'button')}
          </div>
          <div>
            <div class="sensor-state-text">${stateTitle}</div>
            <div class="sensor-state-sub">${stateSub}</div>
          </div>
        </div>
      `;
    } else {
      const pressureRowHtml =
        sensor.pressure !== null && sensor.pressure !== undefined
          ? `
            <div class="metric-line">
              <span>Ilmanpaine</span>
              <strong>${sensor.pressure.toFixed(1)} hPa</strong>
            </div>
          `
          : '';
      mainBodyHtml = `
        <div class="sensor-temp-row">
          <div>
            ${isDeadBattery ? '<span class="stale-label">Viimeisin mittaus (offline)</span>' : ''}
            <div class="sensor-temp">
              ${sensor.temperature !== null ? sensor.temperature.toFixed(1) : '--'}<span>°C</span>
            </div>
          </div>
          <div class="sensor-minmax">
            <div>Min ${sensor.minTemp24h !== null ? sensor.minTemp24h.toFixed(1) : '--'}°</div>
            <div>Max ${sensor.maxTemp24h !== null ? sensor.maxTemp24h.toFixed(1) : '--'}°</div>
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
          ${pressureRowHtml}
        </div>
      `;
    }

    return `
      <article
        class="sensor-card ${isSelected ? 'selected' : ''} ${isDeadBattery ? 'dead-battery' : ''}"
        data-sensor-id="${escapeHtml(sensor.id)}"
        role="button"
        tabindex="0"
        aria-label="${escapeHtml(ariaSummary)}"
      >
        <div class="sensor-card-top">
          <div class="sensor-identity">
            <div class="device-mini-icon ${visual.tintClass}">
              ${svgIcon(visual.icon)}
            </div>
            <div class="sensor-title-wrap">
              <div class="sensor-room">${escapeHtml(sensor.room)}</div>
              ${hasDistinctName ? `<div class="sensor-name">${escapeHtml(sensor.name)}</div>` : ''}
            </div>
          </div>
          <div class="card-actions-inline">
            ${batteryBadge}
            <button type="button" class="card-icon-btn" data-edit-device="${escapeHtml(sensor.id)}" title="Muokkaa laitetta" aria-label="Muokkaa laitetta">
              ${svgIcon('edit')}
            </button>
          </div>
        </div>

        ${mainBodyHtml}

        <div class="sensor-footer">
          <span style="color: var(--text-muted)">${escapeHtml(getFriendlyModelLabel(sensor.model))}</span>
          <span class="sensor-footer-right">
            <span class="pill ${statusInfo.pillClass}">${statusInfo.label}</span>
            ${svgIcon('chevronRight', 'card-chevron')}
          </span>
        </div>
      </article>
    `;
  }

  function renderSensorFilterBar(sensors) {
    const bar = document.getElementById('sensors-filter-bar');
    const indoorAll = sensors.filter((s) => isClimateSensor(s) && !s.isOutdoor);
    const outdoorAll = sensors.filter((s) => isClimateSensor(s) && s.isOutdoor);
    const securityAll = sensors.filter((s) => isSecuritySensor(s));
    const offlineAll = sensors.filter((s) => isSensorOffline(s));

    if (appState.sensorFilter === 'offline' && offlineAll.length === 0) {
      appState.sensorFilter = 'all';
    }

    const tabs = [
      { id: 'all', label: 'Kaikki', count: sensors.length },
      { id: 'indoor', label: 'Sisäilma', count: indoorAll.length },
      { id: 'outdoor', label: 'Ulko & aputilat', count: outdoorAll.length },
      { id: 'security', label: 'Turva & ohjaus', count: securityAll.length }
    ];

    if (offlineAll.length > 0) {
      tabs.push({ id: 'offline', label: 'Offline', count: offlineAll.length, isDanger: true });
    }

    bar.innerHTML = tabs
      .map(
        (t) => `
          <button
            type="button"
            role="tab"
            aria-selected="${appState.sensorFilter === t.id}"
            class="filter-tab ${appState.sensorFilter === t.id ? 'active' : ''}"
            data-sensor-filter="${t.id}"
          >
            <span>${t.label}</span>
            <span class="filter-count ${t.isDanger ? 'danger' : ''}">${t.count}</span>
          </button>
        `
      )
      .join('');

    bar.querySelectorAll('[data-sensor-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.sensorFilter = btn.dataset.sensorFilter;
        renderSensors(appState.data);
      });
    });
  }

  function renderSensors(state) {
    const container = document.getElementById('sensors-grid');
    const sensors = state.sensors || [];
    document.getElementById('sensor-count-badge').textContent =
      sensors.length === 1 ? '1 anturi' : `${sensors.length} anturia`;

    const climateSensors = sensors.filter((s) => s.temperature !== null);
    const defaultSensor = climateSensors.find((s) => !isSensorOffline(s)) || climateSensors[0] || sensors[0];

    if (!appState.selectedSensorId && defaultSensor) {
      appState.selectedSensorId = defaultSensor.id;
    } else if (
      appState.selectedSensorId &&
      !sensors.some((s) => s.id === appState.selectedSensorId) &&
      !(state.plugs || []).some((p) => p.id === appState.selectedSensorId) &&
      defaultSensor
    ) {
      appState.selectedSensorId = defaultSensor.id;
    }

    renderSensorFilterBar(sensors);

    if (sensors.length === 0) {
      container.innerHTML = '<div class="empty-state">Ei liitettyjä antureita.</div>';
      return;
    }

    if (appState.sensorFilter === 'all') {
      const onlineIndoor = sensors.filter((s) => isClimateSensor(s) && !s.isOutdoor && !isSensorOffline(s));
      const onlineOutdoor = sensors.filter((s) => isClimateSensor(s) && s.isOutdoor && !isSensorOffline(s));
      const onlineSecurity = sensors.filter((s) => isSecuritySensor(s) && !isSensorOffline(s));
      const offlineList = sensors.filter((s) => isSensorOffline(s));

      const sections = [];

      if (onlineIndoor.length > 0) {
        sections.push(`
          <div class="sensor-subsection">
            <div class="subsection-header">
              <div class="subsection-title">
                <span>Sisäilma</span>
                <span class="subsection-count">${onlineIndoor.length}</span>
              </div>
            </div>
            <div class="sensors-grid">
              ${onlineIndoor.map((s) => buildSensorCardHtml(s, state)).join('')}
            </div>
          </div>
        `);
      }

      if (onlineOutdoor.length > 0) {
        sections.push(`
          <div class="sensor-subsection">
            <div class="subsection-header">
              <div class="subsection-title">
                <span>Ulko- ja aputilat</span>
                <span class="subsection-count">${onlineOutdoor.length}</span>
              </div>
            </div>
            <div class="sensors-grid">
              ${onlineOutdoor.map((s) => buildSensorCardHtml(s, state)).join('')}
            </div>
          </div>
        `);
      }

      if (onlineSecurity.length > 0) {
        sections.push(`
          <div class="sensor-subsection">
            <div class="subsection-header">
              <div class="subsection-title">
                <span>Turva ja ohjaus</span>
                <span class="subsection-count">${onlineSecurity.length}</span>
              </div>
            </div>
            <div class="sensors-grid">
              ${onlineSecurity.map((s) => buildSensorCardHtml(s, state)).join('')}
            </div>
          </div>
        `);
      }

      if (offlineList.length > 0) {
        const showOffline =
          appState.offlineExpanded !== null ? appState.offlineExpanded : offlineList.length <= 3;
        sections.push(`
          <div class="sensor-subsection">
            <div class="subsection-header">
              <div class="subsection-title">
                <span>Offline / Paristo loppu</span>
                <span class="subsection-count">${offlineList.length}</span>
              </div>
              <button type="button" id="btn-offline-toggle" class="subsection-toggle" aria-expanded="${showOffline}">
                <span>${showOffline ? 'Piilota' : 'Näytä'}</span>
                ${svgIcon('chevronDown')}
              </button>
            </div>
            <div class="sensors-grid ${showOffline ? '' : 'hidden'}" id="offline-sensors-grid">
              ${offlineList.map((s) => buildSensorCardHtml(s, state)).join('')}
            </div>
          </div>
        `);
      }

      container.innerHTML = sections.join('');
    } else {
      let filtered = [];
      if (appState.sensorFilter === 'indoor') {
        filtered = sensors.filter((s) => isClimateSensor(s) && !s.isOutdoor);
      } else if (appState.sensorFilter === 'outdoor') {
        filtered = sensors.filter((s) => isClimateSensor(s) && s.isOutdoor);
      } else if (appState.sensorFilter === 'security') {
        filtered = sensors.filter((s) => isSecuritySensor(s));
      } else if (appState.sensorFilter === 'offline') {
        filtered = sensors.filter((s) => isSensorOffline(s));
      }

      filtered.sort((a, b) => Number(isSensorOffline(a)) - Number(isSensorOffline(b)));

      if (filtered.length === 0) {
        container.innerHTML = '<div class="empty-state">Tässä kategoriassa ei ole antureita.</div>';
      } else {
        container.innerHTML = `
          <div class="sensors-grid">
            ${filtered.map((s) => buildSensorCardHtml(s, state)).join('')}
          </div>
        `;
      }
    }

    const offlineToggle = document.getElementById('btn-offline-toggle');
    if (offlineToggle) {
      offlineToggle.addEventListener('click', () => {
        const current = offlineToggle.getAttribute('aria-expanded') === 'true';
        appState.offlineExpanded = !current;
        renderSensors(appState.data);
      });
    }

    container.querySelectorAll('[data-edit-device]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDeviceModalFor(btn.dataset.editDevice);
      });
    });

    container.querySelectorAll('.sensor-card').forEach((card) => {
      const activate = () => {
        const sensorId = card.dataset.sensorId;
        const clicked = appState.data?.sensors?.find((s) => s.id === sensorId);
        if (clicked && clicked.temperature !== null) {
          appState.selectedSensorId = sensorId;
          renderSensors(appState.data);
          renderChartSensorPills(appState.data);
          loadMainHistory();
        }
        openDeviceDetail(sensorId);
      };

      card.addEventListener('click', activate);
      card.addEventListener('keydown', (e) => {
        if (e.target !== card) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });
    });
  }

  /* Smart Plugs */
  async function handlePlugToggle(deviceId, targetIsOn, switchEl) {
    if (switchEl) switchEl.disabled = true;
    try {
      const result = await apiFetch('/api/plug/toggle', {
        method: 'POST',
        body: JSON.stringify({ deviceId, isOn: targetIsOn })
      });
      applyState(result.state);
      showToast(
        `${result.plug.name}: ${result.plug.isOn ? 'kytketty PÄÄLLE' : 'kytketty POIS'}`
      );
    } catch (err) {
      showToast(`Virhe ohjauksessa: ${err.message}`);
    } finally {
      if (switchEl) switchEl.disabled = false;
    }
  }

  function renderPlugs(state) {
    const list = document.getElementById('plugs-list');
    document.getElementById('plug-count-badge').textContent =
      state.plugs.length === 1 ? '1 pistorasia' : `${state.plugs.length} pistorasiaa`;

    if (state.plugs.length === 0) {
      list.innerHTML = '<div class="empty-state">Ei liitettyjä etäohjattavia pistorasioita.</div>';
      return;
    }

    list.innerHTML = state.plugs
      .map((plug) => {
        const metaText =
          plug.name === plug.room ? getFriendlyModelLabel(plug.model) : plug.room;
        return `
          <article
            class="plug-card ${plug.isOn ? 'is-on' : ''}"
            data-plug-card-id="${escapeHtml(plug.id)}"
            role="button"
            tabindex="0"
            aria-label="${escapeHtml(plug.name)} — ${plug.isOn ? 'Päällä' : 'Pois päältä'}"
          >
            <div class="plug-header">
              <div class="sensor-identity">
                <div class="device-mini-icon ${plug.isOn ? 'tint-green' : 'tint-neutral'}">
                  ${svgIcon('plug')}
                </div>
                <div class="plug-title-wrap">
                  <div class="plug-title">${escapeHtml(plug.name)}</div>
                  <div class="plug-meta">${escapeHtml(metaText)}</div>
                </div>
              </div>
              <div class="card-actions-inline">
                <button type="button" class="card-icon-btn" data-edit-plug="${escapeHtml(plug.id)}" title="Muokkaa nimeä" aria-label="Muokkaa nimeä">
                  ${svgIcon('edit')}
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked="${plug.isOn}"
                  aria-label="Kytke ${escapeHtml(plug.name)}"
                  class="ios-switch ${plug.isOn ? 'on' : ''}"
                  data-plug-id="${escapeHtml(plug.id)}"
                  data-next-state="${!plug.isOn}"
                >
                  <span class="ios-switch-thumb"></span>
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

            <div class="plug-footer">
              <span>${plug.isOn ? 'Virta päällä' : 'Pois päältä'}</span>
              <span class="sensor-footer-right">
                <span>Tiedot</span>
                ${svgIcon('chevronRight', 'card-chevron')}
              </span>
            </div>
          </article>
        `;
      })
      .join('');

    list.querySelectorAll('[data-edit-plug]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDeviceModalFor(btn.dataset.editPlug);
      });
    });

    list.querySelectorAll('.ios-switch[data-plug-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const deviceId = btn.dataset.plugId;
        const isOn = btn.dataset.nextState === 'true';
        handlePlugToggle(deviceId, isOn, btn);
      });
    });

    list.querySelectorAll('.plug-card').forEach((card) => {
      const open = () => openDeviceDetail(card.dataset.plugCardId);
      card.addEventListener('click', open);
      card.addEventListener('keydown', (e) => {
        if (e.target !== card) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  }

  /* Reusable Chart Engine */
  function isPlugDeviceId(deviceId) {
    if (!deviceId || !appState.data?.plugs) return false;
    return appState.data.plugs.some((p) => p.id === deviceId);
  }

  function getThemeChartColors() {
    const isDark = getTheme() === 'dark';
    return {
      grid: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
      axisText: isDark ? '#98989D' : '#86868B',
      temp: isDark ? '#FF9F0A' : '#FF9500',
      tempFillTop: isDark ? 'rgba(255, 159, 10, 0.28)' : 'rgba(255, 149, 0, 0.22)',
      tempFillBottom: isDark ? 'rgba(255, 159, 10, 0.0)' : 'rgba(255, 149, 0, 0.0)',
      hum: isDark ? '#64D2FF' : '#00A8E8',
      pressure: isDark ? '#30D158' : '#34C759',
      power: isDark ? '#30D158' : '#34C759',
      powerFillTop: isDark ? 'rgba(48, 209, 88, 0.28)' : 'rgba(52, 199, 89, 0.22)',
      powerFillBottom: isDark ? 'rgba(48, 209, 88, 0.0)' : 'rgba(52, 199, 89, 0.0)',
      switchLine: isDark ? '#0A84FF' : '#007AFF',
      switchFill: isDark ? 'rgba(10, 132, 255, 0.14)' : 'rgba(0, 122, 255, 0.10)',
      crosshair: isDark ? 'rgba(255, 255, 255, 0.28)' : 'rgba(0, 0, 0, 0.22)',
      dotRing: isDark ? '#1C1C1E' : '#FFFFFF'
    };
  }

  function computePressureStats(points) {
    const vals = points.map((p) => p.pressure).filter((v) => v !== null && v !== undefined);
    if (!vals.length) return { minPressure: null, maxPressure: null, avgPressure: null };
    return {
      minPressure: Math.min(...vals),
      maxPressure: Math.max(...vals),
      avgPressure: vals.reduce((a, b) => a + b, 0) / vals.length
    };
  }

  function renderStatsBar(containerId, history, isPlug = false) {
    const bar = document.getElementById(containerId);
    if (!bar) return;
    const s = history?.stats || {};
    const labelRange = history?.range === '7d' ? '7 pv' : '24 h';

    if (isPlug) {
      bar.innerHTML = `
        <span class="stat-pill">Huipputeho (${labelRange}):<strong>${s.maxPowerW !== null && s.maxPowerW !== undefined ? `${s.maxPowerW.toFixed(1)} W` : '--'}</strong></span>
        <span class="stat-pill">Keskiteho:<strong>${s.avgPowerW !== null && s.avgPowerW !== undefined ? `${s.avgPowerW.toFixed(1)} W` : '--'}</strong></span>
        ${
          s.energyDeltaKwh !== null && s.energyDeltaKwh !== undefined
            ? `<span class="stat-pill">Kulutus (${labelRange}):<strong>+${s.energyDeltaKwh.toFixed(2)} kWh</strong></span>`
            : ''
        }
        <span class="stat-pill">Päälläoloaika:<strong>${s.onPercent !== null && s.onPercent !== undefined ? `${s.onPercent} %` : '--'}</strong></span>
        ${
          s.switchCount > 0
            ? `<span class="stat-pill">Tilanvaihtoja:<strong>${s.switchCount}</strong></span>`
            : ''
        }
      `;
      return;
    }

    const pStats = computePressureStats(history?.points || []);

    bar.innerHTML = `
      <span class="stat-pill">Lämpötila (${labelRange}) min:<strong>${s.minTemp !== null && s.minTemp !== undefined ? `${s.minTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Keskiarvo:<strong>${s.avgTemp !== null && s.avgTemp !== undefined ? `${s.avgTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Max:<strong>${s.maxTemp !== null && s.maxTemp !== undefined ? `${s.maxTemp.toFixed(1)} °C` : '--'}</strong></span>
      <span class="stat-pill">Kosteus min–max:<strong>${s.minHumidity !== null && s.minHumidity !== undefined ? `${s.minHumidity.toFixed(0)}–${s.maxHumidity.toFixed(0)} %` : '--'}</strong></span>
      ${
        pStats.minPressure !== null
          ? `<span class="stat-pill">Paine:<strong>${pStats.minPressure.toFixed(0)}–${pStats.maxPressure.toFixed(0)} hPa</strong></span>`
          : ''
      }
    `;
  }

  function drawChart(target) {
    const isDetail = target === 'detail';
    const canvas = document.getElementById(isDetail ? 'detail-history-canvas' : 'history-canvas');
    const chartState = isDetail ? appState.detailChart : appState.mainChart;
    if (!canvas) return;
    const wrap = canvas.parentElement;
    if (!wrap) return;

    const dpr = window.devicePixelRatio || 1;
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (!width || !height) return;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const colors = getThemeChartColors();
    const deviceId = isDetail ? appState.detailDeviceId : appState.selectedSensorId;
    const isPlug = isPlugDeviceId(deviceId);
    const points = chartState.historyData?.points || [];

    if (points.length < 2) {
      ctx.fillStyle = colors.axisText;
      ctx.font = '13px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        isPlug
          ? 'Ei vielä historiadataa tälle pistorasialle.'
          : 'Ei vielä historiadataa valitulle anturille.',
        width / 2,
        height / 2
      );
      chartState.layout = null;
      return;
    }

    const pad = { top: 18, right: 52, bottom: 30, left: 50 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const minTs = points[0].timestamp;
    const maxTs = points[points.length - 1].timestamp;
    const tsSpan = Math.max(1, maxTs - minTs);
    const xOf = (ts) => pad.left + ((ts - minTs) / tsSpan) * plotW;

    const drawXAxis = () => {
      const shortSpan = tsSpan < 36 * 60 * 60 * 1000;
      const crossesMidnight =
        new Date(minTs).toDateString() !== new Date(maxTs).toDateString();
      const xTicks = 5;
      ctx.fillStyle = colors.axisText;
      ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i <= xTicks; i++) {
        const ts = minTs + (tsSpan * i) / xTicks;
        const x = xOf(ts);
        const d = new Date(ts);
        let label;
        if (!shortSpan) {
          label = d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric' });
        } else if (crossesMidnight) {
          label =
            d.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric' }) +
            ' ' +
            d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
        } else {
          label = d.toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
        }
        ctx.fillText(label, x, height - 8);
      }
    };

    if (isPlug) {
      if (!chartState.showPower && !chartState.showSwitch) {
        ctx.fillStyle = colors.axisText;
        ctx.font = '13px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Valitse vähintään yksi mittari yllä.', width / 2, height / 2);
        chartState.layout = null;
        return;
      }

      const powerOf = (p) =>
        p.powerW !== null && p.powerW !== undefined
          ? p.powerW
          : p.isOn === false
          ? 0
          : null;
      const switchOf = (p) =>
        p.isOn !== null && p.isOn !== undefined
          ? p.isOn
          : p.powerW !== null && p.powerW !== undefined
          ? p.powerW > 0.5
          : null;

      const powerVals = points.map(powerOf).filter((v) => v !== null);
      const rawMaxW = powerVals.length ? Math.max(...powerVals) : 0;
      const stepCeil = rawMaxW > 200 ? 50 : rawMaxW > 40 ? 10 : 5;
      const maxW = Math.max(10, Math.ceil((rawMaxW * 1.15) / stepCeil) * stepCeil);
      const yPower = (w) => pad.top + plotH - (Math.max(0, w) / maxW) * plotH;
      const ySwitch = (on) => (on ? pad.top + plotH * 0.15 : pad.top + plotH);

      // Grid & Y axes
      ctx.lineWidth = 1;
      ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
      const gridSteps = 4;
      for (let i = 0; i <= gridSteps; i++) {
        const y = pad.top + (plotH * i) / gridSteps;
        ctx.strokeStyle = colors.grid;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        if (chartState.showPower) {
          const valW = maxW - (maxW * i) / gridSteps;
          ctx.fillStyle = colors.power;
          ctx.textAlign = 'right';
          ctx.fillText(`${Math.round(valW)} W`, pad.left - 8, y + 4);
        }
      }

      if (chartState.showSwitch) {
        ctx.fillStyle = colors.switchLine;
        ctx.textAlign = 'left';
        ctx.fillText('Päällä', pad.left + plotW + 8, ySwitch(true) + 4);
        ctx.fillText('Pois', pad.left + plotW + 8, pad.top + plotH + 4);
      }

      drawXAxis();

      // Switch state stepped band + line
      const switchPts = points
        .map((p) => ({ ts: p.timestamp, on: switchOf(p) }))
        .filter((p) => p.on !== null);

      if (chartState.showSwitch && switchPts.length >= 2) {
        ctx.save();
        // Translucent fill for ON intervals
        ctx.fillStyle = colors.switchFill;
        for (let i = 0; i < switchPts.length - 1; i++) {
          if (switchPts[i].on) {
            const x1 = xOf(switchPts[i].ts);
            const x2 = xOf(switchPts[i + 1].ts);
            ctx.fillRect(x1, ySwitch(true), Math.max(1, x2 - x1), pad.top + plotH - ySwitch(true));
          }
        }
        // Stepped indicator line
        ctx.beginPath();
        switchPts.forEach((pt, idx) => {
          const x = xOf(pt.ts);
          const y = ySwitch(pt.on);
          if (idx === 0) {
            ctx.moveTo(x, y);
          } else {
            const prevY = ySwitch(switchPts[idx - 1].on);
            ctx.lineTo(x, prevY);
            ctx.lineTo(x, y);
          }
        });
        ctx.strokeStyle = colors.switchLine;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.restore();
      }

      // Power curve + gradient fill
      const powerPts = points
        .map((p) => ({ ts: p.timestamp, w: powerOf(p) }))
        .filter((p) => p.w !== null);

      if (chartState.showPower && powerPts.length >= 2) {
        ctx.save();
        const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
        grad.addColorStop(0, colors.powerFillTop);
        grad.addColorStop(1, colors.powerFillBottom);

        ctx.beginPath();
        powerPts.forEach((p, idx) => {
          const x = xOf(p.ts);
          const y = yPower(p.w);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = colors.power;
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.lineTo(xOf(powerPts[powerPts.length - 1].ts), pad.top + plotH);
        ctx.lineTo(xOf(powerPts[0].ts), pad.top + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // Hover crosshair & dots
      if (
        chartState.hoverIndex !== null &&
        chartState.hoverIndex >= 0 &&
        chartState.hoverIndex < points.length
      ) {
        const pt = points[chartState.hoverIndex];
        const hx = xOf(pt.timestamp);

        ctx.save();
        ctx.strokeStyle = colors.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(hx, pad.top);
        ctx.lineTo(hx, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        const drawDot = (yVal, color) => {
          ctx.save();
          ctx.beginPath();
          ctx.arc(hx, yVal, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = colors.dotRing;
          ctx.stroke();
          ctx.restore();
        };

        const sw = switchOf(pt);
        if (chartState.showSwitch && sw !== null) {
          drawDot(ySwitch(sw), colors.switchLine);
        }
        const pw = powerOf(pt);
        if (chartState.showPower && pw !== null) {
          drawDot(yPower(pw), colors.power);
        }
      }

      chartState.layout = { pad, plotW, plotH, points, xOf, isPlug: true };
      return;
    }

    if (!chartState.showTemp && !chartState.showHumidity && !chartState.showPressure) {
      ctx.fillStyle = colors.axisText;
      ctx.font = '13px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Valitse vähintään yksi mittari yllä.', width / 2, height / 2);
      chartState.layout = null;
      return;
    }

    const temps = points.map((p) => p.temperature).filter((v) => v !== null && v !== undefined);
    const hums = points.map((p) => p.humidity).filter((v) => v !== null && v !== undefined);
    const pressures = points.map((p) => p.pressure).filter((v) => v !== null && v !== undefined);

    const minT = temps.length ? Math.floor(Math.min(...temps) - 1) : 15;
    const maxT = temps.length ? Math.ceil(Math.max(...temps) + 1) : 26;
    const spanT = Math.max(2, maxT - minT);

    const minH = hums.length ? Math.max(0, Math.floor((Math.min(...hums) - 4) / 5) * 5) : 20;
    const maxH = hums.length ? Math.min(100, Math.ceil((Math.max(...hums) + 4) / 5) * 5) : 80;
    const spanH = Math.max(10, maxH - minH);

    const minP = pressures.length ? Math.floor(Math.min(...pressures) - 2) : 995;
    const maxP = pressures.length ? Math.ceil(Math.max(...pressures) + 2) : 1030;
    const spanP = Math.max(4, maxP - minP);

    const yTemp = (t) => pad.top + plotH - ((t - minT) / spanT) * plotH;
    const yHum = (h) => pad.top + plotH - ((h - minH) / spanH) * plotH;
    const yPress = (p) => pad.top + plotH - ((p - minP) / spanP) * plotH;

    // Grid & Y axes
    ctx.lineWidth = 1;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
    const gridSteps = 4;
    for (let i = 0; i <= gridSteps; i++) {
      const y = pad.top + (plotH * i) / gridSteps;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      if (chartState.showTemp) {
        const valT = maxT - (spanT * i) / gridSteps;
        ctx.fillStyle = colors.temp;
        ctx.textAlign = 'right';
        ctx.fillText(`${valT.toFixed(1)}°`, pad.left - 8, y + 4);
      } else if (chartState.showPressure) {
        const valP = maxP - (spanP * i) / gridSteps;
        ctx.fillStyle = colors.pressure;
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(valP)}`, pad.left - 8, y + 4);
      }

      if (chartState.showHumidity) {
        const valH = maxH - (spanH * i) / gridSteps;
        ctx.fillStyle = colors.hum;
        ctx.textAlign = 'left';
        ctx.fillText(`${Math.round(valH)}%`, pad.left + plotW + 8, y + 4);
      } else if (chartState.showPressure && chartState.showTemp) {
        const valP = maxP - (spanP * i) / gridSteps;
        ctx.fillStyle = colors.pressure;
        ctx.textAlign = 'left';
        ctx.fillText(`${Math.round(valP)}`, pad.left + plotW + 8, y + 4);
      }
    }

    drawXAxis();

    // Pressure line
    if (chartState.showPressure && pressures.length >= 2) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (const p of points) {
        if (p.pressure === null || p.pressure === undefined) continue;
        const x = xOf(p.timestamp);
        const y = yPress(p.pressure);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = colors.pressure;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Humidity line
    if (chartState.showHumidity && hums.length >= 2) {
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (const p of points) {
        if (p.humidity === null || p.humidity === undefined) continue;
        const x = xOf(p.timestamp);
        const y = yHum(p.humidity);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = colors.hum;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Temperature line + gradient fill
    if (chartState.showTemp && temps.length >= 2) {
      ctx.save();
      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, colors.tempFillTop);
      grad.addColorStop(1, colors.tempFillBottom);

      const validPts = points.filter((p) => p.temperature !== null && p.temperature !== undefined);
      ctx.beginPath();
      validPts.forEach((p, idx) => {
        const x = xOf(p.timestamp);
        const y = yTemp(p.temperature);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = colors.temp;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.lineTo(xOf(validPts[validPts.length - 1].timestamp), pad.top + plotH);
      ctx.lineTo(xOf(validPts[0].timestamp), pad.top + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    // Hover crosshair & highlighted points
    if (
      chartState.hoverIndex !== null &&
      chartState.hoverIndex >= 0 &&
      chartState.hoverIndex < points.length
    ) {
      const pt = points[chartState.hoverIndex];
      const hx = xOf(pt.timestamp);

      ctx.save();
      ctx.strokeStyle = colors.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      const drawDot = (yVal, color) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(hx, yVal, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors.dotRing;
        ctx.stroke();
        ctx.restore();
      };

      if (chartState.showPressure && pt.pressure !== null && pt.pressure !== undefined) {
        drawDot(yPress(pt.pressure), colors.pressure);
      }
      if (chartState.showHumidity && pt.humidity !== null && pt.humidity !== undefined) {
        drawDot(yHum(pt.humidity), colors.hum);
      }
      if (chartState.showTemp && pt.temperature !== null && pt.temperature !== undefined) {
        drawDot(yTemp(pt.temperature), colors.temp);
      }
    }

    chartState.layout = { pad, plotW, plotH, points, xOf };
  }

  function bindChartInteraction(target) {
    const isDetail = target === 'detail';
    const canvas = document.getElementById(isDetail ? 'detail-history-canvas' : 'history-canvas');
    const tooltip = document.getElementById(isDetail ? 'detail-chart-tooltip' : 'chart-tooltip');
    const chartState = isDetail ? appState.detailChart : appState.mainChart;
    if (!canvas || !tooltip) return;

    canvas.addEventListener('mousemove', (e) => {
      const layout = chartState.layout;
      if (!layout) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      if (mx < layout.pad.left || mx > layout.pad.left + layout.plotW) {
        tooltip.classList.add('hidden');
        if (chartState.hoverIndex !== null) {
          chartState.hoverIndex = null;
          drawChart(target);
        }
        return;
      }

      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < layout.points.length; i++) {
        const d = Math.abs(layout.xOf(layout.points[i].timestamp) - mx);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      if (chartState.hoverIndex !== bestIdx) {
        chartState.hoverIndex = bestIdx;
        drawChart(target);
      }

      const nearest = layout.points[bestIdx];
      const px = layout.xOf(nearest.timestamp);
      if (layout.isPlug) {
        const pVal =
          nearest.powerW !== null && nearest.powerW !== undefined
            ? `${nearest.powerW.toFixed(1)} W`
            : nearest.isOn === false
            ? '0.0 W'
            : '--';
        const stateLabel =
          nearest.isOn !== null && nearest.isOn !== undefined
            ? nearest.isOn
              ? 'Päällä'
              : 'Pois päältä'
            : nearest.powerW !== null && nearest.powerW !== undefined
            ? nearest.powerW > 0.5
              ? 'Päällä'
              : 'Pois päältä'
            : '--';
        const energyLine =
          nearest.energyKwh !== null && nearest.energyKwh !== undefined
            ? `<div>Energia: <strong>${nearest.energyKwh.toFixed(2)} kWh</strong></div>`
            : '';
        tooltip.innerHTML = `
          <div class="chart-tooltip-time">${escapeHtml(formatShortDateTime(nearest.timestamp, chartState.range === '7d'))}</div>
          <div>Teho: <strong>${pVal}</strong></div>
          <div>Tila: <strong>${stateLabel}</strong></div>
          ${energyLine}
        `;
      } else {
        const pressureLine =
          nearest.pressure !== null && nearest.pressure !== undefined
            ? `<div>Ilmanpaine: <strong>${nearest.pressure.toFixed(1)} hPa</strong></div>`
            : '';
        tooltip.innerHTML = `
          <div class="chart-tooltip-time">${escapeHtml(formatShortDateTime(nearest.timestamp, chartState.range === '7d'))}</div>
          <div>Lämpötila: <strong>${nearest.temperature !== null && nearest.temperature !== undefined ? `${nearest.temperature.toFixed(1)} °C` : '--'}</strong></div>
          <div>Kosteus: <strong>${nearest.humidity !== null && nearest.humidity !== undefined ? `${nearest.humidity.toFixed(1)} %` : '--'}</strong></div>
          ${pressureLine}
        `;
      }
      tooltip.classList.remove('hidden');

      const ttW = tooltip.offsetWidth || 156;
      const leftPos = px + ttW + 16 > rect.width ? px - ttW - 12 : px + 12;
      tooltip.style.left = `${Math.max(8, leftPos)}px`;
      tooltip.style.top = '12px';
    });

    canvas.addEventListener('mouseleave', () => {
      tooltip.classList.add('hidden');
      if (chartState.hoverIndex !== null) {
        chartState.hoverIndex = null;
        drawChart(target);
      }
    });
  }

  /* Main History Section */
  function syncMainPressureToggle(sensor, history) {
    const btn = document.getElementById('toggle-metric-pressure');
    if (!btn) return;
    const hasPressure = hasBarometerData(sensor, history);
    btn.classList.toggle('hidden', !hasPressure);
    if (!hasPressure && appState.mainChart.showPressure) {
      appState.mainChart.showPressure = false;
      btn.classList.remove('active');
    }
  }

  function renderChartSensorPills(state) {
    const container = document.getElementById('chart-sensor-pills');
    const chartSensors = state.sensors
      .filter((s) => s.temperature !== null)
      .sort((a, b) => Number(isSensorOffline(a)) - Number(isSensorOffline(b)));
    const chartPlugs = state.plugs || [];
    const allChartDevices = [
      ...chartSensors.map((s) => ({ ...s, _isPlug: false })),
      ...chartPlugs.map((p) => ({ ...p, _isPlug: true }))
    ];
    const selected =
      allChartDevices.find((d) => d.id === appState.selectedSensorId) || allChartDevices[0];
    if (selected && selected.id !== appState.selectedSensorId) {
      appState.selectedSensorId = selected.id;
    }
    document.getElementById('chart-selected-room').textContent = selected
      ? selected.room === selected.name
        ? selected.room
        : `${selected.room} (${selected.name})`
      : '--';

    const selectedIsPlug = Boolean(selected?._isPlug);
    document.getElementById('main-climate-metric-group')?.classList.toggle('hidden', selectedIsPlug);
    document.getElementById('main-plug-metric-group')?.classList.toggle('hidden', !selectedIsPlug);

    if (!selectedIsPlug) {
      syncMainPressureToggle(selected, appState.mainChart.historyData);
    }

    container.innerHTML = allChartDevices
      .map((d) => {
        const offline = d._isPlug ? !d.online : isSensorOffline(d);
        const label = d._isPlug ? d.name : d.room;
        return `
          <button type="button" class="chip ${d.id === appState.selectedSensorId ? 'active' : ''} ${offline ? 'chip-offline' : ''}" data-chart-sensor="${escapeHtml(d.id)}">
            ${d._isPlug ? svgIcon('bolt') : offline ? '<span class="chip-status-dot" aria-hidden="true"></span>' : ''}
            <span>${escapeHtml(label)}</span>
          </button>
        `;
      })
      .join('');

    container.querySelectorAll('[data-chart-sensor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.selectedSensorId = btn.dataset.chartSensor;
        renderSensors(appState.data);
        renderChartSensorPills(appState.data);
        loadMainHistory();
      });
    });
  }

  async function loadMainHistory() {
    if (!appState.selectedSensorId) return;
    try {
      const history = await apiFetch(
        `/api/history?device_id=${encodeURIComponent(appState.selectedSensorId)}&range=${appState.mainChart.range}`
      );
      appState.mainChart.historyData = history;
      appState.mainChart.hoverIndex = null;
      const isPlug = isPlugDeviceId(appState.selectedSensorId);
      if (!isPlug) {
        const selected = appState.data?.sensors?.find((s) => s.id === appState.selectedSensorId);
        syncMainPressureToggle(selected, history);
      }
      renderStatsBar('chart-stats-bar', history, isPlug);
      drawChart('main');
    } catch (err) {
      showToast(`Historiavirhe: ${err.message}`);
    }
  }

  /* Device Detail Modal */
  function syncDetailBarometerUI(sensor, history) {
    const metricsEl = document.getElementById('detail-climate-metrics');
    const pressureBtn = document.getElementById('detail-toggle-pressure');
    const pressureCard = document.getElementById('detail-pressure-card');
    const hasPressure = hasBarometerData(sensor, history);

    if (metricsEl) {
      metricsEl.classList.toggle('detail-metrics-grid-3', !hasPressure);
    }
    if (pressureCard) {
      pressureCard.classList.toggle('hidden', !hasPressure);
    }
    if (pressureBtn) {
      pressureBtn.classList.toggle('hidden', !hasPressure);
      if (!hasPressure && appState.detailChart.showPressure) {
        appState.detailChart.showPressure = false;
        pressureBtn.classList.remove('active');
      }
    }
  }

  async function loadDetailHistory(deviceId) {
    if (!deviceId) return;
    try {
      const history = await apiFetch(
        `/api/history?device_id=${encodeURIComponent(deviceId)}&range=${appState.detailChart.range}`
      );
      if (appState.detailDeviceId !== deviceId) return;
      appState.detailChart.historyData = history;
      appState.detailChart.hoverIndex = null;
      const isPlug = isPlugDeviceId(deviceId);
      if (!isPlug) {
        const sensor = appState.data?.sensors?.find((s) => s.id === deviceId);
        syncDetailBarometerUI(sensor, history);
      }
      renderStatsBar('detail-chart-stats', history, isPlug);
      requestAnimationFrame(() => drawChart('detail'));
    } catch (err) {
      showToast(`Laitteen historiatietojen haku epäonnistui: ${err.message}`);
    }
  }

  function renderDeviceDetailContent(deviceId) {
    const state = appState.data;
    if (!state || !deviceId) return false;

    const sensor = state.sensors.find((s) => s.id === deviceId);
    const plug = !sensor ? state.plugs.find((p) => p.id === deviceId) : null;
    const device = sensor || plug;
    if (!device) return false;

    const category = sensor ? 'sensor' : 'plug';
    const isOffline = sensor ? isSensorOffline(sensor) : !plug.online;

    // Header
    const iconBadge = document.getElementById('detail-icon-badge');
    const titleEl = document.getElementById('detail-room-title');
    const subtitleEl = document.getElementById('detail-subtitle');
    const statusPillEl = document.getElementById('detail-status-pill');

    titleEl.textContent = device.room || device.name;

    if (category === 'plug') {
      iconBadge.className = `detail-icon-badge ${plug.isOn ? 'tint-green' : 'tint-neutral'}`;
      iconBadge.innerHTML = svgIcon('plug');
      subtitleEl.textContent = `${plug.name} • ${getFriendlyModelLabel(plug.model)}`;
      statusPillEl.className = `pill ${plug.isOn ? 'pill-success' : 'pill-neutral'}`;
      statusPillEl.textContent = plug.isOn ? 'Päällä' : 'Pois päältä';
    } else {
      const visual = getSensorVisualMeta(sensor);
      const statusInfo = getSensorStatusInfo(sensor);
      iconBadge.className = `detail-icon-badge ${visual.tintClass}`;
      iconBadge.innerHTML = svgIcon(visual.icon);
      const friendly = getFriendlyModelLabel(sensor.model);
      subtitleEl.textContent =
        sensor.room === sensor.name ? friendly : `${sensor.name} • ${friendly}`;
      statusPillEl.className = `pill ${statusInfo.pillClass}`;
      statusPillEl.textContent = statusInfo.label;
    }

    // Offline / dead-battery banner
    const noticeEl = document.getElementById('detail-offline-notice');
    if (isOffline) {
      noticeEl.innerHTML = `
        ${svgIcon('alertTriangle')}
        <span>Laite on offline-tilassa tai paristo on loppu. Viimeisin päivitys: ${escapeHtml(formatFullDateTime(device.updatedAt))}</span>
      `;
      noticeEl.classList.remove('hidden');
    } else {
      noticeEl.classList.add('hidden');
      noticeEl.innerHTML = '';
    }

    // Sections visibility
    const climateSec = document.getElementById('detail-climate-section');
    const heroSec = document.getElementById('detail-status-hero-section');
    const plugSec = document.getElementById('detail-plug-section');
    const chartSec = document.getElementById('detail-chart-section');
    const chartTitleEl = document.getElementById('detail-chart-title');
    const detailClimateMetricsGrp = document.getElementById('detail-climate-metric-group');
    const detailPlugMetricsGrp = document.getElementById('detail-plug-metric-group');
    climateSec.classList.add('hidden');
    heroSec.classList.add('hidden');
    plugSec.classList.add('hidden');
    chartSec.classList.add('hidden');

    if (category === 'plug') {
      plugSec.classList.remove('hidden');
      chartSec.classList.remove('hidden');
      if (chartTitleEl) chartTitleEl.textContent = 'Tehon ja tilan historia';
      detailClimateMetricsGrp?.classList.add('hidden');
      detailPlugMetricsGrp?.classList.remove('hidden');
      document.querySelectorAll('[data-detail-range]').forEach((b) => {
        b.classList.toggle('active', b.dataset.detailRange === appState.detailChart.range);
      });
      document.getElementById('detail-toggle-power')?.classList.toggle('active', appState.detailChart.showPower);
      document.getElementById('detail-toggle-switch')?.classList.toggle('active', appState.detailChart.showSwitch);
      plugSec.innerHTML = `
        <div class="detail-plug-control">
          <div>
            <div style="font-size: 0.96rem; font-weight: 700;">Virran ohjaus</div>
            <div style="font-size: 0.78rem; color: var(--text-secondary);">
              ${plug.isOn ? 'Pistorasia syöttää virtaa' : 'Pistorasia on kytketty pois päältä'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked="${plug.isOn}"
            aria-label="Kytke ${escapeHtml(plug.name)}"
            class="ios-switch ios-switch-lg ${plug.isOn ? 'on' : ''}"
            id="detail-plug-switch"
          >
            <span class="ios-switch-thumb"></span>
          </button>
        </div>

        <div class="detail-plug-metrics">
          <div class="detail-metric-card">
            <div class="detail-metric-label">Teho nyt</div>
            <div class="detail-metric-value">${plug.powerW.toFixed(1)} W</div>
            <div class="detail-metric-sub">${plug.isOn ? 'Aktiivinen kuorma' : 'Valmiustila'}</div>
          </div>
          <div class="detail-metric-card">
            <div class="detail-metric-label">Energia</div>
            <div class="detail-metric-value">${plug.energyKwh.toFixed(2)} kWh</div>
            <div class="detail-metric-sub">Kertynyt kulutus</div>
          </div>
          <div class="detail-metric-card">
            <div class="detail-metric-label">Jännite</div>
            <div class="detail-metric-value">${plug.voltageV.toFixed(1)} V</div>
            <div class="detail-metric-sub">Verkkojännite</div>
          </div>
        </div>
      `;

      const detailSwitch = document.getElementById('detail-plug-switch');
      if (detailSwitch) {
        detailSwitch.addEventListener('click', () => {
          handlePlugToggle(plug.id, !plug.isOn, detailSwitch);
        });
      }
    } else if (isClimateSensor(sensor)) {
      climateSec.classList.remove('hidden');
      chartSec.classList.remove('hidden');
      if (chartTitleEl) chartTitleEl.textContent = 'Historiatiedot';
      detailClimateMetricsGrp?.classList.remove('hidden');
      detailPlugMetricsGrp?.classList.add('hidden');
      const bat = sensor.batteryDead || !sensor.online ? 0 : (sensor.battery ?? 0);
      const batClass = bat === 0 ? 'dead' : bat < state.alertSettings.minBattery ? 'low' : '';
      const metricsEl = document.getElementById('detail-climate-metrics');
      metricsEl.innerHTML = `
        <div class="detail-metric-card">
          <div class="detail-metric-label">Lämpötila</div>
          <div class="detail-metric-value">${sensor.temperature !== null ? `${sensor.temperature.toFixed(1)} °C` : '--'}</div>
          <div class="detail-metric-sub">24h: ${sensor.minTemp24h !== null ? sensor.minTemp24h.toFixed(1) : '--'}–${sensor.maxTemp24h !== null ? sensor.maxTemp24h.toFixed(1) : '--'} °C</div>
        </div>
        <div class="detail-metric-card">
          <div class="detail-metric-label">Ilmankosteus</div>
          <div class="detail-metric-value">${sensor.humidity !== null ? `${sensor.humidity.toFixed(1)} %` : '--'}</div>
          <div class="detail-metric-sub">${getHumidityComfortText(sensor.humidity)}</div>
        </div>
        <div class="detail-metric-card" id="detail-pressure-card">
          <div class="detail-metric-label">Ilmanpaine</div>
          <div class="detail-metric-value">${sensor.pressure !== null ? `${sensor.pressure.toFixed(1)} hPa` : '--'}</div>
          <div class="detail-metric-sub">Ilmakehän paine</div>
        </div>
        <div class="detail-metric-card">
          <div class="detail-metric-label">Paristo</div>
          <div class="detail-metric-value">${sensor.battery !== null ? `${bat} %` : '--'}</div>
          <div class="battery-gauge-track">
            <div class="battery-gauge-fill ${batClass}" style="width: ${Math.min(100, Math.max(0, bat))}%"></div>
          </div>
        </div>
      `;

      // Sync detail chart controls state & barometer visibility
      document.querySelectorAll('[data-detail-range]').forEach((b) => {
        b.classList.toggle('active', b.dataset.detailRange === appState.detailChart.range);
      });
      document.getElementById('detail-toggle-temp').classList.toggle('active', appState.detailChart.showTemp);
      document.getElementById('detail-toggle-hum').classList.toggle('active', appState.detailChart.showHumidity);
      document.getElementById('detail-toggle-pressure').classList.toggle('active', appState.detailChart.showPressure);
      syncDetailBarometerUI(sensor, appState.detailChart.historyData);
    } else {
      // Water leak sensor or smart button
      heroSec.classList.remove('hidden');
      const isWleak = isWleakSensor(sensor);
      const bat = sensor.batteryDead || !sensor.online ? 0 : (sensor.battery ?? 0);
      const batClass = bat === 0 ? 'dead' : bat < state.alertSettings.minBattery ? 'low' : '';

      const heroTitle = isOffline
        ? 'Ei yhteyttä anturiin'
        : isWleak
        ? 'Kuiva — ei vesivuotoa'
        : 'Yhdistetty — valmiustilassa';
      const heroSub = isOffline
        ? 'Tarkista paristo ja Zigbee-yhteys Aqara Hubiin.'
        : isWleak
        ? 'Vesivuototunnistin valvoo tilaa jatkuvasti.'
        : 'Älypainike on valmiina vastaanottamaan painalluksia.';
      const heroTint = isOffline ? 'tint-red' : isWleak ? 'tint-green' : 'tint-blue';
      const heroIcon = isOffline ? 'wifiOff' : isWleak ? 'checkCircle' : 'button';

      heroSec.innerHTML = `
        <div class="detail-hero-card">
          <div class="detail-hero-icon ${heroTint}">
            ${svgIcon(heroIcon)}
          </div>
          <div>
            <div class="detail-hero-title">${heroTitle}</div>
            <div class="detail-hero-sub">${heroSub}</div>
          </div>
        </div>
        <div class="detail-hero-stats">
          <div class="detail-metric-card">
            <div class="detail-metric-label">Pariston varaus</div>
            <div class="detail-metric-value">${sensor.battery !== null ? `${bat} %` : '--'}</div>
            <div class="battery-gauge-track">
              <div class="battery-gauge-fill ${batClass}" style="width: ${Math.min(100, Math.max(0, bat))}%"></div>
            </div>
          </div>
          <div class="detail-metric-card">
            <div class="detail-metric-label">Viimeksi päivitetty</div>
            <div class="detail-metric-value" style="font-size: 1rem;">${escapeHtml(formatFullDateTime(sensor.updatedAt))}</div>
            <div class="detail-metric-sub">${sensor.online ? 'Yhteys aktiivinen' : 'Offline'}</div>
          </div>
        </div>
      `;
    }

    // Active alerts section for this device
    const alertsSec = document.getElementById('detail-alerts-section');
    const deviceAlerts = sensor?.alerts || [];
    if (deviceAlerts.length > 0) {
      alertsSec.classList.remove('hidden');
      alertsSec.innerHTML = `
        <div class="detail-section-label">Aktiiviset huomautukset</div>
        ${deviceAlerts
          .map(
            (a) => `
              <div class="detail-alert-item ${escapeHtml(a.severity)}">
                ${svgIcon('alertTriangle')}
                <span>${escapeHtml(cleanAlertMessage(a.message))}</span>
              </div>
            `
          )
          .join('')}
      `;
    } else {
      alertsSec.classList.add('hidden');
      alertsSec.innerHTML = '';
    }

    // Technical info grouped rows
    const friendlyModel = getFriendlyModelLabel(device.model);
    const modelText =
      friendlyModel !== device.model ? `${friendlyModel} (${device.model})` : device.model;

    document.getElementById('detail-specs-list').innerHTML = `
      <div class="spec-row"><span class="spec-label">Huone</span><span class="spec-value">${escapeHtml(device.room)}</span></div>
      <div class="spec-row"><span class="spec-label">Nimi</span><span class="spec-value">${escapeHtml(device.name)}</span></div>
      <div class="spec-row"><span class="spec-label">Malli</span><span class="spec-value">${escapeHtml(modelText)}</span></div>
      <div class="spec-row"><span class="spec-label">Laite-ID</span><span class="spec-value">${escapeHtml(device.id)}</span></div>
      <div class="spec-row"><span class="spec-label">Tyyppi</span><span class="spec-value">${escapeHtml(getDeviceTypeLabel(device, category))}</span></div>
      <div class="spec-row"><span class="spec-label">Päivitetty</span><span class="spec-value">${escapeHtml(formatFullDateTime(device.updatedAt))}</span></div>
    `;

    return true;
  }

  function openDeviceDetail(deviceId) {
    appState.detailDeviceId = deviceId;
    appState.detailChart.historyData = null;
    appState.detailChart.hoverIndex = null;

    if (!renderDeviceDetailContent(deviceId)) {
      appState.detailDeviceId = null;
      return;
    }

    openModal('modal-device-detail');

    const sensor = appState.data?.sensors?.find((s) => s.id === deviceId);
    const plug = !sensor ? appState.data?.plugs?.find((p) => p.id === deviceId) : null;
    if ((sensor && isClimateSensor(sensor)) || plug) {
      loadDetailHistory(deviceId);
    }
  }

  /* Apply state & Device Manager */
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

    // Keep open detail view updated on live toggle / periodic sync
    const detailModal = document.getElementById('modal-device-detail');
    if (appState.detailDeviceId && detailModal && !detailModal.classList.contains('hidden')) {
      renderDeviceDetailContent(appState.detailDeviceId);
      const sensor = state.sensors.find((s) => s.id === appState.detailDeviceId);
      const plug = !sensor ? state.plugs.find((p) => p.id === appState.detailDeviceId) : null;
      if ((sensor && isClimateSensor(sensor)) || plug) {
        loadDetailHistory(appState.detailDeviceId);
      }
    }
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
      const dead = isSensorOffline(device);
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
    appState.pendingDeleteId = null;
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
        const isDead = item.category === 'sensor' && isSensorOffline(item);
        const typeMeta =
          item.category === 'plug'
            ? `${svgIcon('plug')}<span>Pistorasia</span>`
            : isDead
            ? `${svgIcon('batteryDead')}<span>Paristo loppu</span>`
            : `${svgIcon('batteryFull')}<span>${item.battery ?? '--'}%</span>`;

        const isPendingDelete = appState.pendingDeleteId === item.id;
        const actionBtns = isPendingDelete
          ? `
              <button type="button" class="btn-danger-sm btn-danger-confirm" data-mgr-confirm-delete="${escapeHtml(item.id)}">Vahvista</button>
              <button type="button" class="btn btn-secondary btn-sm" data-mgr-cancel-delete>Peruuta</button>
            `
          : `
              <button type="button" class="btn btn-secondary btn-sm" data-mgr-edit="${escapeHtml(item.id)}">Muokkaa</button>
              <button type="button" class="btn-danger-sm" data-mgr-delete="${escapeHtml(item.id)}">Poista</button>
            `;

        return `
          <div class="device-manager-item ${item.id === currentEditId ? 'active' : ''}">
            <div class="device-manager-info">
              <div class="device-manager-room">${escapeHtml(item.room)}</div>
              <div class="device-manager-sub">
                <span class="device-manager-name">${escapeHtml(item.name)}</span>
                <span class="device-manager-meta">• ${typeMeta}</span>
              </div>
            </div>
            <div class="device-manager-btns">
              ${actionBtns}
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-mgr-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openDeviceModalFor(btn.dataset.mgrEdit));
    });

    container.querySelectorAll('[data-mgr-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.pendingDeleteId = btn.dataset.mgrDelete;
        renderDeviceManagerList(appState.data);
      });
    });

    container.querySelectorAll('[data-mgr-cancel-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.pendingDeleteId = null;
        renderDeviceManagerList(appState.data);
      });
    });

    container.querySelectorAll('[data-mgr-confirm-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.mgrConfirmDelete;
        try {
          const res = await apiFetch('/api/devices/delete', {
            method: 'POST',
            body: JSON.stringify({ id })
          });
          appState.pendingDeleteId = null;
          if (document.getElementById('dev-id').value === id) {
            resetDeviceForm();
          }
          if (appState.detailDeviceId === id) {
            closeModal('modal-device-detail');
          }
          applyState(res.state);
          await loadMainHistory();
          showToast('Laite poistettu.');
        } catch (err) {
          showToast(`Virhe poistettaessa: ${err.message}`);
        }
      });
    });
  }

  function populateFormsFromState(state) {
    const alertsModalOpen = !document.getElementById('modal-alerts').classList.contains('hidden');
    if (state.alertSettings && !alertsModalOpen) {
      document.getElementById('input-minTemp').value = state.alertSettings.minTemp;
      document.getElementById('input-maxTemp').value = state.alertSettings.maxTemp;
      document.getElementById('input-minHumidity').value = state.alertSettings.minHumidity;
      document.getElementById('input-maxHumidity').value = state.alertSettings.maxHumidity;
      document.getElementById('input-minBattery').value = state.alertSettings.minBattery;
    }

    const aqaraModalOpen = !document.getElementById('modal-aqara').classList.contains('hidden');
    if (state.aqaraConfig && !aqaraModalOpen) {
      document.getElementById('aqara-region').value = state.aqaraConfig.region || 'eu';
      document.getElementById('aqara-account').value = state.aqaraConfig.account || '';
      document.getElementById('aqara-appId').value = state.aqaraConfig.appId || '';
      document.getElementById('aqara-keyId').value = state.aqaraConfig.keyId || '';
    }
  }

  async function refreshAll() {
    const state = await apiFetch('/api/state');
    applyState(state);
    await loadMainHistory();
  }

  function syncBodyModalLock() {
    const anyOpen = document.querySelectorAll('.modal-backdrop:not(.hidden)').length > 0;
    document.body.classList.toggle('modal-open', anyOpen);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    syncBodyModalLock();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    if (id === 'modal-device-detail') {
      appState.detailDeviceId = null;
      appState.detailChart.hoverIndex = null;
      document.getElementById('detail-chart-tooltip')?.classList.add('hidden');
    }
    if (id === 'modal-devices') {
      appState.pendingDeleteId = null;
    }
    syncBodyModalLock();
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((backdrop) => {
      closeModal(backdrop.id);
    });
  }

  function bindEvents() {
    // Theme toggle
    document.getElementById('btn-theme-toggle').addEventListener('click', () => {
      setTheme(getTheme() === 'dark' ? 'light' : 'dark');
    });

    // Alerts expand/collapse
    document.getElementById('btn-alerts-toggle').addEventListener('click', () => {
      const list = document.getElementById('alerts-list');
      const currentlyHidden = list.classList.contains('hidden');
      appState.alertsExpanded = currentlyHidden;
      renderAlerts(appState.data);
    });

    // Mode switch
    document.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mode = btn.dataset.mode;
        try {
          const state = await apiFetch('/api/mode', {
            method: 'POST',
            body: JSON.stringify({ mode })
          });
          applyState(state);
          await loadMainHistory();
          showToast(mode === 'live' ? 'Aqara Cloud Live -tila käytössä' : 'Demotila käytössä');
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    // Sync button
    document.getElementById('btn-sync').addEventListener('click', async () => {
      const btn = document.getElementById('btn-sync');
      btn.disabled = true;
      try {
        const state = await apiFetch('/api/sync', { method: 'POST' });
        applyState(state);
        await loadMainHistory();
        if (state.mode === 'live') {
          const added = state.historyBackfill?.insertedPoints || 0;
          showToast(
            added > 0
              ? `Päivitetty Aqara Cloudista (+${added} historiapistettä)`
              : 'Laitetiedot päivitetty Aqara Cloudista'
          );
        } else {
          showToast('Uusi mittaus generoitu');
        }
      } catch (err) {
        showToast(`Päivitysvirhe: ${err.message}`);
      } finally {
        btn.disabled = false;
      }
    });

    // Manual 7-day cloud history backfill button
    const backfillBtn = document.getElementById('btn-backfill-history');
    if (backfillBtn) {
      backfillBtn.addEventListener('click', async () => {
        const label = document.getElementById('btn-backfill-label');
        backfillBtn.disabled = true;
        if (label) label.textContent = 'Haetaan pilvestä...';
        try {
          const res = await apiFetch('/api/history/backfill', {
            method: 'POST',
            body: JSON.stringify({ forceFull: true })
          });
          if (res.state) applyState(res.state);
          await loadMainHistory();
          const added = res.insertedPoints || 0;
          showToast(
            added > 0
              ? `Pilvihistoria haettu (${res.devicesProcessed} anturia, +${added} mittauspistettä)`
              : `Pilvihistoria tarkistettu (${res.devicesProcessed} anturia, kaikki pisteet olivat jo tallessa)`
          );
        } catch (err) {
          showToast(`Pilvihistorian haku epäonnistui: ${err.message}`);
        } finally {
          backfillBtn.disabled = false;
          if (label) label.textContent = 'Hae pilvihistoria (7 pv)';
        }
      });
    }

    // Device manager triggers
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
        if (res.device.category === 'sensor' && res.device.temperature !== null) {
          appState.selectedSensorId = res.device.id;
        }
        await loadMainHistory();
        resetDeviceForm();
        renderDeviceManagerList(res.state);
        showToast(`Laite '${res.device.name}' tallennettu.`);
      } catch (err) {
        showToast(`Virhe tallennuksessa: ${err.message}`);
      }
    });

    // Detail modal edit action
    document.getElementById('btn-detail-edit').addEventListener('click', () => {
      const deviceId = appState.detailDeviceId;
      closeModal('modal-device-detail');
      if (deviceId) {
        openDeviceModalFor(deviceId);
      }
    });

    // Modal triggers & close
    document.getElementById('btn-open-alerts').addEventListener('click', () => openModal('modal-alerts'));
    document.getElementById('btn-edit-alerts-inline').addEventListener('click', () => openModal('modal-alerts'));
    document.getElementById('btn-open-aqara').addEventListener('click', () => openModal('modal-aqara'));
    document.getElementById('btn-fix-live-config').addEventListener('click', () => openModal('modal-aqara'));

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAllModals();
      }
    });

    // Main chart range & metric buttons
    document.querySelectorAll('[data-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.mainChart.range = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach((b) =>
          b.classList.toggle('active', b.dataset.range === appState.mainChart.range)
        );
        loadMainHistory();
      });
    });

    document.getElementById('toggle-metric-temp').addEventListener('click', (e) => {
      appState.mainChart.showTemp = !appState.mainChart.showTemp;
      e.currentTarget.classList.toggle('active', appState.mainChart.showTemp);
      drawChart('main');
    });

    document.getElementById('toggle-metric-hum').addEventListener('click', (e) => {
      appState.mainChart.showHumidity = !appState.mainChart.showHumidity;
      e.currentTarget.classList.toggle('active', appState.mainChart.showHumidity);
      drawChart('main');
    });

    document.getElementById('toggle-metric-pressure').addEventListener('click', (e) => {
      appState.mainChart.showPressure = !appState.mainChart.showPressure;
      e.currentTarget.classList.toggle('active', appState.mainChart.showPressure);
      drawChart('main');
    });

    document.getElementById('toggle-metric-power')?.addEventListener('click', (e) => {
      appState.mainChart.showPower = !appState.mainChart.showPower;
      e.currentTarget.classList.toggle('active', appState.mainChart.showPower);
      drawChart('main');
    });

    document.getElementById('toggle-metric-switch')?.addEventListener('click', (e) => {
      appState.mainChart.showSwitch = !appState.mainChart.showSwitch;
      e.currentTarget.classList.toggle('active', appState.mainChart.showSwitch);
      drawChart('main');
    });

    // Detail chart range & metric buttons
    document.querySelectorAll('[data-detail-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.detailChart.range = btn.dataset.detailRange;
        document.querySelectorAll('[data-detail-range]').forEach((b) =>
          b.classList.toggle('active', b.dataset.detailRange === appState.detailChart.range)
        );
        if (appState.detailDeviceId) {
          loadDetailHistory(appState.detailDeviceId);
        }
      });
    });

    document.getElementById('detail-toggle-temp').addEventListener('click', (e) => {
      appState.detailChart.showTemp = !appState.detailChart.showTemp;
      e.currentTarget.classList.toggle('active', appState.detailChart.showTemp);
      drawChart('detail');
    });

    document.getElementById('detail-toggle-hum').addEventListener('click', (e) => {
      appState.detailChart.showHumidity = !appState.detailChart.showHumidity;
      e.currentTarget.classList.toggle('active', appState.detailChart.showHumidity);
      drawChart('detail');
    });

    document.getElementById('detail-toggle-pressure').addEventListener('click', (e) => {
      appState.detailChart.showPressure = !appState.detailChart.showPressure;
      e.currentTarget.classList.toggle('active', appState.detailChart.showPressure);
      drawChart('detail');
    });

    document.getElementById('detail-toggle-power')?.addEventListener('click', (e) => {
      appState.detailChart.showPower = !appState.detailChart.showPower;
      e.currentTarget.classList.toggle('active', appState.detailChart.showPower);
      drawChart('detail');
    });

    document.getElementById('detail-toggle-switch')?.addEventListener('click', (e) => {
      appState.detailChart.showSwitch = !appState.detailChart.showSwitch;
      e.currentTarget.classList.toggle('active', appState.detailChart.showSwitch);
      drawChart('detail');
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
        await loadMainHistory();
        closeModal('modal-aqara');
        showToast('Yhdistetty Aqara Cloudiin! Laitteet päivitetty.');
      } catch (err) {
        showAqaraFeedback(err.message, true);
      }
    });

    bindChartInteraction('main');
    bindChartInteraction('detail');

    window.addEventListener('resize', () => {
      drawChart('main');
      if (appState.detailDeviceId) {
        drawChart('detail');
      }
    });
  }

  syncThemeUI();
  bindEvents();
  refreshAll().catch((err) => showToast(`Käynnistysvirhe: ${err.message}`));

  // Refresh view periodically every 30s
  setInterval(() => {
    refreshAll().catch(() => {});
  }, 30000);
})();
