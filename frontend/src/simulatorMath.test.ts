import { describe, expect, it } from "vitest";
import { calculateFixedVolumeScenario } from "./simulatorMath";

describe("calculateFixedVolumeScenario", () => {
  it("holds observed units constant and calculates transparent revenue and gross profit", () => {
    const result = calculateFixedVolumeScenario({
      sellingPrice: 100,
      unitCost: 60,
      observedUnits: 10,
      discountPercent: 10,
    });
    expect(result).not.toBeNull();
    expect(result?.baselineRevenue).toBe(1000);
    expect(result?.scenarioRevenue).toBe(900);
    expect(result?.baselineGrossProfit).toBe(400);
    expect(result?.scenarioGrossProfit).toBe(300);
    expect(result?.observedUnits).toBe(10);
  });

  it("does not manufacture a gain from a discount when volume is unchanged", () => {
    const result = calculateFixedVolumeScenario({
      sellingPrice: 100,
      unitCost: 60,
      observedUnits: 10,
      discountPercent: 15,
    });
    expect(result?.scenarioRevenue).toBeLessThan(result!.baselineRevenue);
    expect(result?.scenarioGrossProfit).toBeLessThan(result!.baselineGrossProfit);
  });

  it("returns null when required inputs are missing or invalid", () => {
    expect(calculateFixedVolumeScenario({
      sellingPrice: 100, unitCost: undefined, observedUnits: 10, discountPercent: 5,
    })).toBeNull();
    expect(calculateFixedVolumeScenario({
      sellingPrice: 100, unitCost: 60, observedUnits: undefined, discountPercent: 5,
    })).toBeNull();
    expect(calculateFixedVolumeScenario({
      sellingPrice: 0, unitCost: 60, observedUnits: 10, discountPercent: 5,
    })).toBeNull();
  });

  it("returns the baseline unchanged for a zero-percent scenario", () => {
    const result = calculateFixedVolumeScenario({
      sellingPrice: 125, unitCost: 75, observedUnits: 4, discountPercent: 0,
    });
    expect(result?.scenarioRevenue).toBe(result?.baselineRevenue);
    expect(result?.scenarioGrossProfit).toBe(result?.baselineGrossProfit);
  });
});
