
window.__OSHAL_SCREEN_CONTRACT__ = {
  category: 'editor',
  firstAction: 'inject-btn',
};

const model = window.OshalBotForgeModel;
const state = {
  agents: [],
  definitions: [],
  blueprints: [],
  activeId: null,
  activeVersion: null,
  pendingPreview: null,
  busy: false,
};

const el = (id) => document.getElementById(id);

function showError(message) {
  const box = el('forge-alert');
  if (!message) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.textContent = message;
  box.hidden = false;
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...options,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text.slice(0, 240) };
  }
  return { ok: res.ok, status: res.status, data };
}

function readSpecFromForm() {
  return model.normalizeSpec({
    name: el('bot-name').value,
    workerBot: el('worker-bot').value,
    suite: el('bot-suite').value,
    task: el('bot-task').value,
    ioContract: el('bot-io').value,
    guardrails: el('bot-guardrails').value,
    requireApproval: el('require-approval').checked,
  });
}

function renderAgentsSelect() {
  const select = el('worker-bot');
  const previous = select.value;
  select.replaceChildren();
  if (!state.agents.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No installed bots available';
    select.appendChild(opt);
    return;
  }
  for (const bot of state.agents) {
    const opt = document.createElement('option');
    opt.value = bot.name;
    opt.textContent = bot.role ? `${bot.name} (${bot.role})` : bot.name;
    select.appendChild(opt);
  }
  const preferred = state.agents.find((b) => b.name === previous)
    || state.agents.find((b) => b.name === 'codex-packer')
    || state.agents[0];
  if (preferred) select.value = preferred.name;
}

function syncBlueprintExportLinks() {
  const suite = el('blueprint-suite-filter')?.value || 'all';
  const approval = el('blueprint-approval-filter')?.value || 'all';
  const q = (el('blueprint-search')?.value || '').trim();
  const params = new URLSearchParams();
  if (suite !== 'all') params.set('suite', suite);
  if (approval !== 'all') params.set('approval', approval);
  if (q) params.set('q', q);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const csv = el('blueprints-export-csv');
  const json = el('blueprints-export-json');
  const md = el('blueprints-export-md');
  if (csv) csv.setAttribute('href', `/api/codex-packer/blueprints/export.csv${qs}`);
  if (json) json.setAttribute('href', `/api/codex-packer/blueprints/export.json${qs}`);
  if (md) md.setAttribute('href', `/api/codex-packer/blueprints/export.md${qs}`);
}

function renderApprovalChips() {
  const host = el('blueprint-approval-chips');
  if (!host) return;
  const current = el('blueprint-approval-filter')?.value || 'all';
  const reqCount = state.blueprints.filter((b) => b.requireApproval).length;
  const defs = [
    ['all', `All (${state.blueprints.length})`],
    ['required', `Approval gate (${reqCount})`],
    ['direct', `Direct (${state.blueprints.length - reqCount})`],
  ];
  host.replaceChildren();
  for (const [val, label] of defs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'forge-chip';
    btn.dataset.approval = val;
    btn.setAttribute('aria-pressed', current === val ? 'true' : 'false');
    btn.textContent = label;
    btn.addEventListener('click', () => {
      const sel = el('blueprint-approval-filter');
      if (sel) sel.value = val;
      renderBlueprintsList();
    });
    host.appendChild(btn);
  }
}

function loadBlueprintIntoForm(bp) {
  state.activeId = null;
  state.activeVersion = null;
  state.pendingPreview = null;
  el('bot-name').value = bp.name || '';
  el('bot-suite').value = bp.suite || 'ai-productivity';
  el('bot-task').value = bp.task || '';
  el('bot-io').value = bp.ioContract || '';
  el('bot-guardrails').value = bp.guardrails || '';
  el('require-approval').checked = Boolean(bp.requireApproval);
  el('publication-receipt').hidden = true;
  el('draft-status-pill').textContent = `Blueprint: ${bp.name}`;
  showError('');
  el('bot-name').focus();
}

function buildBlueprintRow(bp) {
  const li = document.createElement('li');
  li.className = 'forge-draft-row';
  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = bp.name;
  const badge = document.createElement('span');
  badge.className = bp.requireApproval ? 'forge-badge forge-badge-live' : 'forge-badge';
  badge.textContent = bp.requireApproval ? 'Approval gate' : 'Direct';
  info.append(title, document.createTextNode(' '), badge);
  const loadBtn = document.createElement('button');
  loadBtn.type = 'button';
  loadBtn.className = 'forge-btn';
  loadBtn.textContent = 'Load';
  loadBtn.addEventListener('click', () => loadBlueprintIntoForm(bp));
  li.append(info, loadBtn);
  return li;
}

function renderBlueprintsList() {
  const card = el('blueprints-card');
  const list = el('blueprint-list');
  const summary = el('blueprint-summary');
  const exportsBar = el('blueprint-export-actions');
  if (!list) return;
  syncBlueprintExportLinks();
  list.replaceChildren();
  const hasAny = state.blueprints.length > 0;
  if (card) card.hidden = !hasAny;
  if (exportsBar) exportsBar.hidden = !hasAny;
  if (!hasAny) {
    if (summary) summary.hidden = true;
    return;
  }
  renderApprovalChips();
  const suite = el('blueprint-suite-filter')?.value || 'all';
  const approval = el('blueprint-approval-filter')?.value || 'all';
  const needle = (el('blueprint-search')?.value || '').trim().toLowerCase();
  const matched = state.blueprints.filter((b) => {
    if (suite !== 'all' && b.suite !== suite) return false;
    if (approval === 'required' && !b.requireApproval) return false;
    if (approval === 'direct' && b.requireApproval) return false;
    if (!needle) return true;
    return [b.id, b.name, b.suite, b.task, b.ioContract, b.guardrails].join(' ').toLowerCase().includes(needle);
  });
  if (summary) {
    summary.textContent = `Showing ${matched.length} of ${state.blueprints.length} blueprints`;
    summary.hidden = false;
  }
  if (!matched.length) {
    const li = document.createElement('li');
    li.className = 'forge-hint';
    li.textContent = 'No starter blueprints match this filter.';
    list.appendChild(li);
    return;
  }
  for (const bp of matched) list.appendChild(buildBlueprintRow(bp));
}

function buildDefinitionRow(def) {
  const li = document.createElement('li');
  li.className = 'forge-draft-row';
  const info = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = def.name || 'Untitled bot';
  const badge = document.createElement('span');
  const published = Boolean(def.publication && def.publication.published);
  badge.className = published ? 'forge-badge forge-badge-live' : 'forge-badge';
  badge.textContent = published ? `Live (${def.publication.package})` : `Draft v${def.version || 1}`;
  info.append(title, document.createTextNode(' '), badge);
  const loadBtn = document.createElement('button');
  loadBtn.type = 'button';
  loadBtn.className = 'forge-btn';
  loadBtn.textContent = 'Select';
  loadBtn.addEventListener('click', () => loadDefinitionIntoForm(def.id));
  li.append(info, loadBtn);
  return li;
}

function renderDefinitionsList() {
  const list = el('authored-list');
  const empty = el('authored-empty');
  const tools = el('authored-tools');
  const summary = el('authored-summary');
  list.replaceChildren();
  if (!state.definitions.length) {
    if (tools) tools.hidden = true;
    if (summary) summary.hidden = true;
    empty.textContent = 'No caller-scoped bots drafted yet.';
    empty.hidden = false;
    return;
  }
  if (tools) tools.hidden = false;
  const q = (el('authored-search')?.value || '').trim().toLowerCase();
  const statusFilter = el('authored-status-filter')?.value || 'all';
  const filtered = state.definitions.filter((def) => {
    const published = Boolean(def.publication && def.publication.published);
    if (statusFilter === 'live' && !published) return false;
    if (statusFilter === 'draft' && published) return false;
    if (!q) return true;
    return [def.name || '', def.description || '', def.publication?.package || ''].join(' ').toLowerCase().includes(q);
  });
  if (summary) {
    summary.textContent = `Showing ${filtered.length} of ${state.definitions.length} ${state.definitions.length === 1 ? 'bot' : 'bots'}`;
    summary.hidden = false;
  }
  if (!filtered.length) {
    empty.textContent = 'No authored bots match this filter.';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  for (const def of filtered) list.appendChild(buildDefinitionRow(def));
}

async function loadDefinitionIntoForm(id) {
  showError('');
  const res = await apiJson(`/api/workflow-studio/definitions/${encodeURIComponent(id)}`);
  if (!res.ok || !res.data?.definition) {
    showError(model.describeRefusal(res.status, res.data));
    return;
  }
  const def = res.data.definition;
  state.activeId = def.id;
  state.activeVersion = def.version;
  el('bot-name').value = def.name || '';
  el('bot-task').value = def.description || '';
  const workNode = (def.nodes || []).find((n) => n.type === 'execute-agent');
  const bound = workNode?.config?.agentBinding || workNode?.config?.agentId || '';
  if (bound && [...el('worker-bot').options].some((o) => o.value === bound)) {
    el('worker-bot').value = bound;
  }
  el('require-approval').checked = (def.nodes || []).some((n) => n.type === 'approval-gate');
  el('bot-guardrails').value = def.metadata?.notes || '';
  el('draft-status-pill').textContent = `Editing draft v${def.version}`;
}

async function refreshWorkspace() {
  const [agentsRes, defsRes, bpRes] = await Promise.all([
    apiJson('/api/agents'),
    apiJson('/api/workflow-studio/definitions'),
    apiJson('/api/codex-packer/blueprints/summary'),
  ]);
  if (agentsRes.ok && Array.isArray(agentsRes.data?.agents)) {
    state.agents = agentsRes.data.agents
      .filter((a) => typeof a?.name === 'string' && a.name.trim())
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  renderAgentsSelect();
  if (defsRes.ok && Array.isArray(defsRes.data?.definitions)) {
    state.definitions = defsRes.data.definitions;
  }
  renderDefinitionsList();
  if (bpRes.ok && Array.isArray(bpRes.data?.blueprints)) {
    state.blueprints = bpRes.data.blueprints;
  } else {
    state.blueprints = [];
  }
  renderBlueprintsList();
}

async function saveAndCompileDraft(spec) {
  let id = state.activeId;
  let version = state.activeVersion;
  if (!id) {
    const created = await apiJson('/api/workflow-studio/definitions', {
      method: 'POST',
      body: JSON.stringify({ name: spec.name, description: spec.description || spec.task }),
    });
    if (!created.ok || !created.data?.definition) return created;
    id = created.data.definition.id;
    version = created.data.definition.version;
    state.activeId = id;
    state.activeVersion = version;
  }
  const payload = model.buildSavePayload(id, version, spec);
  const saved = await apiJson(`/api/workflow-studio/definitions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!saved.ok || !saved.data?.definition) return saved;
  state.activeVersion = saved.data.definition.version;
  el('draft-status-pill').textContent = `Saved draft v${state.activeVersion}`;

  return apiJson(`/api/workflow-studio/definitions/${encodeURIComponent(id)}/compile`, {
    method: 'POST',
  });
}

function renderPermissionModal(previewInfo) {
  el('preview-package-id').textContent = previewInfo.packagePreview;
  el('preview-scope').textContent = `${previewInfo.scope} (caller-isolated, live without git commit)`;
  el('preview-worker').textContent = previewInfo.workerBot || 'Unbound';

  const fillList = (id, items) => {
    const ul = el(id);
    ul.replaceChildren();
    for (const line of items) {
      const li = document.createElement('li');
      li.textContent = line;
      ul.appendChild(li);
    }
  };
  fillList('preview-capabilities', previewInfo.capabilities);
  fillList('preview-withheld', previewInfo.withheld);

  const issuesWrap = el('preview-issues-section');
  if (previewInfo.issues.length > 0) {
    fillList('preview-issues', previewInfo.issues);
    issuesWrap.hidden = false;
  } else {
    issuesWrap.hidden = true;
  }

  el('confirm-inject-btn').disabled = !previewInfo.ready;
  el('permission-preview-modal').hidden = false;
  el('confirm-inject-btn').focus();
}

async function handleInjectClick() {
  if (state.busy) return;
  showError('');
  const spec = readSpecFromForm();
  const check = model.validateSpec(spec);
  if (!check.valid) {
    showError(check.errors.join(' '));
    return;
  }
  state.busy = true;
  el('inject-btn').disabled = true;
  try {
    const compiled = await saveAndCompileDraft(spec);
    if (!compiled.ok || !compiled.data?.preview) {
      showError(model.describeRefusal(compiled.status, compiled.data));
      return;
    }
    const previewInfo = model.buildPermissionPreview(spec, compiled.data.preview);
    state.pendingPreview = { id: state.activeId, expectedVersion: state.activeVersion, previewInfo };
    renderPermissionModal(previewInfo);
    await refreshWorkspace();
  } catch {
    showError('Network error while preparing Permission Preview.');
  } finally {
    state.busy = false;
    el('inject-btn').disabled = false;
  }
}

async function handleConfirmInject() {
  if (state.busy || !state.pendingPreview) return;
  state.busy = true;
  el('confirm-inject-btn').disabled = true;
  showError('');
  try {
    const { id, expectedVersion } = state.pendingPreview;
    const pubRes = await apiJson(`/api/workflow-studio/definitions/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ expectedVersion }),
    });
    el('permission-preview-modal').hidden = true;
    state.pendingPreview = null;
    if (!pubRes.ok || !pubRes.data?.publication?.published) {
      showError(model.describeRefusal(pubRes.status, pubRes.data));
      return;
    }
    const pub = pubRes.data.publication;
    await refreshWorkspace();
    el('receipt-package').textContent = pub.package;
    el('receipt-ticket-type').textContent = pub.ticketType;
    el('receipt-version').textContent = `v${pub.version}`;
    el('receipt-mode').textContent = pub.executionMode || 'supported-sequential';
    el('draft-status-pill').textContent = `Live: ${pub.package}`;
    el('publication-receipt').hidden = false;
  } catch {
    el('permission-preview-modal').hidden = true;
    showError('Network error while publishing caller-scoped package.');
  } finally {
    state.busy = false;
  }
}

function resetDraftForm() {
  state.activeId = null;
  state.activeVersion = null;
  state.pendingPreview = null;
  el('bot-name').value = '';
  el('bot-task').value = '';
  el('bot-io').value = '';
  el('bot-guardrails').value = '';
  el('require-approval').checked = false;
  el('publication-receipt').hidden = true;
  el('draft-status-pill').textContent = 'New draft';
  showError('');
}

function importDraftYaml() {
  const parsed = model.parseForgeYamlDraft(el('yaml-import-input').value);
  if (!parsed.name && !parsed.task) {
    showError('Paste a drafted oshal-app.yaml or persona block first.');
    return;
  }
  if (parsed.name) el('bot-name').value = parsed.name;
  if (parsed.task) el('bot-task').value = parsed.task;
  if (parsed.guardrails) el('bot-guardrails').value = parsed.guardrails;
  el('bot-suite').value = parsed.suite;
  showError('');
}

function wireEvents() {
  el('inject-btn').addEventListener('click', handleInjectClick);
  el('confirm-inject-btn').addEventListener('click', handleConfirmInject);
  el('cancel-inject-btn').addEventListener('click', () => {
    state.pendingPreview = null;
    el('permission-preview-modal').hidden = true;
  });
  el('new-draft-btn').addEventListener('click', resetDraftForm);
  el('import-yaml-btn').addEventListener('click', importDraftYaml);
  el('blueprint-search')?.addEventListener('input', renderBlueprintsList);
  el('blueprint-suite-filter')?.addEventListener('change', renderBlueprintsList);
  el('blueprint-approval-filter')?.addEventListener('change', renderBlueprintsList);
  el('authored-search')?.addEventListener('input', renderDefinitionsList);
  el('authored-status-filter')?.addEventListener('change', renderDefinitionsList);
}

wireEvents();
void refreshWorkspace();
