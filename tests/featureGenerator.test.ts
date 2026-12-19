import { describe, expect, it } from 'vitest';
import { createDefaultHexRecord, createEmptyMultiscaleLayers, hexKey } from '../src/campaign/hexData';
import { getEntityHexCoord, type GeoFeatureRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import {
  planBulkOutlandsFeatureGeneration,
  planSingleHexFeatureGeneration,
  rollUniqueTerrainEncounter,
  rollValuableOrDangerousEncounter,
} from '../src/simulation/featureGenerator';
import { cell, geometry } from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

/** Deterministic stub RNG returning exact 1-based die rolls from `values` for fixed sides. */
function makeSequenceRng(sequence: Array<{ roll: number; sides: number }>): () => number {
  let idx = 0;
  return () => {
    const entry = sequence[idx] ?? { roll: 1, sides: 12 };
    idx += 1;
    // rollDie(sides, rng) computes Math.floor(rng() * sides) + 1
    return (entry.roll - 0.5) / entry.sides;
  };
}

describe('generation tables', () => {
  it('expands double rolls up to the category limit', () => {
    // 1. Valuable 12 (Double) -> rerolls (3=Fountain, 7=Ruin) -> emits BOTH Valuable features
    const rngBoth = makeSequenceRng([
      { roll: 12, sides: 12 }, // Double
      { roll: 3, sides: 12 }, // Fountain
      { roll: 7, sides: 12 }, // Ruin
      { roll: 4, sides: 20 }, // Ruin 1d20 = Castle
    ]);
    const both = rollValuableOrDangerousEncounter('valuable', rngBoth, 'unsettled');
    expect(both.map((f) => f.subtypeId)).toEqual(['valuable:fountain', 'valuable:ruin']);
    expect(both[1]!.name).toBe('Ruin (Castle)');

    // 2. Valuable 12 (Double) -> rerolls (12, 3) -> discards BOTH and rolls 1x Unique (6=Magical Resource)
    const rngEscalate = makeSequenceRng([
      { roll: 12, sides: 12 }, // Double
      { roll: 12, sides: 12 }, // reroll 1 = 12 -> triggers Unique escalation!
      { roll: 3, sides: 12 }, // reroll 2 = 3 (must be discarded per JJ p. 64!)
      { roll: 6, sides: 12 }, // Unique 1d12 = 6 (Magical Resource)
      { roll: 3, sides: 6 },
      { roll: 4, sides: 6 },
      { roll: 5, sides: 6 }, // 3d6 = 12 => 12,000 gp
    ]);
    const escalated = rollValuableOrDangerousEncounter('valuable', rngEscalate, 'unsettled');
    expect(escalated.length).toBe(1);
    expect(escalated[0]!.category).toBe('unique');
    expect(escalated[0]!.subtypeId).toBe('unique:magical_resource');
    expect(escalated[0]!.name).toContain('12,000 gp');

    // 3. Dangerous 12 (Double) -> rerolls (5, 12) -> discards BOTH and rolls 1x Unique (9=Portal)
    const rngDangEsc = makeSequenceRng([
      { roll: 12, sides: 12 },
      { roll: 5, sides: 12 },
      { roll: 12, sides: 12 },
      { roll: 9, sides: 12 }, // Portal
    ]);
    const dangEsc = rollValuableOrDangerousEncounter('dangerous', rngDangEsc, 'unsettled');
    expect(dangEsc.map((f) => f.subtypeId)).toEqual(['unique:portal']);
    const rng = makeSequenceRng([
      { roll: 12, sides: 12 }, // Unique Double
      { roll: 12, sides: 12 }, // ignored
      { roll: 8, sides: 12 }, // Place of Power
      { roll: 12, sides: 12 }, // ignored
      { roll: 9, sides: 12 }, // Portal
      { roll: 1, sides: 10 }, // Sinkhole of Evil
      { roll: 12, sides: 12 }, // Major/Supreme trigger
      { roll: 12, sides: 12 }, // Supreme!
    ]);
    const uniqueDouble = rollUniqueTerrainEncounter(rng, 'unsettled');
    expect(uniqueDouble.length).toBe(2);
    expect(uniqueDouble.map((f) => f.subtypeId)).toEqual(['unique:place_of_power', 'unique:portal']);
    expect(uniqueDouble[0]!.name).toBe('Supreme Place of Power (Sinkhole of Evil)');
  });
});

describe('map generation', () => {
  it('skips protected cells during bulk generation', () => {
    const domCiv = sanitizeDomainRecord(
      { id: 'dom-civ', name: 'Crownlands', classification: 'civilized' },
      '#3e78b2',
    );
    const domOut = sanitizeDomainRecord(
      { id: 'dom-out', name: 'Frontier March', classification: 'outlands' },
      '#888844',
    );

    const layers = createEmptyMultiscaleLayers();
    // (0,0): civilized hex -> MUST BE SKIPPED
    layers.hexes6mi['0,0'] = { ...createDefaultHexRecord({ q: 0, r: 0 }), civilized: true, terrain: 'farmland' };
    // (1,0): water outland hex -> MUST BE SKIPPED when skipWaterHexes = true
    layers.hexes6mi['1,0'] = { ...createDefaultHexRecord({ q: 1, r: 0 }), civilized: false, terrain: 'water' };
    // (2,0): forest outland hex WITH an existing feature -> MUST BE SKIPPED (non-destructive!)
    layers.hexes6mi['2,0'] = { ...createDefaultHexRecord({ q: 2, r: 0 }), civilized: false, terrain: 'forest' };
    // (3,0): empty hills outland hex -> ELIGIBLE
    layers.hexes6mi['3,0'] = { ...createDefaultHexRecord({ q: 3, r: 0 }), civilized: false, terrain: 'hills' };
    // (4,0): empty mountains outland hex claimed by Outlands domain -> ELIGIBLE under unsettled_full, skipped under jj_unclaimed_only
    layers.hexes6mi['4,0'] = {
      ...createDefaultHexRecord({ q: 4, r: 0 }),
      civilized: false,
      terrain: 'mountains',
    };

    let territories = assignTerritoryPieces([], 'dom-civ', [cell(6)]);
    territories = assignTerritoryPieces(territories, 'dom-out', [cell(6, 4)]);

    const ptExisting = hexToImagePoint({ q: 2, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const existingFeature: GeoFeatureRecord = {
      id: 'ftr-manual-keep',
      name: 'Ancient Watchtower',
      category: 'valuable',
      subtypeId: 'valuable:ruin',
      subtypeLabel: 'Ruin',
      x: ptExisting.x,
      y: ptExisting.y,
      customColor: '#d4af37',
      tags: ['hand-placed'],
      notes: 'Do not overwrite',
    };

    const plan = planBulkOutlandsFeatureGeneration({
      ...geometry,
      request: {
        seed: 'outland-bulk-1',
        scope: 'edited_outlands',
        includeLairs: true,
        claimedPolicy: 'unsettled_full',
        skipWaterHexes: true,
      },
      imageSize: { width: 5800, height: 6200 },
      hexLayers: layers,
      existingFeatures: [existingFeature],
      domains: [domCiv, domOut],
      territories,
    });

    expect(plan).toMatchObject({
      candidateHexCount: 5,
      skippedCivilizedCount: 1,
      skippedWaterCount: 1,
      skippedExistingCount: 1,
      eligibleOutlandHexCount: 2,
      stockedHexCount: 2,
    });
    expect(plan.featuresToCreate.length).toBeGreaterThanOrEqual(3); // hills >=1, mountains >=2

    // Every generated feature is in (3,0) or (4,0), NEVER in (0,0), (1,0), or (2,0)
    for (const f of plan.featuresToCreate) {
      const c = getEntityHexCoord(f, ARRAT_DEFAULT_HEX_GRID, 6, ARRAT_DEFAULT_CALIBRATION);
      expect(['3,0', '4,0']).toContain(hexKey(c));
    }

    // Re-running with existing + newly created features produces 0 new features (strictly idempotent / non-destructive!)
    const secondRun = planBulkOutlandsFeatureGeneration({
      ...geometry,
      request: {
        seed: 'outland-bulk-1',
        scope: 'edited_outlands',
        includeLairs: true,
        claimedPolicy: 'unsettled_full',
        skipWaterHexes: true,
      },
      imageSize: { width: 5800, height: 6200 },
      hexLayers: layers,
      existingFeatures: [existingFeature, ...plan.featuresToCreate],
      domains: [domCiv, domOut],
      territories,
    });
    expect(secondRun.featuresToCreate.length).toBe(0);
    expect(secondRun.skippedExistingCount).toBe(3);

    // jj_unclaimed_only policy skips (4,0) claimed by Outlands domain and stocks only (3,0)
    const unclaimedOnly = planBulkOutlandsFeatureGeneration({
      ...geometry,
      request: {
        seed: 'outland-bulk-1',
        scope: 'edited_outlands',
        includeLairs: true,
        claimedPolicy: 'jj_unclaimed_only',
        skipWaterHexes: true,
      },
      imageSize: { width: 5800, height: 6200 },
      hexLayers: layers,
      existingFeatures: [existingFeature],
      domains: [domCiv, domOut],
      territories,
    });
    expect(unclaimedOnly.skippedClaimedCount).toBe(1);
    expect(unclaimedOnly.eligibleOutlandHexCount).toBe(1);
  });

  it('keeps generated markers inside edge hexes and avoids existing IDs on regeneration', () => {
    const coord = { q: 0, r: 0 };
    const imageSize = { width: 200, height: 160 };
    for (const orientation of ['flat-top', 'pointy-top'] as const) {
      for (const [originX, originY, resolution] of [[0, 0, 1], [200, 160, 1], [-50, 80, 6]] as const) {
        const baseConfig = { ...BASE_GRID, orientation, originX, originY };
        const calibration = resolution === 1 ? { pixelsPerMile: 3 } : CALIBRATION;
        const params = {
          baseConfig, calibration, imageSize, hexLayers: createEmptyMultiscaleLayers(),
          existingFeatures: [], domains: [], territories: [],
          request: {
            coord, resolution, seed: 'edge', mode: 'single_feature' as const,
            includeLairs: true, claimedPolicy: 'unsettled_full' as const,
          },
        };
        const first = planSingleHexFeatureGeneration(params);
        expect(first.features.length).toBeGreaterThan(0);
        const existingFeatures = first.features.flatMap(f =>
          ['', '-1', '-2'].map(suffix => ({ ...f, id: f.id + suffix, x: 9999, y: 9999 })));
        const second = planSingleHexFeatureGeneration({ ...params, existingFeatures });
        expect(second.features).toHaveLength(first.features.length);
        const ids = [...existingFeatures, ...second.features].map(f => f.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const feature of second.features) {
          expect(feature.x >= 0 && feature.x <= imageSize.width).toBe(true);
          expect(feature.y >= 0 && feature.y <= imageSize.height).toBe(true);
          expect(getEntityHexCoord(feature, baseConfig, resolution, calibration)).toEqual(coord);
        }
      }
    }
  });
});
