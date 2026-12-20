
import fs from 'node:fs';
import path from 'node:path';
import { ContractError, DRIVER_TYPES, validateProps, type CircuitPart } from './circuit-contract';

/** @description Where a shared row is published: which package, which file in it, optional native dataExport name, which list, which row. */
export interface SharedPartRef {
  owner: string;
  file: string;
  exportName?: string;
  list: string;
  id: string;
}

/** @description One catalog row as published. */
export interface DriverRow {
  id: string;
  type: string;
  name: string;
  kind: string;
  massG: number;
  approxUsd: number;
  kv?: number;
  cells?: number;
  nameplate: CircuitPart['props'];
  source: string;
  usedBy: string[];
  sharedFrom?: SharedPartRef;
}

/** @description A row whose owner could not answer: named, with the reason, and offered to nobody. */
export interface UnresolvedRow {
  id: string;
  type: string;
  owner: string;
  ref: SharedPartRef;
  reason: string;
}

/** @description The catalog as loaded: the rows that resolved, and the shared rows that did not. */
export interface DriverCatalog {
  drivers: DriverRow[];
  unresolved: UnresolvedRow[];
}

/** @description Async native package-data reader matching `intent('package.data.read', { provider, name })`. */
export type PackageDataReader = (provider: string, name: string) => Promise<unknown>;

/** @description Options for the load; `packagesRoot` is where sibling packages sit, `readPackageData` is the native kernel reader. */
export interface LoadDriverCatalogOpts {
  packagesRoot?: string;
  readPackageData?: PackageDataReader;
}

const ID = /^[a-z0-9][a-z0-9-]{1,60}$/;
const OWNER = /^[a-z0-9][a-z0-9-]{1,60}$/;
const EXPORT_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
const REL_FILE = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

/** Fields every shared row's owner supplies, which this package therefore may not restate. */
const OWNED_FIELDS = ['name', 'massG', 'approxUsd', 'source'] as const;
/** Nameplate fields a shared servo's owner supplies, for the same reason. */
const OWNED_SERVO_PROPS = ['minPulseMs', 'maxPulseMs', 'travelDeg', 'noLoadDegPerS', 'stallTorqueMnm', 'idleAmps', 'runAmps', 'stallAmps'] as const;
/** Nameplate fields a serial-bus servo's owner supplies through its jointDrive block: the rated stall torque and the rated no-load speed. */
const OWNED_BUS_SERVO_PROPS = ['stallTorqueMnm', 'noLoadDegPerS'] as const;
/** Nameplate fields a shared stepper's owner supplies: step geometry, winding impedance, rated phase current and holding torque. */
const OWNED_STEPPER_PROPS = ['stepsPerRev', 'phaseOhms', 'phaseMh', 'ratedAmps', 'holdingTorqueMnm'] as const;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** @description What a reader takes from an owner's row: the identity block, the nameplate fields it derives, and what else the row carries. */
interface SharedReading {
  shared: { name: string; massG: number; approxUsd: number; source: string };
  props: Record<string, number>;
  /** The motor constant, when the owner publishes one. */
  kv?: number;
  /** The supply window the owner publishes, when it publishes one; an operating point outside it is refused. */
  window?: { voltsMin: number; voltsMax: number };
}

/** @description How one part type is read from another package: which fields are the owner's, which this lab must declare, and the read. */
interface SharedReader {
  /** Row fields, beyond OWNED_FIELDS, that the owner publishes. */
  ownedRow: readonly string[];
  /** Nameplate fields the read derives from the owner. */
  ownedProps: readonly string[];
  /** Nameplate fields this lab must declare itself because the read needs them. */
  localRequired: readonly string[];
  read(row: Obj, local: Obj): SharedReading | { reason: string };
}

/** One kg*cm of torque in mN*m. */
const KGCM_TO_MNM = 98.0665;

const round = (v: number, places: number): number => { const f = 10 ** places; return Math.round(v * f) / f; };

/**
 * @description Read a shared reference off a row, refusing a malformed one — this package's own
 * mistake, so it is a refusal rather than a missing sibling.
 * @param r - The raw row.
 * @param field - The row's field path, for the refusal.
 * @returns The reference, or null when the row does not claim one.
 */
function readSharedRef(r: Record<string, unknown>, field: string): SharedPartRef | null {
  if (r.sharedPart === undefined) return null;
  const s = (r.sharedPart && typeof r.sharedPart === 'object' && !Array.isArray(r.sharedPart) ? r.sharedPart : {}) as Record<string, unknown>;
  const owner = s.owner;
  const file = s.file;
  const exportName = s.exportName;
  const list = s.list;
  const id = s.id;
  if (typeof owner !== 'string' || !OWNER.test(owner)) throw new ContractError('sharedPart.owner must be a package directory name', `${field}.sharedPart.owner`);
  if (typeof file !== 'string' || !REL_FILE.test(file) || file.split('/').includes('..')) throw new ContractError('sharedPart.file must be a relative path inside the owner package', `${field}.sharedPart.file`);
  if (exportName !== undefined && (typeof exportName !== 'string' || !EXPORT_NAME.test(exportName))) throw new ContractError('sharedPart.exportName must be a lowercase dataExports name', `${field}.sharedPart.exportName`);
  if (typeof list !== 'string' || !list.trim()) throw new ContractError('sharedPart.list names the array the row lives in', `${field}.sharedPart.list`);
  if (typeof id !== 'string' || !ID.test(id)) throw new ContractError('sharedPart.id must be the owner row id', `${field}.sharedPart.id`);
  return { owner, file, ...(exportName ? { exportName } : {}), list, id };
}

/** @description Extract one owner row from an already-parsed catalog object (`{ [list]: [...] }`). */
function extractOwnerRow(parsed: unknown, ref: SharedPartRef, label: string): { row: Record<string, unknown> } | { reason: string } {
  const lists = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null) as Record<string, unknown> | null;
  if (!lists) return { reason: `${label} did not return a catalog object` };
  const rows = lists[ref.list];
  if (!Array.isArray(rows)) return { reason: `${label} has no ${ref.list} list` };
  const row = rows.find((candidate) => !!candidate && typeof candidate === 'object' && (candidate as Record<string, unknown>).id === ref.id);
  if (!row) return { reason: `${label} has no row ${ref.id}` };
  return { row: row as Record<string, unknown> };
}

/**
 * @description Find the owner's row on disk. Every failure is a REASON, not a throw: a store
 * package installs on its own, so a missing or unreadable owner withholds one catalog row rather
 * than taking the catalog down.
 * @param ref - What to read and from where.
 * @param packagesRoot - Where packages sit beside each other.
 * @returns The owner's raw row, or the reason it could not be had.
 */
function readOwnerRow(ref: SharedPartRef, packagesRoot: string): { row: Record<string, unknown> } | { reason: string } {
  const file = path.join(packagesRoot, ref.owner, ...ref.file.split('/'));
  if (!fs.existsSync(file)) return { reason: `${ref.owner} owns this part and is not installed beside this package (${ref.owner}/${ref.file})` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { reason: `${ref.owner}/${ref.file} could not be read: ${(err as Error).message}` };
  }
  return extractOwnerRow(parsed, ref, `${ref.owner}/${ref.file}`);
}

const NATIVE_DATA_EXPORTS: Readonly<Record<string, string>> = Object.freeze({
  'embodied:routes/engine/design/parts-catalog.json': 'parts-catalog',
  'animatronics:catalog/servos.json': 'servos-catalog',
});

/** @description Resolve the declared native `dataExports` name for a shared part reference. */
function exportNameFor(ref: SharedPartRef): string | undefined {
  return ref.exportName ?? NATIVE_DATA_EXPORTS[`${ref.owner}:${ref.file}`];
}

/** @description Build a native kernel `package.data.read` reader when the host supplies an `intent` port. */
export function nativePackageDataReader(host: Record<string, unknown>): PackageDataReader | undefined {
  const intent = host.intent;
  if (typeof intent !== 'function') return undefined;
  return (provider: string, name: string) => intent.call(host, 'package.data.read', { provider, name }) as Promise<unknown>;
}

/** A finite positive number off the owner's row, or the field name that is wrong. */
function ownerNumber(row: Record<string, unknown>, key: string): number | { bad: string } {
  const v = row[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : { bad: key };
}

/**
 * @description Read the identity block every owner row carries: name, one unit's mass and price, and the source line.
 * @param row - The owner's raw row.
 * @returns The identity block, or the reason it cannot be used.
 */
function readIdentity(row: Obj): SharedReading['shared'] | { reason: string } {
  const name = row.name;
  const source = row.source;
  if (typeof name !== 'string' || !name.trim()) return { reason: 'the owner row has no name' };
  if (typeof source !== 'string' || !source.trim()) return { reason: 'the owner row has no source line' };
  const massG = ownerNumber(row, 'massG');
  if (typeof massG !== 'number') return { reason: `the owner row is missing a usable ${massG.bad}` };
  const approxUsd = ownerNumber(row, 'approxUsd');
  if (typeof approxUsd !== 'number') return { reason: `the owner row is missing a usable ${approxUsd.bad}` };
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
function readServoPart(row: Obj): SharedReading | { reason: string } {
  const shared = readIdentity(row);
  if ('reason' in shared) return shared;
  const numbers: Record<string, number> = {};
  for (const key of ['voltsMin', 'voltsMax', 'pulseMinUs', 'pulseMaxUs', 'travelDeg', 'secondsPer60', 'stallKgCm', 'idleMa', 'movingMa', 'stallMa']) {
    const v = ownerNumber(row, key);
    if (typeof v !== 'number') return { reason: `the owner row is missing a usable ${v.bad}` };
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
function readBusServoPart(row: Obj): SharedReading | { reason: string } {
  const shared = readIdentity(row);
  if ('reason' in shared) return shared;
  if (!isObj(row.jointDrive)) return { reason: 'the owner row has no jointDrive block' };
  const stallKgCm = ownerNumber(row.jointDrive, 'stallKgCm');
  if (typeof stallKgCm !== 'number') return { reason: 'the owner row is missing a usable jointDrive.stallKgCm' };
  const secondsPer60 = ownerNumber(row.jointDrive, 'secondsPer60');
  if (typeof secondsPer60 !== 'number') return { reason: 'the owner row is missing a usable jointDrive.secondsPer60' };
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
function readMotorPart(row: Obj, local: Obj): SharedReading | { reason: string } {
  const shared = readIdentity(row);
  if ('reason' in shared) return shared;
  if (!isObj(row.propulsion)) return { reason: 'the owner row has no propulsion block' };
  const kv = ownerNumber(row.propulsion, 'kv');
  if (typeof kv !== 'number') return { reason: 'the owner row is missing a usable propulsion.kv' };
  return { shared, kv, props: { noLoadRpm: Math.round(kv * (local.nominalVolts as number)) } };
}

/**
 * @description Read a stepper motor an owner publishes, either as flat fields on the owner row or
 * inside a `stepper` block. The owner gives identity (name, mass, price, source) and the core
 * datasheet specs (stepsPerRev, phaseOhms, phaseMh, ratedAmps, holdingTorqueMnm); this lab keeps
 * its own modelling defaults (detentTorqueMnm, rotorInertiaGcm2, dampingRatio).
 * @param row - The owner's raw row.
 * @returns The owner's identity block and stepper nameplate fields, or the reason it cannot be used.
 */
function readStepperPart(row: Obj): SharedReading | { reason: string } {
  const shared = readIdentity(row);
  if ('reason' in shared) return shared;
  if (row.stepper !== undefined && !isObj(row.stepper)) return { reason: 'the owner row has an invalid stepper block' };
  const spec = isObj(row.stepper) ? row.stepper : row;
  const prefix = isObj(row.stepper) ? 'stepper.' : '';
  const props: Record<string, number> = {};
  for (const key of OWNED_STEPPER_PROPS) {
    const v = ownerNumber(spec, key);
    if (typeof v !== 'number') return { reason: `the owner row is missing a usable ${prefix}${v.bad}` };
    props[key] = v;
  }
  return { shared, props };
}

/**
 * The part types this lab knows how to read from another package's catalog, and what each one owns.
 * A key is the type, or `type/kind` for a kind whose owner publishes a different block: a `servo` of
 * kind `bus-servo` is read from a jointDrive block, every other servo from the hobby pulse block.
 */
const SHARED_READERS: Record<string, SharedReader> = {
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
export function sharedReaderFor(type: string, kind: string): SharedReader | undefined {
  return SHARED_READERS[`${type}/${kind}`] ?? SHARED_READERS[type];
}

/** The fields a row carries whether or not it is shared. */
type CommonFields = Pick<DriverRow, 'id' | 'type' | 'kind' | 'usedBy' | 'kv' | 'cells'>;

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
function checkSharedDeclaration(r: Obj, field: string, ref: SharedPartRef, reader: SharedReader): Obj {
  for (const key of [...OWNED_FIELDS, ...reader.ownedRow]) if (r[key] !== undefined) throw new ContractError(`${key} is ${ref.owner}'s to publish; this row reads it`, `${field}.${key}`);
  const local = isObj(r.nameplate) ? r.nameplate : {};
  for (const key of reader.ownedProps) if (local[key] !== undefined) throw new ContractError(`${key} is ${ref.owner}'s to publish; this row reads it`, `${field}.nameplate.${key}`);
  for (const key of reader.localRequired) {
    const v = local[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new ContractError(`${key} is the operating point this lab solves a shared ${r.type as string} at; the row declares it`, `${field}.nameplate.${key}`);
  }
  if (typeof r.note !== 'string' || !r.note.trim()) throw new ContractError('note says what this package adds to the shared row', `${field}.note`);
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
function finalizeSharedRow(
  r: Obj,
  field: string,
  ref: SharedPartRef,
  common: CommonFields,
  owned: { row: Record<string, unknown> } | { reason: string },
  sourceRef: string,
): { row: DriverRow } | { unresolved: UnresolvedRow } {
  const reader = sharedReaderFor(common.type, common.kind);
  if (!reader) throw new ContractError(`a ${common.type} row cannot be read from another package yet`, `${field}.sharedPart`);
  const local = checkSharedDeclaration(r, field, ref, reader);
  const withheld = (reason: string) => ({ unresolved: { id: common.id, type: common.type, owner: ref.owner, ref, reason } });
  if ('reason' in owned) return withheld(owned.reason);
  const part = reader.read(owned.row, local);
  if ('reason' in part) return withheld(`${sourceRef}: ${part.reason}`);
  const nameplate = validateProps(common.type, { ...local, ...part.props }, field);
  const volts = nameplate.nominalVolts as number;
  if (part.window && (volts < part.window.voltsMin || volts > part.window.voltsMax)) {
    throw new ContractError(`${ref.owner} publishes ${ref.id} at ${part.window.voltsMin}-${part.window.voltsMax} V; this lab solves it at ${volts} V`, `${field}.nameplate.nominalVolts`);
  }
  return { row: {
    ...common,
    ...(part.kv !== undefined ? { kv: part.kv } : {}),
    ...part.shared,
    nameplate,
    source: `${part.shared.source} [read from ${sourceRef}] ${r.note as string}`,
    sharedFrom: ref,
  } };
}

/** @description Parse raw catalog entries once so sync and async loaders validate identically. */
function parseRawCatalog(file: string): Array<{ r: Obj; field: string; common: CommonFields; ref: SharedPartRef | null }> {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { drivers?: unknown };
  if (!Array.isArray(raw.drivers)) throw new ContractError('catalog has no drivers list', 'drivers');
  const seen = new Set<string>();
  return raw.drivers.map((row, i) => {
    const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
    const field = `drivers[${i}]`;
    if (typeof r.id !== 'string' || !ID.test(r.id) || seen.has(r.id)) throw new ContractError('each row needs a unique kebab-case id', `${field}.id`);
    seen.add(r.id);
    if (typeof r.type !== 'string' || !DRIVER_TYPES.includes(r.type)) throw new ContractError(`type must be one of ${DRIVER_TYPES.join(', ')}`, `${field}.type`);
    if (typeof r.kind !== 'string' || !r.kind.trim()) throw new ContractError('kind is required', `${field}.kind`);
    const usedBy = Array.isArray(r.usedBy) ? r.usedBy.filter((u): u is string => typeof u === 'string') : [];
    const common: CommonFields = { id: r.id, type: r.type, kind: r.kind as string, usedBy, ...(typeof r.kv === 'number' ? { kv: r.kv } : {}), ...(typeof r.cells === 'number' ? { cells: r.cells } : {}) };
    return { r, field, common, ref: readSharedRef(r, field) };
  });
}

function ownDriverRow(r: Obj, field: string, common: CommonFields): DriverRow {
  for (const key of ['name', 'source'] as const) if (typeof r[key] !== 'string' || !(r[key] as string).trim()) throw new ContractError(`${key} is required`, `${field}.${key}`);
  for (const key of ['massG', 'approxUsd'] as const) if (typeof r[key] !== 'number' || !((r[key] as number) >= 0)) throw new ContractError(`${key} must be a number`, `${field}.${key}`);
  return { ...common, name: r.name as string, massG: r.massG as number, approxUsd: r.approxUsd as number, nameplate: validateProps(common.type, r.nameplate, field), source: r.source as string };
}

/**
 * @description Parse and validate the catalog file synchronously against sibling packages on disk.
 * @param file - Path to catalog/drivers.json.
 * @param opts - Where sibling packages sit; defaults to this package's parent directory.
 * @returns The rows that resolved and the shared rows whose owner could not answer.
 */
export function loadDriverCatalog(file: string, opts: LoadDriverCatalogOpts = {}): DriverCatalog {
  const packagesRoot = opts.packagesRoot ?? path.resolve(path.dirname(file), '..', '..');
  const drivers: DriverRow[] = [];
  const unresolved: UnresolvedRow[] = [];
  for (const { r, field, common, ref } of parseRawCatalog(file)) {
    if (!ref) { drivers.push(ownDriverRow(r, field, common)); continue; }
    const resolved = finalizeSharedRow(r, field, ref, common, readOwnerRow(ref, packagesRoot), `${ref.owner}/${ref.file}#${ref.id}`);
    if ('row' in resolved) drivers.push(resolved.row);
    else unresolved.push(resolved.unresolved);
  }
  return { drivers, unresolved };
}

/**
 * @description Resolve the catalog through the native kernel's `package.data.read` intent when
 * available (BACKLOG B17 — zero sibling directories needed), falling back to {@link loadDriverCatalog}
 * only when no native reader is supplied. Under a native reader, a refusal withholds the row naming
 * its owner and never falls back to sibling disk files.
 */
export async function loadDriverCatalogAsync(file: string, opts: LoadDriverCatalogOpts = {}): Promise<DriverCatalog> {
  const readPackageData = opts.readPackageData;
  if (!readPackageData) return loadDriverCatalog(file, opts);
  const drivers: DriverRow[] = [];
  const unresolved: UnresolvedRow[] = [];
  const cache = new Map<string, { ok: true; data: unknown } | { ok: false; reason: string }>();
  for (const { r, field, common, ref } of parseRawCatalog(file)) {
    if (!ref) { drivers.push(ownDriverRow(r, field, common)); continue; }
    let owned: { row: Record<string, unknown> } | { reason: string };
    const exportName = exportNameFor(ref);
    const sourceRef = exportName ? `${ref.owner}:${exportName}#${ref.id}` : `${ref.owner}/${ref.file}#${ref.id}`;
    if (!exportName) {
      owned = { reason: `${ref.owner} owns this part and declares no native dataExport for ${ref.id}` };
    } else {
      const key = `${ref.owner}:${exportName}`;
      let entry = cache.get(key);
      if (!entry) {
        try {
          entry = { ok: true, data: await readPackageData(ref.owner, exportName) };
        } catch {
          entry = { ok: false, reason: `${ref.owner} did not provide ${exportName} for this session` };
        }
        cache.set(key, entry);
      }
      owned = entry.ok ? extractOwnerRow(entry.data, ref, `${ref.owner}:${exportName}`) : { reason: entry.reason };
    }
    const resolved = finalizeSharedRow(r, field, ref, common, owned, sourceRef);
    if ('row' in resolved) drivers.push(resolved.row);
    else unresolved.push(resolved.unresolved);
  }
  return { drivers, unresolved };
}

/** @description The rows of one driver type, or all of them. */
export function listDrivers(rows: DriverRow[], type?: string): DriverRow[] {
  return type ? rows.filter((r) => r.type === type) : rows;
}
