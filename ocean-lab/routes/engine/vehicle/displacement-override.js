"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DisplacementOverrideError = exports.MAX_MEASURED_MASS_G = exports.CARRIER_OPTIONS = void 0;
exports.parseDisplacementOverrides = parseDisplacementOverrides;
exports.applyMeasuredBoughtOverrides = applyMeasuredBoughtOverrides;
exports.evaluateMeasuredDisplacement = evaluateMeasuredDisplacement;
const displacement_budget_1 = require("./displacement-budget");
const explorer_parts_1 = require("./explorer-parts");
exports.CARRIER_OPTIONS = ['float', 'sub', 'tether'];
exports.MAX_MEASURED_MASS_G = 50_000;
class DisplacementOverrideError extends Error {
    field;
    constructor(message, field) {
        super(message);
        this.name = 'DisplacementOverrideError';
        this.field = field;
    }
}
exports.DisplacementOverrideError = DisplacementOverrideError;
function asRecord(raw) {
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}
function validateMassEntries(rawMasses, byId) {
    const out = {};
    for (const [id, val] of Object.entries(rawMasses)) {
        if (val === null || val === undefined || val === '')
            continue;
        const row = byId.get(id);
        if (!row)
            throw new DisplacementOverrideError(`unknown bought part id "${id}"`, `measuredMassG.${id}`);
        if (row.derived === 'ballast') {
            throw new DisplacementOverrideError(`"${id}" is derived by the displacement budget, not a user input`, `measuredMassG.${id}`);
        }
        const grams = Number(val);
        if (!Number.isFinite(grams) || grams <= 0 || grams > exports.MAX_MEASURED_MASS_G) {
            throw new DisplacementOverrideError(`measuredMassG.${id} must be > 0 and <= ${exports.MAX_MEASURED_MASS_G} g`, `measuredMassG.${id}`);
        }
        out[id] = Math.round(grams * 1000) / 1000;
    }
    return out;
}
function validateCarrierEntries(rawCarriers, byId) {
    const out = {};
    for (const [id, val] of Object.entries(rawCarriers)) {
        if (val === null || val === undefined || val === '')
            continue;
        const row = byId.get(id);
        if (!row)
            throw new DisplacementOverrideError(`unknown bought part id "${id}"`, `carriedBy.${id}`);
        if (row.carriedBy !== null) {
            throw new DisplacementOverrideError(`"${id}" already has a published/reconstructed body placement ("${row.carriedBy}") and cannot be reassigned`, `carriedBy.${id}`);
        }
        const carrier = String(val);
        if (!exports.CARRIER_OPTIONS.includes(carrier)) {
            throw new DisplacementOverrideError(`carriedBy.${id} must be one of ${exports.CARRIER_OPTIONS.join(', ')}`, `carriedBy.${id}`);
        }
        out[id] = carrier;
    }
    return out;
}
/** @description Parse and validate user-measured bought-part masses and placements against the committed catalog. */
function parseDisplacementOverrides(raw, baseCatalog = (0, explorer_parts_1.explorerBoughtCatalog)()) {
    const body = asRecord(raw);
    const byId = new Map(baseCatalog.rows.map((r) => [r.id, r]));
    const rawMassG = asRecord(body.measuredMassG);
    const rawMassKg = asRecord(body.measuredMassKg);
    const mergedMassG = { ...rawMassG };
    for (const [id, kg] of Object.entries(rawMassKg)) {
        if (kg !== null && kg !== undefined && kg !== '' && mergedMassG[id] === undefined) {
            mergedMassG[id] = Number(kg) * 1000;
        }
    }
    return {
        measuredMassG: validateMassEntries(mergedMassG, byId),
        carriedBy: validateCarrierEntries(asRecord(body.carriedBy), byId),
    };
}
/** @description Clone the bought catalog and overlay validated user measurements without mutating committed fixtures. */
function applyMeasuredBoughtOverrides(baseCatalog, overrides) {
    let measuredAppliedCount = 0;
    let placedAppliedCount = 0;
    const rows = baseCatalog.rows.map((row) => {
        const next = { ...row };
        if (overrides.measuredMassG[row.id] !== undefined) {
            next.massG = overrides.measuredMassG[row.id];
            next.source = `${row.source} [user weighed: ${next.massG} g]`;
            measuredAppliedCount += 1;
        }
        if (overrides.carriedBy[row.id] !== undefined) {
            next.carriedBy = overrides.carriedBy[row.id];
            next.carriedByBasis = `user placed on ${next.carriedBy}`;
            placedAppliedCount += 1;
        }
        return next;
    });
    const nonBallast = rows.filter((r) => r.derived !== 'ballast');
    const remainingUnknownMassIds = nonBallast.filter((r) => r.massG === null).map((r) => r.id);
    const remainingUnplacedIds = nonBallast.filter((r) => r.carriedBy === null).map((r) => r.id);
    return {
        catalog: { ...baseCatalog, rows },
        measuredAppliedCount,
        placedAppliedCount,
        remainingUnknownMassIds,
        remainingUnplacedIds,
        publishedCatalogUnchanged: true,
    };
}
/** @description Evaluate the real seawater displacement budget with user-measured bought-part overrides. */
function evaluateMeasuredDisplacement(designVector, sizedBy, rawOverrides) {
    const baseCatalog = (0, explorer_parts_1.explorerBoughtCatalog)();
    const parsed = parseDisplacementOverrides(rawOverrides, baseCatalog);
    const applied = applyMeasuredBoughtOverrides(baseCatalog, parsed);
    const gate = (0, displacement_budget_1.explorerPartsGate)(designVector, sizedBy, applied.catalog);
    return {
        budget: gate.budget,
        measuredAppliedCount: applied.measuredAppliedCount,
        placedAppliedCount: applied.placedAppliedCount,
        remainingUnknownMassIds: applied.remainingUnknownMassIds,
        remainingUnplacedIds: applied.remainingUnplacedIds,
        publishedCatalogUnchanged: true,
    };
}
