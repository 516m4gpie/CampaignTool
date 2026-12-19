import { describe, expect, it } from 'vitest';
import {
  computeSettlementUrbanRevenue,
  mergeRecognizedSettlements,
} from '../src/campaign/worldEntities';
import {
  ARRAT_RECOGNIZED_SETTLEMENTS,
  ARRAT_REFERENCE_HEIGHT,
  ARRAT_REFERENCE_WIDTH,
  detectRedLabelClustersFromRgba,
  matchClustersToSettlementCandidates,
} from '../src/geometry/settlementDetector';

describe('settlements', () => {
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
});

describe('map entities', () => {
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
    const detected = mergeRecognizedSettlements([], nonArrat).merged;
    const edited = { ...detected[0]!, name: 'Capital', x: 230, notes: 'GM notes' };
    const repeated = mergeRecognizedSettlements([edited], nonArrat);
    expect(repeated.addedCount).toBe(0);
    expect(repeated.merged).toEqual([edited]);
    expect(nonArrat[0]!.name).toBe('Detected Settlement #1');
    expect(matchClustersToSettlementCandidates(clusters, { width: 0, height: 0 })).toEqual([]);
  });
});
