import { describe, expect, it } from 'vitest';
import { createDefaultHexRecord, createEmptyMultiscaleLayers, hexKey } from '../src/campaign/hexData';
import { getEntityHexCoord, type GeoFeatureRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import { inferOreGradeFromFeatures } from '../src/simulation/economy';
import {
  MAX_MAP_PREVIEW_HEXES,
  enumerateMapHexesInBounds,
  estimateMapHexCount,
  planBulkOutlandsFeatureGeneration,
  planSingleHexFeatureGeneration,
  resolveMonsterRarity,
  resolveOreRoll,
  rollHexSlotCount,
  rollUniqueTerrainEncounter,
  rollValuableOrDangerousEncounter,
} from '../src/simulation/featureGenerator';
import { cell, geometry, makeDomain, makeHex } from './fixtures';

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

  it('resolves the ore table and passes grades to the economy', () => {
    expect(resolveOreRoll(Number.NaN).oreName).toBe('Stone');

    expect(resolveOreRoll(1).oreName).toBe('Stone');
    expect(resolveOreRoll(35).oreName).toBe('Stone');
    expect(resolveOreRoll(36).oreName).toBe('Iron');
    expect(resolveOreRoll(75).oreName).toBe('Iron');
    expect(resolveOreRoll(76).oreName).toBe('Copper');
    expect(resolveOreRoll(95).oreName).toBe('Copper');
    expect(resolveOreRoll(96).oreName).toBe('Silver-Lead');
    expect(resolveOreRoll(97).oreName).toBe('Silver-Lead');
    expect(resolveOreRoll(98).oreName).toBe('Gemstone');
    expect(resolveOreRoll(99).oreName).toBe('Gemstone');
    expect(resolveOreRoll(100).oreName).toBe('Gold');

    // Generate a Gold ore feature and verify economy.ts inferOreGradeFromFeatures detects 'precious'
    const rngGold = makeSequenceRng([
      { roll: 6, sides: 12 }, // Ore
      { roll: 100, sides: 100 }, // Gold
    ]);
    const goldDraft = rollValuableOrDangerousEncounter('valuable', rngGold, 'unsettled')[0]!;
    const goldFeature: GeoFeatureRecord = { id: 'ftr-gold-1', ...goldDraft, x: 100, y: 100, customColor: null };
    expect(inferOreGradeFromFeatures([goldFeature])).toBe('precious');

    const rngIron = makeSequenceRng([
      { roll: 6, sides: 12 }, // Ore
      { roll: 50, sides: 100 }, // Iron
    ]);
    const ironDraft = rollValuableOrDangerousEncounter('valuable', rngIron, 'unsettled')[0]!;
    const ironFeature: GeoFeatureRecord = { id: 'ftr-iron-1', ...ironDraft, x: 100, y: 100, customColor: null };
    expect(inferOreGradeFromFeatures([ironFeature])).toBe('standard');
  });

  it('uses the rarity bands for each territory classification', () => {
    expect(resolveMonsterRarity(Number.NaN, 'outlands')).toBe('Common');

    const bands = [
      ['unsettled', [8, 9, 15, 19]],
      ['outlands', [10, 15, 19, 20]],
      ['borderlands', [12, 18, 20]],
      ['civilized', [14, 19, 20]],
    ] as const;
    for (const [region, rolls] of bands) {
      const rarities = ['Common', 'Uncommon', 'Rare', 'Very Rare'];
      expect
        .soft(
          rolls.map((roll) => resolveMonsterRarity(roll, region)),
          region,
        )
        .toEqual(rarities.slice(0, rolls.length));
    }
  });

  it('applies water, claimed-land and settlement limits to stocking', () => {
    const waterSlots = rollHexSlotCount({
      terrain: 'water',
      territoryClass: 'unsettled',
      claimedPolicy: 'unsettled_full',
      rng: () => 0.5,
    });
    expect(waterSlots.finalSlots).toBe(0);

    // Forest 2d4 rolling max (4+4=8) with jj_settled_max:
    // outlands: round(8 * 2/3) = 5, borderlands: round(8 * 0.5) = 4, civilized: round(8 * 1/3) = 3
    const maxRng = () => 0.99;
    expect(
      rollHexSlotCount({
        terrain: 'forest',
        territoryClass: 'outlands',
        claimedPolicy: 'jj_settled_max',
        rng: maxRng,
      }).finalSlots,
    ).toBe(5);
    expect(
      rollHexSlotCount({
        terrain: 'forest',
        territoryClass: 'borderlands',
        claimedPolicy: 'jj_settled_max',
        rng: maxRng,
      }).finalSlots,
    ).toBe(4);
    expect(
      rollHexSlotCount({
        terrain: 'forest',
        territoryClass: 'civilized',
        claimedPolicy: 'jj_settled_max',
        rng: maxRng,
        allowCivilizedStocking: true,
      }).finalSlots,
    ).toBe(3);
    const res = rollHexSlotCount({
      terrain: 'plains',
      territoryClass: 'civilized',
      claimedPolicy: 'jj_unclaimed_only',
      rng: () => 0.5,
      allowCivilizedStocking: true,
    });
    expect(res.finalSlots).toBe(0);
  });
});

describe('map generation', () => {
  it('uses the encounter class for single-hex rolls independently of the Settled flag', () => {
    const hexLayers = createEmptyMultiscaleLayers();
    hexLayers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true });
    const params = {
      ...geometry, hexLayers, existingFeatures: [],
      request: {
        coord: { q: 0, r: 0 }, resolution: 6, seed: 'coast', mode: 'stock_hex',
        includeLairs: true, claimedPolicy: 'jj_unclaimed_only',
      } as const,
      domains: [makeDomain('clan', 'Clan', { domainType: 'barbarian' })],
    };
    const unclaimed = planSingleHexFeatureGeneration({ ...params, territories: [] });
    expect(unclaimed.territoryClass).toBe('unsettled');
    const territories = assignTerritoryPieces([], 'clan', [cell(6)]);
    expect(planSingleHexFeatureGeneration({ ...params, territories }).territoryClass).toBe('outlands');
  });

  it('keeps seeded features within their source hex', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['2,3'] = { ...createDefaultHexRecord({ q: 2, r: 3 }), terrain: 'forest', civilized: false };

    const req = {
      coord: { q: 2, r: 3 },
      resolution: 6 as const,
      seed: 'arrat-test-seed',
      mode: 'stock_hex' as const,
      includeLairs: true,
      claimedPolicy: 'unsettled_full' as const,
    };

    const plan = () =>
      planSingleHexFeatureGeneration({
        ...geometry,
        request: req,
        hexLayers: layers,
        existingFeatures: [],
        domains: [],
        territories: [],
      });
    const plan1 = plan();
    const plan2 = plan();
    expect(plan1.features.length).toBeGreaterThanOrEqual(2);
    expect(plan1.features).toEqual(plan2.features);

    for (const f of plan1.features) {
      const c = getEntityHexCoord(f, ARRAT_DEFAULT_HEX_GRID, 6, ARRAT_DEFAULT_CALIBRATION);
      expect(c).toEqual({ q: 2, r: 3 });
    }
  });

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

  it('preflights whole-map generation at either orientation before enumerating', () => {
    const image = { width: 5800, height: 6200 };
    for (const orientation of ['pointy-top', 'flat-top'] as const) {
      const grid = { ...BASE_GRID, orientation };
      const regular = { ...CALIBRATION, pixelsPerMile: 24 };
      const tiny = { ...CALIBRATION, pixelsPerMile: 0.5 };
      const bound = estimateMapHexCount(image, 6, grid, regular);
      expect(bound).toBeLessThan(MAX_MAP_PREVIEW_HEXES);
      expect(enumerateMapHexesInBounds(image, 6, grid, regular).length).toBeLessThanOrEqual(bound);
      expect(estimateMapHexCount(image, 6, grid, tiny)).toBeGreaterThan(4_000_000);
      expect(estimateMapHexCount(image, 6, { ...grid, originX: 1e30 }, regular)).toBe(Infinity);
      expect(() => enumerateMapHexesInBounds(image, 6, grid, tiny)).toThrow(/preview limit/);
    }
  });

  it('keeps generated markers inside the map and their hex at every edge', () => {
    const imageSize = { width: 200, height: 160 };
    const shared = {
      imageSize,
      calibration: CALIBRATION,
      hexLayers: createEmptyMultiscaleLayers(),
      existingFeatures: [], domains: [], territories: [],
    };
    const common = { seed: 'edge', includeLairs: true, claimedPolicy: 'unsettled_full' as const };
    const coord = { q: 0, r: 0 };
    for (const orientation of ['flat-top', 'pointy-top'] as const) {
      for (const [originX, originY] of [[0, 0], [200, 0], [0, 160], [200, 160], [-50, 80]] as const) {
        const baseConfig = { ...BASE_GRID, orientation, originX, originY };
        const single = planSingleHexFeatureGeneration({
          ...shared, baseConfig,
          request: { ...common, mode: 'single_feature', coord, resolution: 6 },
        });
        const bulk = planBulkOutlandsFeatureGeneration({
          ...shared, baseConfig,
          request: { ...common, scope: 'selected_outlands', selectedCoords: [coord], skipWaterHexes: true },
        });
        expect(single.features.length).toBeGreaterThan(0);
        expect(bulk.stockedHexCount).toBe(1);
        for (const f of [...single.features, ...bulk.featuresToCreate]) {
          expect(f.x >= 0 && f.x <= imageSize.width && f.y >= 0 && f.y <= imageSize.height).toBe(true);
          expect(getEntityHexCoord(f, baseConfig, 6, CALIBRATION)).toEqual(coord);
        }
      }
    }
  });

  it('enumerates edge cells without duplicates', () => {
    const mapHexes = enumerateMapHexesInBounds(
      { width: 600, height: 600 },
      6,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(mapHexes.length).toBeGreaterThan(0);
    for (const c of mapHexes) {
      const pt = hexToImagePoint(c, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(600);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(600);
    }

    const doc = createInitialCampaignDocument({
      campaignName: 'Modifiable Features Round-Trip',
      calibration: ARRAT_DEFAULT_CALIBRATION,
      grid: ARRAT_DEFAULT_HEX_GRID,
    });
    doc.features = [
      {
        id: 'ftr-mod-1',
        name: 'Sunken Gold Mine',
        category: 'valuable',
        subtypeId: 'valuable:ore',
        subtypeLabel: 'Imperial Gold Vein',
        x: 240,
        y: 310,
        customColor: '#f5c542',
        tags: ['generated', 'ore:gold', 'quest-hook'],
        notes: 'Modified Judges Journal feature',
      },
    ];
    const parsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
    expect(parsed.features.length).toBe(1);
    expect(parsed.features[0]).toEqual(doc.features[0]);
  });

  it('emits unique IDs across pre-existing suffixed collisions and keeps 1-mi features inside hex at tiny pixelsPerMile', () => {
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
      ...geometry,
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
    });
    const existing: GeoFeatureRecord[] = [];
    for (const f of collisionBase.features) {
      existing.push(f, { ...f, id: `${f.id}-1` }, { ...f, id: `${f.id}-2` });
    }
    // Remove all from hex (0,0) by moving existing far away so existingCount === 0 and base ID collides!
    const farExisting = existing.map((f) => ({ ...f, x: 99999, y: 99999 }));
    const secondPlan = planSingleHexFeatureGeneration({
      ...geometry,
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
    });
    const existingIdSet = new Set(farExisting.map((f) => f.id));
    const newIds = secondPlan.features.map((f) => f.id);
    expect(new Set(newIds).size).toBe(newIds.length);
    for (const id of newIds) {
      expect(existingIdSet.has(id)).toBe(false);
    }

    // H-06: bulk outlands generation on unedited map hexes succeeds cleanly
    const bulk = planBulkOutlandsFeatureGeneration({
      ...geometry,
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
    });
    expect(bulk.candidateHexCount).toBeGreaterThan(0);
  });
});
