"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.describeCadProgram = describeCadProgram;
exports.floaterDesignMarkdown = floaterDesignMarkdown;
const cell = (text) => String(text ?? '').replace(/\|/g, '/').replace(/\r?\n/g, ' ');
const fmt = (v, places) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(places) : 'n/a');
/** @description Summarise a CAD Studio parametric program in one readable line. */
function describeCadProgram(p) {
    const b = p.base;
    const base = b.kind === 'box'
        ? `box ${b.sizeX} x ${b.sizeY} x ${b.sizeZ} mm`
        : `cylinder ${b.diameter} x ${b.height} mm`;
    return p.features.length ? `${base}; ${p.features.map((f) => f.type).join(', ')}` : base;
}
function printedTable(parts) {
    const rows = [
        '| Part | Qty | CAD Studio program | Material | Print notes | Mass each, g | Total, g |',
        '|---|---|---|---|---|---|---|',
    ];
    for (const p of parts.printed) {
        rows.push(`| ${cell(p.name)} | ${p.qty} | ${cell(describeCadProgram(p.geometry.program))} | ${cell(p.material)} | ${cell(p.printNotes)} | ${fmt(p.unitMassG, 1)} | ${fmt(p.totalMassG, 1)} |`);
    }
    return rows;
}
function boughtTable(parts) {
    const rows = [
        '| Item | Real part | Mass, g | Est. USD | Status | Source / note |',
        '|---|---|---|---|---|---|',
    ];
    for (const b of parts.bought) {
        const status = b.alternative ? 'alternative' : 'baseline';
        const note = b.honestyNote ? `${b.source} — ${b.honestyNote}` : b.source;
        rows.push(`| ${cell(b.item)} | ${cell(b.name)} | ${fmt(b.massG, 1)} | $${fmt(b.totalPriceUsd, 2)} | ${status} | ${cell(note)} |`);
    }
    return rows;
}
function budgetSection(budget) {
    if (!budget)
        return ['No mass budget check recorded on this vehicle yet.', ''];
    const status = String(budget.status || 'open').toUpperCase();
    const detail = budget.detail || budget.why || 'As-built mass budget check against BOM.csv.';
    const lines = [`**${status}** — ${detail}`, ''];
    if (typeof budget.bomTotalG === 'number' || typeof budget.actualTotalG === 'number') {
        lines.push('| Budget metric | Value, g |', '|---|---|');
        if (typeof budget.bomTotalG === 'number')
            lines.push(`| Design BOM mass | ${fmt(budget.bomTotalG, 1)} |`);
        if (typeof budget.actualTotalG === 'number')
            lines.push(`| Real-parts as-built mass | ${fmt(budget.actualTotalG, 1)} |`);
        if (typeof budget.overBudgetG === 'number')
            lines.push(`| Delta (over budget) | +${fmt(budget.overBudgetG, 1)} |`);
        lines.push('');
    }
    return lines;
}
function attachmentTable(parts) {
    const rows = ['| Part | Point | Position, mm | Why |', '|---|---|---|---|'];
    for (const p of parts.printed) {
        for (const pt of p.portableObject.attachmentFrame.points) {
            rows.push(`| ${cell(p.name)} | ${cell(pt.name)} | ${pt.positionMm.map((c) => c.toFixed(1)).join(', ')} | ${cell(pt.why)} |`);
        }
    }
    return rows;
}
/** @description Render the live ADR-160 S3 Markdown design document for one Floater record. */
function floaterDesignMarkdown(input) {
    const { stage, parts, budget } = input;
    const t = parts.totals;
    return [
        `# ${input.name} — design`, '',
        `Generated from the \`aero-lab\` parts model (${parts.engine.id} ${parts.engine.version}) at design vector \`${parts.vectorFingerprint.slice(0, 16)}\` (\`GET /api/aero-lab/vehicles/${input.vehicleId}/design.md\`). Recorded evaluations: ${input.evaluationsCount}.`, '',
        `**Stage: ${stage.stage}.** ${stage.fabricable}`, '',
        ...(stage.next ? [`To reach \`${stage.next}\`:`, ...stage.blockedBy.map((b) => `- ${b}`), ''] : []),
        `## Printed / fabricated parts (${t.printedPartsCount} parts, ${fmt(t.printedMassG, 1)} g estimated)`, '', ...printedTable(parts), '',
        `## Bought parts from BOM_v2.csv (${t.boughtBaselineCount} baseline, ${t.boughtAlternativesCount} alternatives — $${fmt(t.boughtCoreUsd, 2)} core / $${fmt(t.boughtHeliumBuildUsd, 2)} with Pack A helium)`, '', ...boughtTable(parts), '',
        '## As-built mass budget', '', ...budgetSection(budget),
        '## Attachment points (CAD Studio world frame)', '', ...attachmentTable(parts), '',
        '## Fabrication & provenance notes', '',
        `- Materials: ${parts.fabrication.defaultMaterial} (${parts.fabrication.note})`,
        ...parts.notes.map((n) => `- ${n}`), '',
        `## Open limits (${stage.openLimits.length})`, '',
        ...stage.openLimits.map((l) => `- ${l.sentence}${l.blocking ? ' (blocks built)' : ''}`), '',
    ].join('\n');
}
