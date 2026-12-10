import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HISTORY_LIMIT,
  commitGestureHistoryState,
  createEmptyMultiscaleLayers,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  createInitialCampaignDocument,
  evaluateMapReferenceMatch,
  findMatchingLocalReferenceMap,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
  type CampaignMapReference,
} from '../src/persistence/campaignFile';
import {
  assignTerritoryPieces,
  computeDomainSummaries,
  findDirectDomainAtPoint,
  getSettlementDirectDomain,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import {
  computeDomainDemographics,
  createDefaultDemographicRules,
} from '../src/simulation/demographics';
import { computeDomainEconomies } from '../src/simulation/economy';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

function makeDomain(id: string, name: string): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color: '#c94c4c',
    seatSettlementId: null,
    tags: [],
    notes: '',
  };
}

function makeSettlement(id: string, name: string, x: number, y: number): SettlementRecord {
  return {
    id,
    name,
    x,
    y,
    settlementType: 'village',
    urbanFamilies: 100,
    isFortified: false,
    marketClassOverride: null,
    domainIdOverride: null,
    tags: [],
    notes: '',
    source: 'manual',
  };
}

describe('editing & persistence stability (review findings #6, #12, #13)', () => {
  describe('#6: saved mapReference preservation & local map matching', () => {
    it('matches discovered local maps by exact or case-insensitive filename rather than picking first', () => {
      const discovered = [
        { name: 'hexmap.jpg', url: '/__local-maps/hexmap.jpg' },
        { name: 'Arrat_Hexless.webp', url: '/__local-maps/Arrat_Hexless.webp' },
        { name: 'map with hexes.webp', url: '/__local-maps/map%20with%20hexes.webp' },
      ];
      expect(
        findMatchingLocalReferenceMap(discovered, {
          fileName: 'Arrat_Hexless.webp',
          width: 4096,
          height: 3072,
        })?.url,
      ).toBe('/__local-maps/Arrat_Hexless.webp');

      expect(
        findMatchingLocalReferenceMap(discovered, {
          fileName: 'arrat_hexless.webp',
          width: 4096,
          height: 3072,
        })?.url,
      ).toBe('/__local-maps/Arrat_Hexless.webp');

      expect(
        findMatchingLocalReferenceMap(discovered, {
          fileName: 'custom-640x480.png',
          width: 640,
          height: 480,
        }),
      ).toBeNull();
    });

    it('detects missing raster, wrong filename, wrong dimensions, and matched maps cleanly', () => {
      const saved: CampaignMapReference = {
        fileName: 'arrat-640.png',
        width: 640,
        height: 480,
      };

      const onSample = evaluateMapReferenceMatch(saved, {
        name: 'Sample Sheet',
        width: 2400,
        height: 1600,
        source: 'sample',
      });
      expect(onSample.status).toBe('mismatch');
      if (onSample.status === 'mismatch') {
        expect(onSample.reason).toBe('missing-raster');
        expect(onSample.expected).toEqual(saved);
      }

      const wrongFile = evaluateMapReferenceMatch(saved, {
        name: 'other.png',
        width: 640,
        height: 480,
        source: 'local-reference',
      });
      expect(wrongFile.status).toBe('mismatch');
      if (wrongFile.status === 'mismatch') expect(wrongFile.reason).toBe('different-file');

      const wrongDims = evaluateMapReferenceMatch(saved, {
        name: 'arrat-640.png',
        width: 1280,
        height: 960,
        source: 'file',
      });
      expect(wrongDims.status).toBe('mismatch');
      if (wrongDims.status === 'mismatch') expect(wrongDims.reason).toBe('different-dimensions');

      expect(
        evaluateMapReferenceMatch(saved, {
          name: 'ARRAT-640.PNG',
          width: 640,
          height: 480,
          source: 'file',
        }).status,
      ).toBe('matched');

      expect(
        evaluateMapReferenceMatch(
          { fileName: null, width: 0, height: 0 },
          { name: 'Sample Sheet', width: 2400, height: 1600, source: 'sample' },
        ).status,
      ).toBe('none');
    });
  });

  describe('#12: deterministic settlement ownership on a half-hex split line', () => {
    it('assigns a settlement on the split line (hex center) to the same domain regardless of territory order and across save/reload', () => {
      const domEast = makeDomain('dom-east', 'Eastern Barony');
      const domWest = makeDomain('dom-west', 'Western Barony');
      const domains = [domEast, domWest];
      const validIds = new Set(domains.map((d) => d.id));

      const coord = { q: 0, r: 0 };
      const center = hexToImagePoint(
        coord,
        gridConfigForResolution(BASE_GRID, 6),
        CALIBRATION,
      );
      const settlement = makeSettlement('stl-border', 'Bridgeford', center.x, center.y);

      // Build live array with POSITIVE half first, then NEGATIVE half (the exact review fixture!)
      let livePosFirst: DomainTerritoryPiece[] = [];
      livePosFirst = assignTerritoryPieces(livePosFirst, domEast.id, [
        { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
      ]);
      livePosFirst = assignTerritoryPieces(livePosFirst, domWest.id, [
        { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);
      expect(livePosFirst[0]!.part).toEqual({ kind: 'half', axis: 'vertical', side: 'positive' });

      // Also build reversed order (NEGATIVE first, then POSITIVE)
      const liveNegFirst: DomainTerritoryPiece[] = [livePosFirst[1]!, livePosFirst[0]!];

      // Round-trip through campaign JSON serializer (which sorts negative before positive)
      const doc = createInitialCampaignDocument({
        grid: BASE_GRID,
        calibration: CALIBRATION,
        domains,
        domainTerritories: livePosFirst,
        settlements: [settlement],
        demographicRules: RULES,
      });
      const reparsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
      expect(reparsed.domainTerritories[0]!.part).toEqual({
        kind: 'half',
        axis: 'vertical',
        side: 'negative',
      });

      const layers = createEmptyMultiscaleLayers();
      for (const territories of [livePosFirst, liveNegFirst, reparsed.domainTerritories]) {
        expect(
          findDirectDomainAtPoint(center, territories, BASE_GRID, CALIBRATION)?.domainId,
        ).toBe(domEast.id);
        expect(
          getSettlementDirectDomain(settlement, territories, validIds, BASE_GRID, CALIBRATION)
            .domainId,
        ).toBe(domEast.id);

        const summaries = computeDomainSummaries(
          domains,
          territories,
          [settlement],
          [],
          BASE_GRID,
          CALIBRATION,
        );
        expect(summaries.get(domEast.id)!.directSettlementIds).toEqual([settlement.id]);
        expect(summaries.get(domWest.id)!.directSettlementIds).toEqual([]);

        const demo = computeDomainDemographics(
          domains,
          territories,
          [settlement],
          layers,
          BASE_GRID,
          CALIBRATION,
          RULES,
        );
        expect(demo.get(domEast.id)!.urbanFamilies).toBe(100);
        expect(demo.get(domWest.id)!.urbanFamilies).toBe(0);

        const econ = computeDomainEconomies({
          domains,
          territories,
          settlements: [settlement],
          features: [],
          hexLayers: layers,
          baseConfig: BASE_GRID,
          calibration: CALIBRATION,
          demographicRules: RULES,
        });
        expect(econ.get(domEast.id)!.urbanFamilies).toBe(100);
        expect(econ.get(domWest.id)!.urbanFamilies).toBe(0);
        expect(econ.get(domEast.id)!.urbanServiceRevenueGp).toBe(400);
        expect(econ.get(domWest.id)!.urbanServiceRevenueGp).toBe(0);
      }
    });

    it('still assigns a split-line point to a lone negative half when the positive half is unclaimed', () => {
      const domWest = makeDomain('dom-west', 'Western Barony');
      const coord = { q: 0, r: 0 };
      const center = hexToImagePoint(
        coord,
        gridConfigForResolution(BASE_GRID, 6),
        CALIBRATION,
      );
      const loneNeg = assignTerritoryPieces([], domWest.id, [
        { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
      ]);
      expect(
        findDirectDomainAtPoint(center, loneNeg, BASE_GRID, CALIBRATION)?.domainId,
      ).toBe(domWest.id);
    });
  });

  describe('#13: single territory brush drag grouped into one undo step', () => {
    it('groups a 175-piece brush drag into 1 undo step without exceeding the 50-step limit, and is StrictMode-safe', () => {
      interface State {
        pieces: number[];
      }
      const initial: State = { pieces: [] };
      let history = createHistoryState(initial);

      // Start brush stroke: capture pre-drag baseline
      const baseline = history.present;
      for (let i = 1; i <= 175; i += 1) {
        const next: State = { pieces: [...history.present.pieces, i] };
        // Simulate React StrictMode invoking the updater twice with the same prev state
        const strictPass1 = commitGestureHistoryState(history, next, baseline, DEFAULT_HISTORY_LIMIT);
        const strictPass2 = commitGestureHistoryState(history, next, baseline, DEFAULT_HISTORY_LIMIT);
        expect(strictPass2).toEqual(strictPass1);
        history = strictPass1;
      }

      expect(history.present.pieces).toHaveLength(175);
      expect(history.past).toHaveLength(1);

      // One Undo removes all 175 pieces
      const undone = undoHistoryState(history);
      expect(undone.present.pieces).toEqual([]);
      expect(undone.past).toHaveLength(0);

      // One Redo restores all 175 pieces
      const redone = redoHistoryState(undone);
      expect(redone.present.pieces).toHaveLength(175);

      // A second distinct brush gesture pushes a second independent undo step
      const baseline2 = redone.present;
      let afterSecond = commitGestureHistoryState(
        redone,
        { pieces: [...redone.present.pieces, 176] },
        baseline2,
      );
      afterSecond = commitGestureHistoryState(
        afterSecond,
        { pieces: [...afterSecond.present.pieces, 177] },
        baseline2,
      );
      expect(afterSecond.past).toHaveLength(2);
      expect(undoHistoryState(afterSecond).present.pieces).toHaveLength(175);
      expect(undoHistoryState(undoHistoryState(afterSecond)).present.pieces).toHaveLength(0);
    });
  });
});
