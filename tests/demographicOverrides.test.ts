import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  updateHexRecords,
  type HexRecord,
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

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

function makeHex(q: number, r: number, patch: Partial<HexRecord> = {}): HexRecord {
  return {
    ...createDefaultHexRecord({ q, r }),
    ...patch,
  };
}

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
  return {
    hexes6mi: reparsed.hexes6mi,
    hexes3mi: reparsed.hexes3mi,
    hexes1mi: reparsed.hexes1mi,
  };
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
        coord,
        resolution: 3,
        hexLayers: layers,
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: RULES,
      }),
    ]),
  );

  const next3mi = updateHexRecords(layers.hexes3mi, coords, (rec) => {
    const insp = inspectionByKey.get(rec.id)!;
    const prevDemo = resolveOrSeedHexDemographics(rec.demographics, insp, 3);
    return {
      ...rec,
      demographics: applyRuralProfileTransformToDemographics(
        prevDemo,
        transform,
        RULES.churchRoundingMode,
        { explicitOverride: true },
      ),
    };
  });

  return { ...layers, hexes3mi: next3mi };
}

describe('demographic override correctness (review findings #1 & #2)', () => {
  it('#1: bulk church-share edit on inherited 3-mi hexes preserves population and survives round-trip', () => {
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
          coord,
          resolution: 3,
          hexLayers: layers,
          domains: [],
          territories: [],
          baseConfig: BASE_GRID,
          calibration: CALIBRATION,
          rules: RULES,
        }).totalRuralFamilies,
      0,
    );
    expect(beforeSelectedTotal).toBeCloseTo(135, 6);

    const updated = bulkTransform3Mi(layers, selection, (profile) => {
      const temp: RuralDemographicProfile = {
        ...profile,
        churchMode: 'percent',
        churchSharePct: 10,
      };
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
            coord,
            resolution: 3,
            hexLayers: candidate,
            domains: [],
            territories: [],
            baseConfig: BASE_GRID,
            calibration: CALIBRATION,
            rules: RULES,
          }).totalRuralFamilies,
        0,
      );
      expect(afterSelectedTotal).toBeCloseTo(135, 6);

      const regional = computeRegionalDemographicsSummary(
        [],
        [],
        [],
        candidate,
        BASE_GRID,
        CALIBRATION,
        RULES,
      );
      expect(regional.ruralFamilies).toBeCloseTo(360, 6);
    }
  });

  it('#1: bulk race and serfdom presets on inherited 3-mi hexes preserve families and actually apply', () => {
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
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: reparsedFree,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: RULES,
    });
    expect(inspFree.freedomMorale.moraleModifier).toBe(2);
  });

  it('#1: bulk rural-families edit preserves inherited church/race composition and supports setting 0', () => {
    const layers = createEmptyMultiscaleLayers();
    const base6 = createDefaultHexDemographics(360);
    base6.whole.churchSharePct = 20;
    base6.whole.churchFamilies = 72;
    base6.whole.secularSerfdom = serfdomCountsFromShares({ full_serf: 50, freeholder: 50 }, 288);
    base6.whole.churchSerfdom = serfdomCountsFromShares({ freeholder: 100 }, 72);
    base6.whole.raceComposition = { humans: 0, elves: 100, dwarves: 0, halflings: 0 };
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: base6,
    });

    const selection = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];
    const inspMap = new Map(
      selection.map((coord) => [
        hexKey(coord),
        inspectHexDemographics({
          coord,
          resolution: 3,
          hexLayers: layers,
          domains: [],
          territories: [],
          baseConfig: BASE_GRID,
          calibration: CALIBRATION,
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

  it('#2: fine hex can override inherited population to zero without notes and persists across export/reimport', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      demographics: createDefaultHexDemographics(360),
    });

    const coord = { q: 0, r: 0 };
    const beforeInsp = inspectHexDemographics({
      coord,
      resolution: 3,
      hexLayers: layers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: RULES,
    });
    expect(beforeInsp.totalRuralFamilies).toBeCloseTo(90, 6);

    // User enters 0 in Rural families on the centered 3-mi hex (no note/terrain)
    const next3mi = updateHexRecords(layers.hexes3mi, [coord], (rec) => {
      const base = resolveOrSeedHexDemographics(rec.demographics, beforeInsp, 3);
      return {
        ...rec,
        demographics: applyRuralFamiliesToDemographics(base, 0, RULES.churchRoundingMode, {
          explicitOverride: true,
        }),
      };
    });
    const updatedLayers: MultiscaleHexLayers = { ...layers, hexes3mi: next3mi };

    expect(updatedLayers.hexes3mi['0,0']).toBeDefined();
    expect(updatedLayers.hexes3mi['0,0']!.demographics?.explicitOverride).toBe(true);

    for (const candidate of [updatedLayers, roundTripLayers(updatedLayers)]) {
      const insp = inspectHexDemographics({
        coord,
        resolution: 3,
        hexLayers: candidate,
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: RULES,
      });
      expect(insp.totalRuralFamilies).toBe(0);

      const regional = computeRegionalDemographicsSummary(
        [],
        [],
        [],
        candidate,
        BASE_GRID,
        CALIBRATION,
        RULES,
      );
      expect(regional.ruralFamilies).toBeCloseTo(270, 6);
    }

    // Clear-override action restores inheritance (90 on centered 3-mi hex, 360 regional)
    const cleared3mi = updateHexRecords(updatedLayers.hexes3mi, [coord], (rec) =>
      createDefaultHexRecord({ q: rec.q, r: rec.r }),
    );
    expect(cleared3mi['0,0']).toBeUndefined();
    const clearedLayers: MultiscaleHexLayers = { ...layers, hexes3mi: cleared3mi };
    expect(
      inspectHexDemographics({
        coord,
        resolution: 3,
        hexLayers: clearedLayers,
        domains: [],
        territories: [],
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: RULES,
      }).totalRuralFamilies,
    ).toBeCloseTo(90, 6);
    expect(
      computeRegionalDemographicsSummary([], [], [], clearedLayers, BASE_GRID, CALIBRATION, RULES)
        .ruralFamilies,
    ).toBeCloseTo(360, 6);
  });

  it('#2: fine hex with unrelated note + explicit zero demographics survives round-trip and can restore demographic inheritance alone', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      demographics: createDefaultHexDemographics(360),
    });
    // Fixture directly matching review #2: note keeps record alive, plain createDefaultHexDemographics(0)
    layers.hexes3mi['0,0'] = makeHex(0, 0, {
      notes: 'Cursed hollow',
      demographics: createDefaultHexDemographics(0),
    });

    const regionalBefore = computeRegionalDemographicsSummary(
      [],
      [],
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    expect(regionalBefore.ruralFamilies).toBeCloseTo(270, 6);

    const reparsed = roundTripLayers(layers);
    expect(reparsed.hexes3mi['0,0']?.notes).toBe('Cursed hollow');
    expect(reparsed.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(0);
    expect(reparsed.hexes3mi['0,0']?.demographics?.explicitOverride).toBe(true);

    const regionalAfter = computeRegionalDemographicsSummary(
      [],
      [],
      [],
      reparsed,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    expect(regionalAfter.ruralFamilies).toBeCloseTo(270, 6);

    // Clearing ONLY the demographic override restores inheritance while keeping the note
    const inherited3mi = updateHexRecords(reparsed.hexes3mi, [{ q: 0, r: 0 }], (rec) => ({
      ...rec,
      demographics: undefined,
    }));
    const restored = roundTripLayers({ ...reparsed, hexes3mi: inherited3mi });
    expect(restored.hexes3mi['0,0']?.notes).toBe('Cursed hollow');
    expect(restored.hexes3mi['0,0']?.demographics).toBeUndefined();
    expect(
      computeRegionalDemographicsSummary([], [], [], restored, BASE_GRID, CALIBRATION, RULES)
        .ruralFamilies,
    ).toBeCloseTo(360, 6);
  });

  it('#2: 6-mi base hex reset to 0 rural families with no other fields still prunes cleanly', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      demographics: createDefaultHexDemographics(100),
    });
    const insp6 = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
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
