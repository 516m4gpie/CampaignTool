import type { MultiscaleHexLayers } from '../src/campaign/hexData';
import { createDefaultHexRecord, createEmptyMultiscaleLayers, type HexRecord } from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import { assignTerritoryPieces, type DomainRecord, type DomainTerritoryPiece, type TerritoryTarget } from '../src/politics/domains';
import type { DemographicRulesConfig, SerfdomCounts } from '../src/simulation/demographicTypes';
import { createDefaultHexDemographics, createDefaultRaceComposition, createDefaultRuralProfile } from '../src/simulation/demographicTypes';
import type { DomainBigBrushRequest } from '../src/simulation/domainBigBrush';
import { createDefaultDomainFiscalSettings } from '../src/simulation/economyTypes';
import { scaleRuralProfileToFamilies } from '../src/simulation/moraleSimulation';

export const geometry = { baseConfig: ARRAT_DEFAULT_HEX_GRID, calibration: ARRAT_DEFAULT_CALIBRATION };
export const arratGrid = [geometry.baseConfig, geometry.calibration] as const;
export const westHalf = { kind: 'half', axis: 'vertical', side: 'negative' } as const;
export const eastHalf = { ...westHalf, side: 'positive' } as const;

/** Inputs shared by the brush preview, application and fiscal ledger for the same map. */
export function simulationWorld(
  hexLayers: MultiscaleHexLayers,
  domains: DomainRecord[],
  territories: DomainTerritoryPiece[],
  demographicRules: DemographicRulesConfig,
  settlements: SettlementRecord[] = [],
) {
  return { ...geometry, hexLayers, domains, territories, demographicRules, settlements, features: [] };
}

export function cell(
  resolution: TerritoryTarget['resolution'],
  q = 0,
  r = 0,
  part: TerritoryTarget['part'] = { kind: 'full' },
): TerritoryTarget {
  return { resolution, coord: { q, r }, part };
}

/** The fine west half inherits 120 families from a 480/0 split on the coarse cell. */
export function asymmetricHoldings() {
  let territories = assignTerritoryPieces([], 'a', [cell(6, 0, 0, westHalf)]);
  territories = assignTerritoryPieces(territories, 'd', [cell(6, 0, 0, eastHalf)]);
  territories = assignTerritoryPieces(territories, 'b', [cell(3, 0, 0, westHalf)]);
  const hexLayers = createEmptyMultiscaleLayers();
  const demographics = createDefaultHexDemographics(480);
  demographics.halfOverrides = {
    axis: 'vertical',
    negative: { ...createDefaultRuralProfile(480), churchSharePct: 25 },
    positive: createDefaultRuralProfile(0),
  };
  hexLayers.hexes6mi['0,0'] = makeHex(0, 0, { demographics });
  return { territories, hexLayers };
}

export function makeHex(q: number, r: number, overrides: Partial<HexRecord> = {}): HexRecord {
  return { ...createDefaultHexRecord({ q, r }), ...overrides };
}

export function makeDomain(id: string, name: string, overrides: Partial<DomainRecord> = {}): DomainRecord {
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
    ...overrides,
  };
}

export function fiscalDomain({
  id,
  name,
  ...overrides
}: Pick<DomainRecord, 'id' | 'name'> & Partial<DomainRecord>): DomainRecord {
  return makeDomain(id, name, { fiscal: createDefaultDomainFiscalSettings(), ...overrides });
}

export function makeSettlement(
  id: string,
  x: number,
  y: number,
  urbanFamilies: number,
  overrides: Partial<SettlementRecord> = {},
): SettlementRecord {
  return {
    id,
    name: id,
    x,
    y,
    settlementType: 'village',
    urbanFamilies,
    marketClassOverride: null,
    isFortified: false,
    source: 'manual',
    tags: [],
    notes: '',
    ...overrides,
  };
}

export function serfdom(counts: Partial<SerfdomCounts>): SerfdomCounts {
  return { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0, ...counts };
}

/** A brush with every operation off until the test explicitly enables it. */
export function brushRequest(domainId: string, changes: Partial<DomainBigBrushRequest>): DomainBigBrushRequest {
  return {
    domainId,
    applyRural: false,
    targetRuralFamilies: 0,
    ruralMode: 'carrying_capacity',
    applyUrban: false,
    targetUrbanFamilies: 0,
    urbanMode: 'priority_by_tier',
    applyChurchPct: false,
    targetChurchPct: 0,
    respectPinned: true,
    ...changes,
  };
}

export function makePopulatedHex(q: number, r: number, families: number): HexRecord {
  const base = createDefaultHexRecord({ q, r });
  const profile = scaleRuralProfileToFamilies(
    {
      ruralFamilies: 100,
      churchMode: 'percent',
      churchSharePct: 20,
      churchFamilies: 20,
      secularSerfdom: { full_serf: 40, two_thirds_serf: 20, one_third_serf: 10, freeholder: 10 },
      churchSerfdom: serfdom({ full_serf: 20 }),
      raceComposition: createDefaultRaceComposition(),
    },
    families,
  );
  return {
    ...base,
    civilized: true,
    terrain: 'farmland',
    demographics: {
      whole: profile,
      halfOverrides: null,
      classificationOverride: null,
      minerFamilies: 0,
      maxRuralFamiliesOverride: null,
    },
  };
}
