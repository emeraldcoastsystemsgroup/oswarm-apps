"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TASK_KINDS = exports.MOTOR_SOURCES = exports.JOINT_TYPES = void 0;
exports.boundPartIds = boundPartIds;
exports.validateMechanism = validateMechanism;
exports.validateTask = validateTask;
exports.taskFromBrief = taskFromBrief;
exports.partOriginAnchors = partOriginAnchors;
exports.plantSpecFrom = plantSpecFrom;
const phase_model_1 = require("./phase-model");
/** @description The joint types a mechanism declares, as the engine builds them. */
exports.JOINT_TYPES = ['hinge', 'slide', 'fixed'];
/** @description Where a motor row comes from: this package reads both through the person's session. */
exports.MOTOR_SOURCES = ['embodied', 'circuit-lab'];
/** @description Supported mechanism training/baseline task kinds. */
exports.TASK_KINDS = ['lift', 'reach', 'swing'];
const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const refuse = (message, code, field, status = 400) => { throw new phase_model_1.ModelError(message, code, field, status); };
function ident(v, field) {
    if (typeof v !== 'string' || !ID.test(v))
        refuse(`${field} must be a short id of letters, digits, - and _`, 'bad_mechanism', field);
    return v;
}
function vec3(v, field, fallback) {
    if (v === undefined || v === null) {
        if (fallback)
            return fallback;
        refuse(`${field} must be [x, y, z]`, 'bad_mechanism', field);
    }
    if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => Number.isFinite(Number(x))))
        refuse(`${field} must be three numbers`, 'bad_mechanism', field);
    return v.map(Number);
}
function range(v, field) {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isFinite(Number(x))) || Number(v[1]) <= Number(v[0]))
        refuse(`${field} must be [lo, hi] with hi above lo`, 'bad_mechanism', field);
    return [Number(v[0]), Number(v[1])];
}
function positive(v, field) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0)
        refuse(`${field} must be a positive number`, 'bad_mechanism', field);
    return n;
}
function parts(value) {
    if (!Array.isArray(value) || !value.length)
        refuse('parts must be a non-empty list of {id, name?, modelId?}', 'bad_mechanism', 'parts');
    const seen = new Set();
    return value.map((raw, i) => {
        if (!isRecord(raw))
            refuse(`parts[${i}] must be an object`, 'bad_mechanism', `parts[${i}]`);
        const r = raw;
        const id = ident(r.id, `parts[${i}].id`);
        if (seen.has(id))
            refuse(`parts[${i}].id ${id} appears twice`, 'bad_mechanism', `parts[${i}].id`);
        seen.add(id);
        return { id, name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 120) : id, modelId: typeof r.modelId === 'string' && r.modelId ? r.modelId.slice(0, 80) : null };
    });
}
function joint(raw, i, ids) {
    const field = `joints[${i}]`;
    if (!isRecord(raw))
        refuse(`${field} must be an object`, 'bad_mechanism', field);
    const r = raw;
    const id = ident(r.id, `${field}.id`);
    const parent = ident(r.parent, `${field}.parent`);
    const child = ident(r.child, `${field}.child`);
    for (const [key, pid] of [['parent', parent], ['child', child]])
        if (!ids.has(pid))
            refuse(`${field}.${key} names ${pid}, which is not a part of the mechanism`, 'part_not_bound', `${field}.${key}`, 422);
    if (parent === child)
        refuse(`${field} joins ${parent} to itself`, 'cycle', field, 422);
    const type = r.type;
    if (!exports.JOINT_TYPES.includes(type))
        refuse(`${field}.type must be one of ${exports.JOINT_TYPES.join(', ')}`, 'bad_mechanism', `${field}.type`);
    const t = type;
    const axis = t === 'fixed' ? [0, 0, 1] : vec3(r.axis, `${field}.axis`);
    if (t !== 'fixed' && axis.every((x) => x === 0))
        refuse(`${field}.axis must not be zero`, 'bad_mechanism', `${field}.axis`);
    const rangeRad = t === 'hinge' ? range(r.rangeRad, `${field}.rangeRad`) : null;
    const rangeM = t === 'slide' ? range(r.rangeM, `${field}.rangeM`) : null;
    const drivenBy = r.drivenBy === undefined || r.drivenBy === null || r.drivenBy === '' ? null : ident(r.drivenBy, `${field}.drivenBy`);
    if (drivenBy && t === 'fixed')
        refuse(`${field} is fixed and cannot be driven`, 'bad_mechanism', `${field}.drivenBy`);
    const gearRatio = drivenBy ? positive(r.gearRatio, `${field}.gearRatio`) : null;
    return { id, parent, child, type: t, axis, rangeRad, rangeM, originMm: vec3(r.originMm, `${field}.originMm`, [0, 0, 0]), drivenBy, gearRatio };
}
/** The joints as a tree rooted at the base: every other part the child of exactly one joint, no loop, every part joined. */
function tree(base, ids, joints) {
    const parentOf = new Map();
    const children = new Map();
    for (const j of joints) {
        if (j.child === base)
            refuse(`joint ${j.id} makes the base ${base} a child; the base is ground`, 'cycle', 'joints', 422);
        if (parentOf.has(j.child))
            refuse(`part ${j.child} is the child of two joints (${parentOf.get(j.child)} and ${j.id}): a part hangs from one joint`, 'cycle', 'joints', 422);
        parentOf.set(j.child, j.id);
        children.set(j.parent, [...(children.get(j.parent) ?? []), j.child]);
    }
    const seen = new Set();
    const stack = [base];
    while (stack.length) {
        const pid = stack.pop();
        if (seen.has(pid))
            refuse(`the joints loop back through ${pid}`, 'cycle', 'joints', 422);
        seen.add(pid);
        stack.push(...(children.get(pid) ?? []));
    }
    const loose = [...ids].filter((id) => !seen.has(id)).sort();
    if (loose.length)
        refuse(loose.some((id) => parentOf.has(id)) ? `parts ${loose.join(', ')} hang from each other and never reach the base ${base}` : `parts ${loose.join(', ')} are not joined to the base ${base} (add a joint, fixed if it does not move)`, loose.some((id) => parentOf.has(id)) ? 'cycle' : 'bad_mechanism', 'joints', 422);
}
/** The bound design's part ids: a CAD Studio binding's program ids and model ids. Null when the binding names none (nothing to hold the mechanism to). */
function boundPartIds(binding) {
    if (!binding || binding.engine !== 'cad-studio')
        return null;
    const out = new Set();
    for (const p of Array.isArray(binding.parts) ? binding.parts : [])
        if (isRecord(p) && typeof p.id === 'string')
            out.add(p.id);
    for (const id of Array.isArray(binding.modelIds) ? binding.modelIds : [])
        if (typeof id === 'string')
            out.add(id);
    for (const m of Array.isArray(binding.models) ? binding.models : [])
        if (isRecord(m)) {
            if (typeof m.modelId === 'string')
                out.add(m.modelId);
            if (typeof m.partId === 'string')
                out.add(m.partId);
        }
    return out.size ? out : null;
}
/**
 * @description Validate a mechanism as the page or the tool sends it, held to the design's bound parts when the binding names them.
 * @param value - The body's `mechanism`. @param binding - The newest design binding, or null.
 * @returns The validated mechanism.
 * @throws ModelError bad_mechanism (400, naming the field), part_not_bound (422), unknown_motor (422), cycle (422).
 */
function validateMechanism(value, binding) {
    if (!isRecord(value))
        refuse('mechanism must be an object {parts, base, joints, motors, payload, task}', 'bad_mechanism', 'mechanism');
    const v = value;
    const list = parts(v.parts);
    const ids = new Set(list.map((p) => p.id));
    const bound = boundPartIds(binding);
    if (bound)
        for (const p of list)
            if (!bound.has(p.id) && !(p.modelId && bound.has(p.modelId)))
                refuse(`part ${p.id} is not among the Design phase's bound parts (${[...bound].join(', ')})`, 'part_not_bound', 'parts', 422);
    const base = ident(v.base, 'base');
    if (!ids.has(base))
        refuse(`base names ${base}, which is not a part of the mechanism`, 'part_not_bound', 'base', 422);
    const joints = Array.isArray(v.joints) ? v.joints.map((j, i) => joint(j, i, ids)) : refuse('joints must be a list', 'bad_mechanism', 'joints');
    const jointIds = new Set();
    for (const j of joints) {
        if (jointIds.has(j.id))
            refuse(`joint id ${j.id} appears twice`, 'bad_mechanism', 'joints');
        jointIds.add(j.id);
    }
    tree(base, ids, joints);
    const motors = (Array.isArray(v.motors) ? v.motors : []).map((m, i) => {
        if (!isRecord(m))
            refuse(`motors[${i}] must be {rowId, source}`, 'bad_mechanism', `motors[${i}]`);
        const r = m;
        if (!exports.MOTOR_SOURCES.includes(r.source))
            refuse(`motors[${i}].source must be ${exports.MOTOR_SOURCES.join(' | ')}`, 'bad_mechanism', `motors[${i}].source`);
        return { rowId: ident(r.rowId, `motors[${i}].rowId`), source: r.source };
    });
    const rows = new Set(motors.map((m) => m.rowId));
    for (const j of joints)
        if (j.drivenBy && !rows.has(j.drivenBy))
            refuse(`joint ${j.id} is driven by ${j.drivenBy}, a motor row the mechanism does not declare (motors: ${[...rows].join(', ') || 'none'})`, 'unknown_motor', 'joints', 422);
    let payload = null;
    if (v.payload !== undefined && v.payload !== null) {
        if (!isRecord(v.payload))
            refuse('payload must be {massKg, attachedTo, atMm?}', 'bad_mechanism', 'payload');
        const p = v.payload;
        const attachedTo = ident(p.attachedTo, 'payload.attachedTo');
        if (!ids.has(attachedTo))
            refuse(`payload.attachedTo names ${attachedTo}, which is not a part of the mechanism`, 'part_not_bound', 'payload.attachedTo', 422);
        payload = { massKg: positive(p.massKg, 'payload.massKg'), attachedTo, atMm: p.atMm === undefined || p.atMm === null ? null : vec3(p.atMm, 'payload.atMm') };
    }
    const task = v.task === undefined || v.task === null ? null : validateTask(v.task);
    if (task && task.kind === 'swing' && task.jointId) {
        const targetJoint = joints.find((j) => j.id === task.jointId);
        if (!targetJoint || targetJoint.type !== 'hinge')
            refuse(`task.jointId names ${task.jointId}, which is not a hinge joint of the mechanism`, 'bad_mechanism', 'task.jointId', 422);
    }
    return { parts: list, base, joints, motors, payload, task };
}
const round3 = (n) => { const r = Math.round(n * 1000) / 1000; return r === 0 ? 0 : r; };
const round4 = (n) => { const r = Math.round(n * 10000) / 10000; return r === 0 ? 0 : r; };
/** @description Validate a task: lift (displacement), reach (world position), or swing (hinge angle). */
function validateTask(value) {
    if (!isRecord(value))
        refuse('task must be an object describing a lift, reach, or swing task', 'bad_mechanism', 'task');
    const t = value;
    const rawKind = t.kind === undefined || t.kind === null || t.kind === '' ? 'lift' : t.kind;
    if (!exports.TASK_KINDS.includes(rawKind))
        refuse(`task.kind must be one of ${exports.TASK_KINDS.join(', ')}`, 'bad_mechanism', 'task.kind');
    const kind = rawKind;
    const line = typeof t.line === 'string' && t.line.trim() ? t.line.trim().slice(0, 300) : null;
    const timeS = positive(t.timeS, 'task.timeS');
    const loadKg = t.loadKg === undefined || t.loadKg === null || t.loadKg === '' ? null : positive(t.loadKg, 'task.loadKg');
    if (kind === 'reach') {
        const targetMm = vec3(t.targetMm ?? t.deltaMm, 'task.targetMm');
        if (targetMm.every((x) => x === 0))
            refuse('task.targetMm must name a non-zero world target', 'bad_mechanism', 'task.targetMm');
        return { kind: 'reach', line, targetMm, deltaMm: targetMm, timeS, loadKg };
    }
    if (kind === 'swing') {
        const angleDeg = Number(t.angleDeg);
        if (!Number.isFinite(angleDeg) || angleDeg === 0 || Math.abs(angleDeg) > 360)
            refuse('task.angleDeg must be a non-zero angle between -360 and 360 degrees', 'bad_mechanism', 'task.angleDeg');
        const jointId = t.jointId === undefined || t.jointId === null || t.jointId === '' ? null : ident(t.jointId, 'task.jointId');
        return { kind: 'swing', line, angleDeg: round3(angleDeg), angleRad: round4((angleDeg * Math.PI) / 180), jointId, timeS, loadKg };
    }
    const deltaMm = vec3(t.deltaMm, 'task.deltaMm');
    if (deltaMm.every((x) => x === 0))
        refuse('task.deltaMm must move the payload', 'bad_mechanism', 'task.deltaMm');
    return { line, deltaMm, timeS, loadKg };
}
const LIFT_LINE = /\b(?:lift|lifts|raise|raises|hoist|hoists)\b[^0-9]*?(\d+(?:\.\d+)?)\s*(kg|g)\b[^0-9]*?(\d+(?:\.\d+)?)\s*(mm|cm|m)\b[^0-9]*?(\d+(?:\.\d+)?)\s*(s|sec|seconds|second|min|minutes)\b/i;
const REACH_LINE = /\b(?:reach|reaches|move|moves|extend|extends|position|positions)\b(?:[^0-9([\-]*?(\d+(?:\.\d+)?)\s*(kg|g)\b)?[^0-9([\-]*?(?:\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)|\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]|x\s*=\s*(-?\d+(?:\.\d+)?)\s*,?\s*y\s*=\s*(-?\d+(?:\.\d+)?)\s*,?\s*z\s*=\s*(-?\d+(?:\.\d+)?))\s*(mm|cm|m)\b[^0-9]*?(\d+(?:\.\d+)?)\s*(s|sec|seconds|second|min|minutes)\b/i;
const SWING_LINE = /\b(?:swing|swings|rotate|rotates|pivot|pivots|turn|turns)\b(?:[^0-9\-]*?(\d+(?:\.\d+)?)\s*(kg|g)\b)?[^0-9\-]*?(-?\d+(?:\.\d+)?)\s*(deg|degrees|degree|°|rad|radians|radian)(?:\b|(?=\s))[^0-9]*?(\d+(?:\.\d+)?)\s*(s|sec|seconds|second|min|minutes)\b/i;
const toMm = { mm: 1, cm: 10, m: 1000 };
function parseLoadOpt(amount, unit) {
    if (!amount || !unit)
        return null;
    const kg = Number(amount) * (unit.toLowerCase() === 'g' ? 0.001 : 1);
    return kg > 0 ? kg : null;
}
function parseReachLine(line) {
    const m = REACH_LINE.exec(line);
    if (!m)
        return null;
    const scale = toMm[m[12].toLowerCase()];
    const coords = (m[3] !== undefined ? [m[3], m[4], m[5]] : m[6] !== undefined ? [m[6], m[7], m[8]] : [m[9], m[10], m[11]]).map((n) => round3(Number(n) * scale));
    const timeS = Number(m[13]) * (/^min/i.test(m[14]) ? 60 : 1);
    if (coords.every((x) => x === 0) || !(timeS > 0))
        return null;
    return { kind: 'reach', line: line.trim(), targetMm: coords, deltaMm: coords, timeS, loadKg: parseLoadOpt(m[1], m[2]) };
}
function parseSwingLine(line) {
    const m = SWING_LINE.exec(line);
    if (!m)
        return null;
    const rawAngle = Number(m[3]);
    const isRad = /^rad/i.test(m[4]);
    const angleDeg = round3(isRad ? (rawAngle * 180) / Math.PI : rawAngle);
    const timeS = Number(m[5]) * (/^min/i.test(m[6]) ? 60 : 1);
    if (!Number.isFinite(angleDeg) || angleDeg === 0 || Math.abs(angleDeg) > 360 || !(timeS > 0))
        return null;
    return { kind: 'swing', line: line.trim(), angleDeg, angleRad: round4((angleDeg * Math.PI) / 180), jointId: null, timeS, loadKg: parseLoadOpt(m[1], m[2]) };
}
/**
 * @description The task a brief's requirement lines ask for: a lift ("lifts 2 kg to 300 mm in 5 s"),
 * a reach to a world position ("reaches (150, 0, 200) mm in 3 s"), or a swing to an angle ("swings 90 deg in 2 s").
 * @param brief - The product's brief.
 * @returns The first matching task, or null when no line states one.
 */
function taskFromBrief(brief) {
    for (const line of brief.requirements || []) {
        const m = LIFT_LINE.exec(line);
        if (m) {
            const loadKg = Number(m[1]) * (m[2].toLowerCase() === 'g' ? 0.001 : 1);
            const mm = Number(m[3]) * toMm[m[4].toLowerCase()];
            const timeS = Number(m[5]) * (/^min/i.test(m[6]) ? 60 : 1);
            if (loadKg > 0 && mm > 0 && timeS > 0)
                return { line: line.trim(), deltaMm: [0, 0, mm], timeS, loadKg };
        }
        const reach = parseReachLine(line);
        if (reach)
            return reach;
        const swing = parseSwingLine(line);
        if (swing)
            return swing;
    }
    return null;
}
function boxFromPart(part) {
    if (!part || typeof part !== 'object')
        return null;
    const e = part.report && typeof part.report === 'object' ? part.report.extentsMm : null;
    if (e && typeof e === 'object' && !Array.isArray(e)) {
        const r = e;
        if (Array.isArray(r.min) && Array.isArray(r.max) && r.min.length === 3 && r.max.length === 3) {
            const min = r.min.map(Number), max = r.max.map(Number);
            if (min.every(Number.isFinite) && max.every(Number.isFinite))
                return { min, max };
        }
        if (Array.isArray(r.size) && r.size.length === 3 && r.size.every((x) => Number.isFinite(Number(x)))) {
            const [sx, sy, sz] = r.size.map(Number);
            return { min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] };
        }
    }
    if (Array.isArray(e) && e.length === 3 && e.every((x) => Number.isFinite(Number(x)))) {
        const [sx, sy, sz] = e.map(Number);
        return { min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] };
    }
    const base = (part.base ?? part.program?.base);
    if (base && base.kind === 'box') {
        const sx = Number(base.sizeX), sy = Number(base.sizeY), sz = Number(base.sizeZ);
        if (sx > 0 && sy > 0 && sz > 0)
            return { min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] };
    }
    if (base && base.kind === 'cylinder') {
        const d = Number(base.diameter), h = Number(base.height);
        if (d > 0 && h > 0)
            return { min: [-d / 2, -d / 2, 0], max: [d / 2, d / 2, h] };
    }
    return null;
}
function holeOriginFromFeature(f, box, index) {
    const p = isRecord(f.params) ? f.params : {};
    const d = Number(p.diameter ?? p.diameterMm);
    if (!Number.isFinite(d) || d <= 0)
        return null;
    const axisName = typeof p.axis === 'string' && ['x', 'y', 'z'].includes(p.axis.toLowerCase()) ? p.axis.toLowerCase() : 'z';
    const axis = axisName === 'x' ? [1, 0, 0] : axisName === 'y' ? [0, 1, 0] : [0, 0, 1];
    const mid = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
    const from = typeof p.from === 'string' ? p.from.toLowerCase() : '';
    const coord = (k, idx) => (p[k] !== undefined && p[k] !== null && Number.isFinite(Number(p[k])) ? Number(p[k]) : idx === 2 ? mid[2] : 0);
    const origin = [coord('x', 0), coord('y', 1), coord('z', 2)];
    if (from === 'top')
        origin[2] = box.max[2];
    else if (from === 'bottom')
        origin[2] = box.min[2];
    else if (from === 'front')
        origin[1] = box.max[1];
    else if (from === 'back')
        origin[1] = box.min[1];
    else if (from === 'right')
        origin[0] = box.max[0];
    else if (from === 'left')
        origin[0] = box.min[0];
    else if (p[axisName] === undefined || p[axisName] === null)
        origin[axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2] = box.max[axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2];
    const id = typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `hole-${index + 1}`;
    return { id: `hole:${id}`, kind: 'hole', label: `Hole ${id} (Ø${round3(d)} mm, ${axisName}-axis)`, originMm: origin.map(round3), axis };
}
/**
 * @description Extract joint-origin anchors (6 bounding faces, center, and active CAD hole features) from a part's
 * kernel report and feature program so the Mechanism screen places joints on real part geometry.
 * @param part - Part snapshot carrying report.extentsMm and optional features / program.
 * @returns Ordered list of geometric origin anchors.
 */
function partOriginAnchors(part) {
    const box = boxFromPart(part);
    if (!box)
        return [];
    const cx = round3((box.min[0] + box.max[0]) / 2);
    const cy = round3((box.min[1] + box.max[1]) / 2);
    const cz = round3((box.min[2] + box.max[2]) / 2);
    const out = [
        { id: 'face:top', kind: 'face', label: 'Top face (+Z)', originMm: [cx, cy, round3(box.max[2])], axis: [0, 0, 1] },
        { id: 'face:bottom', kind: 'face', label: 'Bottom face (-Z)', originMm: [cx, cy, round3(box.min[2])], axis: [0, 0, -1] },
        { id: 'face:front', kind: 'face', label: 'Front face (+Y)', originMm: [cx, round3(box.max[1]), cz], axis: [0, 1, 0] },
        { id: 'face:back', kind: 'face', label: 'Back face (-Y)', originMm: [cx, round3(box.min[1]), cz], axis: [0, -1, 0] },
        { id: 'face:right', kind: 'face', label: 'Right face (+X)', originMm: [round3(box.max[0]), cy, cz], axis: [1, 0, 0] },
        { id: 'face:left', kind: 'face', label: 'Left face (-X)', originMm: [round3(box.min[0]), cy, cz], axis: [-1, 0, 0] },
        { id: 'center', kind: 'center', label: 'Part center', originMm: [cx, cy, cz], axis: [0, 0, 1] },
    ];
    const failed = new Set((Array.isArray(part?.feature_status) ? part.feature_status : []).filter((s) => s && s.ok === false && typeof s.id === 'string').map((s) => String(s.id)));
    const features = Array.isArray(part?.features) && part.features.length ? part.features : Array.isArray(part?.program?.features) ? part.program.features : [];
    const seen = new Set(out.map((a) => a.id));
    features.forEach((f, i) => {
        if (!isRecord(f) || f.type !== 'hole' || f.enabled === false)
            return;
        if (typeof f.id === 'string' && failed.has(f.id))
            return;
        const anchor = holeOriginFromFeature(f, box, i);
        if (anchor && !seen.has(anchor.id)) {
            seen.add(anchor.id);
            out.push(anchor);
        }
    });
    return out;
}
/**
 * @description Compose the plant spec from a mechanism, the parts' kernel reports and the motor rows as read. Every number
 * is one of those; a part or a row the reads do not carry is refused by name.
 * @param mechanism - The validated mechanism. @param partReads - The kernel's report per part. @param motorReads - The catalog rows read.
 * @returns The spec for POST /api/embodied/physics/plant/load.
 * @throws ModelError part_not_read (422), motor_not_read (422).
 */
function plantSpecFrom(mechanism, partReads, motorReads) {
    const readOf = (p) => partReads.find((r) => r.id === p.id || (p.modelId && r.modelId === p.modelId) || (p.modelId && r.id === p.modelId));
    const parts = mechanism.parts.map((p) => {
        const r = readOf(p);
        if (!r || !Number.isFinite(r.massG) || !Array.isArray(r.extentsMm))
            refuse(`part ${p.id} has no kernel report (mass and extents): build it in CAD Studio first`, 'part_not_read', 'parts', 422);
        const read = r;
        return { id: p.id, name: p.name, massKg: read.massG / 1000, extentsM: read.extentsMm.map((x) => x / 1000), source: { modelId: read.modelId ?? p.modelId ?? null, route: read.route ?? null, readAt: read.readAt ?? null, revision: read.revision ?? null } };
    });
    const joints = mechanism.joints.map((j) => ({ id: j.id, parent: j.parent, child: j.child, type: j.type, axis: j.axis, range: j.type === 'hinge' ? j.rangeRad : j.type === 'slide' ? j.rangeM : undefined, originM: j.originMm.map((x) => x / 1000) }));
    const actuators = mechanism.joints.filter((j) => j.drivenBy).map((j) => {
        const row = motorReads.find((m) => m.rowId === j.drivenBy);
        if (!row || !(row.stallNm > 0) || !(row.noLoadRadS > 0) || !(row.continuousNm > 0))
            refuse(`joint ${j.id} is driven by ${j.drivenBy}, but that row was not read with a stall torque, a no-load speed and a continuous rating`, 'motor_not_read', 'joints', 422);
        const r = row;
        return { joint: j.id, stallNm: r.stallNm, noLoadRadS: r.noLoadRadS, gearRatio: j.gearRatio, continuousNm: r.continuousNm, row: { id: r.rowId, source: r.source, name: r.name ?? null, route: r.route ?? null, readAt: r.readAt ?? null } };
    });
    const payload = mechanism.payload ? { massKg: mechanism.payload.massKg, attachedTo: mechanism.payload.attachedTo, ...(mechanism.payload.atMm ? { atM: mechanism.payload.atMm.map((x) => x / 1000) } : {}) } : null;
    const task = taskSpecFrom(mechanism);
    return { parts, base: mechanism.base, joints, actuators, payload, task, senses: ['joints', 'imu', 'payload'] };
}
function taskSpecFrom(mechanism) {
    const t = mechanism.task;
    if (!t)
        return null;
    const loadKg = t.loadKg ?? (mechanism.payload ? mechanism.payload.massKg : null);
    if (t.kind === 'reach') {
        const target = (t.targetMm ?? t.deltaMm ?? [0, 0, 0]).map((x) => x / 1000);
        return { kind: 'reach', targetM: target, deltaM: target, timeS: t.timeS, loadKg, line: t.line };
    }
    if (t.kind === 'swing') {
        return { kind: 'swing', angleDeg: t.angleDeg, angleRad: t.angleRad, ...(t.jointId ? { joint: t.jointId } : {}), timeS: t.timeS, loadKg, line: t.line };
    }
    return { deltaM: (t.deltaMm ?? [0, 0, 0]).map((x) => x / 1000), timeS: t.timeS, loadKg, line: t.line };
}
//# sourceMappingURL=mechanism-model.js.map