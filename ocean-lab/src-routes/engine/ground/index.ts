
export type { GroundUnitConfig, JunctionPair, PowerLoad, SoilProfile, StorageConfig, TegModuleConfig } from './model/ground-types';
export {
  ANNUAL_PERIOD_S,
  DEFAULT_GEOTHERMAL_GRADIENT_KM,
  DEFAULT_SOIL,
  DIURNAL_PERIOD_S,
  DRY_SAND_SOIL,
  WET_CLAY_SOIL,
  dampingDepthM,
  junctionDeltaTK,
  soilTempC,
} from './services/soil-thermal';
export {
  DEFAULT_GROUND_DURATION_HOURS,
  groundHarvestW,
  longestHarvestGapHours,
  matchedModuleResistanceKW,
  recommendGroundStorageWh,
  simulateGroundBudget,
  tegPowerW,
} from './services/teg-harvester';
