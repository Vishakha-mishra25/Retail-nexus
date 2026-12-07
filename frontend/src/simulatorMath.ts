export type FixedVolumeScenarioInput = {
  sellingPrice: number | undefined;
  unitCost: number | undefined;
  observedUnits: number | undefined;
  discountPercent: number;
};

export type FixedVolumeScenarioResult = {
  baselineRevenue: number;
  scenarioRevenue: number;
  baselineGrossProfit: number;
  scenarioGrossProfit: number;
  baselineGrossMarginPercent: number;
  scenarioGrossMarginPercent: number | undefined;
  scenarioSellingPrice: number;
  observedUnits: number;
};

export function calculateFixedVolumeScenario(
  input: FixedVolumeScenarioInput,
): FixedVolumeScenarioResult | null {
  const { sellingPrice, unitCost, observedUnits, discountPercent } = input;
  if (
    sellingPrice === undefined || !Number.isFinite(sellingPrice) || sellingPrice <= 0 ||
    unitCost === undefined || !Number.isFinite(unitCost) || unitCost < 0 ||
    observedUnits === undefined || !Number.isFinite(observedUnits) || observedUnits < 0 ||
    !Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100
  ) return null;

  const scenarioSellingPrice = sellingPrice * (1 - discountPercent / 100);
  const baselineRevenue = sellingPrice * observedUnits;
  const scenarioRevenue = scenarioSellingPrice * observedUnits;
  const baselineGrossProfit = (sellingPrice - unitCost) * observedUnits;
  const scenarioGrossProfit = (scenarioSellingPrice - unitCost) * observedUnits;
  const scenarioGrossMarginPercent = scenarioSellingPrice > 0
    ? ((scenarioSellingPrice - unitCost) / scenarioSellingPrice) * 100
    : undefined;

  return {
    baselineRevenue,
    scenarioRevenue,
    baselineGrossProfit,
    scenarioGrossProfit,
    baselineGrossMarginPercent: ((sellingPrice - unitCost) / sellingPrice) * 100,
    scenarioGrossMarginPercent,
    scenarioSellingPrice,
    observedUnits,
  };
}
