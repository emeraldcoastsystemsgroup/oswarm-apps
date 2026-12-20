"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.nativePackageDataReader = nativePackageDataReader;
exports.sharedReaderFor = sharedReaderFor;
exports.loadDriverCatalog = loadDriverCatalog;
exports.loadDriverCatalogAsync = loadDriverCatalogAsync;
exports.listDrivers = listDrivers;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const circuit_contract_1 = require("./circuit-contract");
const ID = /^[a-z0-9][a-z0-9-]{1,60}$/;
const OWNER = /^[a-z0-9][a-z0-9-]{1,60}$/;
const EXPORT_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
const REL_FILE = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;
/** Fields every shared row's owner supplies, which this package therefore may not restate. */
const OWNED_FIELDS = ['name', 'massG', 'approxUsd', 'source'];
/** Nameplate fields a shared servo's owner supplies, for the same reason. */
const OWNED_SERVO_PROPS = ['minPulseMs', 'maxPulseMs', 'travelDeg', 'noLoadDegPerS', 'stallTorqueMnm', 'idleAmps', 'runAmps', 'stallAmps'];
/** Nameplate fields a serial-bus servo's owner supplies through its jointDrive block: the rated stall torque and the rated no-load speed. */
const OWNED_BUS_SERVO_PROPS = ['stallTorqueMnm', 'noLoadDegPerS'];
/** Nameplate fields a shared stepper's owner supplies: step geometry, winding impedance, rated phase current and holding torque. */
const OWNED_STEPPER_PROPS = ['stepsPerRev', 'phaseOhms', 'phaseMh', 'ratedAmps', 'holdingTorqueMnm'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** One kg*cm of torque in mN*m. */
const KGCM_TO_MNM = 98.0665;
const round = (v, places) => { const f = 10 ** places; return Math.round(v * f) / f; };
/**
 * @description Read a shared reference off a row, refusing a malformed one — this package's own
 * mistake, so it is a refusal rather than a missing sibling.
 * @param r - The raw row.
 * @param field - The row's field path, for the refusal.
 * @returns The reference, or null when the row does not claim one.
 */
function readSharedRef(r, field) {
    if (r.sharedPart === undefined)
        return null;
    const s = (r.sharedPart && typeof r.sharedPart === 'object' && !Array.isArray(r.sharedPart) ? r.sharedPart : {});
    const owner = s.owner;
    const file = s.file;
    const exportName = s.exportName;
    const list = s.list;
    const id = s.id;
    if (typeof owner !== 'string' || !OWNER.test(owner))
        throw new circuit_contract_1.ContractError('sharedPart.owner must be a package directory name', `${field}.sharedPart.owner`);
    if (typeof file !== 'string' || !REL_FILE.test(file) || file.split('/').includes('..'))
        throw new circuit_contract_1.ContractError('sharedPart.file must be a relative path inside the owner package', `${field}.sharedPart.file`);
    if (exportName !== undefined && (typeof exportName !== 'string' || !EXPORT_NAME.test(exportName)))
        throw new circuit_contract_1.ContractError('sharedPart.exportName must be a lowercase dataExports name', `${field}.sharedPart.exportName`);
    if (typeof list !== 'string' || !list.trim())
        throw new circuit_contract_1.ContractError('sharedPart.list names the array the row lives in', `${field}.sharedPart.list`);
    if (typeof id !== 'string' || !ID.test(id))
        throw new circuit_contract_1.ContractError('sharedPart.id must be the owner row id', `${field}.sharedPart.id`);
    return { owner, file, ...(exportName ? { exportName } : {}), list, id };
}
/** @description Extract one owner row from an already-parsed catalog object (`{ [list]: [...] }`). */
function extractOwnerRow(parsed, ref, label) {
    const lists = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null);
    if (!lists)
        return { reason: `${label} did not return a catalog object` };
    const rows = lists[ref.list];
    if (!Array.isArray(rows))
        return { reason: `${label} has no ${ref.list} list` };
    const row = rows.find((candidate) => !!candidate && typeof candidate === 'object' && candidate.id === ref.id);
    if (!row)
        return { reason: `${label} has no row ${ref.id}` };
    return { row: row };
}
/**
 * @description Find the owner's row on disk. Every failure is a REASON, not a throw: a store
 * package installs on its own, so a missing or unreadable owner withholds one catalog row rather
 * than taking the catalog down.
 * @param ref - What to read and from where.
 * @param packagesRoot - Where packages sit beside each other.
 * @returns The owner's raw row, or the reason it could not be had.
 */
function readOwnerRow(ref, packagesRoot) {
    const file = node_path_1.default.join(packagesRoot, ref.owner, ...ref.file.split('/'));
    if (!node_fs_1.default.existsSync(file))
        return { reason: `${ref.owner} owns this part and is not installed beside this package (${ref.owner}/${ref.file})` };
    let parsed;
    try {
        parsed = JSON.parse(node_fs_1.default.readFileSync(file, 'utf8'));
    }
    catch (err) {
        return { reason: `${ref.owner}/${ref.file} could not be read: ${err.message}` };
    }
    return extractOwnerRow(parsed, ref, `${ref.owner}/${ref.file}`);
}
const NATIVE_DATA_EXPORTS = Object.freeze({
    'embodied:routes/engine/design/parts-catalog.json': 'parts-catalog',
    'animatronics:catalog/servos.json': 'servos-catalog',
});
/** @description Resolve the declared native `dataExports` name for a shared part reference. */
function exportNameFor(ref) {
    return ref.exportName ?? NATIVE_DATA_EXPORTS[`${ref.owner}:${ref.file}`];
}
/** @description Build a native kernel `package.data.read` reader when the host supplies an `intent` port. */
function nativePackageDataReader(host) {
    const intent = host.intent;
    if (typeof intent !== 'function')
        return undefined;
    return (provider, name) => intent.call(host, 'package.data.read', { provider, name });
}
/** A finite positive number off the owner's row, or the field name that is wrong. */
function ownerNumber(row, key) {
    const v = row[key];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : { bad: key };
}
/**
 * @description Read the identity block every owner row carries: name, one unit's mass and price, and the source line.
 * @param row - The owner's raw row.
 * @returns The identity block, or the reason it cannot be used.
 */
function readIdentity(row) {
    const name = row.name;
    const source = row.source;
    if (typeof name !== 'string' || !name.trim())
        return { reason: 'the owner row has no name' };
    if (typeof source !== 'string' || !source.trim())
        return { reason: 'the owner row has no source line' };
    const massG = ownerNumber(row, 'massG');
    if (typeof massG !== 'number')
        return { reason: `the owner row is missing a usable ${massG.bad}` };
    const approxUsd = ownerNumber(row, 'approxUsd');
    if (typeof approxUsd !== 'number')
        return { reason: `the owner row is missing a usable ${approxUsd.bad}` };
    return { name, massG, approxUsd, source };
}
/**
 * @description Translate the owner's servo block into this lab's nameplate. The owner publishes
 * microseconds, seconds per 60 degrees, kg*cm and milliamps because that is what a rig is built
 * from; the solver wants milliseconds, degrees per second, mN*m and amps. The translation lives
 * here, once, so the owner never has to carry this lab's units.
 * @param row - The owner's raw row.
 * @returns The owner's identity block, the derived nameplate fields and the supply window, or the reason it cannot be used.
 */
function readServoPart(row) {
    const shared = readIdentity(row);
    if ('reason' in shared)
        return shared;
    const numbers = {};
    for (const key of ['voltsMin', 'voltsMax', 'pulseMinUs', 'pulseMaxUs', 'travelDeg', 'secondsPer60', 'stallKgCm', 'idleMa', 'movingMa', 'stallMa']) {
        const v = ownerNumber(row, key);
        if (typeof v !== 'number')
            return { reason: `the owner row is missing a usable ${v.bad}` };
        numbers[key] = v;
    }
    return {
        shared,
        props: {
            minPulseMs: round(numbers.pulseMinUs / 1000, 4),
            maxPulseMs: round(numbers.pulseMaxUs / 1000, 4),
            travelDeg: numbers.travelDeg,
            noLoadDegPerS: Math.round(60 / numbers.secondsPer60),
            stallTorqueMnm: round(numbers.stallKgCm * KGCM_TO_MNM, 1),
            idleAmps: round(numbers.idleMa / 1000, 4),
            runAmps: round(numbers.movingMa / 1000, 4),
            stallAmps: round(numbers.stallMa / 1000, 4),
        },
        window: { voltsMin: numbers.voltsMin, voltsMax: numbers.voltsMax },
    };
}
/**
 * @description Read a serial-bus servo the owner publishes with a jointDrive block (embodied's
 * STS3215 row, the arm's and the spider's joint drive). The owner gives the part (name, mass,
 * price, source), the rated stall torque in kg*cm and the rated seconds per 60 degrees; this lab
 * keeps the electrical model it solves at — the operating point, the stall, running and idle
 * currents, the reflected rotor inertia — and the pulse mapping, because the solver's servo decodes
 * a pulse width that stands in for the bus position command.
 * @param row - The owner's raw row.
 * @returns The owner's identity block and the two derived nameplate fields, or the reason it cannot be used.
 */
function readBusServoPart(row) {
    const shared = readIdentity(row);
    if ('reason' in shared)
        return shared;
    if (!isObj(row.jointDrive))
        return { reason: 'the owner row has no jointDrive block' };
    const stallKgCm = ownerNumber(row.jointDrive, 'stallKgCm');
    if (typeof stallKgCm !== 'number')
        return { reason: 'the owner row is missing a usable jointDrive.stallKgCm' };
    const secondsPer60 = ownerNumber(row.jointDrive, 'secondsPer60');
    if (typeof secondsPer60 !== 'number')
        return { reason: 'the owner row is missing a usable jointDrive.secondsPer60' };
    return { shared, props: { stallTorqueMnm: round(stallKgCm * KGCM_TO_MNM, 1), noLoadDegPerS: Math.round(60 / secondsPer60) } };
}
/**
 * @description Read a motor the owner publishes with a propulsion block. The owner gives the part
 * (name, mass, price, source) and its KV; this lab keeps its own electrical model and the operating
 * point it solves at, so the only nameplate field derived here is the no-load speed: KV times that
 * operating voltage.
 * @param row - The owner's raw row.
 * @param local - This lab's declared nameplate block (nominalVolts is checked before the read).
 * @returns The owner's identity block, the KV and the derived noLoadRpm, or the reason it cannot be used.
 */
function readMotorPart(row, local) {
    const shared = readIdentity(row);
    if ('reason' in shared)
        return shared;
    if (!isObj(row.propulsion))
        return { reason: 'the owner row has no propulsion block' };
    const kv = ownerNumber(row.propulsion, 'kv');
    if (typeof kv !== 'number')
        return { reason: 'the owner row is missing a usable propulsion.kv' };
    return { shared, kv, props: { noLoadRpm: Math.round(kv * local.nominalVolts) } };
}
/**
 * @description Read a stepper motor an owner publishes, either as flat fields on the owner row or
 * inside a `stepper` block. The owner gives identity (name, mass, price, source) and the core
 * datasheet specs (stepsPerRev, phaseOhms, phaseMh, ratedAmps, holdingTorqueMnm); this lab keeps
 * its own modelling defaults (detentTorqueMnm, rotorInertiaGcm2, dampingRatio).
 * @param row - The owner's raw row.
 * @returns The owner's identity block and stepper nameplate fields, or the reason it cannot be used.
 */
function readStepperPart(row) {
    const shared = readIdentity(row);
    if ('reason' in shared)
        return shared;
    if (row.stepper !== undefined && !isObj(row.stepper))
        return { reason: 'the owner row has an invalid stepper block' };
    const spec = isObj(row.stepper) ? row.stepper : row;
    const prefix = isObj(row.stepper) ? 'stepper.' : '';
    const props = {};
    for (const key of OWNED_STEPPER_PROPS) {
        const v = ownerNumber(spec, key);
        if (typeof v !== 'number')
            return { reason: `the owner row is missing a usable ${prefix}${v.bad}` };
        props[key] = v;
    }
    return { shared, props };
}
/**
 * The part types this lab knows how to read from another package's catalog, and what each one owns.
 * A key is the type, or `type/kind` for a kind whose owner publishes a different block: a `servo` of
 * kind `bus-servo` is read from a jointDrive block, every other servo from the hobby pulse block.
 */
const SHARED_READERS = {
    servo: { ownedRow: [], ownedProps: OWNED_SERVO_PROPS, localRequired: [], read: (row) => readServoPart(row) },
    'servo/bus-servo': { ownedRow: [], ownedProps: OWNED_BUS_SERVO_PROPS, localRequired: ['nominalVolts', 'stallAmps', 'runAmps', 'idleAmps', 'rotorInertiaGcm2'], read: (row) => readBusServoPart(row) },
    motor: { ownedRow: ['kv'], ownedProps: ['noLoadRpm'], localRequired: ['nominalVolts'], read: readMotorPart },
    stepper: { ownedRow: [], ownedProps: OWNED_STEPPER_PROPS, localRequired: [], read: (row) => readStepperPart(row) },
};
/**
 * @description The reader for a shared row: the one for its type and kind when the kind has its own
 * (the owner publishes a different block for it), else the one for its type.
 * @param type - The row's part type.
 * @param kind - The row's kind.
 * @returns The reader, or undefined when this lab cannot read that type from another package.
 */
function sharedReaderFor(type, kind) {
    return SHARED_READERS[`${type}/${kind}`] ?? SHARED_READERS[type];
}
/**
 * @description Refuse what a shared row may not say: a field its owner publishes, a missing
 * operating point the read needs, or a missing note. These are this package's own mistakes, so they
 * throw at load rather than withholding the row.
 * @param r - The raw row.
 * @param field - The row's field path, for the refusal.
 * @param ref - The owner reference.
 * @param reader - The reader for the row's type.
 * @returns This lab's declared nameplate block.
 */
function checkSharedDeclaration(r, field, ref, reader) {
    for (const key of [...OWNED_FIELDS, ...reader.ownedRow])
        if (r[key] !== undefined)
            throw new circuit_contract_1.ContractError(`${key} is ${ref.owner}'s to publish; this row reads it`, `${field}.${key}`);
    const local = isObj(r.nameplate) ? r.nameplate : {};
    for (const key of reader.ownedProps)
        if (local[key] !== undefined)
            throw new circuit_contract_1.ContractError(`${key} is ${ref.owner}'s to publish; this row reads it`, `${field}.nameplate.${key}`);
    for (const key of reader.localRequired) {
        const v = local[key];
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
            throw new circuit_contract_1.ContractError(`${key} is the operating point this lab solves a shared ${r.type} at; the row declares it`, `${field}.nameplate.${key}`);
    }
    if (typeof r.note !== 'string' || !r.note.trim())
        throw new circuit_contract_1.ContractError('note says what this package adds to the shared row', `${field}.note`);
    return local;
}
/**
 * @description Resolve a row that names another package as the part's owner: check what the row
 * declares, read the owner's row, and merge the owner's fields with this lab's block.
 * @param r - The raw row.
 * @param field - The row's field path, for refusals.
 * @param ref - The owner reference.
 * @param common - The fields the row carries either way.
 * @param packagesRoot - Where packages sit beside each other.
 * @returns The resolved row, or the unresolved entry naming the owner and the reason.
 */
/** @description Merge one resolved owner row (from sibling file or native dataExport) with this lab's local block. */
function finalizeSharedRow(r, field, ref, common, owned, sourceRef) {
    const reader = sharedReaderFor(common.type, common.kind);
    if (!reader)
        throw new circuit_contract_1.ContractError(`a ${common.type} row cannot be read from another package yet`, `${field}.sharedPart`);
    const local = checkSharedDeclaration(r, field, ref, reader);
    const withheld = (reason) => ({ unresolved: { id: common.id, type: common.type, owner: ref.owner, ref, reason } });
    if ('reason' in owned)
        return withheld(owned.reason);
    const part = reader.read(owned.row, local);
    if ('reason' in part)
        return withheld(`${sourceRef}: ${part.reason}`);
    const nameplate = (0, circuit_contract_1.validateProps)(common.type, { ...local, ...part.props }, field);
    const volts = nameplate.nominalVolts;
    if (part.window && (volts < part.window.voltsMin || volts > part.window.voltsMax)) {
        throw new circuit_contract_1.ContractError(`${ref.owner} publishes ${ref.id} at ${part.window.voltsMin}-${part.window.voltsMax} V; this lab solves it at ${volts} V`, `${field}.nameplate.nominalVolts`);
    }
    return { row: {
            ...common,
            ...(part.kv !== undefined ? { kv: part.kv } : {}),
            ...part.shared,
            nameplate,
            source: `${part.shared.source} [read from ${sourceRef}] ${r.note}`,
            sharedFrom: ref,
        } };
}
/** @description Parse raw catalog entries once so sync and async loaders validate identically. */
function parseRawCatalog(file) {
    const raw = JSON.parse(node_fs_1.default.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw.drivers))
        throw new circuit_contract_1.ContractError('catalog has no drivers list', 'drivers');
    const seen = new Set();
    return raw.drivers.map((row, i) => {
        const r = (row && typeof row === 'object' ? row : {});
        const field = `drivers[${i}]`;
        if (typeof r.id !== 'string' || !ID.test(r.id) || seen.has(r.id))
            throw new circuit_contract_1.ContractError('each row needs a unique kebab-case id', `${field}.id`);
        seen.add(r.id);
        if (typeof r.type !== 'string' || !circuit_contract_1.DRIVER_TYPES.includes(r.type))
            throw new circuit_contract_1.ContractError(`type must be one of ${circuit_contract_1.DRIVER_TYPES.join(', ')}`, `${field}.type`);
        if (typeof r.kind !== 'string' || !r.kind.trim())
            throw new circuit_contract_1.ContractError('kind is required', `${field}.kind`);
        const usedBy = Array.isArray(r.usedBy) ? r.usedBy.filter((u) => typeof u === 'string') : [];
        const common = { id: r.id, type: r.type, kind: r.kind, usedBy, ...(typeof r.kv === 'number' ? { kv: r.kv } : {}), ...(typeof r.cells === 'number' ? { cells: r.cells } : {}) };
        return { r, field, common, ref: readSharedRef(r, field) };
    });
}
function ownDriverRow(r, field, common) {
    for (const key of ['name', 'source'])
        if (typeof r[key] !== 'string' || !r[key].trim())
            throw new circuit_contract_1.ContractError(`${key} is required`, `${field}.${key}`);
    for (const key of ['massG', 'approxUsd'])
        if (typeof r[key] !== 'number' || !(r[key] >= 0))
            throw new circuit_contract_1.ContractError(`${key} must be a number`, `${field}.${key}`);
    return { ...common, name: r.name, massG: r.massG, approxUsd: r.approxUsd, nameplate: (0, circuit_contract_1.validateProps)(common.type, r.nameplate, field), source: r.source };
}
/**
 * @description Parse and validate the catalog file synchronously against sibling packages on disk.
 * @param file - Path to catalog/drivers.json.
 * @param opts - Where sibling packages sit; defaults to this package's parent directory.
 * @returns The rows that resolved and the shared rows whose owner could not answer.
 */
function loadDriverCatalog(file, opts = {}) {
    const packagesRoot = opts.packagesRoot ?? node_path_1.default.resolve(node_path_1.default.dirname(file), '..', '..');
    const drivers = [];
    const unresolved = [];
    for (const { r, field, common, ref } of parseRawCatalog(file)) {
        if (!ref) {
            drivers.push(ownDriverRow(r, field, common));
            continue;
        }
        const resolved = finalizeSharedRow(r, field, ref, common, readOwnerRow(ref, packagesRoot), `${ref.owner}/${ref.file}#${ref.id}`);
        if ('row' in resolved)
            drivers.push(resolved.row);
        else
            unresolved.push(resolved.unresolved);
    }
    return { drivers, unresolved };
}
/**
 * @description Resolve the catalog through the native kernel's `package.data.read` intent when
 * available (BACKLOG B17 — zero sibling directories needed), falling back to {@link loadDriverCatalog}
 * only when no native reader is supplied. Under a native reader, a refusal withholds the row naming
 * its owner and never falls back to sibling disk files.
 */
async function loadDriverCatalogAsync(file, opts = {}) {
    const readPackageData = opts.readPackageData;
    if (!readPackageData)
        return loadDriverCatalog(file, opts);
    const drivers = [];
    const unresolved = [];
    const cache = new Map();
    for (const { r, field, common, ref } of parseRawCatalog(file)) {
        if (!ref) {
            drivers.push(ownDriverRow(r, field, common));
            continue;
        }
        let owned;
        const exportName = exportNameFor(ref);
        const sourceRef = exportName ? `${ref.owner}:${exportName}#${ref.id}` : `${ref.owner}/${ref.file}#${ref.id}`;
        if (!exportName) {
            owned = { reason: `${ref.owner} owns this part and declares no native dataExport for ${ref.id}` };
        }
        else {
            const key = `${ref.owner}:${exportName}`;
            let entry = cache.get(key);
            if (!entry) {
                try {
                    entry = { ok: true, data: await readPackageData(ref.owner, exportName) };
                }
                catch {
                    entry = { ok: false, reason: `${ref.owner} did not provide ${exportName} for this session` };
                }
                cache.set(key, entry);
            }
            owned = entry.ok ? extractOwnerRow(entry.data, ref, `${ref.owner}:${exportName}`) : { reason: entry.reason };
        }
        const resolved = finalizeSharedRow(r, field, ref, common, owned, sourceRef);
        if ('row' in resolved)
            drivers.push(resolved.row);
        else
            unresolved.push(resolved.unresolved);
    }
    return { drivers, unresolved };
}
/** @description The rows of one driver type, or all of them. */
function listDrivers(rows, type) {
    return type ? rows.filter((r) => r.type === type) : rows;
}
