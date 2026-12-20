window.DesignStudioMechanism = (function mechanism() {
  'use strict';
  const S = window.DesignStudioStages; const F = window.DesignStudioFabricate;
  const SELF = '/api/design-studio'; const EMB = '/api/embodied'; const CAD = '/api/cad-studio'; const LAB = '/api/circuit-lab';
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs, text) => { const n = document.createElement(tag); if (attrs) for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') n.className = v; else if (k === 'dataset') Object.assign(n.dataset, v); else n.setAttribute(k, v === true ? '' : String(v)); } if (text !== undefined) n.textContent = text; return n; };
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const now = () => new Date().toISOString();
  const JOINT_TYPES = ['hinge', 'slide', 'fixed'];

  async function http(url, opts) {
    const o = opts || {};
    const res = await fetch(url, { method: o.method || 'GET', credentials: 'same-origin', cache: 'no-store', headers: o.json ? { 'Content-Type': 'application/json' } : {}, body: o.json ? JSON.stringify(o.json) : undefined });
    const text = await res.text(); let out = null; try { out = text ? JSON.parse(text) : null; } catch (_) { out = { raw: text }; }
    if (!res.ok) { const err = new Error((out && (out.message || out.reason || out.error)) || `HTTP ${res.status}`); err.status = res.status; err.body = out; throw err; }
    return out;
  }

  // ── The design's parts: the binding's programs matched to the person's CAD Studio models, or its bound models ──
  /** The kernel's extents as [x, y, z] mm whichever way the report writes them. */
  function extents(report) {
    const e = report && report.extentsMm;
    if (Array.isArray(e) && e.length === 3) return e.map(Number);
    if (e && Array.isArray(e.size)) return e.size.map(Number);
    if (e && Array.isArray(e.min) && Array.isArray(e.max)) return e.max.map((v, i) => Number(v) - Number(e.min[i]));
    return null;
  }
  /**
   * @description The parts of a CAD-bound design: each program of the binding with the person's model for it (found by the binding's models map or the source tag), or each bound model.
   * @param {object} project The project. @param {object} binding The design binding. @param {object} modelsRead The CAD Studio models read. @returns {object[]} [{id, name, program, modelId, model, massG, extentsMm, built}].
   */
  function designParts(project, binding, modelsRead) {
    const models = modelsRead && modelsRead.ok && Array.isArray(modelsRead.body.models) ? modelsRead.body.models : [];
    const a = (binding && binding.artifact) || {};
    const withModel = (id, name, program, model) => ({ id, name, program: program || null, modelId: model ? model.model_id : null, model: model || null, massG: model && model.report ? model.report.massG : null, extentsMm: model ? extents(model.report) : null, built: !!(model && model.state === 'built'), revision: model ? model.revision : null });
    if (Array.isArray(a.parts) && a.parts.length) {
      const map = new Map((Array.isArray(a.models) ? a.models : []).map((m) => [m.partId, m.modelId]));
      return a.parts.map((p) => {
        const sha = p.program ? S.revisionOf(p.program) : null;
        const model = models.find((m) => m.model_id === map.get(p.id)) || models.find((m) => m.source && m.source.designStudio && m.source.designStudio.project === project.id && m.source.designStudio.part === p.id && (!sha || m.source.designStudio.programSha === sha)) || null;
        return withModel(p.id, p.name || p.id, p.program, model);
      });
    }
    const ids = Array.isArray(a.modelIds) ? a.modelIds : [];
    const named = new Map((Array.isArray(a.models) ? a.models : []).map((m) => [m.modelId, m.partId]));
    return ids.map((id) => { const m = models.find((x) => x.model_id === id); return withModel(named.get(id) || id, m ? m.title : id, null, m); });
  }

  /**
   * @description Create every program part of the design in CAD Studio once (tagged with the product and the program hash) and bind the models to the Design phase.
   * @param {object} o {project, binding, modelsRead, api, progress(part, line)}. @returns {Promise<object>} The new binding's artifact.
   */
  async function createParts(o) {
    const parts = designParts(o.project, o.binding, o.modelsRead);
    const models = o.modelsRead && o.modelsRead.ok && Array.isArray(o.modelsRead.body.models) ? [...o.modelsRead.body.models] : [];
    if (!o.modelsRead || !o.modelsRead.ok) throw new Error(`CAD Studio did not answer (${S.absence(o.modelsRead || { status: 0, url: `${CAD}/models`, error: 'not read' }, 'cad-studio').line})`);
    const bound = [];
    for (const part of parts) {
      if (!part.program) { o.progress(part, 'no program: nothing to build'); continue; }
      o.progress(part, part.model && part.built ? 'already built' : 'building through CAD Studio');
      const model = part.model && part.built ? part.model : await F.ensureCadModel(o.project, { row: { id: part.id, name: part.name }, program: part.program }, models);
      bound.push({ partId: part.id, modelId: model.model_id, programSha: S.revisionOf(part.program), revision: model.revision });
      o.progress(part, `built · ${model.report && isNum(model.report.massG) ? `${model.report.massG} g by the kernel` : 'no report'}${extents(model.report) ? ` · ${extents(model.report).join(' × ')} mm` : ''}`);
    }
    const artifact = { ...o.binding.artifact, kind: 'cad-models', modelIds: bound.map((b) => b.modelId), models: bound, read: { route: `${CAD}/models`, readAt: now(), models: bound } };
    await o.api(`/projects/${encodeURIComponent(o.project.id)}/bind`, { method: 'POST', json: { phase: 'design', artifact } });
    return artifact;
  }

  // ── The motor rows a joint may be driven by, as read ──
  const DEG = Math.PI / 180;
  /**
   * @description The rows read from embodied's catalog and Circuit Lab's drivers, each with the numbers a drive is built from and whether it can drive a joint.
   * @param {object} E The reads (catalog, drivers). @returns {object[]} [{rowId, source, name, stallNm, noLoadRadS, continuousNm, usable, why, route, readAt}].
   */
  function motorRows(E) {
    const out = [];
    const c = E.reads.catalog;
    if (c && c.ok) {
      for (const r of c.body.servos || []) out.push({ rowId: r.id, source: 'embodied', name: r.name, stallNm: r.stallNm, noLoadRadS: r.noLoadRadS, continuousNm: r.continuousNm, usable: isNum(r.stallNm) && isNum(r.noLoadRadS) && isNum(r.continuousNm), why: '', route: c.url, readAt: now() });
      for (const r of c.body.motors || []) out.push({ rowId: r.id, source: 'embodied', name: r.name, stallNm: null, noLoadRadS: null, continuousNm: null, usable: false, why: r.note || 'no stall torque published', route: c.url, readAt: now() });
    }
    const d = E.reads.drivers;
    if (d && d.ok) {
      for (const r of d.body.drivers || []) {
        const np = r.nameplate || {};
        const stallNm = isNum(np.stallTorqueMnm) ? np.stallTorqueMnm / 1000 : isNum(np.holdingTorqueMnm) ? np.holdingTorqueMnm / 1000 : null;
        const noLoadRadS = isNum(np.noLoadDegPerS) ? np.noLoadDegPerS * DEG : isNum(np.noLoadRpm) ? (np.noLoadRpm * 2 * Math.PI) / 60 : null;
        const twin = out.find((x) => x.source === 'embodied' && r.sharedPart && r.sharedPart.owner === 'embodied' && r.sharedPart.id === x.rowId);
        if (twin) continue;
        out.push({ rowId: r.id, source: 'circuit-lab', name: r.name, stallNm, noLoadRadS, continuousNm: null, usable: false, why: stallNm === null || noLoadRadS === null ? 'no stall torque and no-load speed published' : 'no continuous rating is stated by this row, so the gate cannot hold it to one', route: d.url, readAt: now() });
      }
    }
    return out;
  }
  /** The reads this package's plant-spec route composes from: the parts' kernel reports and the motor rows. */
  function specReads(parts, rows) {
    return {
      parts: parts.filter((p) => isNum(p.massG) && p.extentsMm).map((p) => ({ id: p.id, name: p.name, modelId: p.modelId, massG: p.massG, extentsMm: p.extentsMm, route: `${CAD}/models`, readAt: now(), revision: p.revision })),
      motors: rows.filter((r) => r.usable).map((r) => ({ rowId: r.rowId, source: r.source, name: r.name, stallNm: r.stallNm, noLoadRadS: r.noLoadRadS, continuousNm: r.continuousNm, route: r.route, readAt: r.readAt })),
    };
  }

  // ── The reads the mechanism screen and the plant need ──
  /**
   * @description Read what the Mechanism screen and the plant actions need: this package's mechanism, embodied's catalog and plant state, Circuit Lab's drivers.
   * @param {object} project The project. @param {object} E The engine reads to extend. @returns {Promise<object>} E with mechanism, catalog, drivers, plantState, plantJobs.
   */
  async function readPlant(project, E) {
    const jobs = [
      S.read(`${SELF}/projects/${encodeURIComponent(project.id)}/mechanism`).then((r) => { E.reads.mechanism = r; }),
      S.read(`${EMB}/build/catalog`).then((r) => { E.reads.catalog = r; }),
      S.read(`${LAB}/catalog/drivers`).then((r) => { E.reads.drivers = r; }),
    ];
    if (!E.reads.models) jobs.push(S.read(`${CAD}/models`).then((r) => { E.reads.models = r; }));
    // The engine bridge answers one request at a time: the three reads that reach it go one after another.
    jobs.push((async () => {
      if (!E.reads.reports) E.reads.reports = await S.read(`${EMB}/physics/reports`);
      E.reads.plantState = await S.read(`${EMB}/physics/plant/state?project=${encodeURIComponent(project.id)}`);
      E.reads.plantJobs = await S.read(`${EMB}/physics/plant/train`);
    })());
    await Promise.all(jobs);
    return E;
  }

  // ── The plant actions, with the person's session ──
  /** The spec composed by this package's route from the mechanism and the reads. */
  async function plantSpec(project, parts, rows) {
    const out = await http(`${SELF}/projects/${encodeURIComponent(project.id)}/plant-spec`, { method: 'POST', json: specReads(parts, rows) });
    return out.spec;
  }
  async function buildPlant(project, parts, rows) {
    const spec = await plantSpec(project, parts, rows);
    return http(`${EMB}/physics/plant/load`, { method: 'POST', json: { project: project.id, spec } });
  }
  function taskPayloadFrom(mech) {
    const t = mech.task;
    if (!t) throw new Error('the mechanism has no task: choose Lift, Reach, or Swing on the Mechanism screen, or add a task line to the brief');
    const loadKg = t.loadKg === null || t.loadKg === undefined ? (mech.payload ? mech.payload.massKg : null) : t.loadKg;
    if (t.kind === 'reach') {
      const target = (t.targetMm || t.deltaMm || [0, 0, 0]).map((x) => x / 1000);
      return { kind: 'reach', targetM: target, deltaM: target, timeS: t.timeS, loadKg, line: t.line || null };
    }
    if (t.kind === 'swing') {
      const angleRad = isNum(t.angleRad) ? t.angleRad : Math.round(((t.angleDeg * Math.PI) / 180) * 10000) / 10000;
      return { kind: 'swing', angleDeg: t.angleDeg, angleRad, ...(t.jointId ? { joint: t.jointId } : {}), timeS: t.timeS, loadKg, line: t.line || null };
    }
    return { deltaM: (t.deltaMm || [0, 0, 0]).map((x) => x / 1000), timeS: t.timeS, loadKg, line: t.line || null };
  }
  async function train(project, parts, rows, timesteps, mech) {
    const spec = await plantSpec(project, parts, rows);
    return http(`${EMB}/physics/plant/train`, { method: 'POST', json: { project: project.id, spec, task: taskPayloadFrom(mech), timesteps } });
  }
  async function certify(project, parts, rows, file) {
    const spec = await plantSpec(project, parts, rows);
    return http(`${EMB}/physics/plant/certify`, { method: 'POST', json: { project: project.id, file, spec } });
  }

  // ── The Simulate poster for a product whose plant is generated from its design ──
  const nm = (v) => (isNum(v) ? `${v.toFixed(3)} N·m` : '— N·m');
  const secs = (v) => (isNum(v) ? `${v.toFixed(2)} s` : 'never');
  function plantRead(st) {
    const info = st.body.state && st.body.state.info ? st.body.state.info : {};
    return { kind: 'plant', route: st.body.route, readAt: now(), physicsDt: info.timestepS, controlDtS: info.controlDtS, specSha256: info.specSha256, massKg: info.massKg, actuators: (info.actuators || []).map((a) => ({ joint: a.joint, type: a.type, range: a.range, stallNm: a.stallNm, noLoadRadS: a.noLoadRadS, gearRatio: a.gearRatio, continuousNm: a.continuousNm, forceLimit: a.forceLimit, unit: a.unit, row: a.row })), joints: info.joints || [], senses: info.senses || [], payload: info.payload || null };
  }
  function reportLine(file, r, task, limit) {
    const b = r.baseline || {};
    return `${file}: the PD baseline reached ${b.reached} of ${b.episodes} within ${task.timeS} s, in ${secs(b.reachedS)} · RMS motor torque ${nm(b.rmsTorqueMaxNm)} of ${nm(limit)} continuous, peak ${nm(b.peakTorqueNm)}`;
  }
  function certifiedLine(cert, r, limit) {
    const p = cert.policy || r.policy || {}; const b = cert.baseline || r.baseline || {};
    const verdict = cert.policyBeatsBaseline === true ? 'the policy beats the baseline' : cert.policyBeatsBaseline === false ? 'the baseline still wins' : 'no verdict';
    return `${verdict} (the gate re-measured) · policy reached in ${secs(p.reachedS)} against the baseline's ${secs(b.reachedS)}, RMS motor torque ${nm(p.rmsTorqueMaxNm)} of ${nm(limit)} · certified (${cert.checked} ${cert.unit || 'control steps'}, policy sha ${String(cert.policySha256 || '').slice(0, 12)})`;
  }
  /**
   * @description The Simulate view for a generated plant: concept (no mechanism, or not built), built, baseline, training, trained, certified, every number from the engine's replies.
   * @param {object} project The project. @param {object} E The reads. @param {object} binding The simulate binding. @param {object} entry The phase entry. @returns {object} The view.
   */
  function viewSimulatePlant(project, E, binding, entry) {
    const view = plantView(project, E, binding, entry);
    // A loaded plant is engine memory; its reports and certificates are on disk. After an engine restart the poster keeps
    // what was measured and offers to load the plant again, and a phase closes only with the plant read.
    const st = E.reads.plantState;
    if (st && st.status === 404 && view.stage !== 'concept' && E.reads.reports && E.reads.reports.ok) { view.action = { label: 'Build the plant', buildPlant: true }; view.met = false; }
    return view;
  }
  function formatTask(t) {
    if (!t) return '';
    const load = isNum(t.loadKg) ? ` with ${t.loadKg} kg` : '';
    const prefix = t.line ? `"${t.line}" → ` : '';
    if (t.kind === 'reach') return `${prefix}reach world target (${(t.targetMm || t.deltaMm || [0, 0, 0]).join(', ')}) mm in ${t.timeS} s${load}`;
    if (t.kind === 'swing') return `${prefix}swing ${t.jointId ? `${t.jointId} ` : ''}to ${t.angleDeg}° in ${t.timeS} s${load}`;
    return `${prefix}move the payload by ${(t.deltaMm || [0, 0, 0]).join(', ')} mm in ${t.timeS} s${load}`;
  }
  function formatTaskShort(t) {
    if (!t) return '';
    if (t.line) return t.line;
    if (t.kind === 'reach') return `reach (${(t.targetMm || t.deltaMm || [0, 0, 0]).join(', ')}) mm in ${t.timeS} s`;
    if (t.kind === 'swing') return `swing ${t.jointId ? `${t.jointId} ` : ''}${t.angleDeg}° in ${t.timeS} s`;
    return `${(t.deltaMm || [0, 0, 0]).join('/')} mm in ${t.timeS} s`;
  }
  function plantView(project, E, binding, entry) {
    const a = (binding && binding.artifact) || {}; const mech = E.reads.mechanism; const st = E.reads.plantState; const rep = E.reads.reports;
    const prefix = `plant-${project.id}-`;
    const brain = 'the reach policy (PPO residuals on the PD baseline)';
    if (!mech || !mech.ok) return { stage: 'concept', tone: 'warn', figure: ['—', 'no mechanism'], line: `concept · ${mech && mech.status === 404 ? 'no mechanism is defined for this product: Define the mechanism on the Design poster, or ask the design partner' : `the mechanism could not be read: ${mech ? mech.error : 'not read'}`} · ${brain}`, action: { label: 'Build the plant', buildPlant: true, disabled: true } };
    if (!rep || !rep.ok) { const ab = S.absence(rep || { status: 0, url: `${EMB}/physics/reports`, error: 'not read' }, 'embodied'); return { stage: ab.kind, tone: ab.kind === 'failed' ? 'bad' : 'warn', figure: ['—', 'reports'], line: ab.line, action: { label: 'Build the plant', buildPlant: true, disabled: true } }; }
    const m = mech.body.mechanism; const driven = m.joints.filter((j) => j.drivenBy).length;
    const mechLine = `mechanism r${mech.body.revision}: ${m.parts.length} parts, ${m.joints.length} joint${m.joints.length === 1 ? '' : 's'}, ${driven} driven${m.payload ? `, payload ${m.payload.massKg} kg on the ${m.payload.attachedTo}` : ''}${m.task ? ` · task: ${formatTaskShort(m.task)}` : ' · no task line in the brief'}`;
    const built = !!(st && st.ok);
    const plant = built ? plantRead(st) : null;
    const plantNote = built ? `plant built in the engine: ${plant.actuators.length} actuator${plant.actuators.length === 1 ? '' : 's'} at dt ${plant.physicsDt} s, ${isNum(plant.massKg) ? `${plant.massKg.toFixed(3)} kg` : '— kg'}` : st && st.status !== 404 && st.status !== 0 ? `plant: ${S.absence(st, 'embodied').line}` : 'plant not built in the engine';
    const currentSpec = built && plant.specSha256 ? plant.specSha256 : null;
    const all = (rep.body.reports || []).filter((x) => String(x.file).startsWith(prefix) && !(currentSpec && x.report && x.report.specSha256 && x.report.specSha256 !== currentSpec));
    const build = { label: 'Build the plant', buildPlant: true, disabled: !m.task || !driven };
    // The mechanism moved on since this plant was built: nothing the plant measured belongs to the mechanism now saved.
    const drives = m.joints.filter((j) => j.drivenBy);
    const staleBy = built && ((isNum(a.mechanismRevision) && a.mechanismRevision !== mech.body.revision) || drives.some((j) => { const act = plant.actuators.find((x) => x.joint === j.id); return !act || (isNum(act.gearRatio) && act.gearRatio !== j.gearRatio); }));
    if (staleBy) return { stage: 'stale', tone: 'warn', figure: [`r${mech.body.revision}`, 'the mechanism changed'], line: `stale · the plant in the engine is from an older mechanism · ${mechLine} · Build the plant again; nothing measured on the old plant counts`, action: build };
    if (!built && !all.length) return { stage: 'concept', tone: 'warn', figure: [String(m.joints.length), 'joints in the mechanism'], line: `concept · ${mechLine} · ${plantNote}`, action: build };
    const ratings = (plant ? plant.actuators : (all.map((x) => x.report && x.report.actuators).find(Array.isArray) || [])).map((x) => x.continuousNm).filter(isNum);
    const limit = ratings.length ? Math.min(...ratings) : null;
    const training = all.filter((x) => !/\.certificate\.json$/.test(String(x.file)));
    const latest = training.length ? training.reduce((best, x) => (((x.report && (x.report.finishedAt || x.report.startedAt)) || '') > ((best.report && (best.report.finishedAt || best.report.startedAt)) || '') ? x : best), training[0]) : null;
    const jobs = E.reads.plantJobs && E.reads.plantJobs.ok ? E.reads.plantJobs.body.jobs || [] : [];
    const running = jobs.find((j) => j.state === 'running' && String(j.file).startsWith(prefix));
    const read = { route: rep.url, readAt: now(), plant, mechanismRevision: mech.body.revision };
    if (running) return { stage: 'training', tone: 'warn', figure: [`${running.stepsDone}/${running.timesteps}`, 'PPO steps done'], line: `training · ${running.file} seed ${running.seed}: ${running.stepsDone} of ${running.timesteps} steps in ${running.elapsedS} s (Reload to follow) · ${plantNote}`, read, action: { label: 'Training…', disabled: true } };
    if (!latest) return { stage: 'built', tone: 'warn', figure: [String(plant.actuators.length), `actuator${plant.actuators.length === 1 ? '' : 's'} from the rows`], line: `built · ${plantNote} · no ${prefix}* report yet in ${rep.body.dir || 'the reports directory'} · ${brain}`, read, action: { label: 'Run the baselines', plantBaselines: true } };
    const r = latest.report || {}; const task = r.taskSpec || { timeS: m.task ? m.task.timeS : null };
    read.report = { file: latest.file, task: r.task, seed: r.seed, timesteps: r.timesteps, policyFile: r.policyFile, baseline: r.baseline && { reached: r.baseline.reached, episodes: r.baseline.episodes, reachedS: r.baseline.reachedS, finalErrorM: r.baseline.finalErrorM, rmsTorqueMaxNm: r.baseline.rmsTorqueMaxNm, peakTorqueNm: r.baseline.peakTorqueNm }, policy: r.policy && { reached: r.policy.reached, reachedS: r.policy.reachedS, finalErrorM: r.policy.finalErrorM, rmsTorqueMaxNm: r.policy.rmsTorqueMaxNm }, policyBeatsBaseline: r.policyBeatsBaseline, taskSpec: r.taskSpec };
    if (!r.policyFile) return { stage: 'baseline', tone: 'warn', figure: [secs(r.baseline && r.baseline.reachedS), `to the target${isNum(task.loadKg) ? ` with ${task.loadKg} kg` : ''} (the PD baseline; the brief allows ${task.timeS} s)`], line: `baseline · ${reportLine(latest.file, r, task, limit)} · ${plantNote}`, read, action: { label: 'Train the policy', plantTrain: true } };
    const certEntry = all.find((x) => x.file === `${String(r.policyFile).replace(/\.zip$/, '')}.certificate.json`);
    const cert = latest.certified && typeof latest.certified.ok === 'boolean' ? { file: `${String(r.policyFile).replace(/\.zip$/, '')}.certificate.json`, ...latest.certified } : certEntry && certEntry.report && typeof certEntry.report.ok === 'boolean' ? { file: certEntry.file, ...certEntry.report } : null;
    if (cert) read.certificate = { file: cert.file, policyFile: cert.policyFile, policySha256: cert.policySha256, buildHash: cert.buildHash, specSha256: cert.specSha256, ok: cert.ok, checked: cert.checked, refusedCount: cert.refusedCount, certifiedAt: cert.certifiedAt, policyBeatsBaseline: cert.policyBeatsBaseline };
    const verdict = r.policyBeatsBaseline === true ? 'the policy beats the baseline' : r.policyBeatsBaseline === false ? 'the baseline still wins' : 'no verdict';
    if (!cert) return { stage: 'trained', tone: 'warn', figure: [secs(r.policy && r.policy.reachedS), `policy, against the baseline's ${secs(r.baseline && r.baseline.reachedS)}`], line: `trained · ${latest.file} (${r.timesteps} PPO steps, seed ${r.seed}): ${verdict} · policy reached in ${secs(r.policy && r.policy.reachedS)}, RMS motor torque ${nm(r.policy && r.policy.rmsTorqueMaxNm)} of ${nm(limit)} · uncertified · ${plantNote}`, read, action: { label: 'Certify', plantCertify: latest.file } };
    if (!cert.ok) return { stage: 'trained', tone: 'warn', figure: ['refused', `${cert.refusedCount} of ${cert.checked} ${cert.unit || 'control steps'}`], line: `trained · ${latest.file}: certification refused at ${cert.refusedCount} of ${cert.checked} ${cert.unit || 'control steps'}${cert.refused && cert.refused[0] ? ` — first: ${cert.refused[0].reason}` : ''} · ${plantNote}`, read, action: { label: 'Train the policy', plantTrain: true } };
    const line = `certified · ${latest.file} (${r.timesteps} PPO steps, seed ${r.seed}): ${certifiedLine(cert, r, limit)} · ${brain} · ${plantNote}`;
    return { stage: 'certified', tone: 'ok', figure: ['certified', `${training.length} ${prefix}* report${training.length === 1 ? '' : 's'}`], line, met: true, evidence: line, revision: String(cert.policySha256), read, action: { label: 'Run the baselines', plantBaselines: true } };
  }

  // ── Part-geometry joint-origin anchors (faces, center, active CAD holes) ──
  const round3 = (n) => { const r = Math.round(Number(n) * 1000) / 1000; return r === 0 ? 0 : r; };
  function boxFromPart(part) {
    if (!part || typeof part !== 'object') return null;
    const report = (part.model && part.model.report) || part.report || null;
    const e = report && report.extentsMm;
    if (e && !Array.isArray(e) && Array.isArray(e.min) && Array.isArray(e.max) && e.min.length === 3 && e.max.length === 3) {
      const min = e.min.map(Number); const max = e.max.map(Number);
      if (min.every(isNum) && max.every(isNum)) return { min, max };
    }
    const size = (e && Array.isArray(e.size) && e.size.length === 3 ? e.size : Array.isArray(e) && e.length === 3 ? e : Array.isArray(part.extentsMm) && part.extentsMm.length === 3 ? part.extentsMm : null);
    if (size && size.every((x) => isNum(Number(x)))) {
      const [sx, sy, sz] = size.map(Number);
      return { min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] };
    }
    const base = (part.model && part.model.base) || part.base || (part.program && part.program.base) || null;
    if (base && base.kind === 'box' && base.sizeX > 0 && base.sizeY > 0 && base.sizeZ > 0) return { min: [-base.sizeX / 2, -base.sizeY / 2, 0], max: [base.sizeX / 2, base.sizeY / 2, base.sizeZ] };
    if (base && base.kind === 'cylinder' && base.diameter > 0 && base.height > 0) return { min: [-base.diameter / 2, -base.diameter / 2, 0], max: [base.diameter / 2, base.diameter / 2, base.height] };
    return null;
  }
  function holeAnchor(f, box, index) {
    const p = (f && f.params && typeof f.params === 'object') ? f.params : {};
    const d = Number(p.diameter !== undefined ? p.diameter : p.diameterMm);
    if (!isNum(d) || d <= 0) return null;
    const axisName = typeof p.axis === 'string' && ['x', 'y', 'z'].includes(p.axis.toLowerCase()) ? p.axis.toLowerCase() : 'z';
    const axis = axisName === 'x' ? [1, 0, 0] : axisName === 'y' ? [0, 1, 0] : [0, 0, 1];
    const mid = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
    const coord = (k, idx) => (p[k] !== undefined && p[k] !== null && isNum(Number(p[k])) ? Number(p[k]) : idx === 2 ? mid[2] : 0);
    const origin = [coord('x', 0), coord('y', 1), coord('z', 2)];
    const from = typeof p.from === 'string' ? p.from.toLowerCase() : '';
    const faceMap = { top: [2, box.max[2]], bottom: [2, box.min[2]], front: [1, box.max[1]], back: [1, box.min[1]], right: [0, box.max[0]], left: [0, box.min[0]] };
    if (faceMap[from]) origin[faceMap[from][0]] = faceMap[from][1];
    else if (p[axisName] === undefined || p[axisName] === null) origin[axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2] = box.max[axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2];
    const id = typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `hole-${index + 1}`;
    return { id: `hole:${id}`, kind: 'hole', label: `Hole ${id} (Ø${round3(d)} mm, ${axisName}-axis)`, originMm: origin.map(round3), axis };
  }
  function partOriginAnchors(part) {
    const box = boxFromPart(part);
    if (!box) return [];
    const cx = round3((box.min[0] + box.max[0]) / 2); const cy = round3((box.min[1] + box.max[1]) / 2); const cz = round3((box.min[2] + box.max[2]) / 2);
    const out = [
      { id: 'face:top', kind: 'face', label: 'Top face (+Z)', originMm: [cx, cy, round3(box.max[2])], axis: [0, 0, 1] },
      { id: 'face:bottom', kind: 'face', label: 'Bottom face (-Z)', originMm: [cx, cy, round3(box.min[2])], axis: [0, 0, -1] },
      { id: 'face:front', kind: 'face', label: 'Front face (+Y)', originMm: [cx, round3(box.max[1]), cz], axis: [0, 1, 0] },
      { id: 'face:back', kind: 'face', label: 'Back face (-Y)', originMm: [cx, round3(box.min[1]), cz], axis: [0, -1, 0] },
      { id: 'face:right', kind: 'face', label: 'Right face (+X)', originMm: [round3(box.max[0]), cy, cz], axis: [1, 0, 0] },
      { id: 'face:left', kind: 'face', label: 'Left face (-X)', originMm: [round3(box.min[0]), cy, cz], axis: [-1, 0, 0] },
      { id: 'center', kind: 'center', label: 'Part center', originMm: [cx, cy, cz], axis: [0, 0, 1] },
    ];
    const status = (part.model && part.model.feature_status) || part.feature_status || [];
    const failed = new Set((Array.isArray(status) ? status : []).filter((s) => s && s.ok === false && typeof s.id === 'string').map((s) => s.id));
    const features = (part.model && Array.isArray(part.model.features) && part.model.features.length ? part.model.features : Array.isArray(part.features) && part.features.length ? part.features : (part.program && Array.isArray(part.program.features) ? part.program.features : []));
    const seen = new Set(out.map((a) => a.id));
    features.forEach((f, idx) => {
      if (!f || f.type !== 'hole' || f.enabled === false || (typeof f.id === 'string' && failed.has(f.id))) return;
      const a = holeAnchor(f, box, idx);
      if (a && !seen.has(a.id)) { seen.add(a.id); out.push(a); }
    });
    return out;
  }
  function matchingAnchorId(anchors, originMm) {
    if (!Array.isArray(originMm) || originMm.length !== 3) return '';
    const hit = anchors.find((a) => a.originMm.every((v, k) => Math.abs(v - Number(originMm[k])) < 0.001));
    return hit ? hit.id : '';
  }
  function fillOriginPicker(sel, part, originMm) {
    sel.textContent = '';
    const anchors = partOriginAnchors(part);
    const matched = matchingAnchorId(anchors, originMm);
    sel.append(option('', 'Custom (typed mm)', !matched));
    if (!anchors.length) {
      sel.append(el('option', { value: '', disabled: true }, 'No built geometry yet — type mm below'));
      return;
    }
    const faces = anchors.filter((a) => a.kind !== 'hole');
    const holes = anchors.filter((a) => a.kind === 'hole');
    const appendGroup = (label, items) => {
      if (!items.length) return;
      const grp = el('optgroup', { label });
      for (const a of items) grp.append(el('option', { value: a.id, selected: a.id === matched || undefined, dataset: { origin: a.originMm.join(',') } }, `${a.label} · (${a.originMm.join(', ')}) mm`));
      sel.append(grp);
    };
    appendGroup('Faces', faces);
    appendGroup('Holes', holes);
  }

  // ── The Mechanism screen ──
  const TASK_NOTE = 'Read a requirement line from the brief ("lifts 2 kg to 300 mm in 5 s", "reaches (150, 0, 200) mm in 3 s", or "swings 90 deg in 2 s"), or choose Lift, Reach, or Swing directly here.';
  const TASK_MODES = [
    { value: 'brief', label: 'From brief' },
    { value: 'lift', label: 'Lift (+Z)' },
    { value: 'reach', label: 'Reach (world X, Y, Z)' },
    { value: 'swing', label: 'Swing (hinge angle)' },
  ];
  function option(value, label, selected) { return el('option', { value, selected: selected || undefined }, label); }
  function partSelect(id, parts, chosen, allowNone) {
    const sel = el('select', { id });
    if (allowNone) sel.append(option('', 'none'));
    for (const p of parts) sel.append(option(p.id, p.name === p.id ? p.id : `${p.name} (${p.id})`, p.id === chosen));
    return sel;
  }
  function numInput(id, value, step, placeholder) { return el('input', { id, type: 'number', step: step || 'any', value: value === null || value === undefined ? '' : String(value), placeholder: placeholder || '' }); }
  function vecInputs(prefix, value) {
    const wrap = el('div', { class: 'vec' });
    ['x', 'y', 'z'].forEach((k, i) => wrap.append(numInput(`${prefix}-${k}`, value ? value[i] : 0, 'any', k)));
    return wrap;
  }
  function readVec(prefix) { return ['x', 'y', 'z'].map((k) => { const n = $(`${prefix}-${k}`); return n && n.value.trim() !== '' ? Number(n.value) : 0; }); }
  function jointRow(j, i, parts, rows, onChange) {
    const row = el('div', { class: 'joint', dataset: { joint: String(i) } });
    const head = el('div', { class: 'joint-head' });
    const idIn = el('input', { id: `j${i}-id`, type: 'text', value: j.id || `joint-${i + 1}`, maxlength: 64 });
    const parentSel = partSelect(`j${i}-parent`, parts, j.parent, false);
    const childSel = partSelect(`j${i}-child`, parts, j.child, false);
    const typeSel = el('select', { id: `j${i}-type` }); for (const t of JOINT_TYPES) typeSel.append(option(t, t, j.type === t));
    const remove = el('button', { type: 'button', class: 'btn', id: `j${i}-remove` }, 'Remove');
    head.append(el('label', { for: `j${i}-id` }, 'Joint id'), idIn, el('label', { for: `j${i}-parent` }, 'Parent'), parentSel, el('label', { for: `j${i}-child` }, 'Child'), childSel, el('label', { for: `j${i}-type` }, 'Type'), typeSel, remove);
    const body = el('div', { class: 'joint-body' });
    const originPicker = el('select', { id: `j${i}-origin-anchor`, class: 'origin-picker' });
    const originWrap = vecInputs(`j${i}-origin`, j.originMm || [0, 0, 0]);
    const parentPart = () => parts.find((p) => p.id === parentSel.value) || parts[0] || null;
    fillOriginPicker(originPicker, parentPart(), j.originMm || [0, 0, 0]);
    parentSel.addEventListener('change', () => fillOriginPicker(originPicker, parentPart(), readVec(`j${i}-origin`)));
    originPicker.addEventListener('change', () => {
      const opt = originPicker.selectedOptions[0];
      if (!opt || !opt.dataset.origin) return;
      const coords = opt.dataset.origin.split(',').map(Number);
      ['x', 'y', 'z'].forEach((k, idx) => { const inp = $(`j${i}-origin-${k}`); if (inp) inp.value = String(coords[idx]); });
    });
    originWrap.addEventListener('input', () => { originPicker.value = matchingAnchorId(partOriginAnchors(parentPart()), readVec(`j${i}-origin`)); });
    remove.addEventListener('click', () => { row.remove(); if (onChange) onChange(); });
    idIn.addEventListener('input', () => { if (onChange) onChange(); });
    typeSel.addEventListener('change', () => { if (onChange) onChange(); });
    body.append(el('label', { for: `j${i}-axis-x` }, 'Axis (parent frame)'), vecInputs(`j${i}-axis`, j.axis || [0, 0, 1]));
    body.append(el('label', { for: `j${i}-lo` }, 'Range lo, hi (rad for a hinge, m for a slide)'), (() => { const w = el('div', { class: 'vec' }); const r = j.type === 'slide' ? j.rangeM : j.rangeRad; w.append(numInput(`j${i}-lo`, r ? r[0] : null, 'any', 'lo'), numInput(`j${i}-hi`, r ? r[1] : null, 'any', 'hi')); return w; })());
    body.append(el('label', { for: `j${i}-origin-anchor` }, 'Origin from parent geometry'), originPicker);
    body.append(el('label', { for: `j${i}-origin-x` }, 'Child origin in the parent, mm'), originWrap);
    const motor = el('select', { id: `j${i}-motor` }); motor.append(option('', 'not driven'));
    for (const r of rows) motor.append(el('option', { value: r.rowId, selected: j.drivenBy === r.rowId || undefined, disabled: !r.usable || undefined, dataset: { source: r.source } }, `${r.name || r.rowId} · ${r.source}${r.usable ? ` · stall ${r.stallNm.toFixed(3)} N·m, no-load ${r.noLoadRadS.toFixed(2)} rad/s, continuous ${r.continuousNm.toFixed(3)} N·m` : ` · ${r.why}`}`));
    body.append(el('label', { for: `j${i}-motor` }, 'Driven by (a bought motor row)'), motor, el('label', { for: `j${i}-ratio` }, 'Gear ratio (motor rad per joint rad, or per metre on a slide)'), numInput(`j${i}-ratio`, j.gearRatio, 'any', 'e.g. 40'));
    row.append(head, body);
    return row;
  }
  function initialTaskMode(task, briefTask) {
    if (!task) return 'brief';
    if (task.kind === 'reach') return 'reach';
    if (task.kind === 'swing') return 'swing';
    if (briefTask && task.line && briefTask.line === task.line && JSON.stringify(task.deltaMm) === JSON.stringify(briefTask.deltaMm) && task.timeS === briefTask.timeS && task.loadKg === briefTask.loadKg) return 'brief';
    return 'lift';
  }
  function refreshSwingJointOptions(chosenId) {
    const sel = $('mech-task-joint');
    if (!sel) return;
    const keep = chosenId !== undefined ? chosenId : sel.value;
    sel.textContent = '';
    sel.append(option('', 'any hinge', !keep));
    for (const row of document.querySelectorAll('#mech-joints .joint')) {
      const n = row.dataset.joint;
      const type = $(`j${n}-type`) && $(`j${n}-type`).value;
      const id = $(`j${n}-id`) && $(`j${n}-id`).value.trim();
      if (type === 'hinge' && id) sel.append(option(id, id, id === keep));
    }
  }
  function selectedTaskMode() {
    const checked = document.querySelector('input[name="mech-task-kind"]:checked');
    return checked ? checked.value : 'brief';
  }
  function readTaskFromForm() {
    const mode = selectedTaskMode();
    if (mode === 'brief') return null;
    const num = (id) => { const elIn = $(id); const v = elIn ? elIn.value.trim() : ''; return v === '' ? null : Number(v); };
    const timeS = num('mech-task-time');
    const loadKg = num('mech-task-load');
    if (mode === 'reach') return { kind: 'reach', targetMm: readVec('mech-task-target'), timeS, loadKg };
    if (mode === 'swing') return { kind: 'swing', angleDeg: num('mech-task-angle'), jointId: ($('mech-task-joint') && $('mech-task-joint').value) || null, timeS, loadKg };
    return { kind: 'lift', deltaMm: readVec('mech-task-delta'), timeS, loadKg };
  }
  function renderTaskCard(m, briefTask) {
    const taskCard = el('div', { class: 'card', id: 'mech-task-card' });
    const t = m.task || briefTask;
    const mode = initialTaskMode(m.task, briefTask);
    taskCard.append(el('p', { class: 'step' }, '5 · Task'));
    const fs = el('fieldset', { class: 'task-kind-group' });
    fs.append(el('legend', null, 'Task kind'));
    for (const item of TASK_MODES) {
      const lbl = el('label', { class: 'task-radio' });
      lbl.append(el('input', { type: 'radio', name: 'mech-task-kind', id: `mech-task-kind-${item.value}`, value: item.value, checked: item.value === mode || undefined }), document.createTextNode(item.label));
      fs.append(lbl);
    }
    const liftPanel = el('div', { class: 'task-fields', id: 'mech-task-fields-lift' });
    liftPanel.append(el('label', { for: 'mech-task-delta-x' }, 'Payload displacement X, Y, Z (mm)'), vecInputs('mech-task-delta', t && t.deltaMm && (!t.kind || t.kind === 'lift') ? t.deltaMm : [0, 0, 200]));
    const reachPanel = el('div', { class: 'task-fields', id: 'mech-task-fields-reach' });
    reachPanel.append(el('label', { for: 'mech-task-target-x' }, 'World target X, Y, Z (mm)'), vecInputs('mech-task-target', t && t.kind === 'reach' && t.targetMm ? t.targetMm : [150, 0, 200]));
    const swingPanel = el('div', { class: 'task-fields', id: 'mech-task-fields-swing' });
    const jointSel = el('select', { id: 'mech-task-joint' });
    swingPanel.append(el('label', { for: 'mech-task-angle' }, 'Target hinge angle (deg)'), numInput('mech-task-angle', t && t.kind === 'swing' ? t.angleDeg : 90, 'any', 'e.g. 90'), el('label', { for: 'mech-task-joint' }, 'Hinge joint (optional)'), jointSel);
    const shared = el('div', { class: 'task-fields task-shared', id: 'mech-task-fields-shared' });
    const timeCol = el('div', { class: 'task-field' });
    timeCol.append(el('label', { for: 'mech-task-time' }, 'Time allowed (s)'), numInput('mech-task-time', t && isNum(t.timeS) ? t.timeS : 3, 'any', 'e.g. 3'));
    const loadCol = el('div', { class: 'task-field' });
    loadCol.append(el('label', { for: 'mech-task-load' }, 'Load, kg (optional)'), numInput('mech-task-load', t && isNum(t.loadKg) ? t.loadKg : null, 'any', 'defaults to payload'));
    shared.append(timeCol, loadCol);
    const status = el('p', { id: 'mech-task', role: 'status', 'aria-live': 'polite' });
    const sync = () => {
      const cur = selectedTaskMode();
      liftPanel.hidden = cur !== 'lift';
      reachPanel.hidden = cur !== 'reach';
      swingPanel.hidden = cur !== 'swing';
      shared.hidden = cur === 'brief';
      const active = cur === 'brief' ? briefTask : readTaskFromForm();
      status.textContent = active ? formatTask(active) : 'no requirement line names a task: choose Lift, Reach, or Swing above, or add one to the brief';
    };
    taskCard.addEventListener('change', sync);
    taskCard.addEventListener('input', sync);
    taskCard.append(fs, liftPanel, reachPanel, swingPanel, shared, status, el('p', { class: 'help' }, TASK_NOTE));
    return { taskCard, sync, savedJointId: t && t.kind === 'swing' ? (t.jointId || '') : '' };
  }
  function renderParts(host, parts) {
    host.textContent = '';
    host.append(el('p', { class: 'step' }, '1 · Parts'), el('p', { class: 'help' }, 'The Design phase\'s bound CAD Studio parts, with the kernel\'s mass and extents; a part not built yet has none and cannot be in the plant.'));
    const ul = el('ul', { class: 'parts', id: 'mech-parts' });
    for (const p of parts) ul.append(el('li', { dataset: { part: p.id, built: p.built ? '1' : '0' } }, `${p.name} (${p.id}) · ${p.built ? `${isNum(p.massG) ? `${p.massG} g` : '— g'} · ${p.extentsMm ? `${p.extentsMm.join(' × ')} mm` : '— mm'} by the kernel, r${p.revision}` : p.program ? 'not in CAD Studio yet (Create the parts in CAD Studio on the Design poster)' : 'not built'}`));
    if (!parts.length) ul.append(el('li', null, 'no part is bound to the Design phase'));
    host.append(ul);
  }
  /**
   * @description Render the Mechanism screen into its form: parts, base, joints, motors, payload, task; read-only for a design embodied computed.
   * @param {object} o {project, parts, mechanism, rows, briefTask, readOnly, plantJoints}.
   */
  function renderMechanism(o) {
    const form = $('mechanism-form'); form.textContent = '';
    const partsCard = el('div', { class: 'card', id: 'mech-parts-card' }); renderParts(partsCard, o.parts); form.append(partsCard);
    if (o.readOnly) {
      const card = el('div', { class: 'card', id: 'mech-readonly' });
      card.append(el('p', { class: 'step' }, '2 · Joints (read-only)'), el('p', { class: 'help' }, 'This design is embodied\'s own: its mechanism is computed by its plant generator and read from the plant\'s MJCF. Nothing here is edited.'));
      const ul = el('ul', { class: 'parts' });
      for (const j of o.plantJoints || []) ul.append(el('li', { dataset: { joint: j.name } }, `${j.name} · hinge · range ${j.rangeRad ? j.rangeRad.map((v) => v.toFixed(4)).join(' to ') : '—'} rad`));
      if (!(o.plantJoints || []).length) ul.append(el('li', null, 'the plant\'s MJCF was not read'));
      card.append(ul); form.append(card);
      return;
    }
    const m = o.mechanism || { parts: o.parts.map((p) => ({ id: p.id, name: p.name })), base: o.parts[0] ? o.parts[0].id : '', joints: [], motors: [], payload: null, task: null };
    const baseCard = el('div', { class: 'card' }); baseCard.append(el('p', { class: 'step' }, '2 · Ground'), el('label', { for: 'mech-base' }, 'The part that is ground'), partSelect('mech-base', o.parts, m.base, false)); form.append(baseCard);
    const jointsCard = el('div', { class: 'card', id: 'mech-joints-card' });
    jointsCard.append(el('p', { class: 'step' }, '3 · Joints'), el('p', { class: 'help' }, 'One row per joint: pick an origin on the parent\'s faces or CAD holes (or type mm directly); a hinge turns about the axis within its range in radians, a slide moves along it within its range in metres, a fixed joint only places the part.'));
    const list = el('div', { id: 'mech-joints' });
    let nextIdx = 0;
    const onJointsChanged = () => refreshSwingJointOptions();
    m.joints.forEach((j) => list.append(jointRow(j, nextIdx++, o.parts, o.rows, onJointsChanged)));
    jointsCard.append(list);
    const add = el('button', { type: 'button', class: 'btn', id: 'mech-add-joint' }, 'Add a joint');
    add.addEventListener('click', () => { list.append(jointRow({ type: 'hinge', axis: [0, 1, 0], rangeRad: [-1.57, 1.57], originMm: [0, 0, 0] }, nextIdx++, o.parts, o.rows, onJointsChanged)); onJointsChanged(); });
    jointsCard.append(add); form.append(jointsCard);
    const payCard = el('div', { class: 'card' });
    payCard.append(el('p', { class: 'step' }, '4 · Payload'), el('label', { for: 'mech-payload-mass' }, 'Mass, kg'), numInput('mech-payload-mass', m.payload ? m.payload.massKg : (o.briefTask ? o.briefTask.loadKg : null), 'any', 'from the brief'), el('label', { for: 'mech-payload-part' }, 'Rides on'), partSelect('mech-payload-part', o.parts, m.payload ? m.payload.attachedTo : '', true));
    form.append(payCard);
    const { taskCard, sync, savedJointId } = renderTaskCard(m, o.briefTask);
    form.append(taskCard);
    refreshSwingJointOptions(savedJointId);
    sync();
    const actions = el('div', { class: 'actions' }); actions.append(el('button', { type: 'submit', class: 'btn btn-primary', id: 'mech-save' }, 'Save the mechanism')); form.append(actions);
  }
  /** Read the screen back into a mechanism body. */
  function collectMechanism(parts) {
    const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
    const vec = (prefix) => ['x', 'y', 'z'].map((k) => num(`${prefix}-${k}`) || 0);
    const joints = [...document.querySelectorAll('#mech-joints .joint')].map((row, i) => {
      const n = row.dataset.joint; const type = $(`j${n}-type`).value;
      const range = [num(`j${n}-lo`), num(`j${n}-hi`)];
      const motor = $(`j${n}-motor`); const drivenBy = motor.value || null;
      return { id: $(`j${n}-id`).value.trim() || `joint-${i + 1}`, parent: $(`j${n}-parent`).value, child: $(`j${n}-child`).value, type, axis: vec(`j${n}-axis`), rangeRad: type === 'hinge' ? range : null, rangeM: type === 'slide' ? range : null, originMm: vec(`j${n}-origin`), drivenBy, gearRatio: drivenBy ? num(`j${n}-ratio`) : null, source: drivenBy ? motor.selectedOptions[0].dataset.source : null };
    });
    const motors = [...new Map(joints.filter((j) => j.drivenBy).map((j) => [j.drivenBy, { rowId: j.drivenBy, source: j.source }])).values()];
    const payloadPart = $('mech-payload-part').value; const payloadMass = num('mech-payload-mass');
    return { parts: parts.map((p) => ({ id: p.id, name: p.name, modelId: p.modelId })), base: $('mech-base').value, joints: joints.map(({ source, ...j }) => j), motors, payload: payloadPart && payloadMass ? { massKg: payloadMass, attachedTo: payloadPart } : null, task: readTaskFromForm() };
  }
  /** The dialog that shows each part being created in CAD Studio. */
  function openPartsDialog(parts) {
    const list = $('make-steps'); list.textContent = ''; $('make-result').textContent = '';
    $('make-title').textContent = 'Create the parts in CAD Studio';
    $('make-what').textContent = `${parts.length} part program${parts.length === 1 ? '' : 's'} from the design, each built once in CAD Studio with your session and tagged with this product; a part already built is read, not rebuilt.`;
    for (const p of parts) { const li = el('li', { class: 'make-part', dataset: { part: p.id, state: p.program ? 'pending' : 'unprintable' } }); li.append(el('b', null, p.name), el('span', { class: 'when' }, p.program ? 'waiting' : 'no program')); list.append(li); }
    $('make-close').disabled = true;
    if (!$('make-dialog').open) $('make-dialog').showModal();
    return (part, line) => { const li = list.querySelector(`li[data-part="${CSS.escape(part.id)}"]`); if (!li) return; li.dataset.state = /^built/.test(line) || /^already/.test(line) ? 'exported' : /^no program/.test(line) ? 'unprintable' : 'building'; li.querySelector('.when').textContent = line; };
  }

  return { designParts, createParts, motorRows, specReads, readPlant, plantSpec, buildPlant, train, certify, viewSimulatePlant, renderMechanism, collectMechanism, openPartsDialog, extents, partOriginAnchors, formatTask };
}());
