/**
 * Re-export wrapper so `./freshnessService` imports inside `src/data/*`
 * resolve to the single canonical implementation in `src/services/freshnessService.ts`.
 */
export {
  evaluateHarvestDemo,
  formatShelfLife,
  inspectImageOnClient,
  SUPPORTED_DEMO_CROPS,
  type DemoEvaluationInput,
} from '../services/freshnessService';
