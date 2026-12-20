const BASE = '/api/creative-studio';
const VIDEO_API = '/api/video/editor';
const STATUS_LABELS = Object.freeze({
  queued: 'Queued',
  running: 'Being made',
  done: 'Finished',
  failed: 'Did not finish',
  awaiting_worker: 'Saved — awaiting worker',
  draft_recorded: 'Pending scene review',
});

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

async function fetchJson(path, options = {}) {
  const res = await fetch(BASE + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

function setInlineMessage(deps, text) {
  const box = document.getElementById('storyProductionStatus');
  if (box) box.textContent = text;
  deps.setStatus?.(text);
}

function readProductionOptions() {
  return {
    voice: String(document.getElementById('customStoryVoice')?.value || 'narrator-warm'),
    captions: String(document.getElementById('customStoryCaptions')?.value || 'standard'),
    music: String(document.getElementById('customStoryMusic')?.value || 'gentle-adventure'),
    language: String(document.getElementById('customStoryLanguage')?.value || 'en'),
  };
}

function fillCustomForm(story) {
  const titleEl = document.getElementById('customStoryTitle');
  const scriptEl = document.getElementById('customStoryScript');
  const scenesEl = document.getElementById('customStoryScenes');
  const shapeEl = document.getElementById('customStoryShape');
  if (titleEl) titleEl.value = String(story.title || '').slice(0, 120);
  if (scriptEl) scriptEl.value = String(story.script || '').slice(0, 4000);
  if (scenesEl) scenesEl.value = String(story.sceneCount || 4);
  if (shapeEl && ['16:9', '9:16', '1:1'].includes(story.defaultShape || story.shape)) {
    shapeEl.value = story.defaultShape || story.shape;
  }
  const opts = story.productionOptions;
  if (opts) {
    const map = { customStoryVoice: opts.voice, customStoryCaptions: opts.captions, customStoryMusic: opts.music, customStoryLanguage: opts.language };
    for (const [id, val] of Object.entries(map)) {
      const node = document.getElementById(id);
      if (node && val && [...node.options].some(o => o.value === val)) node.value = val;
    }
  }
}

function optionSummary(opts) {
  if (!opts) return '';
  return ` · ${opts.voice} · captions: ${opts.captions} · music: ${opts.music} · ${opts.language}`;
}

function buildSceneCard(scene, index) {
  const card = el('div', 'story-review-scene');
  card.dataset.sceneIndex = String(index);
  if (scene.id) card.dataset.sceneId = scene.id;
  const head = el('div', 'story-review-head');
  const titleLabel = el('label', '', `Scene ${index + 1} title`);
  const titleInput = document.createElement('input');
  titleInput.className = 'story-review-title';
  titleInput.maxLength = 120;
  titleInput.value = scene.title || `Scene ${index + 1}`;
  titleLabel.append(titleInput);

  const durLabel = el('label', '', 'Seconds');
  const durInput = document.createElement('input');
  durInput.className = 'story-review-duration';
  durInput.type = 'number';
  durInput.min = '1';
  durInput.max = '120';
  durInput.step = '1';
  durInput.value = String(scene.duration || 6);
  durLabel.append(durInput);
  head.append(titleLabel, durLabel);

  const textLabel = el('label', '', `Scene ${index + 1} narration`);
  const textArea = document.createElement('textarea');
  textArea.className = 'story-review-text';
  textArea.maxLength = 2000;
  textArea.value = scene.text || '';
  textLabel.append(textArea);

  card.append(head, textLabel);
  return card;
}

function collectReviewedScenes() {
  const host = document.getElementById('storyReviewScenes');
  if (!host) return [];
  return [...host.querySelectorAll('.story-review-scene')].map((card, idx) => {
    const title = String(card.querySelector('.story-review-title')?.value || '').trim() || `Scene ${idx + 1}`;
    const text = String(card.querySelector('.story-review-text')?.value || '').trim();
    const duration = Math.max(1, Math.min(120, Math.round(Number(card.querySelector('.story-review-duration')?.value) || 6)));
    return { ...(card.dataset.sceneId ? { id: card.dataset.sceneId } : {}), title, text, duration };
  });
}

function openReviewPanel(state, entry) {
  const panel = document.getElementById('storyReviewPanel');
  const heading = document.getElementById('storyReviewHeading');
  const meta = document.getElementById('storyReviewMeta');
  const host = document.getElementById('storyReviewScenes');
  if (!panel || !host) return;
  state.review = {
    jobId: entry.job.id,
    projectId: entry.job.projectId || entry.project?.id || null,
    projectRevision: entry.job.projectRevision || entry.project?.revision || 1,
    title: entry.job.title,
    shape: entry.job.shape,
    productionOptions: entry.productionOptions || entry.job.productionOptions || readProductionOptions(),
  };
  const scenes = entry.scenes || entry.job.scenes || entry.project?.model?.scenes || [];
  if (heading) heading.textContent = `Review scenes: ${entry.job.title}`;
  if (meta) meta.textContent = `${scenes.length} scenes · ${entry.job.shape}${optionSummary(state.review.productionOptions)} · Not sent to render yet`;
  host.replaceChildren(...scenes.map((scene, idx) => buildSceneCard(scene, idx)));
  panel.hidden = false;
}

function closeReviewPanel(state) {
  state.review = null;
  const panel = document.getElementById('storyReviewPanel');
  if (panel) panel.hidden = true;
}

function renderJobRow(tbody, job, onReviewJob, onEditInVideo) {
  const tr = tbody.insertRow();
  const c1 = tr.insertCell();
  const c2 = tr.insertCell();
  const c3 = tr.insertCell();
  c1.append(el('strong', 'item', job.title || 'Untitled story'));
  const statusWord = STATUS_LABELS[job.status] || job.status || 'Recorded';
  c2.textContent = `${statusWord} · ${job.sceneCount} scenes · ${job.shape}${optionSummary(job.productionOptions)}`;
  if (job.status === 'draft_recorded') {
    const revBtn = el('button', 'story-inline-btn', 'Review & approve');
    revBtn.type = 'button';
    revBtn.dataset.reviewJobId = job.id;
    revBtn.onclick = () => onReviewJob(job);
    c3.append(revBtn);
  }
  if (job.source === 'creative-studio' && typeof onEditInVideo === 'function') {
    const vidBtn = el('button', 'story-inline-btn', 'Edit in Video Studio');
    vidBtn.type = 'button';
    vidBtn.dataset.editVideoJobId = job.id;
    vidBtn.onclick = () => onEditInVideo(job, vidBtn);
    c3.append(vidBtn);
  }
  if (job.script) {
    const loadBtn = el('button', 'story-inline-btn', 'Load script');
    loadBtn.type = 'button';
    loadBtn.onclick = () => fillCustomForm(job);
    c3.append(loadBtn);
  }
}

async function refreshStoryJobs(onReviewJob, onEditInVideo) {
  const host = document.getElementById('storyJobsRecords');
  if (!host) return [];
  const res = await fetchJson('/stories/jobs').catch(() => ({ ok: false, body: {} }));
  if (!res.ok || !Array.isArray(res.body.jobs)) return [];
  host.replaceChildren();
  const jobs = res.body.jobs;
  if (!jobs.length) return [];
  const wrap = el('div', 'table-scroll');
  const table = el('table', 'records');
  table.setAttribute('aria-label', 'Recorded story jobs');
  const head = table.createTHead().insertRow();
  for (const label of ['Story', 'Status', '']) head.append(el('th', '', label));
  const tbody = table.createTBody();
  for (const job of jobs) renderJobRow(tbody, job, onReviewJob, onEditInVideo);
  wrap.append(table);
  host.append(wrap);
  return jobs;
}

function renderLibraryItem(story, onChoose, onStageReview) {
  const card = el('article', 'story-lib-item');
  card.dataset.storySlug = story.slug;
  const top = el('div', 'story-lib-head');
  top.append(el('strong', 'story-lib-title', story.title));
  const badge = el('span', story.made ? 'story-badge story-badge-made' : 'story-badge story-badge-new', story.made ? 'Made' : 'Not made yet');
  badge.dataset.storyStatus = story.made ? 'made' : 'not-made';
  top.append(badge);
  const meta = el('p', 'story-lib-meta', `${story.category} · ${story.sceneCount} scenes · ${story.defaultShape}${story.lastJobStatus && !story.made ? ` · ${STATUS_LABELS[story.lastJobStatus] || story.lastJobStatus}` : ''}`);
  const summary = el('p', 'story-lib-summary', story.summary);
  const actions = el('div', 'story-lib-actions');
  const chooseBtn = el('button', '', 'Choose / Produce');
  chooseBtn.type = 'button';
  chooseBtn.dataset.chooseStory = story.slug;
  chooseBtn.onclick = () => onChoose(story, chooseBtn);
  const reviewBtn = el('button', '', 'Review scenes');
  reviewBtn.type = 'button';
  reviewBtn.dataset.reviewStory = story.slug;
  reviewBtn.onclick = () => onStageReview(story, reviewBtn);
  actions.append(chooseBtn, reviewBtn);
  card.append(top, meta, summary, actions);
  return card;
}

async function refreshStoryLibrary(onChoose, onStageReview) {
  const list = document.getElementById('storyLibraryList');
  if (!list) return null;
  const res = await fetchJson('/stories/library').catch(() => ({ ok: false, body: {} }));
  if (!res.ok || !Array.isArray(res.body.stories)) return null;
  list.replaceChildren();
  for (const story of res.body.stories) list.append(renderLibraryItem(story, onChoose, onStageReview));
  return res.body;
}

async function refreshAll(deps, callbacks) {
  await Promise.all([
    refreshStoryJobs(callbacks.onReviewJob, callbacks.onEditInVideo),
    refreshStoryLibrary(callbacks.onChoose, callbacks.onStageReview),
    deps.refreshEvidence?.(),
  ]);
}

async function videoJson(path, options = {}) {
  const res = await fetch(VIDEO_API + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { Accept: 'application/json', ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}), ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function uploadClipToVideo(blob, fileName, chunkBytes) {
  if (Number.isInteger(chunkBytes) && chunkBytes > 0 && chunkBytes <= 131072) {
    const begin = await videoJson('/media?kind=video', { method: 'POST', body: JSON.stringify({ op: 'begin', bytes: blob.size }) });
    if (!begin.ok) throw Error(begin.body?.error || `Video upload failed (${begin.status}).`);
    for (let offset = 0; offset < blob.size; offset += chunkBytes) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + chunkBytes).arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const sha256 = Array.from(digest, v => v.toString(16).padStart(2, '0')).join('');
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      const step = await videoJson('/media?kind=video', { method: 'POST', body: JSON.stringify({ op: 'chunk', id: begin.body.id, offset, data: btoa(bin), sha256 }) });
      if (!step.ok) throw Error(step.body?.error || `Video upload chunk failed (${step.status}).`);
    }
    const done = await videoJson('/media?kind=video', { method: 'POST', body: JSON.stringify({ op: 'finish', id: begin.body.id }) });
    if (!done.ok) throw Error(done.body?.error || `Video upload finish failed (${done.status}).`);
    return done.body.media;
  }
  const form = new FormData();
  form.append('media', blob, fileName || 'story.mp4');
  const res = await fetch(`${VIDEO_API}/media?kind=video`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(body?.error || `Video upload failed (${res.status}).`);
  return body.media;
}

function buildTimelinePayload(pkg, media) {
  const maxFrames = Math.max(1, Number(media?.frames) || Number(pkg.totalFrames) || 30);
  const segments = (pkg.sceneClips || []).map((c, idx) => {
    const inF = Math.min(maxFrames - 1, Math.max(0, Math.round(c.inFrame)));
    const outF = Math.min(maxFrames, Math.max(inF + 1, Math.round(c.outFrame)));
    return { id: c.id || `s${idx + 1}`, source: 'v1', in: inF, out: outF, volume: 100 };
  });
  const total = segments.reduce((sum, s) => sum + (s.out - s.in), 0);
  const captions = (pkg.captionCues || []).map((cue, idx) => {
    const start = Math.min(total - 1, Math.max(0, Math.round(cue.start)));
    const end = Math.min(total, Math.max(start + 1, Math.round(cue.end)));
    return {
      id: cue.id || `c${idx + 1}`, text: cue.text, start, end, position: cue.position, size: cue.size,
      ...(cue.color ? { color: cue.color } : {}), ...(cue.background ? { background: cue.background } : {}),
    };
  });
  return {
    title: pkg.title,
    document: {
      version: 1, name: pkg.title, profile: 'hd720p30', aspectRatio: pkg.aspectRatio,
      sources: { v1: { kind: 'video', asset: media.id, name: media.name || pkg.fileName, frames: maxFrames, width: Number(media.width) || pkg.width, height: Number(media.height) || pkg.height, audio: Boolean(media.audio) } },
      segments, titles: [], audioBed: null,
      ...(captions.length ? { captions } : {}),
    },
  };
}

function showVideoProjectLink(deps, pkg, project) {
  const box = document.getElementById('storyProductionStatus');
  const capSummary = pkg.captionsEnabled ? `${pkg.captionCues.length} editable captions` : 'captions off';
  const summary = `Created Video Studio project "${pkg.title}" (${pkg.sceneClips.length} scene clips · ${capSummary}). `;
  if (box) {
    box.dataset.videoProjectId = project.id;
    const link = el('a', 'story-video-link', `Open "${pkg.title}" in Video Studio`);
    link.href = `/cockpit/?app=video&project=${encodeURIComponent(project.id)}`;
    link.target = '_top';
    box.replaceChildren(document.createTextNode(summary), link);
  }
  deps.setStatus?.(summary.trim());
}

async function openStoryInVideoStudio(deps, job, btn) {
  if (btn) btn.disabled = true;
  setInlineMessage(deps, `Preparing "${job.title}" for Video Studio…`);
  try {
    const pkgRes = await fetchJson(`/stories/jobs/${encodeURIComponent(job.id)}/video-package`, { method: 'POST', body: '{}' });
    if (!pkgRes.ok) throw Error(pkgRes.body?.message || pkgRes.body?.error || `Could not prepare video clip (${pkgRes.status}).`);
    const pkg = pkgRes.body;
    const capsRes = await videoJson('/capabilities');
    if (!capsRes.ok) {
      const box = document.getElementById('storyProductionStatus');
      if (box) {
        const dl = el('a', 'story-video-link', 'Download prepared clip (.mp4)');
        dl.href = pkg.mediaUrl;
        dl.download = pkg.fileName;
        box.replaceChildren(document.createTextNode('Video Studio is not reachable with your current session. '), dl);
      }
      deps.setStatus?.('Video Studio is not reachable right now.');
      return;
    }
    const clipRes = await fetch(pkg.mediaUrl, { credentials: 'same-origin', cache: 'no-store' });
    if (!clipRes.ok) throw Error(`Could not load prepared story clip (${clipRes.status}).`);
    const media = await uploadClipToVideo(await clipRes.blob(), pkg.fileName, capsRes.body?.mediaTransport?.chunkBytes ?? null);
    const created = await videoJson('/projects', { method: 'POST', body: JSON.stringify(buildTimelinePayload(pkg, media)) });
    if (!created.ok || !created.body?.project?.id) throw Error(created.body?.error || `Could not create Video Studio project (${created.status}).`);
    showVideoProjectLink(deps, pkg, created.body.project);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not open story in Video Studio.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function submitMakeNext(deps, btn, callbacks) {
  btn.disabled = true;
  setInlineMessage(deps, 'Checking for the next story…');
  try {
    const res = await fetchJson('/stories/next', { method: 'POST', body: JSON.stringify(readProductionOptions()) });
    if (res.status === 503 && res.body?.error === 'worker_unavailable') {
      setInlineMessage(deps, res.body.message || 'No Vids worker is online right now — connect a worker or save/edit your story script below.');
      return;
    }
    if (!res.ok) {
      setInlineMessage(deps, res.body?.message || res.body?.error || `Could not start the next story (${res.status}).`);
      return;
    }
    setInlineMessage(deps, res.body.message || 'Started the next story.');
    await refreshAll(deps, callbacks);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not reach Creative Studio right now.');
  } finally {
    btn.disabled = false;
  }
}

async function submitLibraryChoice(deps, state, story, btn, reviewBeforeRender, callbacks) {
  fillCustomForm(story);
  btn.disabled = true;
  setInlineMessage(deps, reviewBeforeRender ? `Staging scenes for "${story.title}"…` : `Preparing "${story.title}"…`);
  try {
    const payload = { story: story.slug, sceneCount: story.sceneCount, shape: story.defaultShape, ...readProductionOptions(), ...(reviewBeforeRender ? { reviewBeforeRender: true } : {}) };
    const res = await fetchJson('/stories/produce', { method: 'POST', body: JSON.stringify(payload) });
    if (!res.ok) {
      setInlineMessage(deps, res.body?.message || res.body?.error || `Could not produce "${story.title}" (${res.status}).`);
      return;
    }
    if (reviewBeforeRender) openReviewPanel(state, res.body);
    setInlineMessage(deps, res.body.message || `Saved "${story.title}".`);
    await refreshAll(deps, callbacks);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not reach Creative Studio right now.');
  } finally {
    btn.disabled = false;
  }
}

async function submitCustomForm(deps, state, btn, reviewBeforeRender, callbacks) {
  const title = String(document.getElementById('customStoryTitle')?.value || '').trim();
  const script = String(document.getElementById('customStoryScript')?.value || '').trim();
  const sceneCount = Number(document.getElementById('customStoryScenes')?.value);
  const shape = String(document.getElementById('customStoryShape')?.value || '16:9');
  if (!title || !script) {
    setInlineMessage(deps, 'Enter both a title and a script before producing a custom story.');
    return;
  }
  if (!Number.isSafeInteger(sceneCount) || sceneCount < 1 || sceneCount > 12) {
    setInlineMessage(deps, 'Choose a whole scene count between 1 and 12.');
    return;
  }
  if (btn) btn.disabled = true;
  setInlineMessage(deps, reviewBeforeRender ? `Staging scenes for "${title}"…` : `Saving "${title}"…`);
  try {
    const payload = { title, script, sceneCount, shape, ...readProductionOptions(), ...(reviewBeforeRender ? { reviewBeforeRender: true } : {}) };
    const res = await fetchJson('/stories/produce', { method: 'POST', body: JSON.stringify(payload) });
    if (!res.ok) {
      setInlineMessage(deps, res.body?.message || res.body?.error || `Could not save "${title}" (${res.status}).`);
      return;
    }
    if (reviewBeforeRender) openReviewPanel(state, res.body);
    setInlineMessage(deps, res.body.message || `Saved "${title}".`);
    await refreshAll(deps, callbacks);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not reach Creative Studio right now.');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function saveReviewedSceneEdits(deps, state, btn, callbacks) {
  if (!state.review?.projectId) {
    setInlineMessage(deps, 'Open a staged story first.');
    return;
  }
  btn.disabled = true;
  try {
    const scenes = collectReviewedScenes();
    const contract = await fetchJson('/source-projects/contract');
    const latest = await fetchJson(`/source-projects/${state.review.projectId}`);
    if (!contract.ok || !latest.ok) {
      setInlineMessage(deps, 'Could not read the staged storyboard project.');
      return;
    }
    const opts = readProductionOptions();
    const saveRes = await fetchJson(`/source-projects/${state.review.projectId}/edits`, {
      method: 'POST',
      body: JSON.stringify({
        baseRevision: latest.body.project.revision,
        requestKey: contract.body.requestKey,
        operations: [
          { op: 'set-production-options', values: opts },
          { op: 'replace-scenes', scenes },
        ],
      }),
    });
    if (!saveRes.ok) {
      setInlineMessage(deps, saveRes.body?.error || 'Could not save scene edits.');
      return;
    }
    state.review.projectRevision = saveRes.body.project.revision;
    state.review.productionOptions = opts;
    setInlineMessage(deps, `Saved scene edits for "${state.review.title}" (revision ${saveRes.body.project.revision}). Not rendered yet.`);
    await refreshAll(deps, callbacks);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not save scene edits.');
  } finally {
    btn.disabled = false;
  }
}

async function approveReviewedStory(deps, state, btn, callbacks) {
  if (!state.review?.jobId) return;
  btn.disabled = true;
  try {
    const scenes = collectReviewedScenes();
    const opts = readProductionOptions();
    const res = await fetchJson(`/stories/jobs/${state.review.jobId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ scenes, ...opts }),
    });
    if (!res.ok) {
      setInlineMessage(deps, res.body?.message || res.body?.error || `Could not approve story (${res.status}).`);
      return;
    }
    closeReviewPanel(state);
    setInlineMessage(deps, res.body.message || 'Approved story for rendering.');
    await refreshAll(deps, callbacks);
  } catch (error) {
    setInlineMessage(deps, error.message || 'Could not approve story right now.');
  } finally {
    btn.disabled = false;
  }
}

export function mountStoryProduction(deps = {}) {
  const state = { review: null };
  const nextBtn = document.getElementById('makeNextStoryBtn');
  const form = document.getElementById('customStoryForm');
  const reviewDraftBtn = document.getElementById('reviewStoryDraftBtn');
  const saveReviewBtn = document.getElementById('saveReviewScenesBtn');
  const approveBtn = document.getElementById('approveRenderStoryBtn');
  const closeReviewBtn = document.getElementById('closeStoryReviewBtn');

  const callbacks = {
    onChoose: (story, btn) => { void submitLibraryChoice(deps, state, story, btn, false, callbacks); },
    onStageReview: (story, btn) => { void submitLibraryChoice(deps, state, story, btn, true, callbacks); },
    onReviewJob: job => {
      fillCustomForm(job);
      openReviewPanel(state, { job, scenes: job.scenes, productionOptions: job.productionOptions });
    },
    onEditInVideo: (job, btn) => { void openStoryInVideoStudio(deps, job, btn); },
  };
  if (nextBtn) nextBtn.addEventListener('click', () => { void submitMakeNext(deps, nextBtn, callbacks); });
  if (form) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      void submitCustomForm(deps, state, form.querySelector('#produceCustomStoryBtn'), false, callbacks);
    });
  }
  if (reviewDraftBtn) {
    reviewDraftBtn.addEventListener('click', () => { void submitCustomForm(deps, state, reviewDraftBtn, true, callbacks); });
  }
  if (saveReviewBtn) saveReviewBtn.addEventListener('click', () => { void saveReviewedSceneEdits(deps, state, saveReviewBtn, callbacks); });
  if (approveBtn) approveBtn.addEventListener('click', () => { void approveReviewedStory(deps, state, approveBtn, callbacks); });
  if (closeReviewBtn) closeReviewBtn.addEventListener('click', () => closeReviewPanel(state));

  void Promise.all([refreshStoryJobs(callbacks.onReviewJob, callbacks.onEditInVideo), refreshStoryLibrary(callbacks.onChoose, callbacks.onStageReview)]);
  return { refresh: () => refreshAll(deps, callbacks) };
}
