(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AnimatronicsTracker = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isSkinPixel(r, g, b) {
    if (r < 85 || g < 40 || b < 20) return false;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    return cb >= 77 && cb <= 127 && cr >= 133 && cr <= 178 && r > g && r > b;
  }

  /** Detect the largest warm-face (or bright foreground fallback) centroid in an RGBA buffer. */
  function detectTargetInFrame(imageData) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) return { found: false };
    const { data, width, height } = imageData;
    const total = width * height;
    let sx = 0; let sy = 0; let count = 0;
    let bx = 0; let by = 0; let bCount = 0;
    let minX = width; let maxX = 0; let minY = height; let maxY = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const idx = (y * width + x) * 4;
        const r = data[idx]; const g = data[idx + 1]; const b = data[idx + 2];
        if (isSkinPixel(r, g, b)) {
          sx += x; sy += y; count += 1;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        } else if (0.299 * r + 0.587 * g + 0.114 * b > 190) {
          bx += x; by += y; bCount += 1;
        }
      }
    }
    const sampled = Math.max(1, Math.ceil(width / 2) * Math.ceil(height / 2));
    if (count >= Math.max(6, Math.round(sampled * 0.008))) {
      return {
        found: true, kind: 'face',
        nx: Math.round((sx / count / width) * 1000) / 1000,
        ny: Math.round((sy / count / height) * 1000) / 1000,
        box: { x: minX / width, y: minY / height, w: Math.max(0.05, (maxX - minX) / width), h: Math.max(0.05, (maxY - minY) / height) },
        coverage: Math.round((count / sampled) * 1000) / 1000,
      };
    }
    if (bCount >= Math.max(6, Math.round(sampled * 0.008)) && bCount < sampled * 0.65) {
      return {
        found: true, kind: 'bright',
        nx: Math.round((bx / bCount / width) * 1000) / 1000,
        ny: Math.round((by / bCount / height) * 1000) / 1000,
        coverage: Math.round((bCount / sampled) * 1000) / 1000,
      };
    }
    return { found: false, total };
  }

  function bearingFromFrameTarget(input) {
    const nx = Math.min(1, Math.max(0, Number(input.nx)));
    const ny = Math.min(1, Math.max(0, Number(input.ny)));
    const fovAz = Math.min(180, Math.max(10, Number(input.fovAzDeg || 60)));
    const fovEl = Math.min(120, Math.max(10, Number(input.fovElDeg || 40)));
    const mirror = input.mirror !== false;
    const dx = mirror ? (0.5 - nx) : (nx - 0.5);
    const dy = 0.5 - ny;
    return {
      azDeg: Math.round(Math.max(-60, Math.min(60, dx * fovAz)) * 10) / 10,
      elDeg: Math.round(Math.max(-30, Math.min(30, dy * fovEl)) * 10) / 10,
    };
  }

  function createTrackerGate(opts) {
    const cfg = opts || {};
    const deadbandDeg = Math.min(30, Math.max(0, Number(cfg.deadbandDeg === undefined ? 3 : cfg.deadbandDeg)));
    const minIntervalMs = Math.min(5000, Math.max(50, Number(cfg.minIntervalMs === undefined ? 250 : cfg.minIntervalMs)));
    let last = null; let lastEmitMs = -Infinity;
    return {
      next(bearing, nowMs) {
        if (nowMs - lastEmitMs < minIntervalMs) return { emit: false, azDeg: bearing.azDeg, elDeg: bearing.elDeg, reason: 'rate_limited' };
        if (last && Math.hypot(bearing.azDeg - last.azDeg, bearing.elDeg - last.elDeg) < deadbandDeg) {
          return { emit: false, azDeg: bearing.azDeg, elDeg: bearing.elDeg, reason: 'deadband' };
        }
        last = { azDeg: bearing.azDeg, elDeg: bearing.elDeg };
        lastEmitMs = nowMs;
        return { emit: true, azDeg: bearing.azDeg, elDeg: bearing.elDeg };
      },
      reset() { last = null; lastEmitMs = -Infinity; },
    };
  }

  function drawOverlay(ctx, width, height, hit) {
    if (!hit || !hit.found) return;
    const cx = hit.nx * width; const cy = hit.ny * height;
    ctx.strokeStyle = '#ff8c42'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy + 14); ctx.stroke();
  }

  function createCameraTracker(opts) {
    const cfg = opts || {};
    let stream = null; let timer = null; let video = null; let active = false;
    const canvas = cfg.canvasEl;
    const ctx = canvas ? canvas.getContext('2d', { willReadFrequently: true }) : null;
    const hz = Math.min(10, Math.max(1, Number(cfg.hz || 4)));
    const gate = createTrackerGate({ deadbandDeg: cfg.deadbandDeg, minIntervalMs: Math.round(1000 / hz) });
    const mirror = cfg.mirror !== false;

    function stop() {
      active = false;
      if (timer) { clearInterval(timer); timer = null; }
      if (stream) { stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} }); stream = null; }
      if (video) { try { video.pause(); video.srcObject = null; } catch (_) {} video = null; }
      gate.reset();
      if (cfg.onStatus) cfg.onStatus({ active: false, message: 'Camera tracking stopped.' });
    }

    async function sampleOnce() {
      if (!active || !video || !ctx || !canvas || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hit = detectTargetInFrame(frame);
      drawOverlay(ctx, canvas.width, canvas.height, hit);
      if (!hit.found) {
        if (cfg.onStatus) cfg.onStatus({ active: true, found: false, message: 'Tracking: waiting for target…' });
        return;
      }
      const bearing = bearingFromFrameTarget({ nx: hit.nx, ny: hit.ny, mirror });
      const decision = gate.next(bearing, Date.now());
      if (cfg.onStatus) cfg.onStatus({ active: true, found: true, bearing, emitted: decision.emit, reason: decision.reason || 'emitted', message: 'Target (' + hit.kind + ') → az ' + bearing.azDeg + '°, el ' + bearing.elDeg + '°' + (decision.emit ? '' : ' [' + decision.reason + ']') });
      if (decision.emit && cfg.onBearing) await cfg.onBearing(bearing, hit);
    }

    async function start() {
      if (active) return;
      const getMedia = cfg.getUserMedia || (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? (c) => navigator.mediaDevices.getUserMedia(c) : null);
      if (!getMedia) throw new Error('Camera access (getUserMedia) is unavailable in this browser.');
      stream = await getMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' }, audio: false });
      video = document.createElement('video');
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      await video.play();
      active = true;
      if (cfg.onStatus) cfg.onStatus({ active: true, message: 'Camera tracking active (' + hz + ' Hz, dead-band ' + (cfg.deadbandDeg === undefined ? 3 : cfg.deadbandDeg) + '°).' });
      await sampleOnce();
      timer = setInterval(() => { void sampleOnce(); }, Math.max(60, Math.round(1000 / Math.max(hz, 4))));
    }

    return { start, stop, sampleOnce, isActive: () => active };
  }

  return { detectTargetInFrame, bearingFromFrameTarget, createTrackerGate, createCameraTracker };
}));
