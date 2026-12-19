import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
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
  serfdomCountsFromShares,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  inspectHexDemographics,
  resolveOrSeedHexDemographics,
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

describe('sparse zero overrides', () => {
  it('preserves inherited demographics through population edits, explicit zero and clearing', () => {
    const base = createEmptyMultiscaleLayers();
    const parent = createDefaultHexDemographics(360);
    parent.whole.churchSharePct = 20;
    parent.whole.churchFamilies = 72;
    parent.whole.raceComposition = { humans: 0, elves: 100, dwarves: 0, halflings: 0 };
    base.hexes6mi['0,0'] = makeHex(0, 0, { demographics: parent });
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
    const inherited = resolveOrSeedHexDemographics(undefined, initial, 3);
    const resized = applyRuralFamiliesToDemographics(inherited, 120, RULES.churchRoundingMode, {
      explicitOverride: true,
    });
    expect(resized.whole).toMatchObject({
      ruralFamilies: 120, churchSharePct: 20, raceComposition: { elves: 100 },
    });
    const free = applyRuralProfileTransformToDemographics(resized, profile => ({
      ...profile, secularSerfdom: serfdomCountsFromShares({ freeholder: 100 }, 96),
    }));
    expect(free.whole).toMatchObject({ ruralFamilies: 120, secularSerfdom: { freeholder: 96 } });
    for (const notes of ['', 'Cursed hollow']) {
      // A legacy zero can lack the explicit marker if another field kept its record alive.
      const edited = updateHexRecords(base.hexes3mi, [coord], (rec) => ({
        ...rec,
        notes,
        demographics: notes
          ? createDefaultHexDemographics(0)
          : applyRuralFamiliesToDemographics(
              free,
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
});
