/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Download one selected saved résumé or cover in a fixed format, with source epochs, bounded transport and no save or generation side effects.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Add FIPS-180-4 SHA-256 fallback so transient exports work on plain-HTTP LAN origins where crypto.subtle is unavailable.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.68.20: serve tailored packet Word (.docx), PDF, and RTF downloads directly from the server-side pure-stdlib OOXML executive pipeline (/api/career-hunter/resume?format=&family=) across all 4 template families (Standard, Professional, Leadership, Technical) for exact header/content parity while preserving Main résumé AI Office exports.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.80.34 (CATALOG-CAREER-PROFESSIONAL-DOWNLOAD-002: inside the cockpit Download selected file said "Saved document revision 1 · download started" and no file arrived; a file built in the page, a blob link, is dropped in the cockpit's frame): the verified file is handed to Career (POST /api/career-hunter/downloads, its SHA-256 checked there) and the browser saves it from Career's own link as a protected attachment, the way AI Office 2.20.22 and Publishing 0.5.17 deliver theirs. The status says the browser was asked to save the named file and that Career cannot see the browser's downloads; it never says a file was saved.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: allow `part === 'addendum'` (`Project_Addendum_<family>`) in `supplied()` for standalone Project Addendum template downloads.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: strip interior periods (`.`) from `dispositionFilename` stems so saved filenames carry only the final `.${format}` extension dot.
 */
'use strict';
{
  const root = typeof window !== 'undefined' ? window : globalThis;
  const OFFICE = '/api/presentations/editor', CAREER = '/api/career-hunter';
  const MIME = {docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf', rtf: 'text/rtf'};
  const FAMILIES = [
    ['Professional', 'Professional (Calibri · navy)'],
    ['Standard', 'Standard (Arial · classic ATS)'],
    ['Leadership', 'Leadership (Cambria · boardroom)'],
    ['Technical', 'Technical (Calibri · steel-slate)'],
  ];
  const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
  const MAX_BODY = 524288, MAX_FILE = 8388608;
  const K256 = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let modelModule;
  const schema = () => modelModule ||= import('/api/presentations/editor/assets/model.mjs');
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  async function sha256Hex(input) { return sha256Bytes(new TextEncoder().encode(input)); }

  async function sha256Bytes(raw) {
    if (root.crypto?.subtle) {
      const digest = await root.crypto.subtle.digest('SHA-256', raw);
      return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
    }
    const len = raw.length, padLen = ((len + 9 + 63) & ~63), buf = new Uint8Array(padLen), view = new DataView(buf.buffer);
    buf.set(raw); buf[len] = 0x80;
    view.setUint32(padLen - 8, Math.floor((len * 8) / 0x100000000), false);
    view.setUint32(padLen - 4, (len * 8) >>> 0, false);
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19], W = new Uint32Array(64);
    for (let o = 0; o < padLen; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = view.getUint32(o + i * 4, false);
      for (let i = 16; i < 64; i++) W[i] = (((rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10)) + W[i - 7] + (rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3)) + W[i - 16])) >>> 0;
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rotr(6, e) ^ rotr(11, e) ^ rotr(25, e)) + ((e & f) ^ (~e & g)) + K256[i] + W[i]) >>> 0;
        const t2 = ((rotr(2, a) ^ rotr(13, a) ^ rotr(22, a)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(v => v.toString(16).padStart(8, '0')).join('');
  }

  function abortable(work, signal) {
    let reject;
    const stopped = new Promise((_resolve, no) => { reject = no; });
    const abort = () => reject(Error('The download request ended.'));
    signal.addEventListener('abort', abort, {once: true});
    if (signal.aborted) abort();
    return Promise.race([work, stopped]).finally(() => signal.removeEventListener('abort', abort));
  }

  async function bytes(response, limit) {
    if (!response.body) throw Error('This download has no response body.');
    const reader = response.body.getReader(), parts = [];
    let size = 0;
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.length;
        if (size > limit) throw Error('This download exceeds the supported size.');
        parts.push(next.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  }

  async function json(url, signal) {
    const response = await root.fetch(url, {credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal});
    const value = JSON.parse(new TextDecoder().decode(await bytes(response, MAX_FILE)));
    if (!response.ok) throw Error(typeof value.error === 'string' ? value.error : 'This saved source is unavailable.');
    return value;
  }

  function dispositionFilename(response, fallback, format) {
    const cleanStem = (s) => String(s || '').replace(/\./g, '').replace(/[\\/\u0000-\u001f\u007f]/g, '_').replace(/\s+/g, ' ').trim();
    const header = response.headers.get('content-disposition') || '';
    const m = header.match(/filename="?([^";\r\n]+)"?/i);
    if (m && m[1]) {
      const extMatch = m[1].match(/\.([A-Za-z0-9]{1,5})$/);
      const stem = cleanStem(extMatch ? m[1].slice(0, -extMatch[0].length) : m[1]).slice(0, 104) || 'Saved_document';
      return `${stem}.${extMatch ? extMatch[1] : format}`;
    }
    return (cleanStem(fallback).slice(0, 100) || 'Saved document') + '.' + format;
  }

  async function supplied(source, style, signal) {
    if (source.type === 'office') {
      if (!UUID.test(source.documentId || '')) throw Error('Open the saved main résumé document before downloading it.');
      const value = await json(OFFICE + '/documents/' + source.documentId, signal), doc = value.document;
      if (!doc || doc.id !== source.documentId || !Number.isInteger(doc.revision) || doc.revision < 1 || doc.revision > 100 || doc.model?.kind !== 'docx') throw Error('The saved résumé revision could not be verified.');
      return {model: root.CareerExportModel.styled(doc.model, style), title: doc.title || doc.model.title,
        savedUrl: style === 'ats' ? OFFICE + '/documents/' + source.documentId + '/revisions/' + doc.revision + '/content' : null,
        notice: 'Main résumé, revision ' + doc.revision};
    }
    if (source.type !== 'packet' || !Number.isSafeInteger(source.id) || source.id < 1 || !['resume', 'cover', 'addendum'].includes(source.part)) throw Error('Choose a saved generated résumé, cover letter, or project addendum.');
    if (source.submitted) throw Error('Only the retained submitted PDF is available here. Use Download PDF above.');
    const family = FAMILIES.some(([val]) => val === style) ? style : 'Professional';
    const query = new URLSearchParams({id: String(source.id), kind: source.part, family});
    return {
      directPacketUrl: CAREER + '/resume?' + query.toString(),
      title: (source.part === 'cover' ? 'Cover_Letter_' : source.part === 'addendum' ? 'Project_Addendum_' : 'Resume_') + family,
      notice: `${family} template`,
    };
  }

  async function verifyResponse(response, format, fallbackTitle) {
    if (!response.ok) {
      let msg = 'This format is not available for this saved source.';
      try { const err = JSON.parse(new TextDecoder().decode(await bytes(response, MAX_BODY))); msg = err.message || err.error || msg; } catch (_) {}
      throw Error(msg);
    }
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (mime !== MIME[format]) { await response.body?.cancel(); throw Error('The server returned a different file format.'); }
    const data = await bytes(response, MAX_FILE), prefix = new TextDecoder().decode(data.subarray(0, 8));
    if (!data.length || (format === 'docx' ? data[0] !== 80 || data[1] !== 75 : !prefix.startsWith(format === 'pdf' ? '%PDF-' : '{\\rtf1'))) throw Error('The returned file could not be verified.');
    return {blob: new Blob([data], {type: mime}), filename: dispositionFilename(response, fallbackTitle, format)};
  }

  async function artifact(saved, format, signal) {
    let response;
    if (saved.directPacketUrl) {
      response = await root.fetch(saved.directPacketUrl + '&format=' + encodeURIComponent(format),
        {credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal});
    } else if (saved.savedUrl) {
      response = await root.fetch(saved.savedUrl + '?format=' + encodeURIComponent(format),
        {credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal});
    } else {
      const {validate, stableJSON} = await schema(), model = validate(saved.model);
      const modelSha256 = await sha256Hex(stableJSON(model));
      const body = JSON.stringify({model, format, modelSha256});
      if (new TextEncoder().encode(body).length > MAX_BODY) throw Error('This selected document exceeds the 512 KiB export request limit.');
      response = await root.fetch(OFFICE + '/exports', {method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
        headers: {'Content-Type': 'application/json'}, body});
    }
    return verifyResponse(response, format, saved.title);
  }

  /** @description The page's bytes as base64, in slices a string call can take. */
  function base64Of(data) {
    let text = '';
    for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return root.btoa(text);
  }

  /**
   * @description Hand bytes the page made or verified to Career, which keeps them briefly in the person's own folder and
   * answers the link the browser saves them from as a protected attachment. The answer must name the same bytes.
   * @param {Uint8Array} data - The file's bytes.
   * @param {string} name - Its name.
   * @param {string} kind - docx, pdf, rtf or txt.
   * @param {AbortSignal} [signal] - The download's own bound.
   * @returns {Promise<{url: string, name: string, bytes: number}>} Where the browser saves it from.
   */
  async function handBytes(data, name, kind, signal) {
    const sha256 = await sha256Bytes(data);
    const response = await root.fetch(CAREER + '/downloads', {method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, kind, base64: base64Of(data), sha256})});
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(answer.error || 'The file could not be handed to your browser. Try again.');
    if (answer.sha256 !== sha256 || answer.bytes !== data.length || !/^\/api\/career-hunter\/downloads\/[a-f0-9]{32}$/.test(answer.url || '')) {
      throw Error('The file Career kept does not match the one prepared. Try again.');
    }
    return {url: answer.url, name: answer.name, bytes: answer.bytes};
  }

  /** @description Hand a verified download (its blob and name) to Career. */
  async function handOver(result, format, signal) {
    return handBytes(new Uint8Array(await result.blob.arrayBuffer()), result.filename, format, signal);
  }

  /** @description Ask the browser to save a file from Career's own link (works inside Open Swarm's frame too). */
  function saveFrom(handed) {
    const link = root.document.createElement('a');
    link.href = handed.url; link.download = handed.name; link.hidden = true;
    root.document.body.append(link); link.click(); link.remove();
  }

  function styleOptions(fixedStyle) {
    if (fixedStyle) return '<option value="ats">ATS / import-friendly</option><option value="professional">Professional / email</option>';
    return FAMILIES.map(([val, label]) => `<option value="${val}">${label}</option>`).join('');
  }

  function controls(host, fixedStyle) {
    host.innerHTML = '<details><summary>Download</summary><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:end;padding:8px 0">'
      + '<label data-export-part-label>Document <select data-export-part><option value="resume">Résumé</option><option value="cover">Cover letter</option></select></label>'
      + '<label>' + (fixedStyle ? 'Style' : 'Template') + ' <select data-export-style>' + styleOptions(fixedStyle) + '</select></label>'
      + '<label>Format <select data-export-format><option value="docx">Word (.docx)</option><option value="pdf">PDF</option><option value="rtf">RTF (ATS/import)</option></select></label>'
      + '<button type="button" class="ck-btn btn" data-export-start>Download selected file</button></div><p role="status" data-export-status></p>'
      + '<small>Downloads use the selected saved version. Save document edits first.</small></details>';
    return {part: host.querySelector('[data-export-part]'), style: host.querySelector('[data-export-style]'), format: host.querySelector('[data-export-format]'),
      button: host.querySelector('[data-export-start]'), status: host.querySelector('[data-export-status]')};
  }

  function choices(ui, options) {
    ui.part.closest('label').hidden = !options.parts;
    if (options.parts) {
      const available = options.parts(), coverOption = ui.part.querySelector('[value=cover]');
      coverOption.disabled = !available.includes('cover');
      coverOption.textContent = coverOption.disabled ? 'Cover letter (not generated)' : 'Cover letter';
      if (!available.includes(ui.part.value)) ui.part.value = 'resume';
    }
  }

  function mount(host, options) {
    const ui = controls(host, options.fixedStyle);
    if (options.fixedStyle) { ui.style.value = options.fixedStyle; ui.style.closest('label').hidden = true; ui.format.querySelector('[value=rtf]')?.remove(); }
    if (options.expanded) { host.querySelector('details').open = true; host.querySelector('summary').hidden = true; }
    let epoch = 0, active, disposed = false;
    const key = () => String(options.key());
    const part = () => options.parts ? ui.part.value : options.part?.() || 'resume';
    const cancel = () => { epoch++; active?.abort(); active = null; ui.button.disabled = false; ui.status.textContent = ''; };
    function choose() { cancel(); ui.status.textContent = ''; choices(ui, options); }
    async function download() {
      if (active || disposed) return;
      const own = ++epoch, selected = key(), format = ui.format.value, style = ui.style.value;
      const timeoutMs = options.fixedStyle ? 15000 : 35000;
      const controller = new AbortController(), deadline = root.performance.now() + timeoutMs;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      active = controller; ui.button.disabled = true; ui.status.textContent = 'Preparing the selected saved file…';
      try {
        const saved = await abortable(supplied(options.source(part()), style, controller.signal), controller.signal);
        if (root.performance.now() >= deadline) controller.abort();
        const result = await abortable(artifact(saved, format, controller.signal), controller.signal);
        if (disposed || own !== epoch || selected !== key()) return;
        if (root.performance.now() >= deadline || controller.signal.aborted) throw Error('The download request ended.');
        const handed = await abortable(handOver(result, format, controller.signal), controller.signal);
        if (disposed || own !== epoch || selected !== key()) return;
        saveFrom(handed);
        ui.status.textContent = `${saved.notice} · your browser was asked to save ${handed.name} (${handed.bytes} bytes). Career cannot see your downloads; if no file arrives, try again.`;
      } catch (error) { if (!disposed && own === epoch) ui.status.textContent = controller.signal.aborted ? 'Download canceled or timed out. Your saved source is unchanged; retry when ready.' : error.message; }
      finally { clearTimeout(timer); if (own === epoch) { active = null; ui.button.disabled = false; } }
    }
    function dispose() { disposed = true; cancel(); root.removeEventListener('pagehide', cancel); }
    ui.part.addEventListener('change', choose); ui.style.addEventListener('change', choose); ui.format.addEventListener('change', choose);
    ui.button.addEventListener('click', download); root.addEventListener('pagehide', cancel); choose();
    return {cancel, refresh: choose, dispose};
  }
  root.CareerResumeDownloads = {mount, FAMILIES, handBytes, saveFrom};
}
