
export type {
  MarineUnitConfig,
  PowerBudgetSample,
  PowerBudgetVerdict,
  PowerLoad,
  StorageConfig,
  TidalConstituent,
  TidalSiteConfig,
  TurbineConfig,
} from './model/marine-types';
export {
  MODERATE_INLET_SITE,
  SINUSOID_MEAN_CUBE_FACTOR,
  STANDARD_CONSTITUENT_PERIODS_H,
  STRONG_CHANNEL_SITE,
  constituent,
  currentSpeedAt,
  longestSlackHours,
  peakSpeedMs,
} from './services/tidal-current';
export {
  BETZ_LIMIT,
  DEFAULT_DURATION_HOURS,
  SEAWATER_DENSITY_KGM3,
  recommendStorageWh,
  simulatePowerBudget,
  totalDrawW,
  turbinePowerW,
  type PowerBudgetOptions,
  type PowerBudgetResult,
} from './services/power-budget';
