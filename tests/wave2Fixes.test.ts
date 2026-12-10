import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
} from '../src/campaign/hexData';
import { getEntityHexCoord, type GeoFeatureRecord, type SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import { findIntersectingHexes, gridConfigForResolution } from '../src/geometry/multiscale';
import { assignTerritoryPieces, type DomainRecord } from '../src/politics/domains';
import { createDefaultPoliticsRules } from '../src/politics/politicsTypes';
import {
  computeDomainDemographics,
  computeHexCarryingCapacity,
  computeRegionalDemographicsSummary,
  evaluateHexOverlayDemographicsFast,
  resolveHexRecordForCap,
  splitWholeDemographicsToHalves,
} from '../src/simulation/demographics';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
} from '../src/simulation/demographicTypes';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  planDomainBigBrush,
  planHexRuralRedistribution,
} from '../src/simulation/domainBigBrush';
import {
  computeDomainEconomies,
  evaluateHexLandValue,
} from '../src/simulation/economy';
import {
  createDefaultDomainFiscalSettings,
  createDefaultHexLandValueData,
  getTerrainLandValueDice,
} from '../src/simulation/economyTypes';
import {
  planBulkOutlandsFeatureGeneration,
  planSingleHexFeatureGeneration,
  rollHexSlotCount,
} from '../src/simulation/featureGenerator';
import {
  createDefaultMineRecord,
  evaluateMine,
  evaluateWoodlandCoppice,
  getMineAgCapSlotsDeducted,
} from '../src/simulation/mining';
import { createDefaultMiningRules } from '../src/simulation/miningTypes';
import {
  applyDomainRuralDeltaToHexLayers,
  buildDomainMonthlyMoraleModifiers,
  createDefaultDomainMonthlyTurnInputs,
  createDefaultSimulationRules,
  proposeCityMonthlyTurn,
  proposeDomainMonthlyTurn,
  resolveMoraleRoll,
  scaleRuralProfileToFamilies,
} from '../src/simulation/moraleSimulation';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();
const MINING_RULES = createDefaultMiningRules();

function makeDomain(overrides: Partial<DomainRecord> & { id: string; name: string }): DomainRecord {
  return {
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color: '#c94c4c',
    seatSettlementId: null,
    fiscal: createDefaultDomainFiscalSettings(),
    tags: [],
    notes: '',
    ...overrides,
  };
}

function makeHex(q: number, r: number, overrides: Partial<HexRecord> = {}): HexRecord {
  return {
    ...createDefaultHexRecord({ q, r }),
    ...overrides,
  };
}

describe('Wave 2 code-review regression tests (Simulation & Multiscale Correctness)', () => {
  describe('H-01 & M-03: applyDomainRuralDeltaToHexLayers multiscale overrides, enclave freezing, symmetric rounding & shrinkage redistribution', () => {
    it('H-01: applies growth to exclusive 3-mi demographic overrides covering a 6-mi domain hex', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        civilized: true,
        terrain: 'farmland',
        demographics: createDefaultHexDemographics(400),
      });
      // Cover 100% of 6-mi (0,0) with 3-mi demographic overrides
      const overlapping3 = findIntersectingHexes({ q: 0, r: 0 }, 6, 3, BASE_GRID, CALIBRATION);
      for (const ov of overlapping3) {
        layers.hexes3mi[ov.key] = makeHex(ov.coord.q, ov.coord.r, {
          demographics: createDefaultHexDemographics(100, { explicitOverride: true }),
        });
      }

      const beforeDemo = computeDomainDemographics(
        [domA],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domA.id)!;

      const applied = applyDomainRuralDeltaToHexLayers({
        domainId: domA.id,
        deltaFamilies: 25,
        territories,
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });

      expect(applied.appliedDelta).toBe(25);
      expect(applied.unallocatedDelta).toBe(0);

      const afterDemo = computeDomainDemographics(
        [domA],
        territories,
        [],
        applied.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domA.id)!;
      expect(afterDemo.ruralFamilies).toBeCloseTo(beforeDemo.ruralFamilies + 25, 4);
    });

    it('H-01: freezes 0-family foreign 3-mi enclave and lone foreign 3-mi half-hex without leaking or freezing own half', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const domB = makeDomain({ id: 'dom-b', name: 'Enclave B' });

      // 1. 0-family foreign 3-mi enclave centered inside 6-mi (0,0)
      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      territories = assignTerritoryPieces(territories, domB.id, [
        { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);

      const layersZero = createEmptyMultiscaleLayers();
      layersZero.hexes6mi['0,0'] = makeHex(0, 0, {
        civilized: true,
        terrain: 'farmland',
        demographics: createDefaultHexDemographics(0),
      });

      const appliedZero = applyDomainRuralDeltaToHexLayers({
        domainId: domA.id,
        deltaFamilies: 120,
        territories,
        hexLayers: layersZero,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });

      const demoAfterZero = computeDomainDemographics(
        [domA, domB],
        territories,
        [],
        appliedZero.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      );
      expect(demoAfterZero.get(domB.id)!.ruralFamilies).toBe(0);
      expect(demoAfterZero.get(domA.id)!.ruralFamilies).toBeCloseTo(120, 1);

      // 2. Lone foreign 3-mi half-hex: foreign west half freezes at pre-edit baseline while domA's east half grows
      let terrHalf = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      terrHalf = assignTerritoryPieces(terrHalf, domB.id, [
        { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);

      const layersHalf = createEmptyMultiscaleLayers();
      layersHalf.hexes6mi['0,0'] = makeHex(0, 0, {
        civilized: true,
        terrain: 'farmland',
        demographics: createDefaultHexDemographics(400),
      });

      const beforeHalf = computeDomainDemographics(
        [domA, domB],
        terrHalf,
        [],
        layersHalf,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      );
      const bBefore = beforeHalf.get(domB.id)!.ruralFamilies;
      const aBefore = beforeHalf.get(domA.id)!.ruralFamilies;

      const appliedHalf = applyDomainRuralDeltaToHexLayers({
        domainId: domA.id,
        deltaFamilies: 140,
        territories: terrHalf,
        hexLayers: layersHalf,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });

      const afterHalf = computeDomainDemographics(
        [domA, domB],
        terrHalf,
        [],
        appliedHalf.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      );
      expect(afterHalf.get(domB.id)!.ruralFamilies).toBeCloseTo(bBefore, 1);
      expect(afterHalf.get(domA.id)!.ruralFamilies).toBeCloseTo(aBefore + 140, 2);
    });

    it('M-03: uses sign-symmetric rounding on carved shrinkage and redistributes clamped negative remainders', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
        { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, { demographics: createDefaultHexDemographics(5) });
      layers.hexes6mi['1,0'] = makeHex(1, 0, { demographics: createDefaultHexDemographics(50) });

      // Remove 55 families -> must drain both slots cleanly to 0 with 0 unallocated
      const drained = applyDomainRuralDeltaToHexLayers({
        domainId: domA.id,
        deltaFamilies: -55,
        territories,
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });
      expect(drained.appliedDelta).toBe(-55);
      expect(drained.unallocatedDelta).toBe(0);
      expect(drained.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(0);
      expect(drained.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(0);
    });
  });

  describe('H-02: property-by-property fine hex geography inheritance down 1-mi -> 3-mi -> 6-mi', () => {
    it('preserves 6-mi water, river, and civilized flags when fine records store only demographics or notes', () => {
      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'water',
      });
      // Demographics-only 3-mi override inside 6-mi water hex
      layers.hexes3mi['0,0'] = makeHex(0, 0, {
        demographics: createDefaultHexDemographics(10, { explicitOverride: true }),
      });

      const resolvedWater3 = resolveHexRecordForCap(
        { q: 0, r: 0 },
        3,
        layers,
        BASE_GRID,
        CALIBRATION,
      );
      expect(resolvedWater3.terrain).toBe('water');
      const waterCap = computeHexCarryingCapacity({
        coord: { q: 0, r: 0 },
        resolution: 3,
        hexRecord: resolvedWater3,
        hexLayers: layers,
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: DEMO_RULES,
      });
      expect(waterCap.effectiveMaxRuralFamilies).toBe(0);

      // 1-mi demographics-only inside 3-mi note-only inside 6-mi river farmland civilized hex
      layers.hexes6mi['1,0'] = makeHex(1, 0, {
        terrain: 'farmland',
        hasRiver: true,
        civilized: true,
      });
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const cfg3 = gridConfigForResolution(BASE_GRID, 3);
      const cfg1 = gridConfigForResolution(BASE_GRID, 1);
      const c6Pt = hexToImagePoint({ q: 1, r: 0 }, cfg6, CALIBRATION);
      const c3Coord = getEntityHexCoord({ x: c6Pt.x, y: c6Pt.y }, BASE_GRID, 3, CALIBRATION);
      const c1Coord = getEntityHexCoord({ x: c6Pt.x, y: c6Pt.y }, BASE_GRID, 1, CALIBRATION);

      // Ensure 3-mi note-only record has terrain: null, hasRiver: false, civilized: false
      layers.hexes3mi[hexKey(c3Coord)] = makeHex(c3Coord.q, c3Coord.r, { notes: 'Watchtower' });
      layers.hexes1mi[hexKey(c1Coord)] = makeHex(c1Coord.q, c1Coord.r, {
        demographics: createDefaultHexDemographics(15, { explicitOverride: true }),
      });

      const resolved1 = resolveHexRecordForCap(c1Coord, 1, layers, BASE_GRID, CALIBRATION);
      expect(resolved1.terrain).toBe('farmland');
      expect(resolved1.hasRiver).toBe(true);
      expect(resolved1.civilized).toBe(true);
      expect(resolved1.demographics?.whole.ruralFamilies).toBe(15);

      const lv1 = evaluateHexLandValue({
        coord: c1Coord,
        resolution: 1,
        hexLayers: layers,
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
      });
      // River overrides farmland to 2d3+3 (expected 7)
      expect(lv1.effectiveLV).toBe(7);
      expect(lv1.isRiverOverride).toBe(true);
      expect(cfg3.hexMiles).toBe(3);
      expect(cfg1.hexMiles).toBe(1);
    });
  });

  describe('H-03, H-04 & M-08: atom-level mine ag-cap deductions, both-halves cap warnings, and overlay demographics', () => {
    it('H-03: never leaks mine cap deductions across water, overridden, low-cap, wild, split-half, or cross-scale hexes', () => {
      const domCiv = makeDomain({ id: 'dom-civ', name: 'Heartland', classification: 'civilized' });
      const domOut = makeDomain({ id: 'dom-out', name: 'Frontier', classification: 'outlands' });

      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const c0 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const c1 = hexToImagePoint({ q: 1, r: 0 }, cfg6, CALIBRATION);
      const c2 = hexToImagePoint({ q: 2, r: 0 }, cfg6, CALIBRATION);
      const cWild = hexToImagePoint({ q: 5, r: 5 }, cfg6, CALIBRATION);

      // domCiv owns (0,0) farmland [1400], (1,0) water [0], (2,0) maxRuralFamiliesOverride [500]
      const territories = assignTerritoryPieces([], domCiv.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
        { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
        { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true });
      layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'water' });
      layers.hexes6mi['2,0'] = makeHex(2, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: { ...createDefaultHexDemographics(100), maxRuralFamiliesOverride: 500 },
      });

      const mines = [
        // Mine on water hex -> must NOT deduct from farmland hex!
        { ...createDefaultMineRecord({ id: 'm-water', x: c1.x, y: c1.y, depositType: 'iron' }), assignedFamilies: 200 },
        // Mine on maxRuralFamiliesOverride hex -> must NOT deduct from override or neighbor!
        { ...createDefaultMineRecord({ id: 'm-ovr', x: c2.x, y: c2.y, depositType: 'iron' }), assignedFamilies: 150 },
        // Mine on unclaimed wild hex -> must NOT deduct from regional total!
        { ...createDefaultMineRecord({ id: 'm-wild', x: cWild.x, y: cWild.y, depositType: 'iron' }), assignedFamilies: 300 },
      ];

      const demoMap = computeDomainDemographics(
        [domCiv],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
        mines,
        MINING_RULES,
      );
      const regional = computeRegionalDemographicsSummary(
        [domCiv],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
        mines,
        MINING_RULES,
      );
      // 1400 (farmland) + 0 (water) + 500 (override) = 1900, plus littoral bonus on (0,0) & (2,0) because (1,0) is water!
      // Verify mines subtracted 0 compared to mine-free run:
      const noMineDemo = computeDomainDemographics(
        [domCiv],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      );
      expect(demoMap.get(domCiv.id)!.ruralCarryingCapacity).toBeCloseTo(
        noMineDemo.get(domCiv.id)!.ruralCarryingCapacity,
        6,
      );
      expect(regional.ruralCarryingCapacity).toBeCloseTo(
        noMineDemo.get(domCiv.id)!.ruralCarryingCapacity,
        6,
      );

      // Split half-hex: domCiv owns west, domOut owns east; 100-slot mine in west half only deducts from domCiv
      let splitTerr = assignTerritoryPieces([], domCiv.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);
      splitTerr = assignTerritoryPieces(splitTerr, domOut.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
      ]);
      const splitLayers = createEmptyMultiscaleLayers();
      splitLayers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true });
      const westMine = {
        ...createDefaultMineRecord({ id: 'm-west', x: c0.x - 10, y: c0.y, depositType: 'iron' }),
        assignedFamilies: 100,
      };
      const splitDemo = computeDomainDemographics(
        [domCiv, domOut],
        splitTerr,
        [],
        splitLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
        [westMine],
        MINING_RULES,
      );
      const splitRegional = computeRegionalDemographicsSummary(
        [domCiv, domOut],
        splitTerr,
        [],
        splitLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
        [westMine],
        MINING_RULES,
      );
      // West cap = 700 - 100 = 600; East cap = 170 (outlands half of 340) untouched!
      expect(splitDemo.get(domCiv.id)!.ruralCarryingCapacity).toBeCloseTo(600, 4);
      expect(splitDemo.get(domOut.id)!.ruralCarryingCapacity).toBeCloseTo(170, 4);
      expect(splitRegional.ruralCarryingCapacity).toBeCloseTo(770, 4);

      const brushCiv = planDomainBigBrush({
        request: {
          domainId: domCiv.id,
          applyRural: false,
          targetRuralFamilies: 0,
          ruralMode: 'carrying_capacity',
          applyChurchPct: false,
          targetChurchPct: 0,
          applyUrban: false,
          targetUrbanFamilies: 0,
          urbanMode: 'priority_by_tier',
          respectPinned: true,
        },
        domains: [domCiv, domOut],
        territories: splitTerr,
        settlements: [],
        hexLayers: splitLayers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [westMine],
        miningRules: MINING_RULES,
      });
      const brushOut = planDomainBigBrush({
        request: {
          domainId: domOut.id,
          applyRural: false,
          targetRuralFamilies: 0,
          ruralMode: 'carrying_capacity',
          applyChurchPct: false,
          targetChurchPct: 0,
          applyUrban: false,
          targetUrbanFamilies: 0,
          urbanMode: 'priority_by_tier',
          respectPinned: true,
        },
        domains: [domCiv, domOut],
        territories: splitTerr,
        settlements: [],
        hexLayers: splitLayers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [westMine],
        miningRules: MINING_RULES,
      });
      expect(brushCiv.ruralCarryingCapacityTotal).toBeCloseTo(600, 4);
      expect(brushOut.ruralCarryingCapacityTotal).toBeCloseTo(170, 4);

      // M-08: evaluateHexOverlayDemographicsFast includes mines when passed
      const overlayLayers = createEmptyMultiscaleLayers();
      overlayLayers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(500),
      });
      const overlaySample = evaluateHexOverlayDemographicsFast(
        { q: 0, r: 0 },
        6,
        overlayLayers,
        [domCiv],
        assignTerritoryPieces([], domCiv.id, [
          { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
        ]),
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
        [westMine],
        MINING_RULES,
      );
      expect(overlaySample!.whole.maxRuralFamilies).toBeCloseTo(1300, 4);
    });

    it('H-04: emits half-hex cap warning when a domain owns both halves and only the second half exceeds cap', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A', classification: 'civilized' });
      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);
      territories = assignTerritoryPieces(territories, domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      const baseDemo = createDefaultHexDemographics(900);
      const halves = splitWholeDemographicsToHalves(baseDemo.whole, 'vertical', 'round');
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: {
          ...baseDemo,
          halfOverrides: {
            axis: 'vertical',
            negative: { ...halves.negative, ruralFamilies: 100 }, // under 700 cap
            positive: { ...halves.positive, ruralFamilies: 850 }, // over 700 cap!
          },
        },
      });

      const summary = computeDomainDemographics(
        [domA],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domA.id)!;
      expect(summary.warnings.some((w) => w.includes('exceeds half-hex cap'))).toBe(true);
    });
  });

  describe('H-05, M-01 & M-10: mining.ts LV alignment, fine/half church share, fiscal sanitization, unclaimed conservation & rounding', () => {
    it('M-01: evaluateMine fallback LV matches getTerrainLandValueDice on forest, dense_forest, scrubland, marsh, and null', () => {
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const pt = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const cases = [
        { terrain: 'forest' as const, expected: 6 },
        { terrain: 'dense_forest' as const, expected: 6 },
        { terrain: 'scrubland' as const, expected: 6 },
        { terrain: 'marsh' as const, expected: 5 },
        { terrain: null, expected: 0 },
      ];
      for (const tc of cases) {
        const layers = createEmptyMultiscaleLayers();
        layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: tc.terrain, civilized: false });
        const mine = {
          ...createDefaultMineRecord({ id: 'm-lv', x: pt.x, y: pt.y, depositType: 'iron' }),
          assignedFamilies: 20,
        };
        const ev = evaluateMine(mine, {
          hexLayers: layers,
          domains: [],
          territories: [],
          settlements: [],
          features: [],
          baseConfig: BASE_GRID,
          calibration: CALIBRATION,
          rules: MINING_RULES,
        });
        expect(ev.effectiveLV).toBe(getTerrainLandValueDice(tc.terrain, false, false)?.expected ?? 0);
        expect(ev.effectiveLV).toBe(tc.expected);
      }
    });

    it('H-05 & M-10: resolves half/fine church share, sanitizes NaN fiscal, conserves unclaimed Tier 3 surplus, and normalizes assignedFamilies', () => {
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const pt = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const layers = createEmptyMultiscaleLayers();
      const baseDemo = createDefaultHexDemographics(200);
      const halves = splitWholeDemographicsToHalves(baseDemo.whole, 'vertical', 'round');
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'hills',
        demographics: {
          ...baseDemo,
          halfOverrides: {
            axis: 'vertical',
            negative: {
              ...halves.negative,
              churchMode: 'families',
              ruralFamilies: 0,
              churchFamilies: 0,
              churchSharePct: 40, // stale pct when ruralFamilies === 0 in families mode -> must yield 0!
            },
            positive: {
              ...halves.positive,
              churchMode: 'percent',
              churchSharePct: 30,
            },
          },
        },
      });

      const mineWest = {
        ...createDefaultMineRecord({ id: 'm-w', x: pt.x - 10, y: pt.y, depositType: 'silver_lead' }),
        charterTier: 3 as const,
        assignedFamilies: 50.9, // fractional -> must floor to 50 everywhere
      };
      const mineEast = {
        ...createDefaultMineRecord({ id: 'm-e', x: pt.x + 10, y: pt.y, depositType: 'silver_lead' }),
        charterTier: 3 as const,
        assignedFamilies: 50,
      };

      expect(getMineAgCapSlotsDeducted(mineWest, MINING_RULES)).toBe(50);

      const badFiscalDomain = makeDomain({
        id: 'dom-nan',
        name: 'Corrupt Fiscal',
        fiscal: {
          ...createDefaultDomainFiscalSettings(),
          garrisonRateGp: Number.NaN,
          liturgyRateGp: Number.NaN,
        },
      });
      const terr = assignTerritoryPieces([], badFiscalDomain.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);

      const evWest = evaluateMine(mineWest, {
        hexLayers: layers,
        domains: [badFiscalDomain],
        territories: terr,
        settlements: [],
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: MINING_RULES,
      });
      expect(evWest.churchSurfaceShare).toBe(0);
      expect(Number.isFinite(evWest.totalEconomicSurplusGp)).toBe(true);
      expect(evWest.assignedFamilies).toBe(50);

      const evEastUnclaimed = evaluateMine(mineEast, {
        hexLayers: layers,
        domains: [],
        territories: [],
        settlements: [],
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: MINING_RULES,
      });
      expect(evEastUnclaimed.churchSurfaceShare).toBeCloseTo(0.3, 6);
      // Strict conservation on unclaimed hex (territorialDomainId === null)
      const conservedSum =
        evEastUnclaimed.territorialNetCashGp +
        evEastUnclaimed.externalRegalianRevenueGp +
        evEastUnclaimed.externalSurfaceRevenueGp +
        evEastUnclaimed.churchSurfaceErbkuxGp +
        evEastUnclaimed.privateGewerkenSurplusGp;
      expect(conservedSum).toBeCloseTo(evEastUnclaimed.totalEconomicSurplusGp, 6);

      // M-10: zero-family override flag & hydraulic warning & woodland coppice flooring
      const zeroMine = {
        ...mineWest,
        assignedFamilies: 0,
        manualRevenueOverrideGp: 999,
      };
      const evZero = evaluateMine(zeroMine, {
        hexLayers: layers,
        domains: [],
        territories: [],
        settlements: [],
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: MINING_RULES,
      });
      expect(evZero.isOverridden).toBe(false);

      const hydMine = {
        ...mineEast,
        laborRegime: 'human_full_time' as const,
        industrialImprovementBonus: 3,
      };
      const evHyd = evaluateMine(hydMine, {
        hexLayers: layers,
        domains: [],
        territories: [],
        settlements: [],
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: { ...MINING_RULES, humanHydraulicTechUnlocked: true },
      });
      expect(evHyd.warnings.some((w) => w.includes('maximum human full-time hydraulic cap'))).toBe(true);
      expect(evHyd.warnings.some((w) => w.includes('disabled in campaign timeline'))).toBe(false);

      const coppice = evaluateWoodlandCoppice(
        mineWest,
        [mineWest],
        layers,
        BASE_GRID,
        CALIBRATION,
        MINING_RULES,
      );
      expect(coppice.hexSmelterFtEquivTotal).toBe(50);
    });
  });

  describe('H-06, H-07, H-08 & M-09: featureGenerator.ts fixes', () => {
    it('H-07: rollHexSlotCount returns 0 for civilized hex under jj_unclaimed_only', () => {
      const res = rollHexSlotCount({
        terrain: 'plains',
        territoryClass: 'civilized',
        claimedPolicy: 'jj_unclaimed_only',
        rng: () => 0.5,
        allowCivilizedStocking: true,
      });
      expect(res.finalSlots).toBe(0);
    });

    it('H-08 & M-09: emits unique IDs across pre-existing suffixed collisions and keeps 1-mi features inside hex at tiny pixelsPerMile', () => {
      const tinyCal = { ...CALIBRATION, pixelsPerMile: 3 }; // 1-mi radiusPx < 2 px
      const layers = createEmptyMultiscaleLayers();
      const firstPlan = planSingleHexFeatureGeneration({
        request: {
          coord: { q: 0, r: 0 },
          resolution: 1,
          seed: 'tiny-seed',
          mode: 'stock_hex',
          includeLairs: true,
          claimedPolicy: 'unsettled_full',
        },
        hexLayers: layers,
        existingFeatures: [],
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: tinyCal,
      });
      for (const ftr of firstPlan.features) {
        const landed = getEntityHexCoord(ftr, BASE_GRID, 1, tinyCal);
        expect(landed).toEqual({ q: 0, r: 0 });
      }

      // Pre-populate both base ID and -1/-2 colliding suffixes -> regenerated IDs must still be 100% unique
      const collisionBase = planSingleHexFeatureGeneration({
        request: {
          coord: { q: 0, r: 0 },
          resolution: 6,
          seed: 'collide-seed',
          mode: 'single_feature',
          includeLairs: true,
          claimedPolicy: 'unsettled_full',
        },
        hexLayers: layers,
        existingFeatures: [],
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
      });
      const existing: GeoFeatureRecord[] = [];
      for (const f of collisionBase.features) {
        existing.push(f, { ...f, id: `${f.id}-1` }, { ...f, id: `${f.id}-2` });
      }
      // Remove all from hex (0,0) by moving existing far away so existingCount === 0 and base ID collides!
      const farExisting = existing.map((f) => ({ ...f, x: 99999, y: 99999 }));
      const secondPlan = planSingleHexFeatureGeneration({
        request: {
          coord: { q: 0, r: 0 },
          resolution: 6,
          seed: 'collide-seed',
          mode: 'single_feature',
          includeLairs: true,
          claimedPolicy: 'unsettled_full',
        },
        hexLayers: layers,
        existingFeatures: farExisting,
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
      });
      const existingIdSet = new Set(farExisting.map((f) => f.id));
      const newIds = secondPlan.features.map((f) => f.id);
      expect(new Set(newIds).size).toBe(newIds.length);
      for (const id of newIds) {
        expect(existingIdSet.has(id)).toBe(false);
      }

      // H-06: bulk outlands generation on unedited map hexes succeeds cleanly
      const bulk = planBulkOutlandsFeatureGeneration({
        request: {
          seed: 'bulk-h06',
          scope: 'all_map_outlands',
          includeLairs: false,
          claimedPolicy: 'unsettled_full',
          skipWaterHexes: true,
        },
        imageSize: { width: 300, height: 300 },
        hexLayers: layers,
        existingFeatures: [],
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
      });
      expect(bulk.candidateHexCount).toBeGreaterThan(0);
    });
  });

  describe('H-09 & M-11: economy.ts tribute base, mine overrides, and pre-discount weightedAverageLV', () => {
    it('excludes unfortified <75 hamlets from vassal tribute base, keeps mine override subtotals <= total, and computes pre-discount weightedAverageLV', () => {
      const liege = makeDomain({ id: 'dom-liege', name: 'Kingdom' });
      const vassal = makeDomain({
        id: 'dom-vassal',
        name: 'Transitional Barony',
        liegeDomainId: liege.id,
        domainType: 'transitional',
      });

      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const pt = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const territories = assignTerritoryPieces([], vassal.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const layers = createEmptyMultiscaleLayers();
      const demo = createDefaultHexDemographics(375);
      demo.whole = {
        ...createDefaultRuralProfile(375),
        ruralFamilies: 375,
        secularSerfdom: { full_serf: 375, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      };
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        civilized: true,
        terrain: 'farmland',
        demographics: demo,
        landValue: { ...createDefaultHexLandValueData(), landValueOverride: 6 },
      });

      const hamlet50: SettlementRecord = {
        id: 'stl-ham50',
        name: 'Tiny Hamlet',
        x: pt.x,
        y: pt.y,
        settlementType: 'hamlet',
        urbanFamilies: 50,
        marketClassOverride: null,
        isFortified: false,
        source: 'manual',
        tags: [],
        notes: '',
      };

      const mineOverridden = {
        ...createDefaultMineRecord({ id: 'm-ovr', x: pt.x, y: pt.y, depositType: 'gold' }),
        charterTier: 3 as const,
        assignedFamilies: 20,
        manualRevenueOverrideGp: 10, // tiny override compared to un-overridden regalian/erbkux
      };

      const withHamlet = computeDomainEconomies({
        domains: [liege, vassal],
        territories,
        settlements: [hamlet50],
        features: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [mineOverridden],
        miningRules: MINING_RULES,
      });
      const withoutHamlet = computeDomainEconomies({
        domains: [liege, vassal],
        territories,
        settlements: [],
        features: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [mineOverridden],
        miningRules: MINING_RULES,
      });

      const vLedger = withHamlet.get(vassal.id)!;
      const vLedgerNoHamlet = withoutHamlet.get(vassal.id)!;
      // H-09: <75 unfortified hamlet must NOT inflate vassal tribute
      expect(vLedger.autoTributePaidGp).toBe(vLedgerNoHamlet.autoTributePaidGp);
      // H-09: overridden territorial mine must not report regalian/erbkux sub-totals exceeding miningRevenueGp
      expect(vLedger.miningRegalianRevenueGp).toBe(0);
      expect(vLedger.miningErbkuxRevenueGp).toBe(0);
      // M-11: weightedAverageLV reflects pre-Transitional raw LV (6), not post-discount (4)
      expect(vLedger.weightedAverageLV).toBeCloseTo(6, 6);
    });
  });

  describe('M-02, M-04 & M-05: moraleSimulation.ts NaN safety, garrison penalty, scaling rounding, and null-ledger fiscal fallback', () => {
    it('M-02: never awards +2 Morale on NaN and computes -2 garrison penalty at 0.5 gp/fam', () => {
      const nanRoll = resolveMoraleRoll({
        die1: 3,
        die2: 4,
        modifierBreakdown: [{ label: 'Corrupt', value: Number.NaN }],
        startingMorale: 0,
        baseMorale: 0,
        isRepressed: false,
      });
      expect(nanRoll.moraleDelta).toBe(0);
      expect(Number.isFinite(nanRoll.adjustedTotal)).toBe(true);

      const lowGar05 = buildDomainMonthlyMoraleModifiers({
        garrisonRateGp: 0.5,
        liturgyRateGp: 1,
        taxRateGp: 2,
        titheRateGp: 1,
        inputs: createDefaultDomainMonthlyTurnInputs(),
      });
      expect(lowGar05.find((m) => m.label.includes('Low garrison'))?.value).toBe(-2);

      const lowGar15 = buildDomainMonthlyMoraleModifiers({
        garrisonRateGp: 1.5,
        liturgyRateGp: 1,
        taxRateGp: 2,
        titheRateGp: 1,
        inputs: createDefaultDomainMonthlyTurnInputs(),
      });
      expect(lowGar15.find((m) => m.label.includes('Low garrison'))?.value).toBe(-1);
    });

    it('M-04: scaleRuralProfileToFamilies respects roundingMode, updates churchSharePct in families mode, and guards NaN', () => {
      const prof = {
        ...createDefaultRuralProfile(100),
        churchMode: 'families' as const,
        churchFamilies: 15,
        churchSharePct: 15,
      };
      const floored = scaleRuralProfileToFamilies(prof, 10, 'floor');
      expect(floored.churchFamilies).toBe(1); // floor(1.5) = 1
      expect(floored.churchSharePct).toBeCloseTo(10, 4);

      const ceiled = scaleRuralProfileToFamilies(prof, 10, 'ceil');
      expect(ceiled.churchFamilies).toBe(2); // ceil(1.5) = 2
      expect(ceiled.churchSharePct).toBeCloseTo(20, 4);

      const nanScaled = scaleRuralProfileToFamilies(prof, Number.NaN);
      expect(nanScaled.ruralFamilies).toBe(0);
      expect(Number.isFinite(nanScaled.churchSharePct)).toBe(true);
    });

    it('M-05: proposeDomainMonthlyTurn and proposeCityMonthlyTurn honor domain.fiscal when ledger is null', () => {
      const dom = makeDomain({
        id: 'dom-tax',
        name: 'High-Tax Barony',
        fiscal: {
          ...createDefaultDomainFiscalSettings(),
          ruralTaxRateGp: 4, // -2 morale mod
          defaultUrbanTaxRateGp: 4, // -2 morale mod
          titheRateGp: 0, // -1 morale mod
        },
      });
      const prop = proposeDomainMonthlyTurn({
        domain: dom,
        ruler: null,
        liegeDomain: null,
        realmNode: null,
        demo: null,
        ledger: null,
        politicsRules: createDefaultPoliticsRules(),
        simulationRules: createDefaultSimulationRules(),
        inputs: createDefaultDomainMonthlyTurnInputs(),
        seed: 'm05-test',
      });
      expect(prop.moraleRoll.totalModifier).toBe(-3);

      const city: SettlementRecord = {
        id: 'stl-city',
        name: 'High-Tax City',
        x: 0,
        y: 0,
        settlementType: 'city',
        urbanFamilies: 2500,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        tags: [],
        notes: '',
      };
      const cityProp = proposeCityMonthlyTurn({
        settlement: city,
        owningDomain: dom,
        owningDomainBaseMorale: 0,
        owningDomainLedger: null,
        domainInputs: createDefaultDomainMonthlyTurnInputs(),
        seed: 'm05-city',
      });
      expect(cityProp.moraleRoll.totalModifier).toBe(-3);
    });
  });

  describe('M-06 & M-07: domainBigBrush.ts carved-slot drift compensation, loneForeignHalf clipping, and owned-both-halves redistribution', () => {
    it('M-06: compensates carved-slot rounding drift across uncarved editable slots', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const domB = makeDomain({ id: 'dom-b', name: 'Enclave B' });
      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
        { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      ]);
      // Carve 25% of (0,0) with a centered 3-mi enclave -> (0,0) has uncarvedFraction = 0.75, (1,0) has 1.0
      territories = assignTerritoryPieces(territories, domB.id, [
        { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true });
      layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'farmland', civilized: true });

      const target = 501;
      const applied = applyDomainBigBrush({
        request: {
          domainId: domA.id,
          applyRural: true,
          targetRuralFamilies: target,
          ruralMode: 'uniform',
          applyChurchPct: false,
          targetChurchPct: 0,
          applyUrban: false,
          targetUrbanFamilies: 0,
          urbanMode: 'priority_by_tier',
          respectPinned: true,
        },
        domains: [domA, domB],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });

      const demoAfter = computeDomainDemographics(
        [domA, domB],
        territories,
        [],
        applied.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domA.id)!;
      expect(Math.round(demoAfter.ruralFamilies)).toBe(target);
    });

    it('M-07: planHexRuralRedistribution succeeds for halfSide on an uncustomized hex where the domain owns both halves', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);
      territories = assignTerritoryPieces(territories, domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
      ]);
      territories = assignTerritoryPieces(territories, domA.id, [
        { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(200), // halfOverrides === null
      });
      layers.hexes6mi['1,0'] = makeHex(1, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(200),
      });

      const plan = planHexRuralRedistribution({
        request: {
          domainId: domA.id,
          resolution: 6,
          coord: { q: 0, r: 0 },
          halfSide: 'negative',
          targetHexRuralFamilies: 150,
          redistributionMode: 'scale_existing',
        },
        domains: [domA],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });
      expect(plan.canRedistribute).toBe(true);
      expect(plan.fixedDomainRuralTotal).toBe(400);

      const applied = applyHexRuralRedistribution({
        request: {
          domainId: domA.id,
          resolution: 6,
          coord: { q: 0, r: 0 },
          halfSide: 'negative',
          targetHexRuralFamilies: 150,
          redistributionMode: 'scale_existing',
        },
        domains: [domA],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });
      const demoAfter = computeDomainDemographics(
        [domA],
        territories,
        [],
        applied.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domA.id)!;
      expect(demoAfter.ruralFamilies).toBeCloseTo(400, 4);
      expect(applied.hexLayers.hexes6mi['0,0']!.demographics?.halfOverrides?.negative.ruralFamilies).toBe(150);
    });

    it('H-01/M-07: applyDomainRuralDeltaToHexLayers preserves halfOverrides on a full-hex territory piece', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const layers = createEmptyMultiscaleLayers();
      const baseDemo = createDefaultHexDemographics(200);
      baseDemo.halfOverrides = {
        axis: 'vertical',
        negative: { ...createDefaultRuralProfile(140), churchSharePct: 25 },
        positive: { ...createDefaultRuralProfile(60), churchSharePct: 5 },
      };
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: baseDemo,
      });

      const applied = applyDomainRuralDeltaToHexLayers({
        domainId: domA.id,
        deltaFamilies: 20,
        hexLayers: layers,
        territories,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });
      expect(applied.appliedDelta).toBe(20);
      const outDemo = applied.hexLayers.hexes6mi['0,0']!.demographics!;
      expect(outDemo.halfOverrides).not.toBeNull();
      expect(outDemo.halfOverrides?.axis).toBe('vertical');
      expect(outDemo.halfOverrides?.negative.churchSharePct).toBe(25);
      expect(outDemo.halfOverrides?.positive.churchSharePct).toBe(5);
      expect(
        outDemo.halfOverrides!.negative.ruralFamilies + outDemo.halfOverrides!.positive.ruralFamilies,
      ).toBe(220);
    });

    it('H-02: explicit fine terrain overrides clear coarser river/civilized in LV, and flag-only 3-mi preserves 6-mi civilized at 1-mi', () => {
      const layers = createEmptyMultiscaleLayers();
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const center6 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const c3 = getEntityHexCoord(center6, BASE_GRID, 3, CALIBRATION);
      const c3Key = hexKey(c3);
      const cfg3 = gridConfigForResolution(BASE_GRID, 3);
      const center3 = hexToImagePoint(c3, cfg3, CALIBRATION);
      const c1 = getEntityHexCoord(center3, BASE_GRID, 1, CALIBRATION);
      const c1Key = hexKey(c1);

      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        hasRiver: true,
        civilized: true,
      });
      // Explicit 3-mi terrain override to non-river, non-civilized mountains -> LV must be mountains (2d3 = 4), NOT 2d3+3 (7)
      layers.hexes3mi[c3Key] = makeHex(c3.q, c3.r, {
        terrain: 'mountains',
        hasRiver: false,
        civilized: false,
      });
      const lv3 = evaluateHexLandValue({
        coord: c3,
        resolution: 3,
        hexLayers: layers,
        features: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
      });
      expect(lv3.isRiverOverride).toBe(false);
      expect(lv3.effectiveLV).toBe(4);

      // Flag-only 3-mi record (terrain: null, hasRiver: true, civilized: false)
      // with a 1-mi demographics-only record inside it -> must inherit BOTH 3-mi hasRiver AND 6-mi civilized/terrain
      const layers2 = createEmptyMultiscaleLayers();
      layers2.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'plains',
        hasRiver: false,
        civilized: true,
      });
      layers2.hexes3mi[c3Key] = makeHex(c3.q, c3.r, {
        terrain: null,
        hasRiver: true,
        civilized: false,
      });
      layers2.hexes1mi[c1Key] = makeHex(c1.q, c1.r, {
        terrain: null,
        hasRiver: false,
        civilized: false,
        demographics: createDefaultHexDemographics(5),
      });
      const resolved1 = resolveHexRecordForCap(c1, 1, layers2, BASE_GRID, CALIBRATION);
      expect(resolved1.terrain).toBe('plains');
      expect(resolved1.hasRiver).toBe(true);
      expect(resolved1.civilized).toBe(true);
    });

    it('H-03: straddling 1-mi override inside 6-mi Domain A does not steal mine agSlots from Domain B 3-mi enclave', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const domB = makeDomain({ id: 'dom-b', name: 'Barony B' });
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);
      const cfg3 = gridConfigForResolution(BASE_GRID, 3);
      const cfg1 = gridConfigForResolution(BASE_GRID, 1);

      const center6 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const c3 = getEntityHexCoord(center6, BASE_GRID, 3, CALIBRATION);
      const c3Center = hexToImagePoint(c3, cfg3, CALIBRATION);
      // Find a 1-mi hex strictly straddling the border of c3 (partial overlap fraction)
      const straddleOv = findIntersectingHexes(c3, 3, 1, BASE_GRID, CALIBRATION).find(
        (ov) => ov.targetFraction > 0.15 && ov.targetFraction < 0.85,
      );
      expect(straddleOv).toBeDefined();
      const straddle1 = straddleOv!.coord;

      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      territories = assignTerritoryPieces(territories, domB.id, [
        { resolution: 3, coord: c3, part: { kind: 'full' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(200),
      });
      layers.hexes1mi[hexKey(straddle1)] = makeHex(straddle1.q, straddle1.r, {
        demographics: createDefaultHexDemographics(10, { explicitOverride: true }),
      });

      // Place a mine inside BOTH straddle1 AND Domain B's 3-mi enclave c3
      const p1 = hexToImagePoint(straddle1, cfg1, CALIBRATION);
      const dx = c3Center.x - p1.x;
      const dy = c3Center.y - p1.y;
      const len = Math.hypot(dx, dy);
      const stepPx = (CALIBRATION.pixelsPerMile / Math.sqrt(3)) * 0.45;
      const minePt = {
        x: p1.x + (dx / len) * stepPx,
        y: p1.y + (dy / len) * stepPx,
      };
      expect(getEntityHexCoord(minePt, BASE_GRID, 1, CALIBRATION)).toEqual(straddle1);
      expect(getEntityHexCoord(minePt, BASE_GRID, 3, CALIBRATION)).toEqual(c3);

      const mine = {
        ...createDefaultMineRecord({ id: 'm-straddle', x: minePt.x, y: minePt.y, depositType: 'iron' }),
        assignedFamilies: 20,
      };

      const brushReq = {
        domainId: domA.id,
        applyRural: true,
        targetRuralFamilies: 200,
        ruralMode: 'scale_existing' as const,
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier' as const,
        respectPinned: false,
      };
      const planAWithout = planDomainBigBrush({
        request: brushReq,
        domains: [domA, domB],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [],
        miningRules: MINING_RULES,
      });
      const planAWith = planDomainBigBrush({
        request: brushReq,
        domains: [domA, domB],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
        mines: [mine],
        miningRules: MINING_RULES,
      });
      // Mine is inside Domain B's 3-mi enclave, so Domain A's carrying capacity must be untouched
      const capAWithout = planAWithout.ruralSlots.reduce((s, x) => s + x.carryingCapacity, 0);
      const capAWith = planAWith.ruralSlots.reduce((s, x) => s + x.carryingCapacity, 0);
      expect(capAWith).toBeCloseTo(capAWithout, 4);
    });

    it('M-06: applyDomainBigBrush clips loneForeignHalf freeze strictly to the foreign half-polygon', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const domB = makeDomain({ id: 'dom-b', name: 'Barony B' });
      const cfg6 = gridConfigForResolution(BASE_GRID, 6);

      // Find a 3-mi hex straddling the border between 6-mi (0,0) and 6-mi (1,0)
      const p0 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
      const p1 = hexToImagePoint({ q: 1, r: 0 }, cfg6, CALIBRATION);
      const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      const border3 = getEntityHexCoord(mid, BASE_GRID, 3, CALIBRATION);
      const border3Key = hexKey(border3);

      // Domain A owns 6-mi (0,0) (populated with 400 fam) and 6-mi (1,0) (empty: 0 fam)
      // Domain B owns ONLY the 'positive' (eastern, over (1,0)) half of border3
      let territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
        { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      ]);
      territories = assignTerritoryPieces(territories, domB.id, [
        { resolution: 3, coord: border3, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
      ]);

      const layers = createEmptyMultiscaleLayers();
      layers.hexes6mi['0,0'] = makeHex(0, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(400),
      });
      layers.hexes6mi['1,0'] = makeHex(1, 0, {
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(0),
      });

      const beforeB = computeDomainDemographics(
        [domA, domB],
        territories,
        [],
        layers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domB.id)!;

      const applied = applyDomainBigBrush({
        request: {
          domainId: domA.id,
          applyRural: true,
          targetRuralFamilies: 800,
          ruralMode: 'uniform',
          applyChurchPct: false,
          targetChurchPct: 0,
          applyUrban: false,
          targetUrbanFamilies: 0,
          urbanMode: 'priority_by_tier',
          respectPinned: false,
        },
        domains: [domA, domB],
        territories,
        settlements: [],
        hexLayers: layers,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        demographicRules: DEMO_RULES,
      });

      // Domain B's frozen positive half (over empty (1,0)) must remain unchanged (~beforeB)
      // rather than inheriting half of (0,0)'s 400 families via whole-hex sampling
      const afterB = computeDomainDemographics(
        [domA, domB],
        territories,
        [],
        applied.hexLayers,
        BASE_GRID,
        CALIBRATION,
        DEMO_RULES,
      ).get(domB.id)!;
      expect(afterB.ruralFamilies).toBeCloseTo(beforeB.ruralFamilies, 0);
      expect(
        applied.hexLayers.hexes3mi[border3Key]?.demographics?.halfOverrides?.positive.ruralFamilies,
      ).toBeLessThanOrEqual(Math.ceil(beforeB.ruralFamilies) + 1);
    });
  });
});
