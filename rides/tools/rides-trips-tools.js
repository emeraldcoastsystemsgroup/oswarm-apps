/**
 * -----------------------------------------------------------------------------
 * @module rides-trips-tools
 */
(function () {
  'use strict';

  const uiState = {
    q: '',
    rideType: '',
    lastOpts: null,
  };

  /** Parse an explicit finite fare number from a saved trip row, or null when missing. */
  function parseFare(value) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  /** Format whole or decimal USD range concisely for the honest trip summary readout. */
  function formatMoney(n) {
    return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
  }

  /** Build a native attachment download href matching the active search and ride-type filter. */
  function buildExportHref(api, section, kind) {
    const params = new URLSearchParams();
    const q = uiState.q.trim();
    const rt = uiState.rideType.trim();
    if (q) params.set('q', q);
    if (rt) params.set('rideType', rt);
    const qs = params.toString();
    return `${api}/${section}/export.${kind}${qs ? `?${qs}` : ''}`;
  }

  /** Compute up to 5 most frequent destinations from saved trips, sorted deterministically. */
  function topDestinations(trips) {
    const counts = new Map();
    for (const trip of trips || []) {
      const dropoff = String(trip.dropoff || '').trim();
      if (!dropoff) continue;
      const key = dropoff.toLowerCase();
      const entry = counts.get(key) || { dropoff, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
    return [...counts.values()]
      .sort((a, b) => b.count - a.count || a.dropoff.localeCompare(b.dropoff))
      .slice(0, 5);
  }

  /** Filter trips by exact case-insensitive rideType and substring keyword q. */
  function filterTrips(trips) {
    const q = uiState.q.trim().toLowerCase();
    const rt = uiState.rideType.trim().toLowerCase();
    return (trips || []).filter((trip) => {
      if (rt && String(trip.ride_type || '').trim().toLowerCase() !== rt) return false;
      if (!q) return true;
      const hay = [trip.pickup, trip.dropoff, trip.ride_type].map((v) => String(v || '').toLowerCase()).join(' ');
      return hay.includes(q);
    });
  }

  /** Build the honest summary string covering visible trips and priced vs unpriced estimates. */
  function summaryText(visible, total) {
    if (!total) return '';
    let priced = 0;
    let sumLow = 0;
    let sumHigh = 0;
    for (const trip of visible) {
      const low = parseFare(trip.est_fare_low);
      const high = parseFare(trip.est_fare_high);
      if (low !== null && high !== null) {
        priced += 1;
        sumLow += low;
        sumHigh += high;
      }
    }
    const unpriced = visible.length - priced;
    const countLabel = visible.length === total
      ? `${total} saved ${total === 1 ? 'trip' : 'trips'}`
      : `Showing ${visible.length} of ${total} saved trips`;
    if (!visible.length) return `${countLabel} · no trips match your current filter`;
    const parts = [countLabel];
    if (priced > 0) {
      const range = Math.round(sumLow * 100) === Math.round(sumHigh * 100)
        ? formatMoney(sumLow)
        : `${formatMoney(sumLow)}–${formatMoney(sumHigh)}`;
      parts.push(`${priced} priced (${range} est. total)`);
    }
    if (unpriced > 0) parts.push(`${unpriced} without estimate`);
    return parts.join(' · ');
  }

  /** Build the native attachment export action group (Trips + Destinations CSV/JSON links). */
  function buildExportActions() {
    const actions = document.createElement('div');
    actions.className = 'trips-actions';
    const csvLink = document.createElement('a');
    csvLink.id = 'tripsExportCsv';
    csvLink.className = 'btn';
    csvLink.textContent = 'Export CSV';
    const jsonLink = document.createElement('a');
    jsonLink.id = 'tripsExportJson';
    jsonLink.className = 'btn';
    jsonLink.textContent = 'Export JSON';
    const destCsvLink = document.createElement('a');
    destCsvLink.id = 'tripsDestinationsCsv';
    destCsvLink.className = 'btn';
    destCsvLink.textContent = 'Destinations CSV';
    const destJsonLink = document.createElement('a');
    destJsonLink.id = 'tripsDestinationsJson';
    destJsonLink.className = 'btn';
    destJsonLink.textContent = 'Destinations JSON';
    actions.append(csvLink, jsonLink, destCsvLink, destJsonLink);
    return actions;
  }

  /** Create the Trips toolbar and summary container once inside #tripsView before #tripList. */
  function ensureToolsMount() {
    const view = document.getElementById('tripsView');
    const list = document.getElementById('tripList');
    if (!view || !list) return null;
    let mount = document.getElementById('tripsToolsMount');
    if (mount) return mount;
    mount = document.createElement('div');
    mount.id = 'tripsToolsMount';
    mount.className = 'trips-tools';
    const bar = document.createElement('div');
    bar.className = 'trips-toolbar';

    const search = document.createElement('input');
    search.id = 'tripsSearch';
    search.type = 'search';
    search.placeholder = 'Filter pickup, destination, or ride type…';
    search.setAttribute('aria-label', 'Filter saved trips');
    search.oninput = () => { uiState.q = search.value; rerender(); };

    const typeSelect = document.createElement('select');
    typeSelect.id = 'tripsTypeFilter';
    typeSelect.setAttribute('aria-label', 'Filter by ride type');
    typeSelect.onchange = () => { uiState.rideType = typeSelect.value; rerender(); };

    const clearBtn = document.createElement('button');
    clearBtn.id = 'tripsClearBtn';
    clearBtn.type = 'button';
    clearBtn.className = 'btn';
    clearBtn.textContent = 'Clear';
    clearBtn.hidden = true;
    clearBtn.onclick = () => {
      uiState.q = ''; uiState.rideType = ''; search.value = ''; typeSelect.value = ''; rerender();
    };

    bar.append(search, typeSelect, clearBtn, buildExportActions());
    const destBar = document.createElement('div');
    destBar.id = 'tripsDestinations';
    destBar.className = 'trips-dest-bar';
    destBar.setAttribute('role', 'group');
    destBar.setAttribute('aria-label', 'Filter by frequent destinations');
    destBar.hidden = true;
    const summary = document.createElement('p');
    summary.id = 'tripsSummary';
    summary.className = 'trips-summary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    mount.append(bar, destBar, summary);
    view.insertBefore(mount, list);
    return mount;
  }

  /** Render 1-tap frequent-destination filter chips using pure DOM creation. */
  function renderDestinationChips(bar, trips) {
    const items = topDestinations(trips);
    if (!items.length) {
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    bar.hidden = false;
    const activeNeedle = uiState.q.trim().toLowerCase();
    const label = document.createElement('span');
    label.className = 'trips-dest-label';
    label.textContent = 'Top destinations:';
    const chips = items.map((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trips-dest-chip';
      const active = activeNeedle === item.dropoff.toLowerCase();
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('data-destination', item.dropoff);
      btn.textContent = `${item.dropoff} (${item.count})`;
      btn.onclick = () => {
        const nextQ = active ? '' : item.dropoff;
        uiState.q = nextQ;
        const search = document.getElementById('tripsSearch');
        if (search) search.value = nextQ;
        rerender();
      };
      return btn;
    });
    bar.replaceChildren(label, ...chips);
  }

  /** Sync ride-type dropdown options from the rider's saved trips while preserving selection. */
  function syncRideTypes(select, trips) {
    const types = [...new Set((trips || []).map((t) => String(t.ride_type || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    if (uiState.rideType && !types.some((t) => t.toLowerCase() === uiState.rideType.toLowerCase())) {
      uiState.rideType = '';
    }
    const opts = [document.createElement('option')];
    opts[0].value = '';
    opts[0].textContent = 'All ride types';
    for (const rt of types) {
      const opt = document.createElement('option');
      opt.value = rt.toLowerCase();
      opt.textContent = rt;
      opts.push(opt);
    }
    select.replaceChildren(...opts);
    select.value = uiState.rideType;
  }

  /** Build one .trip-row node preserving the exact Trips screen DOM contract. */
  function buildTripRow(trip, index, opts) {
    const row = document.createElement('div');
    row.className = 'trip-row';
    const when = document.createElement('div');
    when.className = 'trip-when';
    when.textContent = opts.tripWhen(trip.created_at);
    const route = document.createElement('div');
    route.className = 'trip-route';
    route.textContent = `${trip.pickup || 'My location'} → ${trip.dropoff || 'Destination'}`;
    const fare = document.createElement('div');
    fare.className = 'trip-fare';
    fare.textContent = opts.tripFare(trip);
    const btn = document.createElement('button');
    btn.className = 'btn primary';
    btn.type = 'button';
    btn.setAttribute('data-ride-again', String(index));
    btn.textContent = 'Ride again';
    btn.onclick = () => opts.onRideAgain(trip);
    row.append(when, route, fare, btn);
    return row;
  }

  /** Render an empty state inside #tripList without innerHTML. */
  function renderEmpty(list, message, buttonLabel, onClick, buttonId, roleStatus) {
    const box = document.createElement('div');
    box.className = 'empty';
    if (roleStatus) box.setAttribute('role', 'status');
    box.textContent = message;
    if (!buttonLabel) {
      list.replaceChildren(box);
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'btn primary';
    btn.type = 'button';
    if (buttonId) btn.id = buttonId;
    btn.textContent = buttonLabel;
    btn.onclick = onClick;
    list.replaceChildren(box, btn);
  }

  /** Re-run rendering with the last known options after a user filter change. */
  function rerender() {
    if (uiState.lastOpts) renderTrips(uiState.lastOpts);
  }

  /** Render the Trips toolbar, honest fare summary, and filtered trip rows. */
  function renderTrips(opts) {
    uiState.lastOpts = opts;
    const list = document.getElementById('tripList');
    if (!list) return;
    const mount = ensureToolsMount();
    const allTrips = Array.isArray(opts.trips) ? opts.trips : [];
    const hasTrips = allTrips.length > 0;
    if (mount) {
      mount.hidden = !hasTrips;
      const select = document.getElementById('tripsTypeFilter');
      if (select) syncRideTypes(select, allTrips);
      const clearBtn = document.getElementById('tripsClearBtn');
      if (clearBtn) clearBtn.hidden = !(uiState.q.trim() || uiState.rideType.trim());
      const csvLink = document.getElementById('tripsExportCsv');
      if (csvLink) csvLink.href = buildExportHref(opts.api, 'history', 'csv');
      const jsonLink = document.getElementById('tripsExportJson');
      if (jsonLink) jsonLink.href = buildExportHref(opts.api, 'history', 'json');
      const destCsvLink = document.getElementById('tripsDestinationsCsv');
      if (destCsvLink) destCsvLink.href = buildExportHref(opts.api, 'destinations', 'csv');
      const destJsonLink = document.getElementById('tripsDestinationsJson');
      if (destJsonLink) destJsonLink.href = buildExportHref(opts.api, 'destinations', 'json');
      const destBar = document.getElementById('tripsDestinations');
      if (destBar) renderDestinationChips(destBar, allTrips);
    }
    if (!hasTrips) {
      if (opts.tripsRead === false) {
        renderEmpty(list, 'Your trips could not be read right now.', '', null, '', true);
      } else {
        renderEmpty(
          list,
          'No trips yet. Plan one in Get a Ride and open it in Uber; it is listed here.',
          'Get a ride',
          opts.onPlan,
          'tripsPlan',
          false,
        );
      }
      return;
    }
    const visible = filterTrips(allTrips);
    const summary = document.getElementById('tripsSummary');
    if (summary) summary.textContent = summaryText(visible, allTrips.length);
    if (!visible.length) {
      renderEmpty(list, 'No saved trips match that filter.', 'Clear filter', () => {
        uiState.q = '';
        uiState.rideType = '';
        const search = document.getElementById('tripsSearch');
        if (search) search.value = '';
        const select = document.getElementById('tripsTypeFilter');
        if (select) select.value = '';
        rerender();
      }, 'tripsResetFilter', true);
      return;
    }
    list.replaceChildren(...visible.map((trip, i) => buildTripRow(trip, i, opts)));
  }

  window.RidesTripsTools = { renderTrips };
})();
