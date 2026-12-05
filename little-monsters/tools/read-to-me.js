/* Read to Me client controller: tape deck, Study Lens, ambient barge-in, and email assignment sync.
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Implement synchronized chunk playback, tactile & voice transport with <100ms "OK stop" bookmarking, Study Lens camera modes, MP4 render poller, and email assignment watch ingestion.
 */
(function () {
  'use strict';

  var BASE = '/api/education/read-to-me';
  var state = {
    tapes: [],
    activeTape: null,
    activeIndex: 0,
    isPlaying: false,
    rate: 1,
    view: 'transcript',
    synthesizing: false,
    cameraStream: null,
    micActive: false,
    recognition: null,
    lastVoiceCmdAt: 0,
    audio: new Audio(),
    fallbackTimer: null,
    fallbackElapsed: 0,
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtSec(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function setStatus(msg, isErr) {
    var el = $('rtmStatus');
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg || '';
    el.className = 'lm-status lm-mb-md' + (isErr ? ' is-error' : ' is-success');
  }

  async function apiJson(url, opts) {
    var res = await fetch(url, Object.assign({ credentials: 'include' }, opts || {}));
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
    return body;
  }

  function playChime() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.19);
    } catch (_) { /* ignore audio context restrictions */ }
  }

  function stopPlayback() {
    state.isPlaying = false;
    try { state.audio.pause(); } catch (_) { /* ignore */ }
    if (state.fallbackTimer) { clearInterval(state.fallbackTimer); state.fallbackTimer = null; }
    if (typeof window.lmStopSpeak === 'function') window.lmStopSpeak();
    updatePlayButton();
  }

  function updatePlayButton() {
    var btn = $('btnPlayPause');
    if (btn) btn.textContent = state.isPlaying ? '⏸ Pause' : '▶ Play';
  }

  function activeSegment() {
    var t = state.activeTape;
    if (!t || !Array.isArray(t.segments)) return null;
    return t.segments[state.activeIndex] || t.segments[0] || null;
  }

  function currentGlobalTime() {
    var seg = activeSegment();
    if (!seg) return 0;
    var offset = seg.audioReady && Number.isFinite(state.audio.currentTime) && state.audio.src
      ? state.audio.currentTime
      : state.fallbackElapsed;
    return Math.min(state.activeTape.totalDurationSec || seg.endSec, (seg.startSec || 0) + offset);
  }

  function updateTimeReadout() {
    var total = state.activeTape ? (state.activeTape.totalDurationSec || 0) : 0;
    var cur = currentGlobalTime();
    if ($('timeCurrent')) $('timeCurrent').textContent = fmtSec(cur);
    if ($('timeTotal')) $('timeTotal').textContent = fmtSec(total);
    var range = $('scrubRange');
    if (range) {
      range.max = String(Math.max(1, total));
      range.value = String(cur);
    }
  }

  function highlightActiveSegment() {
    var seg = activeSegment();
    var nodes = document.querySelectorAll('.rtm-seg');
    for (var i = 0; i < nodes.length; i += 1) {
      var idx = Number(nodes[i].getAttribute('data-idx'));
      nodes[i].classList.toggle('is-active', idx === state.activeIndex);
      nodes[i].classList.toggle('is-done', idx < state.activeIndex);
      if (idx === state.activeIndex && state.isPlaying && typeof nodes[i].scrollIntoView === 'function') {
        nodes[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
    var markers = document.querySelectorAll('.rtm-marker');
    for (var m = 0; m < markers.length; m += 1) {
      var mIdx = Number(markers[m].getAttribute('data-idx'));
      var nextIdx = m + 1 < markers.length ? Number(markers[m + 1].getAttribute('data-idx')) : Infinity;
      var active = state.activeIndex >= mIdx && state.activeIndex < nextIdx;
      markers[m].classList.toggle('is-active', active);
    }
    if (state.view === 'page' && seg) renderPagePreview(seg.page);
    updateTimeReadout();
  }

  function buildMarkers() {
    var host = $('railMarkers');
    var t = state.activeTape;
    if (!host || !t) return;
    host.innerHTML = '';
    var seen = {};
    for (var i = 0; i < t.segments.length; i += 1) {
      var s = t.segments[i];
      var key = s.page + '|' + s.sectionLabel;
      if (seen[key]) continue;
      seen[key] = true;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rtm-marker';
      btn.setAttribute('data-idx', String(s.index));
      btn.innerHTML = '<span>' + esc(s.sectionLabel || ('p.' + s.page)) + '</span><small>p.' + s.page + '</small>';
      (function (idx) {
        btn.onclick = function () { jumpToSegment(idx, true); };
      })(s.index);
      host.appendChild(btn);
    }
  }

  function renderBookmarks() {
    var t = state.activeTape;
    var host = $('railBookmarks');
    var flags = $('scrubFlags');
    if (!host || !t) return;
    var bms = t.bookmarks || [];
    if ($('bmCount')) $('bmCount').textContent = String(bms.length);
    host.innerHTML = bms.length ? '' : '<p class="lm-help">Say "OK stop" or press Stop &amp; Bookmark.</p>';
    for (var i = 0; i < bms.length; i += 1) {
      var b = bms[i];
      var row = document.createElement('div');
      row.className = 'rtm-bookmark-item';
      row.innerHTML = '<button type="button" class="rtm-bookmark-jump">🔖 p.' + b.pageNumber + ' ' + esc(b.sectionLabel) + ' · ' + fmtSec(b.timestampSec) + '</button>' +
        '<button type="button" class="rtm-bookmark-del" aria-label="Remove bookmark">✕</button>';
      (function (bm) {
        row.querySelector('.rtm-bookmark-jump').onclick = function () {
          jumpToSegment(bm.segmentIndex || 0, true);
        };
        row.querySelector('.rtm-bookmark-del').onclick = function () {
          removeBookmark(bm.bookmarkId);
        };
      })(b);
      host.appendChild(row);
    }
    if (flags) {
      flags.innerHTML = '';
      var total = Math.max(1, t.totalDurationSec || 1);
      for (var j = 0; j < bms.length; j += 1) {
        var dot = document.createElement('span');
        dot.className = 'rtm-flag-dot';
        dot.style.left = Math.min(99, Math.max(1, (bms[j].timestampSec / total) * 100)) + '%';
        flags.appendChild(dot);
      }
    }
  }

  function renderSegments() {
    var host = $('transcriptView');
    var t = state.activeTape;
    if (!host || !t) return;
    host.innerHTML = '';
    for (var i = 0; i < t.segments.length; i += 1) {
      var s = t.segments[i];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rtm-seg';
      btn.setAttribute('data-idx', String(s.index));
      btn.innerHTML = '<span class="rtm-seg-badge">p.' + s.page + (s.sectionLabel && s.sectionLabel !== 'p.' + s.page ? ' · ' + esc(s.sectionLabel) : '') + '</span><span>' + esc(s.text) + '</span>';
      (function (idx) {
        btn.onclick = function () { jumpToSegment(idx, true); };
      })(s.index);
      host.appendChild(btn);
    }
  }

  function renderPagePreview(pageNum) {
    var t = state.activeTape;
    var img = $('pagePreviewImg');
    var empty = $('pagePreviewEmpty');
    if (!t || !img || !empty) return;
    var found = (t.pages || []).find(function (p) { return p.page === pageNum; });
    if (found && found.previewUrl) {
      img.src = found.previewUrl;
      img.hidden = false;
      empty.hidden = true;
    } else {
      img.hidden = true;
      empty.hidden = false;
    }
  }

  function updateVideoPanel() {
    var t = state.activeTape;
    if (!t) return;
    var vid = $('tapeVideoEl');
    var dl = $('btnDownloadVideo');
    var lbl = $('videoProgressLabel');
    if (t.hasVideo && t.videoUrl) {
      if (vid) {
        if (vid.getAttribute('src') !== t.videoUrl) vid.src = t.videoUrl;
        vid.hidden = false;
      }
      if (dl) { dl.href = t.videoUrl + '?download=1'; dl.hidden = false; }
      if (lbl) lbl.textContent = 'MP4 ready (' + t.segments.length + ' highlighted slides)';
    } else {
      if (vid) vid.hidden = true;
      if (dl) dl.hidden = true;
      if (lbl) lbl.textContent = t.videoStatus === 'rendering'
        ? 'Rendering clips (' + (t.videoRenderedSegments || 0) + '/' + t.segments.length + ')…'
        : 'Video not built yet — audio playback works immediately.';
    }
  }

  function switchView(next) {
    state.view = next;
    $('tabTranscript').setAttribute('aria-selected', String(next === 'transcript'));
    $('tabPage').setAttribute('aria-selected', String(next === 'page'));
    $('tabVideo').setAttribute('aria-selected', String(next === 'video'));
    $('transcriptView').hidden = next !== 'transcript';
    $('pageView').hidden = next !== 'page';
    $('videoView').hidden = next !== 'video';
    if (next === 'page' && activeSegment()) renderPagePreview(activeSegment().page);
    if (next === 'video') updateVideoPanel();
  }

  function renderActiveTape() {
    var t = state.activeTape;
    var has = Boolean(t);
    $('emptyTapeState').hidden = has;
    $('deckRoot').hidden = !has;
    $('transportBar').hidden = !has;
    if (!has) return;
    $('activeTapeTitle').textContent = t.title;
    $('activeTapeMeta').textContent = (t.mode === 'explain' ? 'Guided Coach' : 'Read Aloud') + ' · ' +
      t.sourceKind.toUpperCase() + ' · ' + t.pageCount + ' page(s) · ' + (t.synthesizedSegments || 0) + '/' + t.segments.length + ' audio ready';
    buildMarkers();
    renderSegments();
    renderBookmarks();
    updateVideoPanel();
    highlightActiveSegment();
  }

  function renderTapesStrip() {
    var strip = $('tapesStrip');
    if (!strip) return;
    strip.innerHTML = '';
    for (var i = 0; i < state.tapes.length; i += 1) {
      var item = state.tapes[i];
      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'rtm-tape-pill' + (state.activeTape && state.activeTape.tapeId === item.tapeId ? ' is-selected' : '');
      pill.innerHTML = '<strong>' + esc(item.title) + '</strong><small>' + esc(item.sourceKind.toUpperCase()) + ' · ' + fmtSec(item.totalDurationSec) + (item.bookmarkCount ? ' · 🔖 ' + item.bookmarkCount : '') + '</small>';
      (function (id) {
        pill.onclick = function () { loadTape(id, false); };
      })(item.tapeId);
      strip.appendChild(pill);
    }
  }

  async function warmRemainingAudio(tapeId) {
    if (state.synthesizing || !state.activeTape || state.activeTape.tapeId !== tapeId) return;
    var pending = state.activeTape.segments.some(function (s) { return !s.audioReady; });
    if (!pending) return;
    state.synthesizing = true;
    try {
      var res = await apiJson(BASE + '/tapes/' + encodeURIComponent(tapeId) + '/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxSegments: 8 }),
      });
      if (state.activeTape && state.activeTape.tapeId === tapeId && res.tape) {
        var keepIdx = state.activeIndex;
        state.activeTape = res.tape;
        state.activeIndex = Math.min(keepIdx, Math.max(0, res.tape.segments.length - 1));
        $('activeTapeMeta').textContent = (res.tape.mode === 'explain' ? 'Guided Coach' : 'Read Aloud') + ' · ' +
          res.tape.sourceKind.toUpperCase() + ' · ' + res.tape.pageCount + ' page(s) · ' + (res.tape.synthesizedSegments || 0) + '/' + res.tape.segments.length + ' audio ready';
        updateTimeReadout();
      }
      if (res.pendingCount > 0) setTimeout(function () { warmRemainingAudio(tapeId); }, 400);
    } catch (_) { /* client browser TTS stays available fallback */ } finally {
      state.synthesizing = false;
    }
  }

  function playCurrentSegment(startOffset) {
    var seg = activeSegment();
    if (!state.activeTape || !seg) { stopPlayback(); return; }
    state.isPlaying = true;
    state.fallbackElapsed = startOffset || 0;
    updatePlayButton();
    highlightActiveSegment();
    if (state.fallbackTimer) { clearInterval(state.fallbackTimer); state.fallbackTimer = null; }
    if (seg.audioReady && seg.audioUrl) {
      if (state.audio.getAttribute('src') !== seg.audioUrl) state.audio.src = seg.audioUrl;
      state.audio.playbackRate = state.rate;
      state.audio.currentTime = Math.min(Math.max(0, startOffset || 0), Math.max(0, (seg.durationSec || 1) - 0.05));
      state.audio.play().catch(function () { startFallbackSegment(seg); });
      return;
    }
    warmRemainingAudio(state.activeTape.tapeId);
    startFallbackSegment(seg);
  }

  function startFallbackSegment(seg) {
    if (typeof window.lmSpeak === 'function') window.lmSpeak(seg.spokenText || seg.text);
    var est = Math.max(1.5, seg.durationSec || 3);
    state.fallbackTimer = setInterval(function () {
      if (!state.isPlaying) return;
      state.fallbackElapsed += 0.25 * state.rate;
      updateTimeReadout();
      if (state.fallbackElapsed >= est) {
        clearInterval(state.fallbackTimer);
        state.fallbackTimer = null;
        advanceToNextSegment();
      }
    }, 250);
  }

  function advanceToNextSegment() {
    var t = state.activeTape;
    if (!t || !state.isPlaying) return;
    var cur = activeSegment();
    var nextIdx = state.activeIndex + 1;
    if (nextIdx >= t.segments.length) {
      stopPlayback();
      setStatus('Finished reading ' + t.title + '.', false);
      return;
    }
    var nextSeg = t.segments[nextIdx];
    var pauseEachQ = $('chkWorksheetPause') && $('chkWorksheetPause').checked;
    if (pauseEachQ && cur && nextSeg && cur.sectionLabel !== nextSeg.sectionLabel) {
      state.activeIndex = nextIdx;
      stopPlayback();
      highlightActiveSegment();
      setStatus('Paused after ' + cur.sectionLabel + ' — press Play or say "next question" to continue.', false);
      return;
    }
    state.activeIndex = nextIdx;
    playCurrentSegment(0);
  }

  function jumpToSegment(idx, autoPlay) {
    var t = state.activeTape;
    if (!t || !t.segments.length) return;
    state.activeIndex = Math.max(0, Math.min(idx, t.segments.length - 1));
    state.fallbackElapsed = 0;
    if (autoPlay) playCurrentSegment(0);
    else { stopPlayback(); highlightActiveSegment(); }
  }

  function seekToGlobalSec(targetSec) {
    var t = state.activeTape;
    if (!t || !t.segments.length) return;
    var clamped = Math.max(0, Math.min(targetSec, t.totalDurationSec || 0));
    var chosen = t.segments[t.segments.length - 1];
    for (var i = 0; i < t.segments.length; i += 1) {
      if (clamped <= t.segments[i].endSec || i === t.segments.length - 1) { chosen = t.segments[i]; break; }
    }
    state.activeIndex = chosen.index;
    var offset = Math.max(0, clamped - (chosen.startSec || 0));
    if (state.isPlaying) playCurrentSegment(offset);
    else { state.fallbackElapsed = offset; highlightActiveSegment(); }
  }

  function stepSection(dir) {
    var t = state.activeTape;
    var cur = activeSegment();
    if (!t || !cur) return;
    var label = cur.sectionLabel;
    if (dir > 0) {
      for (var i = state.activeIndex + 1; i < t.segments.length; i += 1) {
        if (t.segments[i].sectionLabel !== label) { jumpToSegment(i, state.isPlaying); return; }
      }
      jumpToSegment(t.segments.length - 1, state.isPlaying);
      return;
    }
    for (var j = state.activeIndex - 1; j >= 0; j -= 1) {
      if (t.segments[j].sectionLabel !== label) {
        var targetLabel = t.segments[j].sectionLabel;
        while (j > 0 && t.segments[j - 1].sectionLabel === targetLabel) j -= 1;
        jumpToSegment(j, state.isPlaying);
        return;
      }
    }
    jumpToSegment(0, state.isPlaying);
  }

  async function saveBookmarkAndStop(phrase) {
    stopPlayback();
    playChime();
    var t = state.activeTape;
    var seg = activeSegment();
    if (!t || !seg) return;
    var sec = currentGlobalTime();
    try {
      var res = await apiJson(BASE + '/tapes/' + encodeURIComponent(t.tapeId) + '/bookmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pageNumber: seg.page,
          sectionLabel: seg.sectionLabel || ('p.' + seg.page),
          segmentIndex: seg.index,
          timestampSec: Math.round(sec * 100) / 100,
          phrase: phrase || seg.text.slice(0, 120),
          note: phrase ? 'Voice bookmark' : 'Manual stop',
        }),
      });
      t.bookmarks = (t.bookmarks || []).concat([res.bookmark]);
      renderBookmarks();
      setStatus('Bookmarked Page ' + seg.page + ' (' + (seg.sectionLabel || 'p.' + seg.page) + ') at ' + fmtSec(sec) + '.', false);
    } catch (err) {
      setStatus('Paused, but bookmark save failed: ' + err.message, true);
    }
  }

  async function removeBookmark(bookmarkId) {
    var t = state.activeTape;
    if (!t) return;
    try {
      await apiJson(BASE + '/tapes/' + encodeURIComponent(t.tapeId) + '/bookmarks/' + encodeURIComponent(bookmarkId), { method: 'DELETE' });
      t.bookmarks = (t.bookmarks || []).filter(function (b) { return b.bookmarkId !== bookmarkId; });
      renderBookmarks();
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  async function loadTape(tapeId, autoPlay) {
    stopPlayback();
    var res = await apiJson(BASE + '/tapes/' + encodeURIComponent(tapeId));
    state.activeTape = res.tape;
    state.activeIndex = 0;
    state.fallbackElapsed = 0;
    renderTapesStrip();
    renderActiveTape();
    warmRemainingAudio(tapeId);
    if (autoPlay) playCurrentSegment(0);
  }

  async function refreshTapes(selectId) {
    var res = await apiJson(BASE + '/tapes');
    state.tapes = res.tapes || [];
    renderTapesStrip();
    var pick = selectId || (state.activeTape && state.tapes.some(function (x) { return x.tapeId === state.activeTape.tapeId; }) ? state.activeTape.tapeId : (state.tapes[0] && state.tapes[0].tapeId));
    if (pick) await loadTape(pick, false);
    else { state.activeTape = null; renderActiveTape(); }
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Could not read file')); };
      reader.readAsDataURL(file);
    });
  }

  async function uploadPdfOrTextFile(file) {
    if (!file) return;
    setStatus('Reading "' + file.name + '" and creating tape…', false);
    try {
      var isText = /^text\//i.test(file.type) || /\.txt$/i.test(file.name);
      var payload = isText
        ? { title: file.name, sourceName: file.name, sourceKind: 'text', text: await file.text() }
        : { title: file.name, sourceName: file.name, sourceKind: 'pdf', pdfBase64: await fileToBase64(file) };
      var res = await apiJson(BASE + '/tapes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      await refreshTapes(res.tape.tapeId);
      setStatus('Tape ready: "' + res.tape.title + '". Press Play or click any line.', false);
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  async function importArtifactRef(ref) {
    setStatus('Importing shared file into Read to Me…', false);
    try {
      var res = await apiJson(BASE + '/from-artifact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: ref }),
      });
      await refreshTapes(res.tape.tapeId);
      setStatus('Imported "' + res.tape.title + '".', false);
      playCurrentSegment(0);
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  async function openCameraDrawer() {
    $('cameraDrawer').hidden = false;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('camera unavailable');
      state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      $('lensVideo').srcObject = state.cameraStream;
      $('liveVideoWrap').hidden = false;
    } catch (_) {
      $('liveVideoWrap').hidden = true;
      setStatus('Live camera blocked here — use "Snap / Choose Photo" to capture a worksheet page.', false);
    }
  }

  function closeCameraDrawer() {
    $('cameraDrawer').hidden = true;
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach(function (t) { t.stop(); });
      state.cameraStream = null;
    }
    $('lensVideo').srcObject = null;
    $('liveVideoWrap').hidden = true;
  }

  async function captureCameraFrameBase64() {
    var fileEl = $('lensFileInput');
    if (fileEl && fileEl.files && fileEl.files[0]) {
      var f = fileEl.files[0];
      fileEl.value = '';
      return { base64: await fileToBase64(f), mimeType: f.type || 'image/png' };
    }
    var video = $('lensVideo');
    if (state.cameraStream && video && video.videoWidth > 0) {
      var canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      return { base64: canvas.toDataURL('image/jpeg', 0.9), mimeType: 'image/jpeg' };
    }
    return null;
  }

  async function submitStudyLens(mode) {
    var frame = await captureCameraFrameBase64();
    if (!frame) {
      setStatus('Take or choose a worksheet photo first.', true);
      return;
    }
    setStatus(mode === 'explain' ? 'Study Lens is building your step-by-step explanation tape…' : 'Study Lens is reading the page…', false);
    try {
      var q = $('lensQuestion') ? $('lensQuestion').value.trim() : '';
      var res = await apiJson(BASE + '/camera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: frame.base64, mimeType: frame.mimeType, mode: mode, question: q }),
      });
      closeCameraDrawer();
      await refreshTapes(res.tape.tapeId);
      setStatus('Ready! Playing "' + res.tape.title + '".', false);
      playCurrentSegment(0);
    } catch (err) {
      setStatus(err.message, true);
    }
  }

  async function buildMp4Tape() {
    var t = state.activeTape;
    if (!t) return;
    $('btnRenderVideo').disabled = true;
    try {
      for (var step = 0; step < 30; step += 1) {
        var res = await apiJson(BASE + '/tapes/' + encodeURIComponent(t.tapeId) + '/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        state.activeTape = res.tape;
        updateVideoPanel();
        if (res.render && res.render.videoStatus === 'ready') {
          setStatus('Highlighted MP4 video tape is ready!', false);
          break;
        }
        if (res.render && res.render.videoStatus === 'failed') break;
      }
    } catch (err) {
      setStatus('MP4 render failed: ' + err.message, true);
    } finally {
      $('btnRenderVideo').disabled = false;
    }
  }

  function isEchoOfPlayingText(heard) {
    var seg = activeSegment();
    if (!state.isPlaying || !seg) return false;
    var hWords = String(heard || '').toLowerCase().split(/\s+/).filter(Boolean);
    var sText = String(seg.text || '').toLowerCase();
    if (hWords.length < 3) return false;
    var overlap = hWords.filter(function (w) { return w.length > 2 && sText.indexOf(w) !== -1; }).length;
    return overlap / hWords.length >= 0.65;
  }

  function handleSpokenCommand(transcript, isFinal) {
    var text = String(transcript || '').trim();
    if (!text) return false;
    var now = Date.now();
    if (now - state.lastVoiceCmdAt < 900) return false;
    if (/\b(?:ok(?:ay)?\s+stop|stop\s+reading|pause\s+and\s+bookmark)\b/i.test(text)) {
      state.lastVoiceCmdAt = now;
      saveBookmarkAndStop(text);
      return true;
    }
    if (!isFinal && !/\b(?:read\s+this|explain\s+how|next\s+question|rewind|bookmark)\b/i.test(text)) return false;
    if (isEchoOfPlayingText(text)) return false;
    if (/\bexplain\s+(?:how\s+to\s+get\s+the\s+answer|this|how\s+to\s+solve)\b/i.test(text)) {
      state.lastVoiceCmdAt = now; submitStudyLens('explain'); return true;
    }
    if (/\bread\s+this\b/i.test(text)) {
      state.lastVoiceCmdAt = now; submitStudyLens('read'); return true;
    }
    if (/\bbookmark(?:\s+this|\s+here)?\b/i.test(text)) {
      state.lastVoiceCmdAt = now; saveBookmarkAndStop(text); return true;
    }
    if (/\b(?:rewind|go\s+back)\b/i.test(text)) {
      state.lastVoiceCmdAt = now; seekToGlobalSec(currentGlobalTime() - 10); return true;
    }
    if (/\b(?:next\s+(?:question|section|page)|keep\s+going)\b/i.test(text)) {
      state.lastVoiceCmdAt = now; stepSection(1); return true;
    }
    return false;
  }

  function toggleMicGuard() {
    var btn = $('btnMicGuard');
    var lbl = $('micGuardLabel');
    if (state.micActive) {
      state.micActive = false;
      try { if (state.recognition) state.recognition.stop(); } catch (_) { /* ignore */ }
      btn.classList.remove('is-listening');
      btn.setAttribute('aria-pressed', 'false');
      lbl.textContent = 'Voice: "OK stop" Off';
      return;
    }
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setStatus('Live speech recognition is unavailable in this browser — use Stop & Bookmark anytime.', true);
      return;
    }
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then(function (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); })
        .catch(function () { /* recognition manages its own mic request */ });
    }
    var rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = function (evt) {
      for (var i = evt.resultIndex; i < evt.results.length; i += 1) {
        var r = evt.results[i];
        handleSpokenCommand(r[0] && r[0].transcript, r.isFinal);
      }
    };
    rec.onend = function () { if (state.micActive) { try { rec.start(); } catch (_) { /* ignore */ } } };
    state.recognition = rec;
    state.micActive = true;
    btn.classList.add('is-listening');
    btn.setAttribute('aria-pressed', 'true');
    lbl.textContent = 'Listening: "OK stop"';
    try { rec.start(); } catch (_) { /* fallback hook remains active */ }
  }

  async function loadWatches() {
    var data = await apiJson(BASE + '/watches');
    var host = $('watchList');
    if (!host) return;
    var list = data.watches || [];
    host.innerHTML = list.length ? '' : '<p class="lm-help">No assignment email watches yet.</p>';
    for (var i = 0; i < list.length; i += 1) {
      var w = list[i];
      var card = document.createElement('div');
      card.className = 'lm-row';
      card.style.cssText = 'justify-content:space-between;padding:10px 12px;border:1px solid var(--lm-line);border-radius:12px;';
      card.innerHTML = '<div><strong>' + esc(w.label) + '</strong><br><small class="lm-subtle">' +
        esc([w.senderFilter && 'From: ' + w.senderFilter, w.subjectFilter && 'Subject: ' + w.subjectFilter, w.mode].filter(Boolean).join(' · ')) +
        ' · ' + (w.hitCount || 0) + ' tapes created</small></div>' +
        '<button type="button" class="lm-btn lm-btn-ghost lm-btn-sm">Delete</button>';
      (function (id) {
        card.querySelector('button').onclick = async function () {
          await apiJson(BASE + '/watches/' + encodeURIComponent(id), { method: 'DELETE' });
          loadWatches();
        };
      })(w.watchId);
      host.appendChild(card);
    }
    return list;
  }

  function messageMatchesWatch(msg, watch) {
    var from = String(msg.from || '').toLowerCase();
    var subj = String(msg.subject || '').toLowerCase();
    var sf = String(watch.senderFilter || '').toLowerCase().trim();
    var subf = String(watch.subjectFilter || '').toLowerCase().trim();
    if (sf && from.indexOf(sf) === -1) return false;
    if (subf && subj.indexOf(subf) === -1) return false;
    return Boolean(sf || subf);
  }

  async function importMatchedAttachments(detail, matchedWatch, seen) {
    var atts = detail.attachments || [];
    var lastId = '';
    var imported = 0;
    for (var j = 0; j < atts.length; j += 1) {
      var a = atts[j];
      var fn = String(a.filename || '');
      var filterExt = String(matchedWatch.filenameFilter || '.pdf').toLowerCase();
      if (!a.attachmentId || (filterExt && fn.toLowerCase().indexOf(filterExt) === -1 && a.mimeType !== 'application/pdf')) continue;
      if (seen.has(matchedWatch.watchId + '|' + detail.id + '|' + a.attachmentId)) continue;
      var attUrl = '/api/email/message/' + encodeURIComponent(detail.id) + '/attachment/' + encodeURIComponent(a.attachmentId) +
        '?filename=' + encodeURIComponent(fn) + '&mimeType=' + encodeURIComponent(a.mimeType || 'application/pdf');
      var attResp = await fetch(attUrl, { credentials: 'include' });
      if (!attResp.ok) continue;
      var b64 = await fileToBase64(await attResp.blob());
      var savedRes = await apiJson(BASE + '/tapes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: (detail.subject ? detail.subject + ' — ' : '') + fn,
          sourceKind: 'email', mode: matchedWatch.mode || 'read', sourceName: fn,
          pdfBase64: b64, watchId: matchedWatch.watchId, sourceMessageId: detail.id,
          sourceAttachmentId: a.attachmentId, sender: detail.from, subject: detail.subject,
        }),
      });
      if (savedRes && savedRes.tape && savedRes.tape.tapeId) lastId = savedRes.tape.tapeId;
      seen.add(matchedWatch.watchId + '|' + detail.id + '|' + a.attachmentId);
      imported += 1;
    }
    return { imported: imported, lastTapeId: lastId };
  }

  async function syncEmailWatches() {
    setStatus('Checking connected inbox for matching assignment PDFs…', false);
    try {
      var wData = await apiJson(BASE + '/watches');
      var watches = (wData.watches || []).filter(function (w) { return w.enabled; });
      if (!watches.length) { setStatus('Add an Assignment Email Watch rule first.', false); return; }
      var seen = new Set((wData.recentHits || []).map(function (h) { return h.watchId + '|' + h.messageId + '|' + h.attachmentId; }));
      var inbox = await apiJson('/api/email/messages?days=14&max=25');
      var msgs = inbox.messages || [];
      var created = 0;
      var lastTapeId = '';
      for (var i = 0; i < msgs.length; i += 1) {
        var matchedWatch = watches.find(function (w) { return messageMatchesWatch(msgs[i], w); });
        if (!matchedWatch) continue;
        var detail = await apiJson('/api/email/message/' + encodeURIComponent(msgs[i].id));
        var res = await importMatchedAttachments(detail, matchedWatch, seen);
        created += res.imported;
        if (res.lastTapeId) lastTapeId = res.lastTapeId;
      }
      await loadWatches();
      if (created > 0) await refreshTapes(lastTapeId);
      setStatus(created > 0 ? 'Imported ' + created + ' emailed assignment tape(s)!' : 'No new matching assignment PDFs found.', false);
    } catch (err) {
      setStatus('Email assignment sync failed: ' + err.message, true);
    }
  }

  function wireCaptureAndWatchEvents() {
    $('btnUploadPdf').onclick = function () { $('pdfInput').click(); };
    $('pdfInput').onchange = function (e) { uploadPdfOrTextFile(e.target.files[0]); e.target.value = ''; };
    $('btnOpenCamera').onclick = openCameraDrawer;
    $('btnCloseCamera').onclick = closeCameraDrawer;
    $('btnLensRead').onclick = function () { submitStudyLens('read'); };
    $('btnLensExplain').onclick = function () { submitStudyLens('explain'); };
    $('btnToggleWatches').onclick = function () { $('watchesDrawer').hidden = !$('watchesDrawer').hidden; if (!$('watchesDrawer').hidden) loadWatches(); };
    $('btnCloseWatches').onclick = function () { $('watchesDrawer').hidden = true; };
    $('btnSyncWatches').onclick = syncEmailWatches;
    $('watchForm').onsubmit = async function (e) {
      e.preventDefault();
      await apiJson(BASE + '/watches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: $('watchLabel').value.trim(),
          senderFilter: $('watchSender').value.trim(),
          subjectFilter: $('watchSubject').value.trim(),
          mode: $('watchMode').value,
        }),
      });
      $('watchForm').reset();
      await loadWatches();
      setStatus('Saved email assignment watch rule.', false);
    };
  }

  function wireTransportEvents() {
    $('btnMicGuard').onclick = toggleMicGuard;
    $('btnStopBookmark').onclick = function () { saveBookmarkAndStop(''); };
    $('btnPlayPause').onclick = function () { if (state.isPlaying) stopPlayback(); else playCurrentSegment(0); };
    $('btnRewind10').onclick = function () { seekToGlobalSec(currentGlobalTime() - 10); };
    $('btnForward10').onclick = function () { seekToGlobalSec(currentGlobalTime() + 10); };
    $('btnPrevSec').onclick = function () { stepSection(-1); };
    $('btnNextSec').onclick = function () { stepSection(1); };
    $('scrubRange').onchange = function (e) { seekToGlobalSec(Number(e.target.value)); };
    $('rateSelect').onchange = function (e) { state.rate = Number(e.target.value) || 1; state.audio.playbackRate = state.rate; };
    $('tabTranscript').onclick = function () { switchView('transcript'); };
    $('tabPage').onclick = function () { switchView('page'); };
    $('tabVideo').onclick = function () { switchView('video'); };
    $('btnRenderVideo').onclick = buildMp4Tape;
    $('btnDeleteTape').onclick = async function () {
      if (!state.activeTape) return;
      await apiJson(BASE + '/tapes/' + encodeURIComponent(state.activeTape.tapeId), { method: 'DELETE' });
      await refreshTapes();
    };
    state.audio.addEventListener('timeupdate', updateTimeReadout);
    state.audio.addEventListener('ended', advanceToNextSegment);
  }

  function wireEvents() {
    wireCaptureAndWatchEvents();
    wireTransportEvents();
    if (typeof window.oshalArtifactPicker === 'function') {
      $('btnPicker').hidden = false;
      $('btnPicker').onclick = function () {
        window.oshalArtifactPicker({ accept: ['application/pdf', 'image/*'] }).then(function (pick) {
          if (pick && pick.ref) importArtifactRef(pick.ref);
        });
      };
    }
  }

  window.__rtmHandleSpeech = handleSpokenCommand;
  window.addEventListener('DOMContentLoaded', async function () {
    wireEvents();
    var params = new URLSearchParams(location.search);
    var ref = params.get('artifact');
    if (ref) await importArtifactRef(ref);
    else await refreshTapes();
    if (params.get('lens') === '1') openCameraDrawer();
    if (typeof window.LM === 'object' && typeof window.LM.initFrame === 'function') {
      window.LM.initFrame();
    }
  });
})();
