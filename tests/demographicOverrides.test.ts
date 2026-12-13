import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  updateHexRecords,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  applyRuralFamiliesToDemographics,
  applyRuralProfileTransformToDemographics,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  inspectHexDemographics,
  resolveChurchSplit,
  resolveOrSeedHexDemographics,
  serfdomCountsFromShares,
  type RuralDemographicProfile,
} from '../src/simulation/demographics';
import { arratGrid, geometry, makeHex } from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

function roundTripLayers(layers: MultiscaleHexLayers): MultiscaleHexLayers {
  const doc = createInitialCampaignDocument({
    grid: BASE_GRID,
    calibration: CALIBRATION,
    hexes6mi: layers.hexes6mi,
    hexes3mi: layers.hexes3mi,
    hexes1mi: layers.hexes1mi,
    demographicRules: RULES,
  });
  const reparsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
  return { hexes6mi: reparsed.hexes6mi, hexes3mi: reparsed.hexes3mi, hexes1mi: reparsed.hexes1mi };
}

function bulkTransform3Mi(
  layers: MultiscaleHexLayers,
  coords: readonly { q: number; r: number }[],
  transform: (profile: RuralDemographicProfile) => RuralDemographicProfile,
): MultiscaleHexLayers {
  const inspectionByKey = new Map(
    coords.map((coord) => [
      hexKey(coord),
      inspectHexDemographics({
        ...geometry,
        coord,
        resolution: 3,
        hexLayers: layers,
        domains: [],
        territories: [],
        rules: RULES,
      }),
    ]),
  );

  const next3mi = updateHexRecords(layers.hexes3mi, coords, (rec) => {
    const insp = inspectionByKey.get(rec.id)!;
    const prevDemo = resolveOrSeedHexDemographics(rec.demographics, insp, 3);
    return {
      ...rec,
      demographics: applyRuralProfileTransformToDemographics(prevDemo, transform, RULES.churchRoundingMode, {
        explicitOverride: true,
      }),
    };
  });

  return { ...layers, hexes3mi: next3mi };
}

describe('bulk demographic edits', () => {
  it('changes inherited church share without moving families', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(360),
    });

    // Centered (0,0) inherits 90 (1/4 of 360); straddling (1,0) inherits 45 (1/8 of 360) -> 135 total
    const selection = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];
    const beforeSelectedTotal = selection.reduce(
      (sum, coord) =>
        sum +
        inspectHexDemographics({
          ...geometry,
          coord,
          resolution: 3,
          hexLayers: layers,
          domains: [],
          territories: [],
          rules: RULES,
        }).totalRuralFamilies,
      0,
    );
    expect(beforeSelectedTotal).toBeCloseTo(135, 6);

    const updated = bulkTransform3Mi(layers, selection, (profile) => {
      const temp: RuralDemographicProfile = { ...profile, churchMode: 'percent', churchSharePct: 10 };
      const split = resolveChurchSplit(temp, RULES.churchRoundingMode);
      return {
        ...temp,
        churchFamilies: split.churchFamilies,
        secularSerfdom: split.secularSerfdom,
        churchSerfdom: split.churchSerfdom,
      };
    });

    expect(updated.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(90);
    expect(updated.hexes3mi['0,0']?.demographics?.whole.churchSharePct).toBe(10);
    expect(updated.hexes3mi['0,0']?.demographics?.whole.churchFamilies).toBe(9);
    expect(updated.hexes3mi['1,0']?.demographics?.whole.ruralFamilies).toBe(45);
    expect(updated.hexes3mi['1,0']?.demographics?.whole.churchSharePct).toBe(10);
    expect(updated.hexes3mi['1,0']?.demographics?.whole.churchFamilies).toBe(5);

    for (const candidate of [updated, roundTripLayers(updated)]) {
      const afterSelectedTotal = selection.reduce(
        (sum, coord) =>
          sum +
          inspectHexDemographics({
            ...geometry,
            coord,
            resolution: 3,
            hexLayers: candidate,
            domains: [],
            territories: [],
            rules: RULES,
          }).totalRuralFamilies,
        0,
      );
      expect(afterSelectedTotal).toBeCloseTo(135, 6);

      const regional = computeRegionalDemographicsSummary([], [], [], candidate, ...arratGrid, RULES);
      expect(regional.ruralFamilies).toBeCloseTo(360, 6);
    }
  });

  it('preserves totals when changing race and serfdom', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(360),
    });
    const selection = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];

    const withElves = bulkTransform3Mi(layers, selection, (profile) => ({
      ...profile,
      raceComposition: { humans: 0, elves: 100, dwarves: 0, halflings: 0 },
    }));
    const reparsedElves = roundTripLayers(withElves);
    expect(reparsedElves.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(90);
    expect(reparsedElves.hexes3mi['1,0']?.demographics?.whole.ruralFamilies).toBe(45);
    expect(reparsedElves.hexes3mi['0,0']?.demographics?.whole.raceComposition.elves).toBe(100);

    const withFreeholders = bulkTransform3Mi(layers, selection, (profile) => {
      const split = resolveChurchSplit(profile, RULES.churchRoundingMode);
      return {
        ...profile,
        secularSerfdom: serfdomCountsFromShares({ freeholder: 100 }, split.secularFamilies),
        churchSerfdom: serfdomCountsFromShares({ freeholder: 100 }, split.churchFamilies),
      };
    });
    const reparsedFree = roundTripLayers(withFreeholders);
    expect(reparsedFree.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(90);
    expect(reparsedFree.hexes3mi['0,0']?.demographics?.whole.secularSerfdom.freeholder).toBe(90);
    expect(reparsedFree.hexes3mi['1,0']?.demographics?.whole.ruralFamilies).toBe(45);
    expect(reparsedFree.hexes3mi['1,0']?.demographics?.whole.secularSerfdom.freeholder).toBe(45);
    const inspFree = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: reparsedFree,
      domains: [],
      territories: [],
      rules: RULES,
    });
    expect(inspFree.freedomMorale.moraleModifier).toBe(2);
  });

  it('keeps church and ancestry when updating inherited counts', () => {
    const layers = createEmptyMultiscaleLayers();
    const base6 = createDefaultHexDemographics(360);
    base6.whole.churchSharePct = 20;
    base6.whole.churchFamilies = 72;
    base6.whole.secularSerfdom = serfdomCountsFromShares({ full_serf: 50, freeholder: 50 }, 288);
    base6.whole.churchSerfdom = serfdomCountsFromShares({ freeholder: 100 }, 72);
    base6.whole.raceComposition = { humans: 0, elves: 100, dwarves: 0, halflings: 0 };
    layers.hexes6mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'farmland', demographics: base6 });

    const selection = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];
    const inspMap = new Map(
      selection.map((coord) => [
        hexKey(coord),
        inspectHexDemographics({
          ...geometry,
          coord,
          resolution: 3,
          hexLayers: layers,
          domains: [],
          territories: [],
          rules: RULES,
        }),
      ]),
    );

    const set120 = updateHexRecords(layers.hexes3mi, selection, (rec) => {
      const prev = resolveOrSeedHexDemographics(rec.demographics, inspMap.get(rec.id)!, 3);
      return {
        ...rec,
        demographics: applyRuralFamiliesToDemographics(prev, 120, RULES.churchRoundingMode, {
          explicitOverride: true,
        }),
      };
    });
    expect(set120['0,0']?.demographics?.whole.ruralFamilies).toBe(120);
    expect(set120['0,0']?.demographics?.whole.churchSharePct).toBe(20);
    expect(set120['0,0']?.demographics?.whole.raceComposition.elves).toBe(100);

    const setZero = updateHexRecords(layers.hexes3mi, selection, (rec) => {
      const prev = resolveOrSeedHexDemographics(rec.demographics, inspMap.get(rec.id)!, 3);
      return {
        ...rec,
        demographics: applyRuralFamiliesToDemographics(prev, 0, RULES.churchRoundingMode, {
          explicitOverride: true,
        }),
      };
    });
    const reparsedZero = roundTripLayers({ ...layers, hexes3mi: setZero });
    expect(reparsedZero.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(0);
    expect(reparsedZero.hexes3mi['0,0']?.demographics?.explicitOverride).toBe(true);
    expect(reparsedZero.hexes3mi['1,0']?.demographics?.whole.ruralFamilies).toBe(0);
  });
});

describe('sparse zero overrides', () => {
  it('distinguishes an explicit zero from inheritance with or without a note', () => {
    const base = createEmptyMultiscaleLayers();
    base.hexes6mi['0,0'] = makeHex(0, 0, { demographics: createDefaultHexDemographics(360) });
    const coord = { q: 0, r: 0 };
    const inspect = (hexLayers: MultiscaleHexLayers) =>
      inspectHexDemographics({
        ...geometry,
        coord,
        resolution: 3,
        hexLayers,
        domains: [],
        territories: [],
        rules: RULES,
      });
    const regional = (layers: MultiscaleHexLayers) =>
      computeRegionalDemographicsSummary([], [], [], layers, ...arratGrid, RULES).ruralFamilies;
    const initial = inspect(base);
    expect(initial.totalRuralFamilies).toBeCloseTo(90, 6);
    for (const notes of ['', 'Cursed hollow']) {
      // A legacy zero can lack the explicit marker if another field kept its record alive.
      const edited = updateHexRecords(base.hexes3mi, [coord], (rec) => ({
        ...rec,
        notes,
        demographics: notes
          ? createDefaultHexDemographics(0)
          : applyRuralFamiliesToDemographics(
              resolveOrSeedHexDemographics(rec.demographics, initial, 3),
              0,
              RULES.churchRoundingMode,
              { explicitOverride: true },
            ),
      }));
      const changed = { ...base, hexes3mi: edited };
      const saved = roundTripLayers(changed);
      if (!notes) expect(edited['0,0']?.demographics?.explicitOverride).toBe(true);
      expect(saved.hexes3mi['0,0']).toMatchObject({
        notes,
        demographics: { explicitOverride: true, whole: { ruralFamilies: 0 } },
      });
      for (const layers of [changed, saved]) {
        expect(inspect(layers).totalRuralFamilies).toBe(0);
        expect(regional(layers)).toBeCloseTo(270, 6);
      }
      const cleared = updateHexRecords(saved.hexes3mi, [coord], (rec) =>
        notes ? { ...rec, demographics: undefined } : createDefaultHexRecord(coord),
      );
      if (!notes) expect(cleared['0,0']).toBeUndefined();
      const restored = roundTripLayers({ ...base, hexes3mi: cleared });
      if (notes) expect(restored.hexes3mi['0,0']?.notes).toBe(notes);
      expect(restored.hexes3mi['0,0']?.demographics).toBeUndefined();
      expect(inspect(restored).totalRuralFamilies).toBeCloseTo(90, 6);
      expect(regional(restored)).toBeCloseTo(360, 6);
    }
  });

  it('prunes an empty base cell', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { demographics: createDefaultHexDemographics(100) });
    const insp6 = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layers,
      domains: [],
      territories: [],
      rules: RULES,
    });
    const next6 = updateHexRecords(layers.hexes6mi, [{ q: 0, r: 0 }], (rec) => {
      const base = resolveOrSeedHexDemographics(rec.demographics, insp6, 6);
      return {
        ...rec,
        demographics: applyRuralFamiliesToDemographics(base, 0, RULES.churchRoundingMode, {
          explicitOverride: false,
        }),
      };
    });
    expect(next6['0,0']).toBeUndefined();
  });
});
