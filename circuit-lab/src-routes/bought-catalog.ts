
import fs from 'node:fs';

export interface AutomatedRetrievalPolicy {
  readonly enabled: false;
  readonly vendor: string;
  readonly reason: string;
}

export interface BoughtPartRow {
  readonly id: string;
  readonly kind: 'bought';
  readonly category: string;
  readonly name: string;
  readonly dimensionsMm: Readonly<Record<string, number>>;
  readonly massG: number;
  readonly approxUsd: number;
  readonly source: string;
  readonly sourceUrl: string;
}

export interface BoughtCatalog {
  readonly schemaVersion: number;
  readonly automatedRetrieval: AutomatedRetrievalPolicy;
  readonly parts: readonly BoughtPartRow[];
}

export interface PrintedBomInput {
  readonly id: string;
  readonly name: string;
  readonly qty: number;
  readonly massG: number | null;
  readonly approxUsd?: number | null;
}

export interface BoughtBomRef {
  readonly partId: string;
  readonly qty: number;
  readonly stepAttached?: boolean;
}

export interface CombinedBomRow {
  readonly kind: 'printed' | 'bought';
  readonly id: string;
  readonly name: string;
  readonly qty: number;
  readonly unitMassG: number | null;
  readonly totalMassG: number | null;
  readonly unitApproxUsd: number | null;
  readonly totalApproxUsd: number | null;
  readonly sourceUrl: string | null;
  readonly stepAttached: boolean;
}

export const BOUGHT_CATEGORIES = Object.freeze(['bearing', 'shaft', 'fastener', 'coupling', 'hardware'] as const);
const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`bought catalog: ${field} must be a non-empty string`);
  return value.trim();
}

function requirePositiveNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`bought catalog: ${field} must be a positive number`);
  }
  return value;
}

function validateDimensions(raw: unknown, id: string): Readonly<Record<string, number>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`bought catalog (${id}): dimensionsMm must be a non-empty object`);
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (!entries.length) throw new Error(`bought catalog (${id}): dimensionsMm must have at least one dimension`);
  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{1,31}$/.test(k)) throw new Error(`bought catalog (${id}): invalid dimension key "${k}"`);
    out[k] = requirePositiveNumber(v, `${id}.dimensionsMm.${k}`);
  }
  return Object.freeze(out);
}

function validateHttpsUrl(raw: unknown, id: string): string {
  const text = requireNonEmptyString(raw, `${id}.sourceUrl`);
  let parsed: URL;
  try { parsed = new URL(text); } catch { throw new Error(`bought catalog (${id}): sourceUrl must be a valid URL`); }
  if (parsed.protocol !== 'https:') throw new Error(`bought catalog (${id}): sourceUrl must use https`);
  return parsed.toString();
}

function validateBoughtRow(raw: unknown, seen: Set<string>): BoughtPartRow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('bought catalog: row must be an object');
  const r = raw as Record<string, unknown>;
  const id = requireNonEmptyString(r.id, 'id');
  if (!ID_RE.test(id)) throw new Error(`bought catalog: invalid id "${id}"`);
  if (seen.has(id)) throw new Error(`bought catalog: duplicate id "${id}"`);
  seen.add(id);
  if (r.kind !== 'bought') throw new Error(`bought catalog (${id}): kind must be "bought"`);
  const category = requireNonEmptyString(r.category, `${id}.category`);
  if (!(BOUGHT_CATEGORIES as readonly string[]).includes(category)) {
    throw new Error(`bought catalog (${id}): category must be one of ${BOUGHT_CATEGORIES.join(', ')}`);
  }
  return Object.freeze({
    id,
    kind: 'bought' as const,
    category,
    name: requireNonEmptyString(r.name, `${id}.name`),
    dimensionsMm: validateDimensions(r.dimensionsMm, id),
    massG: requirePositiveNumber(r.massG, `${id}.massG`),
    approxUsd: requirePositiveNumber(r.approxUsd, `${id}.approxUsd`),
    source: requireNonEmptyString(r.source, `${id}.source`),
    sourceUrl: validateHttpsUrl(r.sourceUrl, id),
  });
}

/** @description Validate a parsed bought-parts catalog payload (used both from disk and native package.data.read). */
export function validateBoughtCatalog(parsed: unknown): BoughtCatalog {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bought catalog must be a JSON object');
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) throw new Error('bought catalog: schemaVersion must be 1');
  const auto = obj.automatedRetrieval as Record<string, unknown> | undefined;
  if (!auto || typeof auto !== 'object' || auto.enabled !== false) {
    throw new Error('bought catalog: automatedRetrieval.enabled must remain false until an approved customer API account exists');
  }
  const automatedRetrieval: AutomatedRetrievalPolicy = Object.freeze({
    enabled: false as const,
    vendor: requireNonEmptyString(auto.vendor, 'automatedRetrieval.vendor'),
    reason: requireNonEmptyString(auto.reason, 'automatedRetrieval.reason'),
  });
  if (!Array.isArray(obj.parts) || !obj.parts.length) throw new Error('bought catalog: parts must be a non-empty array');
  const seen = new Set<string>();
  const parts = Object.freeze(obj.parts.map((row) => validateBoughtRow(row, seen)));
  return Object.freeze({ schemaVersion: 1, automatedRetrieval, parts });
}

/** @description Load and validate catalog/bought-parts.json from disk. */
export function loadBoughtCatalog(filePath: string): BoughtCatalog {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  return validateBoughtCatalog(raw);
}

/** @description Filter bought catalog parts by optional category. */
export function listBoughtParts(parts: readonly BoughtPartRow[], category?: string): BoughtPartRow[] {
  return category ? parts.filter((p) => p.category === category) : [...parts];
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

/** @description Combine printed design parts and bought catalog references into one unified bill of materials. */
export function buildCombinedBom(
  printedRows: readonly PrintedBomInput[],
  boughtRefs: readonly BoughtBomRef[],
  catalog: BoughtCatalog,
): { rows: CombinedBomRow[]; totalMassG: number; totalApproxUsd: number } {
  const byId = new Map(catalog.parts.map((p) => [p.id, p]));
  const rows: CombinedBomRow[] = [];
  let totalMassG = 0;
  let totalApproxUsd = 0;

  for (const pr of printedRows) {
    const qty = Number.isInteger(pr.qty) && pr.qty > 0 ? pr.qty : 1;
    const unitMass = typeof pr.massG === 'number' && Number.isFinite(pr.massG) ? round2(pr.massG) : null;
    const lineMass = unitMass !== null ? round2(unitMass * qty) : null;
    const unitUsd = typeof pr.approxUsd === 'number' && Number.isFinite(pr.approxUsd) ? round2(pr.approxUsd) : null;
    const lineUsd = unitUsd !== null ? round2(unitUsd * qty) : null;
    if (lineMass !== null) totalMassG += lineMass;
    if (lineUsd !== null) totalApproxUsd += lineUsd;
    rows.push({ kind: 'printed', id: pr.id, name: pr.name, qty, unitMassG: unitMass, totalMassG: lineMass, unitApproxUsd: unitUsd, totalApproxUsd: lineUsd, sourceUrl: null, stepAttached: false });
  }

  for (const ref of boughtRefs) {
    const part = byId.get(ref.partId);
    if (!part) throw new Error(`Unknown bought part id: ${ref.partId}`);
    const qty = Number.isInteger(ref.qty) && ref.qty > 0 ? ref.qty : 1;
    const lineMass = round2(part.massG * qty);
    const lineUsd = round2(part.approxUsd * qty);
    totalMassG += lineMass;
    totalApproxUsd += lineUsd;
    rows.push({ kind: 'bought', id: part.id, name: part.name, qty, unitMassG: part.massG, totalMassG: lineMass, unitApproxUsd: part.approxUsd, totalApproxUsd: lineUsd, sourceUrl: part.sourceUrl, stepAttached: Boolean(ref.stepAttached) });
  }

  return { rows, totalMassG: round2(totalMassG), totalApproxUsd: round2(totalApproxUsd) };
}
