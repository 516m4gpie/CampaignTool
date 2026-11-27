import { describe, expect, it } from 'vitest';
import { TERRAIN_CATALOG, isTerrainType } from '../src/campaign/hexData';
import {
  FEATURE_PRESET_CATALOG,
  SETTLEMENT_TYPE_BY_ID,
  classifySettlementByFamilies,
  computeSettlementUrbanRevenue,
  getEntityHexCoord,
  getFeatureDisplayColor,
  getFeaturePresetsForCategory,
  getFeaturesInHex,
  getSettlementsInHex,
  mergeRecognizedSettlements,
  type CustomFeatureTemplate,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  ARRAT_RECOGNIZED_SETTLEMENTS,
  ARRAT_REFERENCE_HEIGHT,
  ARRAT_REFERENCE_WIDTH,
  detectRedLabelClustersFromRgba,
  matchClustersToSettlementCandidates,
} from '../src/geometry/settlementDetector';

describe('Stage 5 ACKS II settlement types, market classes, and urban revenue (RR p. 352)', () => {
  it('classifies urban family thresholds accurately across all canonical ACKS II tiers', () => {
    expect(classifySettlementByFamilies(-10)).toBe('hamlet');
    expect(classifySettlementByFamilies(Number.NaN)).toBe('hamlet');
    expect(classifySettlementByFamilies(0)).toBe('hamlet');
    expect(classifySettlementByFamilies(74)).toBe('hamlet');
    expect(classifySettlementByFamilies(75)).toBe('small_village');
    expect(classifySettlementByFamilies(99)).toBe('small_village');
    expect(classifySettlementByFamilies(100)).toBe('village');
    expect(classifySettlementByFamilies(249)).toBe('village');
    expect(classifySettlementByFamilies(250)).toBe('large_village');
    expect(classifySettlementByFamilies(499)).toBe('large_village');
    expect(classifySettlementByFamilies(500)).toBe('small_town');
    expect(classifySettlementByFamilies(624)).toBe('small_town');
    expect(classifySettlementByFamilies(625)).toBe('large_town');
    expect(classifySettlementByFamilies(1249)).toBe('large_town');
    expect(classifySettlementByFamilies(1250)).toBe('small_city');
    expect(classifySettlementByFamilies(2499)).toBe('small_city');
    expect(classifySettlementByFamilies(2500)).toBe('city');
    expect(classifySettlementByFamilies(4999)).toBe('city');
    expect(classifySettlementByFamilies(5000)).toBe('large_city');
    expect(classifySettlementByFamilies(19999)).toBe('large_city');
    expect(classifySettlementByFamilies(20000)).toBe('metropolis');

    // Domain classification radius projection threshold (>= 625 fam: Large Town+)
    expect(SETTLEMENT_TYPE_BY_ID.small_town.projectsDomainClassRadius).toBe(false);
    expect(SETTLEMENT_TYPE_BY_ID.large_town.projectsDomainClassRadius).toBe(true);
  });

  it('computes exact baseline urban revenue, <75 hamlet dissolution, and GM market class overrides', () => {
    // Standalone Hamlet (<75 fam) dissolves -> 0 gp urban revenue
    const hamletRev = computeSettlementUrbanRevenue({
      settlementType: 'hamlet',
      urbanFamilies: 74,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(hamletRev.grossMonthlyGp).toBe(0);
    expect(hamletRev.netMonthlyGp).toBe(0);
    expect(hamletRev.strongholdOnlyWarning).toBe(true);
    expect(hamletRev.dissolvesBelowThreshold).toBe(true);

    // Small Village at 75 fam -> Class VI, 1.0 gp/fam trade, 150 gp/mo net
    const svRev = computeSettlementUrbanRevenue({
      settlementType: 'small_village',
      urbanFamilies: 75,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(svRev.effectiveMarketClass).toBe('VI');
    expect(svRev.tradeRatePerFamilyGp).toBe(1.0);
    expect(svRev.grossMonthlyGp).toBe(525);
    expect(svRev.expensesMonthlyGp).toBe(375);
    expect(svRev.netMonthlyGp).toBe(150);

    // Brod vector: 250 fam -> Large Village, Class V, 1.5 gp/fam trade, 625 gp/mo net
    const brodRev = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(brodRev.effectiveMarketClass).toBe('V');
    expect(brodRev.tradeRatePerFamilyGp).toBe(1.5);
    expect(brodRev.netMonthlyGp).toBe(625);

    // SP GM override vector: 2,600 fam City overridden to Class II -> 2.0 gp/fam trade (5,200 gp trade, 7,800 gp net)
    const spRev = computeSettlementUrbanRevenue({
      settlementType: 'city',
      urbanFamilies: 2600,
      marketClassOverride: 'II',
      isFortified: true,
    });
    expect(spRev.effectiveMarketClass).toBe('II');
    expect(spRev.isMarketClassOverridden).toBe(true);
    expect(spRev.tradeRatePerFamilyGp).toBe(2.0);
    expect(spRev.grossMonthlyGp).toBe(2600 * 8);
    expect(spRev.netMonthlyGp).toBe(2600 * 3);

    // Metropolis at 20,000 fam -> Class I, 2.5 gp/fam trade, 70,000 gp/mo net
    const metroRev = computeSettlementUrbanRevenue({
      settlementType: 'metropolis',
      urbanFamilies: 20000,
      marketClassOverride: null,
      isFortified: true,
    });
    expect(metroRev.effectiveMarketClass).toBe('I');
    expect(metroRev.netMonthlyGp).toBe(70000);
  });
});

describe('Stage 5 Judges Journal geographical features vs. ACKS II hex terrain types', () => {
  it('provides all 11 Valuable, 11 Unique, 11 Dangerous, and Lair feature presets plus custom templates', () => {
    expect(getFeaturePresetsForCategory('valuable')).toHaveLength(11);
    expect(getFeaturePresetsForCategory('unique')).toHaveLength(11);
    expect(getFeaturePresetsForCategory('dangerous')).toHaveLength(11);
    expect(getFeaturePresetsForCategory('lair').length).toBeGreaterThanOrEqual(5);
    expect(FEATURE_PRESET_CATALOG.some((p) => p.id === 'valuable:ore')).toBe(true);
    expect(FEATURE_PRESET_CATALOG.some((p) => p.id === 'unique:place_of_power')).toBe(true);
    expect(FEATURE_PRESET_CATALOG.some((p) => p.id === 'dangerous:awful_despoiling')).toBe(true);

    // Custom template color resolution
    const templates: CustomFeatureTemplate[] = [
      { id: 'tpl-abbey', name: 'Abbey', color: '#e6c229', summary: 'Ecclesiastical estate' },
    ];
    expect(
      getFeatureDisplayColor(
        { category: 'custom', subtypeId: 'tpl-abbey', customColor: null },
        templates,
      ),
    ).toBe('#e6c229');
    expect(
      getFeatureDisplayColor(
        { category: 'custom', subtypeId: 'tpl-abbey', customColor: '#ff55aa' },
        templates,
      ),
    ).toBe('#ff55aa');
  });

  it('includes all official ACKS II terrain types on hexes cleanly separated from features', () => {
    expect(TERRAIN_CATALOG.length).toBeGreaterThanOrEqual(13);
    for (const id of ['farmland', 'plains', 'scrubland', 'forest', 'dense_forest', 'jungle', 'hills', 'mountains', 'marsh', 'desert', 'tundra', 'water', 'wasteland']) {
      expect(isTerrainType(id)).toBe(true);
    }
  });
});

describe('Stage 5 spatial containment, dragging to another hex, and map settlement recognition', () => {
  it('derives hex containment from (x,y), supports multiple settlements per hex, and updates cleanly when dragged', () => {
    const hexA = { q: 6, r: 3 };
    const hexB = { q: 7, r: 3 };
    const ptA = hexToImagePoint(hexA, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const ptB = hexToImagePoint(hexB, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);

    const settlements: SettlementRecord[] = [
      {
        id: 'stl-1',
        name: 'Teple Vody',
        x: ptA.x - 10,
        y: ptA.y,
        settlementType: 'city',
        urbanFamilies: 2600,
        marketClassOverride: null,
        isFortified: true,
        source: 'recognized',
        tags: [],
        notes: '',
      },
      {
        id: 'stl-2',
        name: 'Suburb Mill',
        x: ptA.x + 12,
        y: ptA.y + 8,
        settlementType: 'hamlet',
        urbanFamilies: 45,
        marketClassOverride: null,
        isFortified: false,
        source: 'manual',
        tags: [],
        notes: '',
      },
    ];

    // Multiple settlements in the same 6-mi hex
    expect(
      getSettlementsInHex(
        settlements,
        hexA,
        ARRAT_DEFAULT_HEX_GRID,
        6,
        ARRAT_DEFAULT_CALIBRATION,
      ).map((s) => s.id),
    ).toEqual(['stl-1', 'stl-2']);

    // Dragging stl-1 into hexB moves its containing hex automatically
    const dragged = settlements.map((s) =>
      s.id === 'stl-1' ? { ...s, x: ptB.x, y: ptB.y } : s,
    );
    expect(
      getSettlementsInHex(
        dragged,
        hexA,
        ARRAT_DEFAULT_HEX_GRID,
        6,
        ARRAT_DEFAULT_CALIBRATION,
      ).map((s) => s.id),
    ).toEqual(['stl-2']);
    expect(
      getSettlementsInHex(
        dragged,
        hexB,
        ARRAT_DEFAULT_HEX_GRID,
        6,
        ARRAT_DEFAULT_CALIBRATION,
      ).map((s) => s.id),
    ).toEqual(['stl-1']);

    // Feature containment works identically at 1-mile resolution
    const feature: GeoFeatureRecord = {
      id: 'ftr-1',
      name: 'Silver Vein',
      category: 'valuable',
      subtypeId: 'valuable:ore',
      subtypeLabel: 'Ore / Mineral Vein',
      x: ptB.x,
      y: ptB.y,
      customColor: null,
      tags: [],
      notes: '',
    };
    const coord1mi = getEntityHexCoord(feature, ARRAT_DEFAULT_HEX_GRID, 1, ARRAT_DEFAULT_CALIBRATION);
    expect(
      getFeaturesInHex([feature], coord1mi, ARRAT_DEFAULT_HEX_GRID, 1, ARRAT_DEFAULT_CALIBRATION),
    ).toHaveLength(1);
  });

  it('detects synthetic red text clusters and matches Arrat recognized names idempotently', () => {
    // 1. Synthetic RGBA scan detects a crimson label blob on parchment background
    const w = 200;
    const h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 230;
      rgba[i * 4 + 1] = 215;
      rgba[i * 4 + 2] = 185;
      rgba[i * 4 + 3] = 255;
    }
    // Paint a crimson text bar at x=60..110, y=90..102
    for (let y = 90; y < 102; y++) {
      for (let x = 60; x < 110; x++) {
        const off = (y * w + x) * 4;
        rgba[off] = 155;
        rgba[off + 1] = 35;
        rgba[off + 2] = 25;
      }
    }
    const clusters = detectRedLabelClustersFromRgba(rgba, w, h, { width: 1000, height: 1000 });
    expect(clusters.length).toBe(1);
    expect(clusters[0].centerX).toBeGreaterThan(300);
    expect(clusters[0].centerX).toBeLessThan(560);

    // 2. Arrat catalog has all 57 unique slugs and matches Arrat clusters accurately
    const slugs = new Set(ARRAT_RECOGNIZED_SETTLEMENTS.map((s) => s.slug));
    expect(ARRAT_RECOGNIZED_SETTLEMENTS).toHaveLength(57);
    expect(slugs.size).toBe(57);

    const syntheticArratClusters = ARRAT_RECOGNIZED_SETTLEMENTS.slice(0, 20).map((s) => ({
      x0: s.labelX - 60,
      y0: s.labelY - 20,
      x1: s.labelX + 60,
      y1: s.labelY + 20,
      centerX: s.labelX,
      centerY: s.labelY,
      cellCount: 120,
    }));
    const candidates = matchClustersToSettlementCandidates(syntheticArratClusters, {
      width: ARRAT_REFERENCE_WIDTH,
      height: ARRAT_REFERENCE_HEIGHT,
    });
    expect(candidates).toHaveLength(57);
    expect(candidates.some((c) => c.name === 'Teple Vody' && c.recognized)).toBe(true);
    expect(candidates.some((c) => c.name === 'Vowče Mesto' && c.recognized)).toBe(true);
    expect(candidates.some((c) => c.name === 'City of Flesh' && c.recognized)).toBe(true);

    // 3. Merging recognized settlements twice is idempotent
    const firstMerge = mergeRecognizedSettlements([], candidates);
    expect(firstMerge.addedCount).toBe(57);
    const secondMerge = mergeRecognizedSettlements(firstMerge.merged, candidates);
    expect(firstMerge.merged.length).toBe(57);
    expect(secondMerge.addedCount).toBe(0);
    expect(secondMerge.skippedCount).toBe(57);

    // 4. Degenerate / non-Arrat inputs fall back safely
    expect(detectRedLabelClustersFromRgba(new Uint8ClampedArray(0), 0, 0, { width: 100, height: 100 })).toEqual([]);
    const nonArrat = matchClustersToSettlementCandidates(
      [{ x0: 100, y0: 200, x1: 220, y1: 240, centerX: 160, centerY: 220, cellCount: 100 }],
      { width: 2000, height: 2000 },
    );
    expect(nonArrat).toHaveLength(1);
    expect(nonArrat[0].recognized).toBe(false);
    expect(nonArrat[0].name).toBe('Detected Settlement #1');
    expect(matchClustersToSettlementCandidates(clusters, { width: 0, height: 0 })).toEqual([]);
  });

  it('handles fortified hamlet revenue, NaN/negative families, hit-test priority, and malformed v3 entity sanitization', async () => {
    const fortifiedHamlet = computeSettlementUrbanRevenue({
      settlementType: 'hamlet',
      urbanFamilies: 40,
      marketClassOverride: null,
      isFortified: true,
    });
    expect(fortifiedHamlet.strongholdOnlyWarning).toBe(true);
    expect(fortifiedHamlet.dissolvesBelowThreshold).toBe(false);
    expect(fortifiedHamlet.netMonthlyGp).toBe(0);

    const nanRev = computeSettlementUrbanRevenue({
      settlementType: 'village',
      urbanFamilies: Number.NaN,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(nanRev.urbanFamilies).toBe(0);
    expect(nanRev.netMonthlyGp).toBe(0);

    // Hit-test priority: settlement wins over overlapping feature; visibility flags respected
    const { hitTestWorldEntity } = await import('../src/map/canvasRenderer');
    const viewport = { offsetX: 0, offsetY: 0, scale: 1 };
    const stls: SettlementRecord[] = [
      {
        id: 'stl-a',
        name: 'A',
        x: 100,
        y: 100,
        settlementType: 'village',
        urbanFamilies: 120,
        marketClassOverride: null,
        isFortified: false,
        source: 'manual',
        tags: [],
        notes: '',
      },
    ];
    const ftrs: GeoFeatureRecord[] = [
      {
        id: 'ftr-a',
        name: 'Ruin',
        category: 'valuable',
        subtypeId: 'valuable:ruin',
        subtypeLabel: 'Ruin',
        x: 100,
        y: 100,
        customColor: null,
        tags: [],
        notes: '',
      },
    ];
    expect(
      hitTestWorldEntity({ x: 102, y: 102 }, viewport, stls, ftrs, {
        showSettlements: true,
        showFeatures: true,
      }),
    ).toEqual({ kind: 'settlement', id: 'stl-a' });
    expect(
      hitTestWorldEntity({ x: 102, y: 102 }, viewport, stls, ftrs, {
        showSettlements: false,
        showFeatures: true,
      }),
    ).toEqual({ kind: 'feature', id: 'ftr-a' });

    // Malformed v3 entities (duplicate IDs, missing/non-finite coords) are sanitized safely
    const { parseAndMigrateCampaignDocument } = await import('../src/persistence/campaignFile');
    const doc = parseAndMigrateCampaignDocument(
      JSON.stringify({
        schemaVersion: 3,
        app: 'C1028',
        campaignName: 'Sanitize Test',
        settlements: [
          { id: 'dup', name: 'Valid Town', x: 100, y: 200, settlementType: 'village', urbanFamilies: 150 },
          { id: 'dup', name: 'Duplicate Dropped', x: 300, y: 400 },
          { id: 'bad-coord', name: 'Bad Coord', x: null, y: 200 },
        ],
        features: [
          { id: 'f1', name: 'Valid Ruin', category: 'valuable', subtypeId: 'valuable:ruin', x: 50, y: 60 },
          { id: 'f-bad', name: 'Missing Y', category: 'lair', x: 50 },
        ],
      }),
    );
    expect(doc.settlements).toHaveLength(1);
    expect(doc.settlements[0].name).toBe('Valid Town');
    expect(doc.features).toHaveLength(1);
    expect(doc.features[0].id).toBe('f1');
  });
});
