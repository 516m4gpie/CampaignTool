import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hasAnyKeys,
  type HexRecord,
} from '../src/campaign/hexData';
import type { GeoFeatureRecord, SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  findFineOverridesInHex,
  gridConfigForResolution,
  resolveHexAtResolution,
  resolveOverlayRecordFast,
} from '../src/geometry/multiscale';
import {
  getEconomyOverlayFill,
  hexColorToRgba,
  hitTestWorldEntity,
} from '../src/map/canvasRenderer';
import {
  createInitialCampaignDocument,
  prepareSerializedCampaign,
} from '../src/persistence/campaignFile';
import {
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  canonicalEdgeKey,
  findDirectDomainAtPoint,
  inspectHexOwnership,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import {
  computeFeudalRealmNetwork,
  createDefaultRulerRecord,
  projectPoliticalMapGeometries,
} from '../src/politics/rulers';
import {
  computeDomainDemographics,
  inspectHexDemographics,
  sampleInheritedDemographicsForHex,
} from '../src/simulation/demographics';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
} from '../src/simulation/demographicTypes';
import {
  applyDomainBigBrush,
  planDomainBigBrush,
  type DomainBigBrushRequest,
} from '../src/simulation/domainBigBrush';
import {
  computeDomainEconomies,
  evaluateHexLandValue,
} from '../src/simulation/economy';
import { createDefaultDomainFiscalSettings } from '../src/simulation/economyTypes';
import { createDefaultMineRecord } from '../src/simulation/mining';
import {
  clampDraftNumber,
  parseDraftNumber,
} from '../src/components/DraftNumberInput';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();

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

describe('Wave 3 fixes — DraftNumberInput parsing & clamping (H-17, M-26)', () => {
  it('allows partial prefixes below min, negative sign, and trailing dot during live typing', () => {
    expect(parseDraftNumber('1', { min: 3, max: 18, integer: true }, 'live')).toEqual({
      kind: 'incomplete',
    });
    expect(parseDraftNumber('14', { min: 3, max: 18, integer: true }, 'live')).toEqual({
      kind: 'valid',
      value: 14,
    });

    expect(parseDraftNumber('10', { min: 75, integer: true }, 'live')).toEqual({
      kind: 'incomplete',
    });
    expect(parseDraftNumber('100', { min: 75, integer: true }, 'live')).toEqual({
      kind: 'valid',
      value: 100,
    });

    expect(parseDraftNumber('-', { min: -50, max: 50 }, 'live')).toEqual({
      kind: 'incomplete',
    });
    expect(parseDraftNumber('24.', { min: 0 }, 'live')).toEqual({
      kind: 'incomplete',
    });
    expect(parseDraftNumber('-0', { min: -10, max: 10 }, 'live')).toEqual({
      kind: 'incomplete',
    });
    expect(parseDraftNumber('24.5', { min: 0 }, 'live')).toEqual({
      kind: 'valid',
      value: 24.5,
    });
  });

  it('clamps out-of-range values and distinguishes nullable vs required empty on commit', () => {
    expect(parseDraftNumber('2', { min: 3, max: 18, integer: true }, 'commit')).toEqual({
      kind: 'valid',
      value: 3,
    });
    expect(parseDraftNumber('99', { min: 3, max: 18, integer: true }, 'commit')).toEqual({
      kind: 'valid',
      value: 18,
    });
    expect(parseDraftNumber('12.6', { min: 3, max: 18, integer: true }, 'commit')).toEqual({
      kind: 'valid',
      value: 13,
    });
    expect(parseDraftNumber('', { min: 3, allowEmpty: true }, 'commit')).toEqual({
      kind: 'empty',
    });
    expect(parseDraftNumber('', { min: 3, allowEmpty: false }, 'commit')).toEqual({
      kind: 'invalid',
    });
    expect(clampDraftNumber(-0, { min: -5, max: 5 })).toBe(0);
  });
});

describe('Wave 3 fixes — hasAnyKeys, multiscale boundary & fine overrides (P-01, M-14, P-03)', () => {
  it('hasAnyKeys detects empty vs populated records in O(1)', () => {
    expect(hasAnyKeys({})).toBe(false);
    expect(hasAnyKeys({ '0,0': 1 })).toBe(true);
  });

  it('aligns resolveHexAtResolution dominant parent with resolveOverlayRecordFast and bases straddlesBoundary on differing parent data', () => {
    const layers = createEmptyMultiscaleLayers();
    const coord3 = { q: 1, r: 0 };

    const unsetView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(unsetView.straddlesBoundary).toBe(false);

    const p0 = makeHex(0, 0, { terrain: 'forest' });
    const p1 = makeHex(1, 0, { terrain: 'forest' });
    layers.hexes6mi['0,0'] = p0;
    layers.hexes6mi['1,0'] = p1;
    const sameParentsView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(sameParentsView.straddlesBoundary).toBe(false);

    layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'mountains' });
    const diffParentsView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    const fastRec = resolveOverlayRecordFast(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(diffParentsView.straddlesBoundary).toBe(true);
    expect(fastRec).not.toBeNull();
    expect(diffParentsView.record.terrain).toBe(fastRec!.record.terrain);
  });

  it('findFineOverridesInHex locates intersecting 3-mi and 1-mi overrides accurately', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes3mi['0,0'] = makeHex(0, 0, { terrain: 'hills' });
    layers.hexes1mi['0,0'] = makeHex(0, 0, { terrain: 'farmland' });
    layers.hexes1mi['40,40'] = makeHex(40, 40, { terrain: 'marsh' });

    const overrides = findFineOverridesInHex({ q: 0, r: 0 }, 6, layers, BASE_GRID, CALIBRATION);
    expect(overrides.some((o) => o.resolutionMiles === 3 && o.key === '0,0')).toBe(true);
    expect(overrides.some((o) => o.resolutionMiles === 1 && o.key === '0,0')).toBe(true);
    expect(overrides.some((o) => o.key === '40,40')).toBe(false);
  });
});

describe('Wave 3 fixes — Shared canonicalEdgeKey, spatial index & precomputed bounds (M-15, P-03, P-04)', () => {
  it('canonicalEdgeKey is orientation-invariant and snaps at 0.25 px precision', () => {
    const a = { x: 10.02, y: 20.01 };
    const b = { x: 30.26, y: 40.49 };
    expect(canonicalEdgeKey(a, b)).toBe(canonicalEdgeKey(b, a));
    const aJitter = { x: 10.04, y: 20.02 };
    expect(canonicalEdgeKey(a, b)).toBe(canonicalEdgeKey(aJitter, b));
  });

  it('buildDomainRenderGeometry & projectPoliticalMapGeometries compute accurate bounds and cancel shared interior edges', () => {
    const ruler = createDefaultRulerRecord('ruler-1', 'Duke Test');
    const domainA = makeDomain({ id: 'dom-a', name: 'Barony A', color: '#cc4444', rulerId: ruler.id });
    const domainB = makeDomain({
      id: 'dom-b',
      name: 'Barony B',
      color: '#4488cc',
      rulerId: ruler.id,
      liegeDomainId: domainA.id,
    });
    const domains = [domainA, domainB];

    let territories = assignTerritoryPieces([], domainA.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domainB.id, [
      { resolution: 6, coord: { q: 0, r: 1 }, part: { kind: 'full' } },
    ]);

    const geoms = buildDomainRenderGeometry(domains, territories, BASE_GRID, CALIBRATION);
    expect(geoms).toHaveLength(2);
    const geomA = geoms.find((g) => g.domain.id === domainA.id)!;
    // Two adjacent 6-mi hexagons share 1 interior edge -> 6 + 6 - 2 = 10 outer border edges
    expect(geomA.outerEdges).toHaveLength(10);
    expect(geomA.bounds).not.toBeNull();
    for (const poly of geomA.polygons) {
      for (const v of poly.vertices) {
        expect(v.x).toBeGreaterThanOrEqual(poly.bounds.minX);
        expect(v.x).toBeLessThanOrEqual(poly.bounds.maxX);
        expect(v.y).toBeGreaterThanOrEqual(poly.bounds.minY);
        expect(v.y).toBeLessThanOrEqual(poly.bounds.maxY);
        expect(v.x).toBeGreaterThanOrEqual(geomA.bounds!.minX);
        expect(v.x).toBeLessThanOrEqual(geomA.bounds!.maxX);
      }
    }

    const realmNetwork = computeFeudalRealmNetwork({
      domains,
      rulers: [ruler],
      directMetricsByDomainId: new Map(),
    });
    const realmGeoms = projectPoliticalMapGeometries({
      mode: 'political_realms',
      baseGeometries: geoms,
      domains,
      rulers: [ruler],
      realmNetwork,
    });
    expect(realmGeoms).toHaveLength(1);
    // 3 mutually adjacent hexes share 3 interior edges -> 18 - 6 = 12 outer border edges
    expect(realmGeoms[0]!.outerEdges).toHaveLength(12);
    expect(realmGeoms[0]!.bounds).not.toBeNull();
  });

  it('findDirectDomainAtPoint & inspectHexOwnership resolve full and split-half territories via cached spatial index', () => {
    const domA = makeDomain({ id: 'dom-a', name: 'West', color: '#aa4444' });
    const domB = makeDomain({ id: 'dom-b', name: 'East', color: '#4444aa' });
    let territories: DomainTerritoryPiece[] = assignTerritoryPieces([], domA.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const center = hexToImagePoint({ q: 0, r: 0 }, BASE_GRID, CALIBRATION);
    // 1-mi hex radius is ~13.86 px, 6-mi radius is ~83.14 px -> offset 30 px stays inside 6-mi but outside 1-mi
    const westHit = findDirectDomainAtPoint(
      { x: center.x - 30, y: center.y },
      territories,
      BASE_GRID,
      CALIBRATION,
    );
    expect(westHit?.domainId).toBe(domA.id);

    const eastHit = findDirectDomainAtPoint(
      { x: center.x + 30, y: center.y },
      territories,
      BASE_GRID,
      CALIBRATION,
    );
    expect(eastHit?.domainId).toBe(domB.id);

    const fineHit = findDirectDomainAtPoint(center, territories, BASE_GRID, CALIBRATION);
    expect(fineHit?.domainId).toBe(domB.id);
    expect(fineHit?.piece.resolution).toBe(1);

    const ownership = inspectHexOwnership(
      { q: 0, r: 0 },
      6,
      territories,
      BASE_GRID,
      CALIBRATION,
    );
    expect(ownership.directPieces).toHaveLength(2);
    expect(ownership.crossResolutionOverlaps.some((o) => o.piece.resolution === 1)).toBe(true);
  });
});

describe('Wave 3 fixes — Canvas helpers & hit-testing (M-13)', () => {
  it('getEconomyOverlayFill scales rural_revenue contrast by resolution and halfFactor', () => {
    const sample = {
      effectiveLV: 6,
      isRolled: true,
      isOverridden: false,
      isWater: false,
      ruralFamilies: 25,
      serfEquivalent: 25,
      ruralRevenueGp: 150,
    };
    const fill6mi = getEconomyOverlayFill('rural_revenue', sample, 6, 1);
    const fill1mi = getEconomyOverlayFill('rural_revenue', sample, 1, 1);
    const fill1miHalf = getEconomyOverlayFill('rural_revenue', sample, 1, 0.5);

    expect(fill6mi).not.toBeNull();
    expect(fill1mi).not.toBeNull();
    expect(fill1miHalf).not.toBeNull();
    expect(fill1mi!.fill).not.toBe(fill6mi!.fill);
    expect(fill6mi!.label).toBe('150g');
  });

  it('hexColorToRgba supports #rgb, #rrggbb, rgb(...), rgba(...), and fallback', () => {
    expect(hexColorToRgba('#f08', 0.5)).toBe('rgba(255, 0, 136, 0.5)');
    expect(hexColorToRgba('#102030', 0.25)).toBe('rgba(16, 32, 48, 0.25)');
    expect(hexColorToRgba('rgb(10, 20, 30)', 0.4)).toBe('rgba(10, 20, 30, 0.4)');
    expect(hexColorToRgba('rgba(10, 20, 30, 0.9)', 0.4)).toBe('rgba(10, 20, 30, 0.4)');
    expect(hexColorToRgba('not-a-color', 0.3)).toBe('rgba(201, 166, 107, 0.3)');
  });

  it('hitTestWorldEntity defaults showMines to true when omitted', () => {
    const mine = createDefaultMineRecord({
      id: 'mine-1',
      x: 200,
      y: 200,
      depositType: 'iron',
      name: 'Ironworks',
    });
    const hit = hitTestWorldEntity(
      { x: 200, y: 200 },
      { scale: 1, offsetX: 0, offsetY: 0 },
      [],
      [],
      { showSettlements: true, showFeatures: true, mines: [mine] },
    );
    expect(hit).toEqual({ kind: 'mine', id: mine.id });
  });
});

describe('Wave 3 fixes — Land Value inheritance, indexed domain metrics & Big Brush precomputedPlan (M-26, P-02, P-03, P-05)', () => {
  it('evaluateHexLandValue preserves jjOreGradeSetting (null = auto vs explicit) on inherited fine hexes', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'hills',
      landValue: {
        baseRoll: 5,
        rolledFormula: '2d4',
        oreMode: 'jj_lv_bonus',
        jjOreGrade: null,
        improvementBonus: 0,
        landValueOverride: null,
      },
    });
    const center = hexToImagePoint({ q: 0, r: 0 }, BASE_GRID, CALIBRATION);
    const goldFeature: GeoFeatureRecord = {
      id: 'feat-gold',
      name: 'Gold Vein',
      category: 'valuable',
      subtypeId: 'valuable:ore',
      subtypeLabel: 'Ore Deposit',
      customColor: null,
      x: center.x,
      y: center.y,
      notes: 'Rich gold seam',
      tags: [],
    };

    const autoBreakdown = evaluateHexLandValue({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [goldFeature],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(autoBreakdown.isInherited).toBe(true);
    expect(autoBreakdown.oreGrade).toBe('precious');
    expect(autoBreakdown.jjOreGradeSetting).toBeNull();

    layers.hexes6mi['0,0'].landValue!.jjOreGrade = 'standard';
    const explicitBreakdown = evaluateHexLandValue({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [goldFeature],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(explicitBreakdown.oreGrade).toBe('standard');
    expect(explicitBreakdown.jjOreGradeSetting).toBe('standard');
  });

  it('inspectHexDemographics Case 2 matches sampleInheritedDemographicsForHex and indexed domain calculations match totals', () => {
    const dom = makeDomain({ id: 'dom-1', name: 'County', color: '#55aa77' });
    const layers = createEmptyMultiscaleLayers();
    const demo = createDefaultHexDemographics(360);
    demo.whole.churchSharePct = 25;
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: demo,
    });
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const coord3 = { q: 0, r: 0 };
    const inspection = inspectHexDemographics({
      coord: coord3,
      resolution: 3,
      hexLayers: layers,
      domains: [dom],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: DEMO_RULES,
    });
    const sampled = sampleInheritedDemographicsForHex(
      coord3,
      3,
      layers,
      BASE_GRID,
      CALIBRATION,
      DEMO_RULES.churchRoundingMode,
    );
    expect(sampled).not.toBeNull();
    expect(inspection.totalRuralFamilies).toBeCloseTo(sampled!.ruralFamilies, 6);

    const demoSummaries = computeDomainDemographics(
      [dom],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      DEMO_RULES,
    );
    expect(demoSummaries.get(dom.id)!.ruralFamilies).toBeCloseTo(360, 4);

    const economies = computeDomainEconomies({
      domains: [dom],
      rulers: [],
      territories,
      hexLayers: layers,
      settlements: [],
      features: [],
      mines: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: DEMO_RULES,
    });
    const ledger = economies.get(dom.id)!;
    expect(ledger.secularRuralFamilies).toBeCloseTo(270, 4);
    expect(ledger.churchRuralFamilies).toBeCloseTo(90, 4);
    expect(ledger.ruralLandRevenueGp).toBeGreaterThan(0);
  });

  it('applyDomainBigBrush with precomputedPlan matches uncached execution', () => {
    const dom = makeDomain({ id: 'dom-1', name: 'Duchy', color: '#8866cc' });
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'plains',
      civilized: true,
      demographics: createDefaultHexDemographics(200),
    });
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    const request: DomainBigBrushRequest = {
      domainId: dom.id,
      applyRural: true,
      targetRuralFamilies: 400,
      ruralMode: 'scale_existing',
      applyChurchPct: false,
      targetChurchPct: 0,
      applyUrban: false,
      targetUrbanFamilies: 0,
      urbanMode: 'scale_existing',
      respectPinned: true,
    };

    const plan = planDomainBigBrush({
      request,
      domains: [dom],
      territories,
      hexLayers: layers,
      settlements: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: DEMO_RULES,
    });

    const direct = applyDomainBigBrush({
      request,
      domains: [dom],
      territories,
      hexLayers: layers,
      settlements: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: DEMO_RULES,
    });
    const withPlan = applyDomainBigBrush({
      request,
      domains: [dom],
      territories,
      hexLayers: layers,
      settlements: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: DEMO_RULES,
      precomputedPlan: plan,
    });

    expect(withPlan.hexLayers.hexes6mi['0,0']?.demographics?.whole?.ruralFamilies).toBeCloseTo(400, 4);
    expect(withPlan.hexLayers).toEqual(direct.hexLayers);
  });

  it('prepareSerializedCampaign sanitizes stale settlement domainIdOverride in a single pass', () => {
    const dom = makeDomain({ id: 'dom-valid', name: 'Valid', color: '#33aa55' });
    const cfg3 = gridConfigForResolution(BASE_GRID, 3);
    const pt = hexToImagePoint({ q: 0, r: 0 }, cfg3, CALIBRATION);
    const settlement: SettlementRecord = {
      id: 'set-1',
      name: 'Orphan Town',
      settlementType: 'small_town',
      x: pt.x,
      y: pt.y,
      urbanFamilies: 120,
      marketClassOverride: null,
      isFortified: false,
      source: 'manual',
      domainIdOverride: 'dom-deleted',
      notes: '',
      tags: [],
    };
    const doc = createInitialCampaignDocument({
      grid: BASE_GRID,
      calibration: CALIBRATION,
      settlements: [settlement],
      features: [],
      customFeatureTemplates: [],
      domains: [dom],
      rulers: [],
      mines: [],
    });

    const payload = prepareSerializedCampaign(doc);
    const parsed = JSON.parse(payload.json) as { settlements: SettlementRecord[] };
    expect(parsed.settlements[0]!.domainIdOverride).toBeNull();
  });
});
