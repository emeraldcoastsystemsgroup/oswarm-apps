'use strict';

const SYSTEM_HUB_CATEGORIES = [
  { id: 'all', label: 'All apps' },
  { id: 'identity', label: 'Identity' },
  { id: 'storage', label: 'Storage' },
  { id: 'cloud', label: 'Cloud' },
];

const SYSTEM_HUB_APPS = [
  {
    app: 'identity',
    title: 'Identity Hub',
    tagline: 'Manage sign-in identities, sessions, connected devices, and account security.',
    probeUrl: '/api/identity/',
    categories: ['identity'],
    modes: [
      { id: 'identity-home', label: 'Open Identity Hub', url: '/api/identity/', primary: true, tags: ['identity'] },
    ],
  },
  {
    app: 'storage',
    title: 'Storage',
    tagline: 'Configure storage destinations, browse connected files, and open the storage assistant.',
    probeUrl: '/api/storage',
    categories: ['storage'],
    modes: [
      { id: 'storage-settings', label: 'Storage Settings', url: '/api/storage', primary: true, tags: ['storage'] },
      { id: 'storage-files', label: 'Browse Files', url: '/api/files', primary: false, tags: ['storage'] },
      { id: 'storage-assistant', label: 'Storage Assistant', url: '/api/storage/assistant/ui', primary: false, tags: ['storage'] },
    ],
  },
  {
    app: 'cloud',
    title: 'Cloud Accounts',
    tagline: 'Connect cloud accounts, review billing projects, and manage platform connectors.',
    probeUrl: '/apps/cloud/ui/index.html',
    categories: ['cloud'],
    modes: [
      { id: 'cloud-accounts', label: 'Cloud Accounts', url: '/apps/cloud/ui/index.html', primary: true, tags: ['cloud'] },
      { id: 'cloud-connections', label: 'Connections Hub', url: '/utilities', primary: false, tags: ['cloud'] },
    ],
  },
];

/** Filter account-infrastructure apps and matching launch destinations by category and keyword. */
function filterApps(category, query) {
  const cat = String(category || 'all').trim().toLowerCase();
  const needle = String(query || '').trim().toLowerCase();
  return SYSTEM_HUB_APPS.filter((entry) => {
    if (cat && cat !== 'all' && !entry.categories.includes(cat)) return false;
    if (!needle) return true;
    const hay = [entry.app, entry.title, entry.tagline]
      .concat(entry.modes.map((m) => `${m.label} ${m.id}`))
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  }).map((entry) => {
    const matchingModes = entry.modes.filter((mode) => {
      if (cat && cat !== 'all' && !mode.tags.includes(cat)) return false;
      if (!needle) return true;
      return `${mode.label} ${mode.id}`.toLowerCase().includes(needle);
    });
    return { ...entry, modes: matchingModes.length ? matchingModes : entry.modes };
  });
}

/** Interpret one same-origin HTTP HEAD probe status for an optional infrastructure app. */
function readinessState(status) {
  if (status === 200 || status === 204 || status === 302 || status === 304) {
    return { state: 'ready', label: 'Installed', tone: 'ok' };
  }
  if (status === 401 || status === 403) {
    return { state: 'auth', label: 'Sign in required', tone: 'warn' };
  }
  if (status === 404) {
    return { state: 'missing', label: 'Not installed yet', tone: 'muted' };
  }
  return { state: 'unknown', label: 'Status unavailable', tone: 'muted' };
}

/** Compute deterministic launcher and probe summary counts over visible apps. */
function summarizeHub(visibleApps, availabilityMap) {
  const list = Array.isArray(visibleApps) ? visibleApps : [];
  const avail = availabilityMap && typeof availabilityMap === 'object' ? availabilityMap : {};
  const counts = {
    visibleApps: list.length,
    totalApps: SYSTEM_HUB_APPS.length,
    visibleDestinations: list.reduce((sum, a) => sum + (Array.isArray(a.modes) ? a.modes.length : 0), 0),
    checkedCount: 0,
    readyCount: 0,
    authCount: 0,
    missingCount: 0,
    unknownCount: 0,
  };
  for (const app of SYSTEM_HUB_APPS) {
    const probe = avail[app.app];
    if (!probe) continue;
    counts.checkedCount += 1;
    if (probe.state === 'ready') counts.readyCount += 1;
    else if (probe.state === 'auth') counts.authCount += 1;
    else if (probe.state === 'missing') counts.missingCount += 1;
    else counts.unknownCount += 1;
  }
  return counts;
}

/** Format a concise read-only summary string for the System Hub status bar. */
function formatSummaryLine(summary) {
  const appWord = summary.visibleApps === 1 ? 'app' : 'apps';
  const destWord = summary.visibleDestinations === 1 ? 'destination' : 'destinations';
  const parts = [`${summary.visibleApps} of ${summary.totalApps} ${appWord}`, `${summary.visibleDestinations} ${destWord}`];
  if (summary.checkedCount > 0) {
    parts.push(`${summary.readyCount} installed`);
    if (summary.authCount > 0) parts.push(`${summary.authCount} sign-in required`);
    if (summary.missingCount > 0) parts.push(`${summary.missingCount} not installed`);
  }
  return parts.join(' · ');
}

const SystemHub = {
  CATEGORIES: SYSTEM_HUB_CATEGORIES,
  APPS: SYSTEM_HUB_APPS,
  filterApps,
  readinessState,
  summarizeHub,
  formatSummaryLine,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = SystemHub;
}
if (typeof globalThis !== 'undefined') {
  globalThis.SystemHub = SystemHub;
}
