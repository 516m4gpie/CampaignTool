import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
} from '../src/geometry/hexGrid';
import { findIntersectingHexes } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  removeDomainCascade,
  type DomainRecord,
} from '../src/politics/domains';
import {
  computeFeudalRealmNetwork,
  computeRulerSummaries,
  createDefaultRulerRecord,
} from '../src/politics/rulers';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
} from '../src/simulation/demographicTypes';
import { evaluateHexOverlayEconomyFast } from '../src/simulation/economy';
import {
  createDefaultDomainFiscalSettings,
  createDefaultHexLandValueData,
} from '../src/simulation/economyTypes';
import { createDefaultMineRecord } from '../src/simulation/mining';
import { createLocalMapsMiddleware } from '../vite.config';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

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

interface MockResponseResult {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  nextCalled: boolean;
}

function invokeMiddleware(
  middleware: ReturnType<typeof createLocalMapsMiddleware>,
  url: string,
  method = 'GET',
): Promise<MockResponseResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    let settled = false;
    let nextCalled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({
        statusCode: mockRes.statusCode,
        headers,
        body: Buffer.concat(chunks),
        nextCalled,
      });
    };

    const mockRes = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback();
      },
    }) as unknown as ServerResponse & { statusCode: number; headersSent: boolean };

    mockRes.statusCode = 200;
    mockRes.headersSent = false;
    mockRes.setHeader = ((name: string, value: string | number | readonly string[]) => {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return mockRes;
    }) as ServerResponse['setHeader'];

    const origEnd = mockRes.end.bind(mockRes);
    mockRes.end = ((...args: unknown[]) => {
      mockRes.headersSent = true;
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(...args);
      finish();
      return result;
    }) as ServerResponse['end'];

    mockRes.on('finish', finish);
    mockRes.on('close', finish);

    const mockReq = { method, url } as IncomingMessage;

    middleware(mockReq, mockRes, () => {
      nextCalled = true;
      finish();
    });
  });
}

function findStraddling3MiHex() {
  const candidates3 = findIntersectingHexes({ q: 0, r: 0 }, 6, 3, BASE_GRID, CALIBRATION);
  return candidates3.find((c3) => {
    const parents = findIntersectingHexes(c3.coord, 3, 6, BASE_GRID, CALIBRATION).map((p) => p.key);
    return parents.includes('0,0') && parents.includes('1,0') && parents.length === 2;
  })?.coord;
}

describe('Wave 1 code-review regression tests', () => {
  describe('CR-01: evaluateHexOverlayEconomyFast keeps serf-family and pixel-area weights separate', () => {
    it('does not corrupt straddling 3-mi effectiveLV with areaPx2 from an adjacent 0-serf-equivalent hex and stays scale-invariant', () => {
      const straddling3 = findStraddling3MiHex();
      expect(straddling3).toBeDefined();

      // 6-mi (0,0): 100 full serfs (serfEquivalent = 100), LV = 4
      const demoSerf = createDefaultHexDemographics(100);
      demoSerf.whole = {
        ...createDefaultRuralProfile(100),
        ruralFamilies: 100,
        secularSerfdom: {
          full_serf: 100,
          two_thirds_serf: 0,
          one_third_serf: 0,
          freeholder: 0,
        },
      };

      // 6-mi (1,0): 100% freeholders (serfEquivalent = 0), LV = 8
      const demoFree = createDefaultHexDemographics(100);
      demoFree.whole = {
        ...createDefaultRuralProfile(100),
        ruralFamilies: 100,
        secularSerfdom: {
          full_serf: 0,
          two_thirds_serf: 0,
          one_third_serf: 0,
          freeholder: 100,
        },
      };

      const hexLayers = createEmptyMultiscaleLayers();
      hexLayers.hexes6mi['0,0'] = {
        ...createDefaultHexRecord({ q: 0, r: 0 }),
        civilized: true,
        terrain: 'farmland',
        demographics: demoSerf,
        landValue: { ...createDefaultHexLandValueData(), landValueOverride: 4 },
      };
      hexLayers.hexes6mi['1,0'] = {
        ...createDefaultHexRecord({ q: 1, r: 0 }),
        civilized: true,
        terrain: 'farmland',
        demographics: demoFree,
        landValue: { ...createDefaultHexLandValueData(), landValueOverride: 8 },
      };

      const demoRules = createDefaultDemographicRules();
      const sampleBase = evaluateHexOverlayEconomyFast(
        straddling3!,
        3,
        hexLayers,
        [],
        [],
        [],
        BASE_GRID,
        CALIBRATION,
        demoRules,
      );

      const sampleScaled = evaluateHexOverlayEconomyFast(
        straddling3!,
        3,
        hexLayers,
        [],
        [],
        [],
        BASE_GRID,
        { ...CALIBRATION, pixelsPerMile: CALIBRATION.pixelsPerMile * 3 },
        demoRules,
      );

      expect(sampleBase).not.toBeNull();
      expect(sampleScaled).not.toBeNull();
      // Only (0,0) contributes serfEquivalent > 0, so effectiveLV must be 4 (not pulled toward 8 by areaPx2)
      expect(sampleBase!.whole.effectiveLV).toBeCloseTo(4, 6);
      // Must be completely invariant to map scale (pixelsPerMile)
      expect(sampleScaled!.whole.effectiveLV).toBeCloseTo(sampleBase!.whole.effectiveLV, 6);
    });

    it('falls back to pure area-weighted LV when all contributing coarser hexes have 0 serf-equivalent', () => {
      const straddling3 = findStraddling3MiHex();
      expect(straddling3).toBeDefined();

      const makeFreeDemo = () => {
        const d = createDefaultHexDemographics(100);
        d.whole = {
          ...createDefaultRuralProfile(100),
          ruralFamilies: 100,
          secularSerfdom: {
            full_serf: 0,
            two_thirds_serf: 0,
            one_third_serf: 0,
            freeholder: 100,
          },
        };
        return d;
      };

      const hexLayers = createEmptyMultiscaleLayers();
      hexLayers.hexes6mi['0,0'] = {
        ...createDefaultHexRecord({ q: 0, r: 0 }),
        civilized: true,
        terrain: 'farmland',
        demographics: makeFreeDemo(),
        landValue: { ...createDefaultHexLandValueData(), landValueOverride: 4 },
      };
      hexLayers.hexes6mi['1,0'] = {
        ...createDefaultHexRecord({ q: 1, r: 0 }),
        civilized: true,
        terrain: 'farmland',
        demographics: makeFreeDemo(),
        landValue: { ...createDefaultHexLandValueData(), landValueOverride: 8 },
      };

      const demoRules = createDefaultDemographicRules();
      const sampleBase = evaluateHexOverlayEconomyFast(
        straddling3!,
        3,
        hexLayers,
        [],
        [],
        [],
        BASE_GRID,
        CALIBRATION,
        demoRules,
      );
      const sampleScaled = evaluateHexOverlayEconomyFast(
        straddling3!,
        3,
        hexLayers,
        [],
        [],
        [],
        BASE_GRID,
        { ...CALIBRATION, pixelsPerMile: CALIBRATION.pixelsPerMile * 2.5 },
        demoRules,
      );

      expect(sampleBase).not.toBeNull();
      expect(sampleBase!.whole.effectiveLV).toBeGreaterThan(4);
      expect(sampleBase!.whole.effectiveLV).toBeLessThan(8);
      expect(sampleScaled!.whole.effectiveLV).toBeCloseTo(sampleBase!.whole.effectiveLV, 6);
    });
  });

  describe('H-12: computeRulerSummaries terminates cleanly on cyclic raw domains', () => {
    it('does not hang when a ruler holds a domain pointing into an external liege cycle C -> A -> B -> A', () => {
      const ruler = createDefaultRulerRecord('rul-c', 'Baron C');

      // Raw cyclic domains: C -> A -> B -> A (neither A nor B is held by rul-c)
      const domA = makeDomain({ id: 'dom-a', name: 'Domain A', liegeDomainId: 'dom-b' });
      const domB = makeDomain({ id: 'dom-b', name: 'Domain B', liegeDomainId: 'dom-a' });
      const domC = makeDomain({
        id: 'dom-c',
        name: 'Domain C',
        rulerId: ruler.id,
        liegeDomainId: 'dom-a',
      });

      const domains = [domA, domB, domC];
      const realmNetwork = computeFeudalRealmNetwork({
        domains,
        rulers: [ruler],
        directMetricsByDomainId: new Map([
          [
            'dom-a',
            {
              directFamilies: 100,
              directSixMileHexes: 1,
              directGrossRevenueGp: 600,
              directNetIncomeBeforeTributeGp: 500,
            },
          ],
          [
            'dom-b',
            {
              directFamilies: 100,
              directSixMileHexes: 1,
              directGrossRevenueGp: 600,
              directNetIncomeBeforeTributeGp: 500,
            },
          ],
          [
            'dom-c',
            {
              directFamilies: 250,
              directSixMileHexes: 2,
              directGrossRevenueGp: 1500,
              directNetIncomeBeforeTributeGp: 1200,
            },
          ],
        ]),
      });

      const summaries = computeRulerSummaries({
        rulers: [ruler],
        domains,
        realmNetwork,
        domainNetIncomeById: new Map([
          ['dom-c', { netMonthlyIncomeGp: 1000, incomeForXpPurposesGp: 1000 }],
        ]),
      });

      expect(summaries.get(ruler.id)).toBeDefined();
      expect(summaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-c']);
      expect(summaries.get(ruler.id)!.realmFamiliesTotal).toBe(250);

      // Even if a caller passes an empty realmNetwork with raw cyclic domains, visited guard prevents infinite loop
      const rawOnlySummaries = computeRulerSummaries({
        rulers: [ruler],
        domains,
        realmNetwork: {
          byDomainId: new Map(),
          sovereignDomainIds: [],
          bottomUpOrder: [],
        },
        domainNetIncomeById: new Map(),
      });
      expect(rawOnlySummaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-c']);
      const domSelfLoop = makeDomain({
        id: 'dom-self',
        name: 'Self Loop',
        rulerId: ruler.id,
        liegeDomainId: 'dom-self',
      });
      const selfLoopSummaries = computeRulerSummaries({
        rulers: [ruler],
        domains: [domSelfLoop],
        realmNetwork: {
          byDomainId: new Map(),
          sovereignDomainIds: [],
          bottomUpOrder: [],
        },
        domainNetIncomeById: new Map(),
      });
      expect(selfLoopSummaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-self']);
    });
  });

  describe('H-13: removeDomainCascade cleans mine references and resets custom_domain surface mode', () => {
    it('clears regalianDomainId, surfaceOwnerDomainId, and resets custom_domain surfaceOwnerMode while preserving unrelated mines', () => {
      const domA = makeDomain({ id: 'dom-a', name: 'Barony A' });
      const domB = makeDomain({ id: 'dom-b', name: 'Barony B' });

      const territories = assignTerritoryPieces([], domA.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const settlements: SettlementRecord[] = [
        {
          id: 'stl-1',
          name: 'Town',
          x: 0,
          y: 0,
          settlementType: 'small_town',
          urbanFamilies: 200,
          marketClassOverride: null,
          isFortified: false,
          source: 'manual',
          domainIdOverride: domA.id,
          tags: [],
          notes: '',
        },
      ];

      const mineDeletedRefs = {
        ...createDefaultMineRecord({ id: 'min-1', x: 0, y: 0, depositType: 'iron' }),
        regalianDomainId: domA.id,
        surfaceOwnerMode: 'custom_domain' as const,
        surfaceOwnerDomainId: domA.id,
      };
      const mineChurchMode = {
        ...createDefaultMineRecord({ id: 'min-2', x: 10, y: 10, depositType: 'silver_lead' }),
        regalianDomainId: domA.id,
        surfaceOwnerMode: 'church' as const,
        surfaceOwnerDomainId: null,
      };
      const mineOtherDomain = {
        ...createDefaultMineRecord({ id: 'min-3', x: 20, y: 20, depositType: 'copper' }),
        regalianDomainId: domB.id,
        surfaceOwnerMode: 'custom_domain' as const,
        surfaceOwnerDomainId: domB.id,
      };

      const cleaned = removeDomainCascade(
        [domA, domB],
        territories,
        settlements,
        domA.id,
        [mineDeletedRefs, mineChurchMode, mineOtherDomain],
      );

      expect(cleaned.domains.map((d) => d.id)).toEqual(['dom-b']);
      expect(cleaned.territories).toHaveLength(0);
      expect(cleaned.settlements[0]!.domainIdOverride).toBeNull();

      const m1 = cleaned.mines.find((m) => m.id === 'min-1')!;
      expect(m1.regalianDomainId).toBeNull();
      expect(m1.surfaceOwnerDomainId).toBeNull();
      expect(m1.surfaceOwnerMode).toBe('territorial_lord');

      const m2 = cleaned.mines.find((m) => m.id === 'min-2')!;
      expect(m2.regalianDomainId).toBeNull();
      expect(m2.surfaceOwnerMode).toBe('church');

      const m3 = cleaned.mines.find((m) => m.id === 'min-3')!;
      expect(m3.regalianDomainId).toBe(domB.id);
      expect(m3.surfaceOwnerDomainId).toBe(domB.id);
      expect(m3.surfaceOwnerMode).toBe('custom_domain');
    });
  });

  describe('M-24: createLocalMapsMiddleware URL, symlink, SVG sandbox, and header hardening', () => {
    let tmpRoot: string;
    let refsDir: string;
    let outsideDir: string;
    let middleware: ReturnType<typeof createLocalMapsMiddleware>;

    beforeAll(() => {
      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'c1028-local-maps-'));
      refsDir = path.join(tmpRoot, 'references');
      outsideDir = path.join(tmpRoot, 'outside');
      fs.mkdirSync(refsDir, { recursive: true });
      fs.mkdirSync(outsideDir, { recursive: true });

      fs.writeFileSync(path.join(refsDir, 'valid.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      fs.writeFileSync(
        path.join(refsDir, 'vector.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      );
      fs.writeFileSync(path.join(refsDir, 'notes.txt'), 'not an image');
      fs.mkdirSync(path.join(refsDir, 'dir-as-image.png'), { recursive: true });
      fs.writeFileSync(path.join(outsideDir, 'secret.png'), Buffer.from([1, 2, 3, 4]));
      fs.symlinkSync(
        path.join(outsideDir, 'secret.png'),
        path.join(refsDir, 'escaped-link.png'),
      );

      middleware = createLocalMapsMiddleware(refsDir);
    });

    afterAll(() => {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    it('returns 400 on malformed URLs and invalid percent-encoding without throwing', async () => {
      const badUrl = await invokeMiddleware(middleware, 'http://[::1');
      expect(badUrl.statusCode).toBe(400);

      const badEncoding = await invokeMiddleware(middleware, '/__local-maps/%E0%A4%A.png');
      expect(badEncoding.statusCode).toBe(400);
    });

    it('rejects path traversal and symlinks pointing outside referencesDir with 403', async () => {
      const traversal = await invokeMiddleware(middleware, '/__local-maps/..%2Foutside%2Fsecret.png');
      expect(traversal.statusCode).toBe(403);

      const symlinkEscape = await invokeMiddleware(middleware, '/__local-maps/escaped-link.png');
      expect(symlinkEscape.statusCode).toBe(403);
    });

    it('passes through non-GET requests and returns 404 for unsupported extensions, missing files, or directories', async () => {
      const postRes = await invokeMiddleware(middleware, '/__local-maps/valid.png', 'POST');
      expect(postRes.nextCalled).toBe(true);

      const txtRes = await invokeMiddleware(middleware, '/__local-maps/notes.txt');
      expect(txtRes.statusCode).toBe(404);

      const missingRes = await invokeMiddleware(middleware, '/__local-maps/missing.png');
      expect(missingRes.statusCode).toBe(404);

      const dirRes = await invokeMiddleware(middleware, '/__local-maps/dir-as-image.png');
      expect(dirRes.statusCode).toBe(404);
    });

    it('serves valid PNG with nosniff and SVG with both nosniff and sandbox CSP', async () => {
      const pngRes = await invokeMiddleware(middleware, '/__local-maps/valid.png');
      expect(pngRes.statusCode).toBe(200);
      expect(pngRes.headers['content-type']).toBe('image/png');
      expect(pngRes.headers['x-content-type-options']).toBe('nosniff');
      expect(pngRes.headers['content-security-policy']).toBeUndefined();
      expect(pngRes.body).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const svgRes = await invokeMiddleware(middleware, '/__local-maps/vector.svg');
      expect(svgRes.statusCode).toBe(200);
      expect(svgRes.headers['content-type']).toBe('image/svg+xml');
      expect(svgRes.headers['x-content-type-options']).toBe('nosniff');
      expect(svgRes.headers['content-security-policy']).toBe('sandbox');

      const listRes = await invokeMiddleware(middleware, '/__local-maps/list');
      expect(listRes.statusCode).toBe(200);
      expect(listRes.headers['x-content-type-options']).toBe('nosniff');
      const parsed = JSON.parse(listRes.body.toString('utf8')) as {
        maps: Array<{ name: string }>;
      };
      expect(parsed.maps.some((m) => m.name === 'valid.png')).toBe(true);
    });
  });
});
