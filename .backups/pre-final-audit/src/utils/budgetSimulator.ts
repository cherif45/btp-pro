import type {
  BudgetScenarioResult,
  BudgetSimulationLine,
  ConstructionType,
  FinishTier,
} from '../types/btp';
import { SENEGAL_REGION_COEFFICIENTS } from '../config/btpConstants';

export interface BudgetSimulatorInput {
  landAreaSqm: number;
  builtAreaSqm: number;
  floors: number;
  buildingType: ConstructionType;
  roomsCount: number;
  region: string;
  maxBudgetXOF: number;
  // Prix unitaires de référence (FCFA / m²) entièrement modifiables
  unitPricesPerSqm: Record<FinishTier, number>;
  // Parts de ventilation modifiables (%)
  lotShares: Record<BudgetSimulationLine['lot'], number>;
}

export const DEFAULT_UNIT_PRICES_PER_SQM: Record<FinishTier, number> = {
  economique: 195000,
  standard: 265000,
  haut_de_gamme: 375000,
};

export const DEFAULT_LOT_SHARES: Record<BudgetSimulationLine['lot'], number> = {
  'Gros œuvre': 34,
  'Second œuvre': 12,
  Finitions: 11,
  Électricité: 7,
  Plomberie: 7,
  Menuiserie: 8,
  'Main-d’œuvre': 12,
  Transport: 4,
  Imprévus: 5,
};

const TIER_LABELS: Record<FinishTier, string> = {
  economique: 'Construction économique',
  standard: 'Construction standard',
  haut_de_gamme: 'Construction haut de gamme',
};

export function simulateBudgetScenarios(
  input: BudgetSimulatorInput
): {
  regionFactor: number;
  regionHint: string;
  floorMultiplier: number;
  totalSharePercent: number;
  scenarios: BudgetScenarioResult[];
  disclaimer: string;
} {
  const safeArea = Math.max(20, input.builtAreaSqm || 100);
  const safeFloors = Math.max(1, input.floors || 1);
  const reg = SENEGAL_REGION_COEFFICIENTS[input.region] ?? {
    factor: 1.05,
    transportHint: 'Coefficient logistique régional standard',
  };

  // Surcoût structurel progressif lié aux niveaux (poteaux, dalles, étaiement)
  const floorMultiplier =
    safeFloors === 1 ? 1.0 : safeFloors === 2 ? 1.05 : 1 + (safeFloors - 1) * 0.05;

  const lots = Object.keys(input.lotShares) as BudgetSimulationLine['lot'][];
  const rawShareSum = lots.reduce((s, lot) => s + Math.max(0, input.lotShares[lot] || 0), 0);
  const normalizedDenominator = rawShareSum > 0 ? rawShareSum : 100;

  const tiers: FinishTier[] = ['economique', 'standard', 'haut_de_gamme'];

  const scenarios: BudgetScenarioResult[] = tiers.map((tier) => {
    const baseUnit = Math.max(50000, input.unitPricesPerSqm[tier] || DEFAULT_UNIT_PRICES_PER_SQM[tier]);
    const effectiveUnit = Math.round(baseUnit * reg.factor * floorMultiplier);
    const totalEstimatedXOF = Math.round(safeArea * effectiveUnit);

    const lines: BudgetSimulationLine[] = lots.map((lot) => {
      const share = Math.max(0, input.lotShares[lot] || 0);
      const pct = Math.round((share / normalizedDenominator) * 1000) / 10;
      const amountXOF = Math.round((totalEstimatedXOF * share) / normalizedDenominator);
      return {
        lot,
        amountXOF,
        sharePercent: pct,
      };
    });

    return {
      tier,
      label: TIER_LABELS[tier],
      unitCostPerSqmXOF: effectiveUnit,
      lines,
      totalEstimatedXOF,
      budgetGapXOF: Math.round((input.maxBudgetXOF || 0) - totalEstimatedXOF),
    };
  });

  return {
    regionFactor: reg.factor,
    regionHint: reg.transportHint,
    floorMultiplier,
    totalSharePercent: Math.round(rawShareSum * 10) / 10,
    scenarios,
    disclaimer:
      'Estimation indicative calculée à partir des ratios et prix unitaires affichés. Ce simulateur ne constitue jamais un devis professionnel garanti ni une offre contractuelle.',
  };
}
