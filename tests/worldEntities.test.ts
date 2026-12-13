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
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import {
  ARRAT_RECOGNIZED_SETTLEMENTS,
  ARRAT_REFERENCE_HEIGHT,
  ARRAT_REFERENCE_WIDTH,
  detectRedLabelClustersFromRgba,
  matchClustersToSettlementCandidates,
} from '../src/geometry/settlementDetector';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { hitTestWorldEntity } from '../src/map/canvasRenderer';
import { createDefaultMineRecord } from '../src/simulation/mining';

describe('settlements', () => {
  it('matches generic detections one-to-one after insertions, GM edits and reloads', () => {
    const scan = (...xs: number[]) => xs.map((x, i) => ({
      slug: `detected-${i + 1}`, name: `Detected Settlement #${i + 1}`,
      position: { x, y: 120 }, recognized: false, visualHint: 'village' as const,
    }));
    const first = mergeRecognizedSettlements([], scan(500, 900)).merged;
    expect(first[0]!.id).not.toMatch(/^stl-map-detected/);
    const edited = { ...first[0]!, name: 'Capital', tags: [], x: 230, notes: 'GM notes' };
    const legacy = { ...first[1]!, id: 'stl-map-detected-2', detectionAnchor: undefined };
    const doc = createInitialCampaignDocument({ settlements: [edited, legacy] });
    const saved = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc)).settlements;
    const second = mergeRecognizedSettlements(saved, scan(100, 502, 900));
    expect(second.addedCount).toBe(1);
    expect(second.merged[0]).toMatchObject(edited);
    expect(second.merged.map((s) => s.x)).toEqual([230, 900, 100]);
    expect(mergeRecognizedSettlements(second.merged, scan(899, 99)).merged).toEqual(second.merged);
    const close = mergeRecognizedSettlements([], scan(100, 190)).merged;
    expect(mergeRecognizedSettlements(close, scan(155, 250)).addedCount).toBe(0);
    expect(mergeRecognizedSettlements(close, scan(100, 150, 190)).addedCount).toBe(1);
  });


  it('classifies the lower and upper boundaries of each settlement tier', () => {
    const tiers = [
      ['hamlet', -10, NaN, 0, 74],
      ['small_village', 75, 99],
      ['village', 100, 249],
      ['large_village', 250, 499],
      ['small_town', 500, 624],
      ['large_town', 625, 1249],
      ['small_city', 1250, 2499],
      ['city', 2500, 4999],
      ['large_city', 5000, 19999],
      ['metropolis', 20000],
    ] as const;
    for (const [tier, ...counts] of tiers) {
      for (const count of counts) expect.soft(classifySettlementByFamilies(count), String(count)).toBe(tier);
    }
    // Domain classification radius projection threshold (>= 625 fam: Large Town+)
    expect(SETTLEMENT_TYPE_BY_ID.small_town.projectsDomainClassRadius).toBe(false);
    expect(SETTLEMENT_TYPE_BY_ID.large_town.projectsDomainClassRadius).toBe(true);
  });

  it('computes urban income and handles dissolved hamlets', () => {
    // Standalone Hamlet (<75 fam) dissolves -> 0 gp urban revenue
    const hamletRev = computeSettlementUrbanRevenue({
      settlementType: 'hamlet',
      urbanFamilies: 74,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(hamletRev).toMatchObject({
      grossMonthlyGp: 0,
      netMonthlyGp: 0,
      strongholdOnlyWarning: true,
      dissolvesBelowThreshold: true,
    });

    // Small Village at 75 fam -> Class VI, 1.0 gp/fam trade, 150 gp/mo net
    const svRev = computeSettlementUrbanRevenue({
      settlementType: 'small_village',
      urbanFamilies: 75,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(svRev).toMatchObject({
      effectiveMarketClass: 'VI',
      tradeRatePerFamilyGp: 1.0,
      grossMonthlyGp: 525,
      expensesMonthlyGp: 375,
      netMonthlyGp: 150,
    });

    // Brod vector: 250 fam -> Large Village, Class V, 1.5 gp/fam trade, 625 gp/mo net
    const brodRev = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
    });
    expect(brodRev).toMatchObject({ effectiveMarketClass: 'V', tradeRatePerFamilyGp: 1.5, netMonthlyGp: 625 });

    // SP GM override vector: 2,600 fam City overridden to Class II -> 2.0 gp/fam trade (5,200 gp trade, 7,800 gp net)
    const spRev = computeSettlementUrbanRevenue({
      settlementType: 'city',
      urbanFamilies: 2600,
      marketClassOverride: 'II',
      isFortified: true,
    });
    expect(spRev).toMatchObject({
      effectiveMarketClass: 'II',
      isMarketClassOverridden: true,
      tradeRatePerFamilyGp: 2.0,
    });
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

  it('applies only the strongest racial trade bonus', () => {
    // 1. Below 5% non-human cutoff -> no bonus
    const belowCutoff = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
      raceComposition: { humans: 96, elves: 4, dwarves: 0, halflings: 0 },
    });
    expect(belowCutoff).toMatchObject({
      isRacialTradeBonusActive: false,
      racialTradeBonusPerFamilyGp: 0,
      tradeRatePerFamilyGp: 1.5,
      netMonthlyGp: 625,
    });

    // 2. Exactly at 5% non-human cutoff -> single +0.5 gp bonus, no morale penalty by default
    const atCutoff = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
      raceComposition: { humans: 95, elves: 3, dwarves: 2, halflings: 0 },
    });
    expect(atCutoff).toMatchObject({
      isRacialTradeBonusActive: true,
      autoDiversityQualified: true,
      autoMasteryQualified: false,
      racialTradeBonusPerFamilyGp: 0.5,
      racialTradeBonusReason: 'non_human_diversity',
      tradeRatePerFamilyGp: 2.0,
      netMonthlyGp: 750,
      culturalDiversityMoralePenalty: 0,
    });

    // 3. Monocultural 100% Dwarven settlement -> single +0.5 gp bonus (never doubled, no diversity morale penalty even if toggle on)
    const pureDwarf = computeSettlementUrbanRevenue(
      {
        settlementType: 'large_village',
        urbanFamilies: 250,
        marketClassOverride: null,
        isFortified: true,
        raceComposition: { humans: 0, elves: 0, dwarves: 100, halflings: 0 },
      },
      undefined,
      {
        personsPerFamily: 5,
        growthLimitsPer6Mi: { outlands: 340, borderlands: 700, civilized: 1400 },
        enableLittoralWaterBonus: false,
        majorRiverCapMultiplier: 1,
        churchRoundingMode: 'round',
        nonHumanDiversityCutoffPct: 5,
        racialTradeBonusGp: 0.5,
        enableCulturalDiversityMoralePenalty: true,
      },
    );
    expect(pureDwarf).toMatchObject({
      isRacialTradeBonusActive: true,
      autoMasteryQualified: true,
      racialTradeBonusPerFamilyGp: 0.5,
      tradeRatePerFamilyGp: 2.0,
      netMonthlyGp: 750,
      culturalDiversityMoralePenalty: 0,
    });

    // 4. Multiracial Elven settlement (85% Elf, 15% Human) -> STILL single +0.5 gp bonus (NEVER stacks to +1.0 gp!)
    const diverseElf = computeSettlementUrbanRevenue(
      {
        settlementType: 'large_village',
        urbanFamilies: 250,
        marketClassOverride: null,
        isFortified: false,
        raceComposition: { humans: 15, elves: 85, dwarves: 0, halflings: 0 },
      },
      undefined,
      {
        personsPerFamily: 5,
        growthLimitsPer6Mi: { outlands: 340, borderlands: 700, civilized: 1400 },
        enableLittoralWaterBonus: false,
        majorRiverCapMultiplier: 1,
        churchRoundingMode: 'round',
        nonHumanDiversityCutoffPct: 5,
        racialTradeBonusGp: 0.5,
        enableCulturalDiversityMoralePenalty: true,
      },
    );
    expect(diverseElf).toMatchObject({
      autoMasteryQualified: true,
      autoDiversityQualified: true,
      racialTradeBonusReason: 'both_non_stacking',
      racialTradeBonusPerFamilyGp: 0.5,
      tradeRatePerFamilyGp: 2.0,
      netMonthlyGp: 750,
      culturalDiversityMoralePenalty: -1,
    });

    // 5. Single explicit GM override (`racialTradeBonusOverride`) can force off or force on
    const forcedOff = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
      raceComposition: { humans: 0, elves: 0, dwarves: 100, halflings: 0 },
      racialTradeBonusOverride: false,
    });
    expect(forcedOff).toMatchObject({
      isRacialTradeBonusOverridden: true,
      isRacialTradeBonusActive: false,
      racialTradeBonusPerFamilyGp: 0,
      tradeRatePerFamilyGp: 1.5,
    });

    const forcedOn = computeSettlementUrbanRevenue({
      settlementType: 'large_village',
      urbanFamilies: 250,
      marketClassOverride: null,
      isFortified: false,
      raceComposition: { humans: 100, elves: 0, dwarves: 0, halflings: 0 },
      racialTradeBonusOverride: true,
    });
    expect(forcedOn).toMatchObject({
      isRacialTradeBonusOverridden: true,
      isRacialTradeBonusActive: true,
      racialTradeBonusPerFamilyGp: 0.5,
      tradeRatePerFamilyGp: 2.0,
    });

    // 6. Stage 10 per-settlement Customize overrides (custom tax, self-paid liturgies, monopolies, free city)
    const customSp = computeSettlementUrbanRevenue({
      settlementType: 'city',
      urbanFamilies: 2600,
      marketClassOverride: 'II',
      isFortified: true,
      isFreeCity: false,
      customUrbanTaxRateGp: 1,
      selfPaidLiturgies: true,
      monopolyRatePerFamilyGp: 0.81,
    });
    expect(customSp).toMatchObject({
      taxRatePerFamilyGp: 1,
      isCustomTaxRate: true,
      liturgiesRatePerFamilyGp: 0,
      selfPaidLiturgies: true,
    });
    expect(customSp.monopolyMonthlyGp).toBeCloseTo(2600 * 0.81, 6);
    expect(customSp.grossMonthlyGp).toBeCloseTo(2600 * (4 + 1 + 2 + 0.81), 6);
    expect(customSp.expensesMonthlyGp).toBe(2600 * (2 + 0 + 1 + 1));
  });

  it('handles fortified hamlet revenue, NaN/negative families, hit-test priority, and malformed v3 entity sanitization', async () => {
    const fortifiedHamlet = computeSettlementUrbanRevenue({
      settlementType: 'hamlet',
      urbanFamilies: 40,
      marketClassOverride: null,
      isFortified: true,
    });
    expect(fortifiedHamlet).toMatchObject({
      strongholdOnlyWarning: true,
      dissolvesBelowThreshold: false,
      tradeRatePerFamilyGp: 0,
      grossMonthlyGp: 240,
      expensesMonthlyGp: 200,
      netMonthlyGp: 40,
    });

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
      hitTestWorldEntity({ x: 102, y: 102 }, viewport, stls, ftrs, { showSettlements: true, showFeatures: true }),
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
        mapReference: {},
        calibration: {},
        grid: {},
        hexes6mi: {},
        hexes3mi: {},
        hexes1mi: {},
        customFeatureTemplates: [],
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
    expect(doc.settlements[0]!.name).toBe('Valid Town');
    expect(doc.features).toHaveLength(1);
    expect(doc.features[0]!.id).toBe('f1');
  });

  it('hitTestWorldEntity defaults showMines to true when omitted', () => {
    const mine = createDefaultMineRecord({
      id: 'mine-1',
      x: 200,
      y: 200,
      depositType: 'iron',
      name: 'Ironworks',
    });
    const hit = hitTestWorldEntity({ x: 200, y: 200 }, { scale: 1, offsetX: 0, offsetY: 0 }, [], [], {
      showSettlements: true,
      showFeatures: true,
      mines: [mine],
    });
    expect(hit).toEqual({ kind: 'mine', id: mine.id });
  });
});

describe('map entities', () => {
  it('keeps terrain and feature catalogs distinct', () => {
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
      getFeatureDisplayColor({ category: 'custom', subtypeId: 'tpl-abbey', customColor: null }, templates),
    ).toBe('#e6c229');
    expect(
      getFeatureDisplayColor({ category: 'custom', subtypeId: 'tpl-abbey', customColor: '#ff55aa' }, templates),
    ).toBe('#ff55aa');
    expect(TERRAIN_CATALOG.length).toBeGreaterThanOrEqual(13);
    for (const id of [
      'farmland',
      'plains',
      'scrubland',
      'forest',
      'dense_forest',
      'jungle',
      'hills',
      'mountains',
      'marsh',
      'desert',
      'tundra',
      'water',
      'wasteland',
    ]) {
      expect(isTerrainType(id)).toBe(true);
    }
  });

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
      getSettlementsInHex(settlements, hexA, ARRAT_DEFAULT_HEX_GRID, 6, ARRAT_DEFAULT_CALIBRATION).map(
        (s) => s.id,
      ),
    ).toEqual(['stl-1', 'stl-2']);

    // Dragging stl-1 into hexB moves its containing hex automatically
    const dragged = settlements.map((s) => (s.id === 'stl-1' ? { ...s, x: ptB.x, y: ptB.y } : s));
    expect(
      getSettlementsInHex(dragged, hexA, ARRAT_DEFAULT_HEX_GRID, 6, ARRAT_DEFAULT_CALIBRATION).map((s) => s.id),
    ).toEqual(['stl-2']);
    expect(
      getSettlementsInHex(dragged, hexB, ARRAT_DEFAULT_HEX_GRID, 6, ARRAT_DEFAULT_CALIBRATION).map((s) => s.id),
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
    expect(clusters[0]!.centerX).toBeGreaterThan(300);
    expect(clusters[0]!.centerX).toBeLessThan(560);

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
    expect(detectRedLabelClustersFromRgba(new Uint8ClampedArray(0), 0, 0, { width: 100, height: 100 })).toEqual(
      [],
    );
    const nonArrat = matchClustersToSettlementCandidates(
      [{ x0: 100, y0: 200, x1: 220, y1: 240, centerX: 160, centerY: 220, cellCount: 100 }],
      { width: 2000, height: 2000 },
    );
    expect(nonArrat).toHaveLength(1);
    expect(nonArrat[0]!.recognized).toBe(false);
    expect(nonArrat[0]!.name).toBe('Detected Settlement #1');
    expect(matchClustersToSettlementCandidates(clusters, { width: 0, height: 0 })).toEqual([]);
  });
});
