/**
 * Published engine-measured evaluation readings for starter examples.
 *
 * Each record carries the exact numbers measured on the package's ngspice engine
 * container and recorded in the cited evaluation note under `docs/evaluations/`,
 * labelled as an example solve (`scope: 'example-solve'`, `isUserSolve: false`)
 * so callers such as Design Studio (BACKLOG B4) can surface a day-one verdict
 * without claiming the person has solved their own copy.
 *
 */

export interface ExampleOperatingPoint {
  readonly nominalVolts: number;
  readonly label: string;
  readonly busAmps: number;
  readonly packAmps: number;
  readonly packVolts: number;
  readonly stallPeakAmps: number;
  readonly packMinVolts: number;
  readonly railMinVolts: number;
}

export interface ExampleEvaluationReport {
  readonly readings: readonly Record<string, unknown>[];
  readonly warnings: readonly string[];
  readonly operatingPoints: readonly ExampleOperatingPoint[];
  readonly windows: {
    readonly stance: readonly [number, number];
    readonly piBusy: readonly [number, number];
    readonly stall: readonly [number, number];
  };
}

export interface ExampleEvaluation {
  readonly exampleId: string;
  readonly scope: 'example-solve';
  readonly isUserSolve: false;
  readonly holds: boolean;
  readonly sourceDoc: string;
  readonly solvedOn: string;
  readonly solver: string;
  readonly engineImage: string;
  readonly engineBuild: string;
  readonly summary: string;
  readonly report: ExampleEvaluationReport;
}

/**
 * Engine-measured readings for `hexapod-power` (spider-18, ADR-202), transcribed
 * verbatim from `docs/evaluations/2026-10-30-hexapod-power.md` (ngspice 39,
 * image `oshal-circuit-lab-engine:local`, build `2418e9a86ecf`, 2026-10-30).
 */
const HEXAPOD_POWER_EVALUATION: ExampleEvaluation = Object.freeze({
  exampleId: 'hexapod-power',
  scope: 'example-solve',
  isUserSolve: false,
  holds: true,
  sourceDoc: 'docs/evaluations/2026-10-30-hexapod-power.md',
  solvedOn: '2026-10-30',
  solver: 'ngspice 39',
  engineImage: 'oshal-circuit-lab-engine:local',
  engineBuild: '2418e9a86ecf',
  summary: 'Measured on the engine (example solve, not your own run): 5 V rail holds 5.000 V (2.70 A of 5 A) down to 9.9 V cutoff; stance bus 5.62 A (pack 6.06 A at 10.83 V); jammed-servo stall 2.35 A (8.87 A bus peak, 10.64 V min); 17.5 min whole-run runtime (19.0–21.8 min standing estimate).',
  report: Object.freeze({
    readings: Object.freeze([
      Object.freeze({
        id: 'REG1',
        type: 'regulator',
        voltsFinal: 5.000,
        voltsMin: 5.000,
        ampsMax: 2.70,
        maxAmps: 5.0,
        inDropout: false,
        overMax: false,
        basis: 'measured',
      }),
      Object.freeze({
        id: 'B1',
        type: 'battery',
        nominalVolts: 11.1,
        capacityMah: 2200,
        stanceVolts: 10.83,
        stanceSagVolts: 0.27,
        stallMinVolts: 10.64,
        stallSagVolts: 0.46,
        stanceAmps: 6.06,
        piBusyAmps: 6.93,
        stallMeanAmps: 9.36,
        stallPeakAmps: 10.17,
        absPeakAmps: 10.83,
        averageAmps: 7.55,
        runtimeHours: 17.5 / 60,
        stanceIdleRuntimeMin: 21.8,
        stanceBusyRuntimeMin: 19.0,
        basis: 'measured',
      }),
      Object.freeze({
        id: 'RBUS',
        type: 'resistor',
        stanceAmps: 5.62,
        stallMeanAmps: 8.06,
        stallPeakAmps: 8.87,
        stanceBusVolts: 10.71,
        stallMinBusVolts: 10.47,
        basis: 'measured',
      }),
      Object.freeze({
        id: 'R1_femur',
        type: 'servo',
        role: 'stall',
        stallMeanAmps: 2.35,
        stallPeakAmps: 2.35,
        postStallAmps: 0.73,
        basis: 'measured',
      }),
    ]),
    warnings: Object.freeze([]),
    operatingPoints: Object.freeze([
      Object.freeze({ nominalVolts: 11.1, label: 'nominal', busAmps: 5.62, packAmps: 6.06, packVolts: 10.83, stallPeakAmps: 2.35, packMinVolts: 10.64, railMinVolts: 5.000 }),
      Object.freeze({ nominalVolts: 12.6, label: 'full pack', busAmps: 5.62, packAmps: 6.13, packVolts: 12.32, stallPeakAmps: 2.67, packMinVolts: 12.11, railMinVolts: 5.000 }),
      Object.freeze({ nominalVolts: 9.9, label: 'cutoff', busAmps: 5.61, packAmps: 6.01, packVolts: 9.63, stallPeakAmps: 2.09, packMinVolts: 9.47, railMinVolts: 5.000 }),
    ]),
    windows: Object.freeze({
      stance: Object.freeze([0.3, 0.5] as const),
      piBusy: Object.freeze([0.7, 1.0] as const),
      stall: Object.freeze([1.05, 1.5] as const),
    }),
  }),
});

/** Published evaluations keyed by starter example id. */
export const EXAMPLE_EVALUATIONS: Readonly<Record<string, ExampleEvaluation>> = Object.freeze({
  'hexapod-power': HEXAPOD_POWER_EVALUATION,
});

/**
 * @description Look up the published engine-measured evaluation for one starter example.
 * @param id - Starter example id.
 * @returns The evaluation, or null when no published evaluation exists for that id.
 */
export function findExampleEvaluation(id: unknown): ExampleEvaluation | null {
  if (typeof id !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(EXAMPLE_EVALUATIONS, id) ? EXAMPLE_EVALUATIONS[id] : null;
}

/** @description Every published starter-example evaluation. */
export function listExampleEvaluations(): ExampleEvaluation[] {
  return Object.values(EXAMPLE_EVALUATIONS);
}
