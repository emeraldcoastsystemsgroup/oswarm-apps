"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPERPRESSURE_RELIEFS = exports.VENTED_RELIEFS = exports.MASS_LINE_FLOOR_G = exports.MASS_LINE_BAND_FRAC = exports.MASS_TOTAL_BAND_FRAC = exports.FILM_PERMEABILITY_ALLOWANCE_FRAC = exports.FILM_AREAL_DENSITY_BAND_FRAC = exports.HELIUM_PURITY_MIN_FRAC = exports.VENT_SETPOINT_PA = exports.HYBRID_PEAK_SUPERPRESSURE_PA = exports.LEDGER_FILM_HE_PERMEABILITY_25C = exports.LEDGER_FILM_AREAL_DENSITY_KG_M2 = exports.LEDGER_FILM = exports.BUILD_CERT_CLASSES = exports.BUILD_CERT_SCHEMA = void 0;
exports.buildRequirements = buildRequirements;
exports.reconcileBuildEvidence = reconcileBuildEvidence;
exports.describeBuildCertificationSpec = describeBuildCertificationSpec;
exports.mountCertificationRoutes = mountCertificationRoutes;
exports.createCertificationRoutes = createCertificationRoutes;
const express_1 = require("express");
exports.BUILD_CERT_SCHEMA = 'aero-lab.build-certification/1';
exports.BUILD_CERT_CLASSES = ['pressure', 'material', 'purity', 'mass'];
/** Exact constants pinned against engine/build_certification.py, buoyancy.py, and hull.py. */
exports.LEDGER_FILM = 'lldpe_38um';
exports.LEDGER_FILM_AREAL_DENSITY_KG_M2 = 0.035;
exports.LEDGER_FILM_HE_PERMEABILITY_25C = 1.46e-15;
exports.HYBRID_PEAK_SUPERPRESSURE_PA = 12345.0;
exports.VENT_SETPOINT_PA = 200.0;
exports.HELIUM_PURITY_MIN_FRAC = 0.99995;
exports.FILM_AREAL_DENSITY_BAND_FRAC = 0.10;
exports.FILM_PERMEABILITY_ALLOWANCE_FRAC = 0.20;
exports.MASS_TOTAL_BAND_FRAC = 0.02;
exports.MASS_LINE_BAND_FRAC = 0.10;
exports.MASS_LINE_FLOOR_G = 5.0;
exports.VENTED_RELIEFS = ['vented_ballonet', 'vent_valve'];
exports.SUPERPRESSURE_RELIEFS = ['superpressure_structure'];
function asObj(v) {
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function finiteNum(v) {
    if (typeof v === 'boolean' || typeof v !== 'number')
        return null;
    return Number.isFinite(v) ? v : null;
}
function isHybridSnapshot(snapshot) {
    const vector = asObj(snapshot.design_vector);
    const evaluation = asObj(snapshot.evaluation);
    return Boolean(evaluation.hybrid) || Number(vector.buoyancy_fraction ?? 0) > 0;
}
function extractLedger(snapshot) {
    const build = asObj(asObj(snapshot.evaluation).build);
    const rows = build.massBreakdown;
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('snapshot has no evaluation.build.massBreakdown ledger');
    }
    const lines = rows.map((raw) => {
        const r = asObj(raw);
        const kg = Number(r.kg);
        if (!Number.isFinite(kg) || kg < 0)
            throw new Error('massBreakdown rows require finite non-negative kg');
        return { label: String(r.label ?? ''), mass_g: kg * 1000.0 };
    });
    const totalKg = Number(build.massAllUpKg);
    if (!Number.isFinite(totalKg) || totalKg <= 0)
        throw new Error('snapshot requires positive evaluation.build.massAllUpKg');
    return { lines, totalG: totalKg * 1000.0 };
}
/** @description Requirements each evidence class needs for a given exported snapshot. */
function buildRequirements(rawSnapshot) {
    const snapshot = asObj(rawSnapshot);
    const hybrid = isHybridSnapshot(snapshot);
    const { lines, totalG } = extractLedger(snapshot);
    return [
        {
            class: 'pressure',
            applies: hybrid,
            requires: {
                relief: [...exports.VENTED_RELIEFS, ...exports.SUPERPRESSURE_RELIEFS].sort(),
                vented_setpoint_max_Pa: exports.VENT_SETPOINT_PA,
                superpressure_rating_min_Pa: exports.HYBRID_PEAK_SUPERPRESSURE_PA,
            },
        },
        {
            class: 'material',
            applies: hybrid,
            requires: {
                film: exports.LEDGER_FILM,
                areal_density_kg_m2: exports.LEDGER_FILM_AREAL_DENSITY_KG_M2,
                areal_density_band_frac: exports.FILM_AREAL_DENSITY_BAND_FRAC,
                he_permeability_25C_max_mol_m_s_Pa: exports.LEDGER_FILM_HE_PERMEABILITY_25C * (1.0 + exports.FILM_PERMEABILITY_ALLOWANCE_FRAC),
            },
        },
        {
            class: 'purity',
            applies: hybrid,
            requires: { helium_purity_min_frac: exports.HELIUM_PURITY_MIN_FRAC },
        },
        {
            class: 'mass',
            applies: true,
            requires: {
                ledger: lines,
                total_g: totalG,
                total_band_frac: exports.MASS_TOTAL_BAND_FRAC,
                line_band_frac: exports.MASS_LINE_BAND_FRAC,
                line_floor_g: exports.MASS_LINE_FLOOR_G,
            },
        },
    ];
}
function checkPressure(req, ev) {
    const relief = typeof ev.relief === 'string' ? ev.relief : null;
    if (relief && exports.VENTED_RELIEFS.includes(relief)) {
        const setpoint = finiteNum(ev.relief_setpoint_Pa);
        const limit = Number(req.requires.vented_setpoint_max_Pa);
        return setpoint === null || setpoint > limit
            ? [{ class: 'pressure', code: 'relief_setpoint_above_film_limit', measured_Pa: setpoint, limit_Pa: limit }]
            : [];
    }
    if (relief && exports.SUPERPRESSURE_RELIEFS.includes(relief)) {
        const rating = finiteNum(ev.rated_superpressure_Pa);
        const need = Number(req.requires.superpressure_rating_min_Pa);
        return rating === null || rating < need
            ? [{ class: 'pressure', code: 'superpressure_rating_below_peak', measured_Pa: rating, required_Pa: need }]
            : [];
    }
    return [{ class: 'pressure', code: 'relief_missing', relief }];
}
function checkMaterial(req, ev) {
    const need = req.requires;
    if (ev.film !== need.film) {
        return [{ class: 'material', code: 'film_mismatch', measured: ev.film ?? null, required: need.film }];
    }
    const out = [];
    const density = finiteNum(ev.areal_density_kg_m2);
    const nominal = Number(need.areal_density_kg_m2);
    const bandFrac = Number(need.areal_density_band_frac);
    if (density === null || Math.abs(density - nominal) > bandFrac * nominal) {
        out.push({ class: 'material', code: 'film_areal_density_out_of_band', measured_kg_m2: density, ledger_kg_m2: nominal, band_frac: bandFrac });
    }
    const perm = finiteNum(ev.he_permeability_25C_mol_m_s_Pa);
    const ceiling = Number(need.he_permeability_25C_max_mol_m_s_Pa);
    if (perm === null || perm > ceiling) {
        out.push({ class: 'material', code: 'film_permeability_above_ledger', measured: perm, ceiling });
    }
    return out;
}
function checkPurity(req, ev) {
    const purity = finiteNum(ev.helium_purity_frac);
    const need = Number(req.requires.helium_purity_min_frac);
    if (purity === null || purity < need) {
        return [{ class: 'purity', code: 'helium_purity_below_minimum', measured_frac: purity, required_frac: need }];
    }
    return [];
}
function checkMass(req, ev) {
    const need = req.requires;
    const ledger = need.ledger;
    const rawWeighed = Array.isArray(ev.weighed) ? ev.weighed : [];
    const weighed = new Map();
    let total = 0;
    for (const row of rawWeighed) {
        const r = asObj(row);
        const grams = finiteNum(r.mass_g);
        if (grams !== null) {
            weighed.set(String(r.label ?? ''), grams);
            total += grams;
        }
    }
    const out = [];
    for (const line of ledger) {
        const got = weighed.get(line.label);
        if (got === undefined) {
            out.push({ class: 'mass', code: 'mass_line_unweighed', label: line.label });
            continue;
        }
        weighed.delete(line.label);
        const band = Math.max(Number(need.line_floor_g), Number(need.line_band_frac) * line.mass_g);
        if (Math.abs(got - line.mass_g) > band) {
            out.push({ class: 'mass', code: 'mass_line_out_of_band', label: line.label, weighed_g: got, ledger_g: line.mass_g, band_g: band });
        }
    }
    for (const [label, grams] of [...weighed.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        out.push({ class: 'mass', code: 'mass_item_not_in_ledger', label, weighed_g: grams });
    }
    const ledgerTotal = Number(need.total_g);
    const totalBand = Number(need.total_band_frac) * ledgerTotal;
    if (Math.abs(total - ledgerTotal) > totalBand) {
        out.push({ class: 'mass', code: 'mass_total_out_of_band', weighed_g: total, ledger_g: ledgerTotal, delta_g: total - ledgerTotal, band_g: totalBand });
    }
    return out;
}
const CHECKERS = {
    pressure: checkPressure,
    material: checkMaterial,
    purity: checkPurity,
    mass: checkMass,
};
/** @description Pure physical build-certification reconciliation matching engine/build_certification.py. */
function reconcileBuildEvidence(snapshot, rawEvidence) {
    const evidence = asObj(rawEvidence);
    const mismatches = [];
    const classes = {};
    for (const req of buildRequirements(snapshot)) {
        if (!req.applies) {
            classes[req.class] = 'not-applicable';
            continue;
        }
        const ev = evidence[req.class];
        if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
            mismatches.push({ class: req.class, code: 'evidence_missing' });
            classes[req.class] = 'missing';
            continue;
        }
        const found = CHECKERS[req.class](req, ev);
        mismatches.push(...found);
        classes[req.class] = found.length ? 'mismatch' : 'reconciled';
    }
    const certified = mismatches.length === 0;
    return { schema: exports.BUILD_CERT_SCHEMA, certified, status: certified ? 'certified' : 'not certified', mismatches, classes };
}
/** @description Public build-certification specification & reference thresholds (no fabricated evidence). */
function describeBuildCertificationSpec() {
    return {
        schema: exports.BUILD_CERT_SCHEMA,
        classes: exports.BUILD_CERT_CLASSES,
        rule: 'No build is certified until its pressure, material, purity and mass evidence reconciles to the exported design.',
        thresholds: {
            ledgerFilm: exports.LEDGER_FILM,
            filmArealDensityKgM2: exports.LEDGER_FILM_AREAL_DENSITY_KG_M2,
            filmArealDensityBandFrac: exports.FILM_AREAL_DENSITY_BAND_FRAC,
            filmPermeability25CMaxMolMSPa: exports.LEDGER_FILM_HE_PERMEABILITY_25C * (1.0 + exports.FILM_PERMEABILITY_ALLOWANCE_FRAC),
            ventedReliefs: exports.VENTED_RELIEFS,
            superpressureReliefs: exports.SUPERPRESSURE_RELIEFS,
            ventedSetpointMaxPa: exports.VENT_SETPOINT_PA,
            superpressureRatingMinPa: exports.HYBRID_PEAK_SUPERPRESSURE_PA,
            heliumPurityMinFrac: exports.HELIUM_PURITY_MIN_FRAC,
            massTotalBandFrac: exports.MASS_TOTAL_BAND_FRAC,
            massLineBandFrac: exports.MASS_LINE_BAND_FRAC,
            massLineFloorG: exports.MASS_LINE_FLOOR_G,
        },
    };
}
/** @description Register POST /certify and build-certification routes directly on a router. */
function mountCertificationRoutes(router, deps) {
    router.post('/certify', (_req, res) => {
        void (async () => {
            try {
                const result = await deps.adapter.request('certify', {});
                res.json(result);
            }
            catch (err) {
                deps.engineErrorTo(res, err, 'certify');
            }
        })();
    });
    router.get('/build-certification/spec', (_req, res) => {
        res.json(describeBuildCertificationSpec());
    });
    router.post('/build-certification/reconcile', (req, res) => {
        const body = asObj(req.body);
        try {
            const requirements = buildRequirements(body.snapshot);
            const verdict = reconcileBuildEvidence(body.snapshot, body.evidence);
            res.json({ ...verdict, requirements });
        }
        catch (err) {
            res.status(400).json({ error: 'invalid_snapshot', message: err instanceof Error ? err.message : 'Invalid build snapshot.' });
        }
    });
    return router;
}
/** @description Standalone Express Router for POST /certify and build-certification routes. */
function createCertificationRoutes(deps) {
    return mountCertificationRoutes((0, express_1.Router)(), deps);
}
