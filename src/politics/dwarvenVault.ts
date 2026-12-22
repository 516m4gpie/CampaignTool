/**
 * Pure ACKS II (RR pp. 341, 353–355, 432–439; JJ p. 121) & By This Axe (BtA Ch. 7–9)
 * Dwarven Vault evaluation, automatic militia garrison credit, Eldermoot benchmarks,
 * and Domain Levy/Militia summaries across all 5 ACKS II domain types.
 */

import {
  hexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  hexToImagePoint,
  imagePointToHex,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import type {
  DomainClassification,
  DomainRecord,
  DomainTerritoryPiece,
} from './domains';
import {
  DEFAULT_DWARVEN_VAULT_CONFIG,
  type DomainType,
  type DwarvenVaultConfig,
} from './politicsTypes';

const EPS = 1e-6;
const AXIAL_NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** BtA Ch. 9 p. 227: Base piltgarin (mushroom farming) Land Value per family/month. */
export const PILTGARIN_BASE_LV_GP = 4;
/** BtA Ch. 9 p. 230: Experimental mushroom farming Land Value per family/month (+1 gp at -1 Base Morale). */
export const PILTGARIN_EXPERIMENTAL_LV_GP = 5;
/** BtA Ch. 9 p. 227: Maximum sustainable mushroom farms per qualifying 6-mile forest hex before despoiling. */
export const PILTGARIN_MAX_PER_FOREST_HEX = 300;
/** BtA Ch. 9 p. 227: Each piltgarin family feeds itself plus 4 non-food-producing families (urban/mining). */
export const PILTGARIN_FEED_MULTIPLIER = 4;
/** BtA p. 177 / RR p. 354: Above-ground stronghold value cap (25% of total stronghold value). */
export const DWARVEN_ABOVE_GROUND_STRONGHOLD_MAX_RATIO = 0.25;
/** RR p. 341 & p. 355: Automatic trained militia credit per family for Dwarven Vaults & Elven Fastnesses. */
export const AUTO_MILITIA_GARRISON_CREDIT_GP = 2;
/** RR p. 439: Dwarven / Elven Trained Militia monthly wage (9 gp/mo -> 2/9 militia per family). */
export const TRAINED_MILITIA_WAGE_GP = 9;

function resolveDomainType(
  domain: Pick<DomainRecord, 'domainType' | 'isDwarvenDomain'>,
): DomainType {
  if (domain.domainType) return domain.domainType;
  return domain.isDwarvenDomain === true ? 'dwarven' : 'regular';
}

/**
 * Returns the ACKS II RR pp. 341, 355 automatic trained-militia garrison credit (gp/fam/mo).
 * - Dwarven Vaults (unless garrisoned by non-dwarves): 2 gp/fam
 * - Elven Fastnesses (unless garrisoned by non-elves): 2 gp/fam
 * - All other domain types: 0 gp/fam
 */
export function getAutoMilitiaGarrisonCreditGp(
  domain: Pick<DomainRecord, 'domainType' | 'isDwarvenDomain' | 'dwarvenVault' | 'hasNonElvenGarrison'>,
): number {
  const dt = resolveDomainType(domain);
  if (dt === 'dwarven') {
    return domain.dwarvenVault?.hasNonDwarvenGarrison ? 0 : AUTO_MILITIA_GARRISON_CREDIT_GP;
  }
  if (dt === 'elven') {
    return domain.hasNonElvenGarrison ? 0 : AUTO_MILITIA_GARRISON_CREDIT_GP;
  }
  return 0;
}

/**
 * Returns the RAW cash garrison gp/fam/mo needed to avoid a morale penalty
 * for a given effective territory classification and domain type (RR pp. 341, 348, 355).
 */
export function getRecommendedCashGarrisonGp(
  effectiveClassification: DomainClassification,
  domain: Pick<DomainRecord, 'domainType' | 'isDwarvenDomain' | 'dwarvenVault' | 'hasNonElvenGarrison'>,
): number {
  const target =
    effectiveClassification === 'outlands'
      ? 4
      : effectiveClassification === 'borderlands'
        ? 3
        : 2;
  const credit = getAutoMilitiaGarrisonCreditGp(domain);
  return Math.max(0, target - credit);
}

/**
 * Counts unique 6-mile `forest` or `dense_forest` hexes that are owned by or adjacent to
 * a domain's territory pieces (BtA Ch. 9 p. 227: 300 mushroom farms per qualifying forest hex).
 */
export function countQualifyingVaultForestHexes(params: {
  domainId: string;
  territories: readonly DomainTerritoryPiece[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): number {
  const { domainId, territories, hexLayers, baseConfig, calibration } = params;
  const owned6MiCoords = new Map<string, { q: number; r: number }>();

  for (const piece of territories) {
    if (piece.domainId !== domainId) continue;
    if (piece.resolution === 6) {
      const k = hexKey({ q: piece.q, r: piece.r });
      owned6MiCoords.set(k, { q: piece.q, r: piece.r });
    } else {
      const fineCfg = gridConfigForResolution(baseConfig, piece.resolution as HexResolutionMiles);
      const pt = hexToImagePoint({ q: piece.q, r: piece.r }, fineCfg, calibration);
      const coarse = imagePointToHex(pt, baseConfig, calibration);
      const k = hexKey(coarse);
      owned6MiCoords.set(k, { q: coarse.q, r: coarse.r });
    }
  }

  if (owned6MiCoords.size === 0) return 0;

  const candidateKeys = new Set<string>();
  for (const [k, coord] of owned6MiCoords) {
    candidateKeys.add(k);
    for (const [dq, dr] of AXIAL_NEIGHBOR_OFFSETS) {
      candidateKeys.add(hexKey({ q: coord.q + dq, r: coord.r + dr }));
    }
  }

  let count = 0;
  for (const k of candidateKeys) {
    const rec = hexLayers.hexes6mi[k];
    if (rec && (rec.terrain === 'forest' || rec.terrain === 'dense_forest')) {
      count += 1;
    }
  }
  return count;
}

export interface EldermootSeatBenchmark {
  minSeats: number;
  maxSeats: number;
  suggestedSeats: number;
  diceFormula: string;
  typicalElderLevelOffset: number;
}

function safeFiniteNonNeg(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Computes the By This Axe (BtA pp. 195–198) Eldermoot seat count range & suggested midpoint
 * from total vault families (peasant + piltgarin + mining + urban).
 */
export function computeEldermootSeatBenchmark(totalFamilies: number): EldermootSeatBenchmark {
  const f = Math.round(safeFiniteNonNeg(totalFamilies));
  if (f <= 200) {
    const d10Count = Math.max(1, Math.ceil(Math.max(1, f) / 40));
    const minSeats = d10Count;
    const maxSeats = d10Count * 10;
    const suggestedSeats = Math.max(4, Math.round(d10Count * 5.5));
    return {
      minSeats,
      maxSeats,
      suggestedSeats,
      diceFormula: `${d10Count}d10`,
      typicalElderLevelOffset: suggestedSeats <= 15 ? -3 : suggestedSeats <= 50 ? -5 : -7,
    };
  }
  const extraD4 = Math.floor((f - 200) / 200);
  const minSeats = 5 + extraD4;
  const maxSeats = 50 + extraD4 * 4;
  const suggestedSeats = Math.round(27.5 + extraD4 * 2.5);
  return {
    minSeats,
    maxSeats,
    suggestedSeats,
    diceFormula: extraD4 > 0 ? `5d10 + ${extraD4}d4` : '5d10',
    typicalElderLevelOffset: suggestedSeats <= 15 ? -3 : suggestedSeats <= 50 ? -5 : -7,
  };
}

export interface DwarvenVaultSummary {
  piltgarinFamilies: number;
  experimentalMycoculture: boolean;
  piltgarinLandValueGp: number;
  piltgarinLandRevenueGp: number;
  piltgarinServiceRevenueGp: number;
  piltgarinTaxRevenueGp: number;
  autoDetectedForestHexes: number;
  qualifyingForestHexes: number;
  forestHexesOverridden: boolean;
  piltgarinCap: number;
  piltgarinExceedsCap: boolean;
  needToFeedDemand: number;
  needToFeedSupply: number;
  needToFeedShortfall: number;
  needToFeedWaived: boolean;
  aboveGroundStrongholdValueGp: number;
  totalStrongholdValueGp: number;
  aboveGroundSharePct: number;
  aboveGroundExceedsCap: boolean;
  hasNonDwarvenGarrison: boolean;
  autoMilitiaCreditGpPerFam: number;
  workGangMineCount: number;
  eldermootBenchmark: EldermootSeatBenchmark;
}

export function evaluateDwarvenVaultSummary(params: {
  config?: DwarvenVaultConfig | null;
  ruralFamilies: number;
  urbanFamilies: number;
  minerFamilies: number;
  ruralTaxRateGp: number;
  totalStrongholdValueGp: number;
  autoDetectedForestHexes: number;
  workGangMineCount: number;
}): DwarvenVaultSummary {
  const cfg = params.config ?? DEFAULT_DWARVEN_VAULT_CONFIG;
  const piltgarinFamilies = Math.round(safeFiniteNonNeg(cfg.piltgarinFamilies));
  const experimentalMycoculture = cfg.experimentalMycoculture === true;
  const piltgarinLandValueGp = experimentalMycoculture
    ? PILTGARIN_EXPERIMENTAL_LV_GP
    : PILTGARIN_BASE_LV_GP;
  const piltgarinLandRevenueGp = piltgarinFamilies * piltgarinLandValueGp;
  const piltgarinServiceRevenueGp = piltgarinFamilies * 4;
  const piltgarinTaxRevenueGp = piltgarinFamilies * safeFiniteNonNeg(params.ruralTaxRateGp);

  const forestHexesOverridden =
    cfg.qualifyingForestHexesOverride !== null &&
    Number.isFinite(cfg.qualifyingForestHexesOverride);
  const autoDetectedForestHexes = Math.round(safeFiniteNonNeg(params.autoDetectedForestHexes));
  const qualifyingForestHexes = forestHexesOverridden
    ? Math.round(safeFiniteNonNeg(cfg.qualifyingForestHexesOverride))
    : autoDetectedForestHexes;
  const piltgarinCap = qualifyingForestHexes * PILTGARIN_MAX_PER_FOREST_HEX;
  const piltgarinExceedsCap = piltgarinFamilies > piltgarinCap + EPS;

  const rural = safeFiniteNonNeg(params.ruralFamilies);
  const urban = safeFiniteNonNeg(params.urbanFamilies);
  const miners = safeFiniteNonNeg(params.minerFamilies);
  const needToFeedDemand = Math.round((urban + miners) * 100) / 100;
  const needToFeedSupply =
    Math.round((rural + PILTGARIN_FEED_MULTIPLIER * piltgarinFamilies) * 100) / 100;
  const needToFeedWaived = cfg.hasNonDwarvenFoodTradeRoute === true;
  const needToFeedShortfall = needToFeedWaived
    ? 0
    : Math.max(0, Math.round((needToFeedDemand - needToFeedSupply) * 100) / 100);

  const aboveGroundStrongholdValueGp = Math.round(
    safeFiniteNonNeg(cfg.aboveGroundStrongholdValueGp),
  );
  const totalStrongholdValueGp = safeFiniteNonNeg(params.totalStrongholdValueGp);
  const aboveGroundSharePct =
    totalStrongholdValueGp > EPS
      ? Math.round((aboveGroundStrongholdValueGp / totalStrongholdValueGp) * 1000) / 10
      : aboveGroundStrongholdValueGp > 0
        ? 100
        : 0;
  const aboveGroundExceedsCap =
    aboveGroundStrongholdValueGp > EPS &&
    (totalStrongholdValueGp <= EPS ||
      aboveGroundStrongholdValueGp >
        totalStrongholdValueGp * DWARVEN_ABOVE_GROUND_STRONGHOLD_MAX_RATIO + EPS);

  const hasNonDwarvenGarrison = cfg.hasNonDwarvenGarrison === true;
  const autoMilitiaCreditGpPerFam = hasNonDwarvenGarrison ? 0 : AUTO_MILITIA_GARRISON_CREDIT_GP;
  const totalVaultFamilies = rural + piltgarinFamilies + miners + urban;

  return {
    piltgarinFamilies,
    experimentalMycoculture,
    piltgarinLandValueGp,
    piltgarinLandRevenueGp,
    piltgarinServiceRevenueGp,
    piltgarinTaxRevenueGp,
    autoDetectedForestHexes: Math.max(0, Math.round(params.autoDetectedForestHexes)),
    qualifyingForestHexes,
    forestHexesOverridden,
    piltgarinCap,
    piltgarinExceedsCap,
    needToFeedDemand,
    needToFeedSupply,
    needToFeedShortfall,
    needToFeedWaived,
    aboveGroundStrongholdValueGp,
    totalStrongholdValueGp,
    aboveGroundSharePct,
    aboveGroundExceedsCap,
    hasNonDwarvenGarrison,
    autoMilitiaCreditGpPerFam,
    workGangMineCount: Math.max(0, Math.round(params.workGangMineCount)),
    eldermootBenchmark: computeEldermootSeatBenchmark(totalVaultFamilies),
  };
}

export interface DomainLevySummary {
  domainType: DomainType;
  levyLabel: string;
  maxTroops: number;
  veteranTroops: number | null;
  autoGarrisonCreditGpPerFam: number;
  unitWageGp: number;
  summaryText: string;
  sourceRef: string;
}

/**
 * Computes the ACKS II RR pp. 341, 353–355, 432–439 domain levy / militia benchmark
 * for any of the 5 domain types.
 */
export function computeDomainLevySummary(params: {
  domain: Pick<DomainRecord, 'domainType' | 'isDwarvenDomain' | 'dwarvenVault' | 'hasNonElvenGarrison'>;
  ruralFamilies: number;
  fiscalFamilies: number;
}): DomainLevySummary {
  const dt = resolveDomainType(params.domain);
  const rural = Math.max(0, Math.floor(params.ruralFamilies));
  const fiscal = Math.max(0, Math.floor(params.fiscalFamilies));
  const credit = getAutoMilitiaGarrisonCreditGp(params.domain);

  if (dt === 'barbarian') {
    const maxTroops = rural;
    const veterans = Math.floor(maxTroops / 3);
    return {
      domainType: dt,
      levyLabel: 'Clanhold Warriors',
      maxTroops,
      veteranTroops: veterans,
      autoGarrisonCreditGpPerFam: 0,
      unitWageGp: 0,
      summaryText: `Up to ${maxTroops.toLocaleString()} Clanhold Warriors (${veterans.toLocaleString()} veterans, 0 wages/morale/revenue loss; no militia/conscripts).`,
      sourceRef: 'RR pp. 353, 433',
    };
  }

  if (dt === 'dwarven') {
    const maxTroops = Math.floor((fiscal * AUTO_MILITIA_GARRISON_CREDIT_GP) / TRAINED_MILITIA_WAGE_GP);
    return {
      domainType: dt,
      levyLabel: 'Dwarven Trained Militia',
      maxTroops,
      veteranTroops: null,
      autoGarrisonCreditGpPerFam: credit,
      unitWageGp: TRAINED_MILITIA_WAGE_GP,
      summaryText:
        credit > 0
          ? `${maxTroops.toLocaleString()} Trained Militia (2 gp/fam @ 9 gp/mo heavy gear; auto-credits +2 gp/fam garrison).`
          : `${maxTroops.toLocaleString()} Trained Militia potential (auto garrison credit disabled while non-dwarven troops garrison vault).`,
      sourceRef: 'RR pp. 341, 355, 439',
    };
  }

  if (dt === 'elven') {
    const maxTroops = Math.floor((fiscal * AUTO_MILITIA_GARRISON_CREDIT_GP) / TRAINED_MILITIA_WAGE_GP);
    return {
      domainType: dt,
      levyLabel: 'Elven Trained Militia',
      maxTroops,
      veteranTroops: null,
      autoGarrisonCreditGpPerFam: credit,
      unitWageGp: TRAINED_MILITIA_WAGE_GP,
      summaryText:
        credit > 0
          ? `${maxTroops.toLocaleString()} Trained Militia (2 gp/fam @ 9 gp/mo light gear; auto-credits +2 gp/fam garrison).`
          : `${maxTroops.toLocaleString()} Trained Militia potential (auto garrison credit & Animal Friendship lost while non-elven troops garrison fastness).`,
      sourceRef: 'RR pp. 341, 355, 439',
    };
  }

  const normalLevy = Math.floor(fiscal * 0.1);
  const maxLevy = Math.floor(fiscal * 0.2);
  return {
    domainType: dt,
    levyLabel: 'Militia / Conscripts',
    maxTroops: maxLevy,
    veteranTroops: null,
    autoGarrisonCreditGpPerFam: 0,
    unitWageGp: 0,
    summaryText: `Up to ${normalLevy.toLocaleString()} (−1 morale) or ${maxLevy.toLocaleString()} (−2 morale) militia/conscripts (10% / 20% of ${fiscal.toLocaleString()} fiscal fam).`,
    sourceRef: 'RR pp. 432–433',
  };
}
