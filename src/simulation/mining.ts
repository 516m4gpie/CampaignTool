import {
  getLayerForResolution,
  hexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  getEntityHexCoord,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution, resolveHexAtResolution } from '../geometry/multiscale';
import {
  findDirectDomainAtPoint,
  resolveHalfSideForPoint,
  sanitizeDomainFiscalSettings,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  getTerrainLandValueDice,
  type DomainFiscalSettings,
  type HexOreMode,
} from './economyTypes';
import {
  BERGREGAL_PRESET_BY_ID,
  BERGRECHT_CHARTER_BY_TIER,
  DEFAULT_MINING_RULES,
  MINE_DEPOSIT_BY_ID,
  type BergrechtCharterTier,
  type MineDepositType,
  type MineEvaluationBreakdown,
  type MineLaborRegime,
  type MineRecord,
  type MiningRulesConfig,
  type WoodlandCoppiceStatus,
} from './miningTypes';
import { mulberry32 } from './prng';

const EPS = 1e-9;

function normalizeZero(n: number): number {
  return Math.abs(n) < EPS ? 0 : n;
}

function normalizeAssignedFamilies(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function roundToTwo(n: number): number {
  return normalizeZero(Math.round(n * 100) / 100);
}

function formatCompact(n: number): string {
  const clean = normalizeZero(n);
  if (Math.abs(clean - Math.round(clean)) < 1e-4) {
    return Math.round(clean).toLocaleString();
  }
  return (Math.round(clean * 100) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

// ---------------------------------------------------------------------------
// 1. Rules & Helper Functions
// ---------------------------------------------------------------------------

export function getDefaultCharterTierForDeposit(
  depositType: MineDepositType,
  rules: MiningRulesConfig = DEFAULT_MINING_RULES,
): BergrechtCharterTier {
  if (!rules.enableBergrechtCharters || rules.defaultCharterTierMode === 'all_t1') {
    return 1;
  }
  const meta = MINE_DEPOSIT_BY_ID[depositType];
  // GM Ruling #3: Tier 2 (Bergordnung) for Iron/Copper/Stone; Tier 3 (Bergfreiheit) for Silver/Gold/Gems/Salt
  if (meta.bergregalScope === 'upper') {
    return 3;
  }
  return 2;
}

export function getEffectiveBergregalRates(rules: MiningRulesConfig = DEFAULT_MINING_RULES): {
  zehntRate: number;
  mintPreemptionRate: number;
  erbkuxShare: number;
  quarryGaleRate: number;
} {
  if (rules.bergregalPreset !== 'custom') {
    const preset = BERGREGAL_PRESET_BY_ID[rules.bergregalPreset];
    return {
      zehntRate: preset.zehntRate,
      mintPreemptionRate: preset.mintPreemptionRate,
      erbkuxShare: preset.erbkuxShare,
      quarryGaleRate: Number.isFinite(rules.quarryGaleRate)
        ? Math.max(0, Math.min(1, rules.quarryGaleRate))
        : 0.25,
    };
  }
  return {
    zehntRate: Number.isFinite(rules.zehntRate) ? Math.max(0, Math.min(1, rules.zehntRate)) : 0.1,
    mintPreemptionRate: Number.isFinite(rules.mintPreemptionRate)
      ? Math.max(0, Math.min(1, rules.mintPreemptionRate))
      : 0.05,
    erbkuxShare: Number.isFinite(rules.erbkuxShare)
      ? Math.max(0, Math.min(1, rules.erbkuxShare))
      : 4 / 128,
    quarryGaleRate: Number.isFinite(rules.quarryGaleRate)
      ? Math.max(0, Math.min(1, rules.quarryGaleRate))
      : 0.25,
  };
}

/**
 * Maximum industrial improvement bonus (+gp/fam/mo at 33 gp × Cap per +1 gp):
 * - Dwarves always have hydraulic/industrial tech available up to +4 gp (GM Ruling #7).
 * - Humans: +2 gp FT when `humanHydraulicTechUnlocked` is true (else +1 gp); +1 gp Seasonal.
 * - Slave work gangs: 0.
 */
export function getIndustrialImprovementCap(
  laborRegime: MineLaborRegime,
  rules: MiningRulesConfig = DEFAULT_MINING_RULES,
): number {
  switch (laborRegime) {
    case 'dwarf_bta':
      return 4;
    case 'human_full_time':
      return rules.humanHydraulicTechUnlocked ? 2 : 1;
    case 'human_seasonal':
      return 1;
    case 'work_gang':
      return 0;
  }
}

/**
 * Agricultural carrying-capacity slots deducted by a mine on its enclosing hex:
 * - Dwarves: 0 slots (BtA p. 212)
 * - Human Full-Time: 1.0 slot per family (RULES.md §3.5)
 * - Human Seasonal (Bergsmän): `rules.seasonalAgCapSlot` (1.0 default or 0.5 toggle, GM Ruling #2)
 * - Unfree Work Gang: 2.5 peasant slots per 5-adult work gang (BtA p. 220)
 */
export function getMineAgCapSlotsDeducted(
  mine: Pick<MineRecord, 'laborRegime' | 'assignedFamilies'>,
  rules: MiningRulesConfig = DEFAULT_MINING_RULES,
): number {
  const n = normalizeAssignedFamilies(mine.assignedFamilies);
  if (n === 0) return 0;
  switch (mine.laborRegime) {
    case 'dwarf_bta':
      return 0;
    case 'human_full_time':
      return n;
    case 'human_seasonal':
      return normalizeZero(n * (rules.seasonalAgCapSlot === 0.5 ? 0.5 : 1.0));
    case 'work_gang':
      return normalizeZero(n * 2.5);
  }
}

/** Only human mines with charters enabled can use the stored charter tier. */
export function getEffectiveMineCharterTier(
  mine: Pick<MineRecord, 'laborRegime' | 'charterTier'>,
  rules: MiningRulesConfig,
): BergrechtCharterTier {
  const isHuman = mine.laborRegime === 'human_full_time' || mine.laborRegime === 'human_seasonal';
  return isHuman && rules.enableBergrechtCharters ? mine.charterTier : 1;
}

/**
 * Exact integer freedom weight (0..3) for a mine's families when pooling into
 * domain FreedomMoraleBreakdown (RULES.md §3.7).
 * Returns null for Dwarven vaults & slave work gangs (do not pool into peasant serfdom morale).
 */
export function getMineFreedomWeight(
  mine: Pick<MineRecord, 'laborRegime' | 'charterTier'>,
  rules: MiningRulesConfig = DEFAULT_MINING_RULES,
): 0 | 1 | 2 | 3 | null {
  if (mine.laborRegime === 'dwarf_bta' || mine.laborRegime === 'work_gang') {
    return null;
  }
  const effectiveTier = getEffectiveMineCharterTier(mine, rules);
  return BERGRECHT_CHARTER_BY_TIER[effectiveTier].freedomWeight;
}

/** Deterministic spatial containment helper matching `getSettlementsInHex`. */
export function getMinesInHex(
  mines: readonly MineRecord[],
  coord: AxialCoord,
  baseGridConfig: HexGridConfig,
  resolution: HexResolutionMiles,
  calibration: ScaleCalibration,
): MineRecord[] {
  const targetKey = hexKey(coord);
  return mines.filter(
    (m) => hexKey(getEntityHexCoord(m, baseGridConfig, resolution, calibration)) === targetKey,
  );
}

/**
 * Creates a sensible default `MineRecord` anchored at `(x, y)` respecting the
 * GM-ratified Stage 9 defaults (split T2/T3 charters, 100-fam human capacity, etc.).
 */
export function createDefaultMineRecord(params: {
  id: string;
  name?: string;
  x: number;
  y: number;
  depositType?: MineDepositType;
  laborRegime?: MineLaborRegime;
  rules?: MiningRulesConfig;
}): MineRecord {
  const rules = params.rules ?? DEFAULT_MINING_RULES;
  const depositType = params.depositType ?? 'iron';
  const meta = MINE_DEPOSIT_BY_ID[depositType];
  const laborRegime: MineLaborRegime =
    params.laborRegime ?? (meta.bergregalScope === 'upper' ? 'human_full_time' : 'human_seasonal');
  const charterTier =
    laborRegime === 'dwarf_bta' || laborRegime === 'work_gang'
      ? 1
      : getDefaultCharterTierForDeposit(depositType, rules);
  const sustainableCapacity =
    laborRegime === 'dwarf_bta' ? 200 : depositType === 'rock_salt' ? 50 : 100;
  const initialReserves = sustainableCapacity * 240;

  return {
    id: params.id,
    name: params.name ?? meta.label,
    x: params.x,
    y: params.y,
    depositType,
    laborRegime,
    charterTier,
    regalianDomainId: null,
    surfaceOwnerMode: 'territorial_lord',
    surfaceOwnerDomainId: null,
    assignedFamilies: Math.min(50, sustainableCapacity),
    sustainableCapacity,
    depositReserves: initialReserves,
    initialReserves,
    industrialImprovementBonus: 0,
    isShallowPhaseOverride: null,
    linkedSettlementId: null,
    hasActiveConstructionNearby: false,
    timberAccessDenied: false,
    manualRevenueOverrideGp: null,
    tags: [],
    notes: '',
  };
}

// ---------------------------------------------------------------------------
// 2. Seeded Capacity & Reserves Roller (BtA Table 5 + 0.5x Human Scaling)
// ---------------------------------------------------------------------------

function rollExplodingDie(rng: () => number, sides: number, maxExplosions = 5): number {
  let total = 0;
  for (let i = 0; i <= maxExplosions; i++) {
    const roll = Math.floor(rng() * sides) + 1;
    total += roll;
    if (roll < sides) break;
  }
  return total;
}

/**
 * Deterministic seeded roller for Sustainable Capacity & Reserves (BtA Table 5,
 * with 50% Inferior Mineralogy scaling for human regimes per BtA p. 220 & design doc §4.1).
 */
export function rollMineCapacityAndReserves(
  depositType: MineDepositType,
  laborRegime: MineLaborRegime,
  seed: number,
): { sustainableCapacity: number; depositReserves: number } {
  const meta = MINE_DEPOSIT_BY_ID[depositType];
  const rng = mulberry32(seed);
  const scale = laborRegime === 'dwarf_bta' ? 1.0 : 0.5;

  let capacity: number;
  if (depositType === 'rock_salt') {
    const d3 = rollExplodingDie(rng, 3);
    capacity = Math.max(50, Math.round(d3 * 100 * scale));
  } else {
    const dieRoll = rollExplodingDie(rng, meta.capacityDieSides);
    const dwarfCap = 200 + (dieRoll - 1) * 200;
    capacity = Math.max(50, Math.round(dwarfCap * scale));
  }

  // Reserves: 1d4 * 10 years of capacity (120 to 480 capacity-months; mirrors BtA multi-decade veins)
  const decadeRoll = Math.floor(rng() * 4) + 1;
  const depositReserves = capacity * decadeRoll * 120;
  return { sustainableCapacity: capacity, depositReserves };
}

// ---------------------------------------------------------------------------
// 3. Spatial Context Checks (Quarry Transport Friction & Woodland Coppice)
// ---------------------------------------------------------------------------

const FORESTED_TERRAINS: ReadonlySet<TerrainType> = new Set([
  'forest',
  'dense_forest',
  'jungle',
]);

/**
 * Checks whether a stone quarry is landlocked:
 * False (NOT landlocked) if enclosing 6-mi hex has `hasRiver` or `hasMaritimeAccess`,
 * OR `mine.hasActiveConstructionNearby` is true, OR any settlement with `urbanFamilies >= 500`
 * (Small Town+) lies within 24 miles (`24 * calibration.pixelsPerMile` px).
 */
export function isQuarryLandlocked(
  mine: Pick<MineRecord, 'x' | 'y' | 'hasActiveConstructionNearby'>,
  hexLayers: MultiscaleHexLayers,
  settlements: readonly SettlementRecord[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): boolean {
  if (mine.hasActiveConstructionNearby) return false;

  const coord6 = imagePointToHex({ x: mine.x, y: mine.y }, baseConfig, calibration);
  const resolved = resolveHexAtResolution(coord6, 6, hexLayers, baseConfig, calibration);
  if (resolved.record.hasRiver || resolved.record.hasMaritimeAccess) {
    return false;
  }

  const maxDistPx = 24 * calibration.pixelsPerMile;
  const maxDistSq = maxDistPx * maxDistPx;
  for (const s of settlements) {
    if (s.urbanFamilies >= 500) {
      const dx = s.x - mine.x;
      const dy = s.y - mine.y;
      if (dx * dx + dy * dy <= maxDistSq + EPS) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Checks whether the enclosing 6-mi hex or any adjacent 6-mi hex is forested,
 * and compares total FT-equivalent smelting families in the hex against
 * `rules.woodlandSustainableCap` (100 FT / 200 Seasonal).
 */
export function evaluateWoodlandCoppice(
  mine: MineRecord,
  allMines: readonly MineRecord[],
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  rules: MiningRulesConfig,
): {
  status: WoodlandCoppiceStatus;
  hexSmelterFtEquivTotal: number;
  despoilingMonthlyUnits: number;
} {
  const meta = MINE_DEPOSIT_BY_ID[mine.depositType];
  const n = normalizeAssignedFamilies(mine.assignedFamilies);
  const regimeFactor = mine.laborRegime === 'human_seasonal' ? 0.5 : 1.0;

  if (!rules.enableDespoiling || n === 0) {
    return { status: 'not_applicable', hexSmelterFtEquivTotal: 0, despoilingMonthlyUnits: 0 };
  }

  const coord6 = imagePointToHex({ x: mine.x, y: mine.y }, baseConfig, calibration);
  const coordKey = hexKey(coord6);

  if (!meta.isSmelted) {
    // Non-smelted mines & quarries still accumulate scaled BtA despoiling units (0.25x for quarries)
    const despoilingMonthlyUnits = normalizeZero(n * regimeFactor * meta.despoilRateMultiplier);
    return {
      status: meta.isQuarry ? 'not_applicable' : 'despoiling',
      hexSmelterFtEquivTotal: 0,
      despoilingMonthlyUnits,
    };
  }

  // Sum FT-equivalent smelters in the same 6-mi hex (1.0 FT, 0.5 Seasonal)
  let hexSmelterFtEquivTotal = 0;
  for (const other of allMines) {
    const otherMeta = MINE_DEPOSIT_BY_ID[other.depositType];
    const otherN = normalizeAssignedFamilies(other.assignedFamilies);
    if (!otherMeta.isSmelted || otherN <= 0) continue;
    const otherCoord = imagePointToHex({ x: other.x, y: other.y }, baseConfig, calibration);
    if (hexKey(otherCoord) === coordKey) {
      const f = other.laborRegime === 'human_seasonal' ? 0.5 : 1.0;
      hexSmelterFtEquivTotal += otherN * f;
    }
  }
  hexSmelterFtEquivTotal = normalizeZero(hexSmelterFtEquivTotal);

  // Check if enclosing or any adjacent 6-mi hex is forested
  const AXIAL_DIRS: readonly [number, number][] = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ];
  const candidates: AxialCoord[] = [
    coord6,
    ...AXIAL_DIRS.map(([dq, dr]) => ({ q: coord6.q + dq, r: coord6.r + dr })),
  ];
  let hasForestAccess = false;
  for (const c of candidates) {
    const rec = resolveHexAtResolution(c, 6, hexLayers, baseConfig, calibration).record;
    if (rec.terrain !== null && FORESTED_TERRAINS.has(rec.terrain)) {
      hasForestAccess = true;
      break;
    }
  }

  const cap = Math.max(0, rules.woodlandSustainableCap);
  if (hasForestAccess && hexSmelterFtEquivTotal <= cap + EPS) {
    return {
      status: 'sustainable',
      hexSmelterFtEquivTotal,
      despoilingMonthlyUnits: 0,
    };
  }

  const excessFactor =
    hasForestAccess && hexSmelterFtEquivTotal > EPS
      ? Math.max(0, (hexSmelterFtEquivTotal - cap) / hexSmelterFtEquivTotal)
      : 1.0;
  const despoilingMonthlyUnits = normalizeZero(
    n * regimeFactor * meta.despoilRateMultiplier * excessFactor,
  );
  return {
    status: 'despoiling',
    hexSmelterFtEquivTotal,
    despoilingMonthlyUnits,
  };
}

// ---------------------------------------------------------------------------
// 4. Authoritative Per-Mine Fiscal & Demographic Evaluator
// ---------------------------------------------------------------------------

function resolveSurfaceChurchShareAtPoint(
  point: { x: number; y: number },
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): number {
  for (const res of [1, 3, 6] as const) {
    const cfg = gridConfigForResolution(baseConfig, res);
    const coord = imagePointToHex(point, cfg, calibration);
    const rec = getLayerForResolution(hexLayers, res)[hexKey(coord)];
    const demo = rec?.demographics;
    if (!demo) continue;

    let profile = demo.whole;
    if (demo.halfOverrides) {
      const center = hexToImagePoint(coord, cfg, calibration);
      const side = resolveHalfSideForPoint(point, center, demo.halfOverrides.axis);
      profile = demo.halfOverrides[side];
    }

    if (profile.churchMode === 'families') {
      const rural = Number.isFinite(profile.ruralFamilies) ? Math.max(0, profile.ruralFamilies) : 0;
      const church = Number.isFinite(profile.churchFamilies)
        ? Math.max(0, profile.churchFamilies)
        : 0;
      return rural > 0 ? Math.max(0, Math.min(1, church / rural)) : 0;
    }
    const pct = Number.isFinite(profile.churchSharePct) ? profile.churchSharePct : 0;
    return Math.max(0, Math.min(1, pct / 100));
  }
  return 0;
}

export interface EvaluateMineContext {
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  allMines?: readonly MineRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  rules?: MiningRulesConfig;
  /** Optional authoritative LV resolver (passed by economy.ts / UI using resolveEffectiveHexLandValue). */
  resolveHexLandValue?: (coord: AxialCoord) => { effectiveLV: number; oreMode: HexOreMode };
}

/**
 * Evaluates a single `MineRecord` under ACKS II (`BtA` pp. 211–221, `JJ` p. 406)
 * and GM-ratified C1028 Medieval Human Mining & Bergrecht rules (`docs/HUMAN_MINING_AND_BERGRECHT.md`).
 *
 * Guarantees strict conservation across all charter tiers:
 *   Territorial Net + External Regalian + External Secular Surface + Church Erbkux + Private Gewerken
 *     === Total Economic Surplus === Total XP Income
 */
export function evaluateMine(
  mine: MineRecord,
  context: EvaluateMineContext,
): MineEvaluationBreakdown {
  const rules = context.rules ?? DEFAULT_MINING_RULES;
  const meta = MINE_DEPOSIT_BY_ID[mine.depositType];
  const domainById = new Map(context.domains.map((d) => [d.id, d]));

  const coord6 = imagePointToHex({ x: mine.x, y: mine.y }, context.baseConfig, context.calibration);
  const resolvedHex = resolveHexAtResolution(
    coord6,
    6,
    context.hexLayers,
    context.baseConfig,
    context.calibration,
  );
  const lvBreakdown = context.resolveHexLandValue
    ? context.resolveHexLandValue(coord6)
    : (() => {
        const storedLv = resolvedHex.record.landValue;
        const oreMode: HexOreMode = storedLv?.oreMode === 'jj_lv_bonus' ? 'jj_lv_bonus' : 'bta_mines';
        const base =
          storedLv?.baseRoll !== null && storedLv?.baseRoll !== undefined
            ? storedLv.baseRoll
            : (getTerrainLandValueDice(
                resolvedHex.record.terrain,
                Boolean(resolvedHex.record.hasRiver),
                Boolean(resolvedHex.record.civilized),
              )?.expected ?? 0);
        const improved = Math.min(9, base + (storedLv?.improvementBonus ?? 0));
        const effectiveLV =
          storedLv?.landValueOverride !== null && storedLv?.landValueOverride !== undefined
            ? storedLv.landValueOverride
            : improved;
        return { effectiveLV, oreMode };
      })();

  // Resolve territorial, regalian, and surface-owner domains
  const territorialHit = findDirectDomainAtPoint(
    { x: mine.x, y: mine.y },
    context.territories,
    context.baseConfig,
    context.calibration,
  );
  const territorialDomainId =
    territorialHit && domainById.has(territorialHit.domainId) ? territorialHit.domainId : null;
  const territorialDomain = territorialDomainId ? domainById.get(territorialDomainId) ?? null : null;

  const regalianDomainId =
    mine.regalianDomainId && domainById.has(mine.regalianDomainId)
      ? mine.regalianDomainId
      : territorialDomainId;

  // Resolve surface church share from finest enclosing hex/half demographics at (mine.x, mine.y)
  const hexChurchShare = resolveSurfaceChurchShareAtPoint(
    { x: mine.x, y: mine.y },
    context.hexLayers,
    context.baseConfig,
    context.calibration,
  );

  let surfaceOwnerDomainId: string | null = territorialDomainId;
  let churchSurfaceShare = hexChurchShare;
  if (mine.surfaceOwnerMode === 'church') {
    surfaceOwnerDomainId = null;
    churchSurfaceShare = 1;
  } else if (mine.surfaceOwnerMode === 'custom_domain') {
    surfaceOwnerDomainId =
      mine.surfaceOwnerDomainId && domainById.has(mine.surfaceOwnerDomainId)
        ? mine.surfaceOwnerDomainId
        : territorialDomainId;
    churchSurfaceShare = 0;
  }

  const fiscal: DomainFiscalSettings = sanitizeDomainFiscalSettings(territorialDomain?.fiscal);
  const G = fiscal.garrisonRateGp;
  const L = fiscal.liturgyRateGp;
  const Ti = fiscal.titheRateGp;
  const U = fiscal.upkeepRateGp;
  const C_comm = L + Ti + U;
  const T = fiscal.ruralTaxRateGp;

  const N = normalizeAssignedFamilies(mine.assignedFamilies);
  const isHuman =
    mine.laborRegime === 'human_full_time' || mine.laborRegime === 'human_seasonal';
  const isSeasonal = mine.laborRegime === 'human_seasonal';
  const effectiveCharterTier = getEffectiveMineCharterTier(mine, rules);

  // Compute effective FT gross & base LR
  const effectiveFtGrossGp = isHuman
    ? meta.dwarfGrossMonthlyGp * rules.humanGrossMultiplier
    : meta.dwarfGrossMonthlyGp;

  const isExactDefaultMult = Math.abs(rules.humanGrossMultiplier - 0.7) < 1e-6;
  let baseLrGp: number;
  if (!isHuman) {
    baseLrGp = meta.dwarfLrGp;
  } else if (isSeasonal) {
    if (meta.forbidsSeasonal) {
      baseLrGp = 0;
    } else if (isExactDefaultMult) {
      baseLrGp = meta.humanSeasLrBaseGp;
    } else {
      baseLrGp = Math.max(0, Math.round(0.5 * Math.max(0, effectiveFtGrossGp - meta.humanFtCostGp)));
    }
  } else {
    baseLrGp = isExactDefaultMult
      ? meta.humanFtLrBaseGp
      : Math.max(0, Math.round(effectiveFtGrossGp - meta.humanFtCostGp));
  }

  // Check quarry transport friction (GM Ruling #5)
  const landlocked = meta.isQuarry
    ? isQuarryLandlocked(
        mine,
        context.hexLayers,
        context.settlements,
        context.baseConfig,
        context.calibration,
      )
    : false;
  const quarryTransportPenaltyApplied =
    meta.isQuarry && rules.enableQuarryTransportFriction && landlocked;

  let adjustedLrGp = baseLrGp;
  if (quarryTransportPenaltyApplied) {
    if (mine.depositType === 'stone_std') {
      adjustedLrGp = Math.floor(adjustedLrGp * (1 - rules.quarryLandlockedPenalty));
    } else if (mine.depositType === 'stone_prized') {
      adjustedLrGp = Math.max(0, adjustedLrGp - rules.prizedStoneLandlockedPenaltyGp);
    }
  }

  // Deep-vein shallow phase check for Seasonal Farmer-Miners
  const shallowCap = Math.max(50, mine.sustainableCapacity * 0.5);
  const autoShallowPhase =
    N <= shallowCap + EPS &&
    (mine.initialReserves <= 0 || mine.depositReserves >= mine.initialReserves * 0.5 - EPS);
  const isShallowPhaseActive =
    mine.isShallowPhaseOverride !== null && mine.isShallowPhaseOverride !== undefined
      ? mine.isShallowPhaseOverride
      : autoShallowPhase;
  const deepVeinPenaltyApplied =
    isSeasonal && meta.isDeepVein && !meta.forbidsSeasonal && !isShallowPhaseActive;
  if (deepVeinPenaltyApplied) {
    adjustedLrGp = Math.max(0, adjustedLrGp - 2);
  }

  // Industrial improvement bonus (GM Ruling #7: timeline-aware for humans, always +4 for Dwarves)
  const improvementCapGp = getIndustrialImprovementCap(mine.laborRegime, rules);
  const appliedImprovementBonusGp =
    meta.forbidsSeasonal && isSeasonal
      ? 0
      : Math.min(improvementCapGp, Math.max(0, Math.round(mine.industrialImprovementBonus)));
  adjustedLrGp = Math.max(0, adjustedLrGp + appliedImprovementBonusGp);

  // Timber & water dispute penalty under Tier 3/4
  const timberPenaltyApplied =
    Boolean(mine.timberAccessDenied) && effectiveCharterTier >= 3 && meta.isSmelted;
  if (timberPenaltyApplied) {
    adjustedLrGp = Math.max(0, adjustedLrGp - 1);
  }

  const effectiveActiveLrGp = normalizeZero(adjustedLrGp);
  const coppice = evaluateWoodlandCoppice(
    mine,
    context.allMines ?? [mine],
    context.hexLayers,
    context.baseConfig,
    context.calibration,
    rules,
  );

  const agCapSlotsDeducted = getMineAgCapSlotsDeducted(mine, rules);
  const freedomWeight = getMineFreedomWeight(mine, rules);
  const countsInFreedomMorale = freedomWeight !== null && N > 0;

  // Warnings
  const warnings: string[] = [];
  if (lvBreakdown.oreMode === 'jj_lv_bonus') {
    warnings.push(
      'Enclosing hex uses JJ LV Ore mode — switch hex Ore Mode to "By This Axe Mines" to avoid double-counting mineral wealth.',
    );
  }
  if (isSeasonal && meta.forbidsSeasonal) {
    warnings.push('Rock Salt cannot be worked seasonally (deep subterranean hazard, BtA p. 221).');
  }
  if (N > mine.sustainableCapacity) {
    warnings.push(
      `Assigned families (${N}) exceed sustainable capacity (${mine.sustainableCapacity} fam).`,
    );
  }
  if (mine.depositReserves <= 0 && mine.laborRegime !== 'dwarf_bta') {
    warnings.push('Deposit reserves exhausted — human regimes cannot Deep Delve below 0 reserves.');
  }
  if (quarryTransportPenaltyApplied) {
    warnings.push(
      mine.depositType === 'stone_std'
        ? 'Landlocked Standard Stone quarry (−50% transport friction: no river/sea or Town/Castle build within 24 mi).'
        : `Landlocked Prized Stone quarry (−${rules.prizedStoneLandlockedPenaltyGp} gp overland haulage penalty).`,
    );
  }
  if (deepVeinPenaltyApplied) {
    warnings.push(
      'Seasonal deep-vein flooding penalty (−2 gp/fam): exceeds shallow capacity or <50% reserves remain.',
    );
  }
  if (timberPenaltyApplied) {
    warnings.push('Timber access denied under Bergfreiheit (−1 gp/fam smelting penalty).');
  }
  if (coppice.status === 'despoiling' && meta.isSmelted) {
    warnings.push(
      `Smelting load (${formatCompact(coppice.hexSmelterFtEquivTotal)} FT-eq) exceeds sustainable woodland coppice (${rules.woodlandSustainableCap} FT) or lacks forest access — BtA Despoiling active.`,
    );
  }
  if (
    mine.laborRegime === 'human_full_time' &&
    mine.industrialImprovementBonus > improvementCapGp
  ) {
    warnings.push(
      rules.humanHydraulicTechUnlocked
        ? `Industrial improvement clamped to +${improvementCapGp} gp (maximum human full-time hydraulic cap).`
        : `Industrial improvement clamped to +${improvementCapGp} gp (human water-powered blast furnaces & stamp-mills disabled in campaign timeline).`,
    );
  }
  if (effectiveCharterTier === 4 && !mine.linkedSettlementId) {
    warnings.push('Tier 4 Freie Bergstadt has no linked urban SettlementRecord yet.');
  }

  // Zero-family edge case: never NaN, 0 revenue & expenses
  if (N === 0) {
    return {
      mineId: mine.id,
      mineName: mine.name,
      depositType: mine.depositType,
      laborRegime: mine.laborRegime,
      effectiveCharterTier,
      assignedFamilies: 0,
      hexCoord6mi: coord6,
      effectiveLV: lvBreakdown.effectiveLV,
      hexOreMode: lvBreakdown.oreMode,
      territorialDomainId,
      regalianDomainId,
      surfaceOwnerDomainId,
      churchSurfaceShare,
      effectiveFtGrossGp: roundToTwo(effectiveFtGrossGp),
      effectiveActiveLrGp,
      improvementCapGp,
      appliedImprovementBonusGp,
      isQuarryLandlocked: landlocked,
      quarryTransportPenaltyApplied,
      isShallowPhaseActive,
      deepVeinPenaltyApplied,
      timberPenaltyApplied,
      woodlandCoppiceStatus: coppice.status,
      hexSmelterFtEquivTotal: coppice.hexSmelterFtEquivTotal,
      despoilingMonthlyUnits: 0,
      agCapSlotsDeducted: 0,
      freedomWeight,
      countsInFreedomMorale: false,
      garrisonRateGp: G,
      commExpenseRateGp: C_comm,
      ruralTaxRateGp: T,
      totalEconomicSurplusGp: 0,
      regalianZehntGp: 0,
      regalianMintPreemptionGp: 0,
      regalianTotalGp: 0,
      surfaceErbkuxOrGaleTotalGp: 0,
      secularSurfaceErbkuxGp: 0,
      churchSurfaceErbkuxGp: 0,
      territorialDirectGrossGp: 0,
      territorialGarrisonExpenseGp: 0,
      territorialLiturgyExpenseGp: 0,
      territorialTitheExpenseGp: 0,
      territorialUpkeepExpenseGp: 0,
      territorialCommExpenseGp: 0,
      territorialTotalExpenseGp: 0,
      territorialNetCashGp: 0,
      externalRegalianRevenueGp: 0,
      externalSurfaceRevenueGp: 0,
      privateGewerkenSurplusGp: 0,
      freeholderXpAdjustmentGp: 0,
      totalXpIncomeGp: 0,
      isOverridden: false,
      formulaSummary: '0 assigned families -> 0 gp/mo',
      warnings,
      sourceRef: 'BtA pp. 211–221; JJ p. 406, 434; C1028 HUMAN_MINING_AND_BERGRECHT.md',
    };
  }

  // Per-family economic surplus (strictly conserved across Tiers 1–4)
  const seasonalFarmGrossPerFam = isSeasonal
    ? rules.seasonalFarmShare * (lvBreakdown.effectiveLV + 4)
    : 0;
  const perFamSurplus = isSeasonal
    ? seasonalFarmGrossPerFam + T + effectiveActiveLrGp - (G + C_comm)
    : effectiveActiveLrGp - (G + C_comm);
  const totalEconomicSurplusGp = normalizeZero(N * perFamSurplus);

  let regalianZehntGp = 0;
  let regalianMintPreemptionGp = 0;
  let surfaceErbkuxOrGaleTotalGp = 0;
  let secularSurfaceErbkuxGp = 0;
  let churchSurfaceErbkuxGp = 0;

  let territorialDirectGrossGp: number;
  const territorialGarrisonExpenseGp = normalizeZero(N * G);
  let territorialLiturgyExpenseGp: number;
  let territorialTitheExpenseGp: number;
  let territorialUpkeepExpenseGp: number;
  let externalRegalianRevenueGp = 0;
  let externalSurfaceRevenueGp = 0;
  let privateGewerkenSurplusGp: number;

  const bergregalRates = getEffectiveBergregalRates(rules);

  if (effectiveCharterTier === 1) {
    // Tier 1: Direct Control (Eigenbetrieb) / Dwarven Vault / Slave Work Gangs
    const perFamGross = isSeasonal
      ? seasonalFarmGrossPerFam + T + effectiveActiveLrGp
      : effectiveActiveLrGp;
    territorialDirectGrossGp = normalizeZero(N * perFamGross);
    territorialLiturgyExpenseGp = normalizeZero(N * L);
    territorialTitheExpenseGp = normalizeZero(N * Ti);
    territorialUpkeepExpenseGp = normalizeZero(N * U);
    privateGewerkenSurplusGp = 0;
  } else if (effectiveCharterTier === 2) {
    // Tier 2: Customary Bergordnung (1/3 serf, weight 2, 50/50 mineral split, 1/3 community expenses)
    const perFamGross = isSeasonal
      ? (1 / 3) * seasonalFarmGrossPerFam + T + 0.5 * effectiveActiveLrGp
      : T + 0.5 * (effectiveActiveLrGp - T);
    territorialDirectGrossGp = normalizeZero(N * perFamGross);
    territorialLiturgyExpenseGp = normalizeZero((N * L) / 3);
    territorialTitheExpenseGp = normalizeZero((N * Ti) / 3);
    territorialUpkeepExpenseGp = normalizeZero((N * U) / 3);
    const netToTerritorial =
      territorialDirectGrossGp -
      (territorialGarrisonExpenseGp +
        territorialLiturgyExpenseGp +
        territorialTitheExpenseGp +
        territorialUpkeepExpenseGp);
    privateGewerkenSurplusGp = normalizeZero(totalEconomicSurplusGp - netToTerritorial);
  } else {
    // Tier 3 (Full Bergfreiheit) & Tier 4 (Freie Bergstadt): Freeholders (weight 3), Garrison ONLY
    const grossForRegalPerFam =
      isSeasonal && meta.forbidsSeasonal
        ? 0
        : isSeasonal
          ? 0.5 * effectiveFtGrossGp
          : effectiveFtGrossGp;

    let zPerFam = 0;
    let mPerFam = 0;
    let ePerFam: number;

    if (meta.isRegalian) {
      zPerFam = bergregalRates.zehntRate * grossForRegalPerFam;
      mPerFam = meta.hasMintPreemption ? bergregalRates.mintPreemptionRate * grossForRegalPerFam : 0;
      ePerFam = bergregalRates.erbkuxShare * Math.max(0, effectiveActiveLrGp - zPerFam - mPerFam);
    } else {
      // Stone quarries sit outside Bergregal -> 25% surface owner gale on net surplus
      ePerFam = bergregalRates.quarryGaleRate * Math.max(0, perFamSurplus);
    }

    regalianZehntGp = normalizeZero(N * zPerFam);
    regalianMintPreemptionGp = normalizeZero(N * mPerFam);
    surfaceErbkuxOrGaleTotalGp = normalizeZero(N * ePerFam);
    churchSurfaceErbkuxGp = normalizeZero(surfaceErbkuxOrGaleTotalGp * churchSurfaceShare);
    secularSurfaceErbkuxGp = normalizeZero(surfaceErbkuxOrGaleTotalGp - churchSurfaceErbkuxGp);

    const regalianTotal = normalizeZero(regalianZehntGp + regalianMintPreemptionGp);
    const regalianUnified =
      territorialDomainId !== null && regalianDomainId === territorialDomainId;
    const surfaceUnified =
      territorialDomainId !== null &&
      surfaceOwnerDomainId !== null &&
      surfaceOwnerDomainId === territorialDomainId;

    // Territorial lord always collects rural tax T on freeholder miners, plus unified regalian/surface shares
    territorialDirectGrossGp = normalizeZero(
      N * T +
        (regalianUnified ? regalianTotal : 0) +
        (surfaceUnified ? secularSurfaceErbkuxGp : 0),
    );
    externalRegalianRevenueGp = regalianUnified ? 0 : regalianTotal;
    externalSurfaceRevenueGp = surfaceUnified ? 0 : secularSurfaceErbkuxGp;

    // Ruler pays Garrison ONLY; Knappschaft & Church/Poor Freikuxe cover Lit/Tithe/Upkeep
    territorialLiturgyExpenseGp = 0;
    territorialTitheExpenseGp = 0;
    territorialUpkeepExpenseGp = 0;

    const totalPublicNet =
      N * T -
      territorialGarrisonExpenseGp +
      regalianTotal +
      surfaceErbkuxOrGaleTotalGp;
    privateGewerkenSurplusGp = normalizeZero(totalEconomicSurplusGp - totalPublicNet);
  }

  const regalianTotalGp = normalizeZero(regalianZehntGp + regalianMintPreemptionGp);
  const territorialCommExpenseGp = normalizeZero(
    territorialLiturgyExpenseGp + territorialTitheExpenseGp + territorialUpkeepExpenseGp,
  );
  const territorialTotalExpenseGp = normalizeZero(
    territorialGarrisonExpenseGp + territorialCommExpenseGp,
  );

  const computedTerritorialNetCashGp = normalizeZero(
    territorialDirectGrossGp - territorialTotalExpenseGp,
  );
  const isOverridden =
    mine.manualRevenueOverrideGp !== null &&
    mine.manualRevenueOverrideGp !== undefined &&
    Number.isFinite(mine.manualRevenueOverrideGp);
  const territorialNetCashGp = isOverridden
    ? normalizeZero(mine.manualRevenueOverrideGp!)
    : computedTerritorialNetCashGp;

  const freeholderXpAdjustmentGp = normalizeZero(privateGewerkenSurplusGp);
  const totalXpIncomeGp = isOverridden
    ? normalizeZero(
        territorialNetCashGp +
          externalRegalianRevenueGp +
          externalSurfaceRevenueGp +
          churchSurfaceErbkuxGp +
          freeholderXpAdjustmentGp,
      )
    : normalizeZero(totalEconomicSurplusGp);

  const tierLabel = BERGRECHT_CHARTER_BY_TIER[effectiveCharterTier].shortLabel;
  const formulaSummary = isOverridden
    ? `${N} fam (${meta.shortLabel}, ${tierLabel}) · GM net override = ${formatCompact(territorialNetCashGp)} gp/mo`
    : effectiveCharterTier >= 3
      ? `${N} fam × ${meta.shortLabel} (LR ${formatCompact(effectiveActiveLrGp)}, ${tierLabel}): Terr. Net ${formatCompact(territorialNetCashGp)} + Regalian ${formatCompact(regalianTotalGp)} + Erbkux ${formatCompact(surfaceErbkuxOrGaleTotalGp)} + Gewerken ${formatCompact(privateGewerkenSurplusGp)} = ${formatCompact(totalXpIncomeGp)} gp XP`
      : `${N} fam × ${meta.shortLabel} (LR ${formatCompact(effectiveActiveLrGp)}, ${tierLabel}): Gross ${formatCompact(territorialDirectGrossGp)} − Exp ${formatCompact(territorialTotalExpenseGp)} = ${formatCompact(territorialNetCashGp)} gp/mo (XP ${formatCompact(totalXpIncomeGp)} gp)`;

  return {
    mineId: mine.id,
    mineName: mine.name,
    depositType: mine.depositType,
    laborRegime: mine.laborRegime,
    effectiveCharterTier,
    assignedFamilies: N,
    hexCoord6mi: coord6,
    effectiveLV: lvBreakdown.effectiveLV,
    hexOreMode: lvBreakdown.oreMode,
    territorialDomainId,
    regalianDomainId,
    surfaceOwnerDomainId,
    churchSurfaceShare,
    effectiveFtGrossGp: roundToTwo(effectiveFtGrossGp),
    effectiveActiveLrGp,
    improvementCapGp,
    appliedImprovementBonusGp,
    isQuarryLandlocked: landlocked,
    quarryTransportPenaltyApplied,
    isShallowPhaseActive,
    deepVeinPenaltyApplied,
    timberPenaltyApplied,
    woodlandCoppiceStatus: coppice.status,
    hexSmelterFtEquivTotal: coppice.hexSmelterFtEquivTotal,
    despoilingMonthlyUnits: coppice.despoilingMonthlyUnits,
    agCapSlotsDeducted,
    freedomWeight,
    countsInFreedomMorale,
    garrisonRateGp: G,
    commExpenseRateGp: C_comm,
    ruralTaxRateGp: T,
    totalEconomicSurplusGp,
    regalianZehntGp,
    regalianMintPreemptionGp,
    regalianTotalGp,
    surfaceErbkuxOrGaleTotalGp,
    secularSurfaceErbkuxGp,
    churchSurfaceErbkuxGp,
    territorialDirectGrossGp,
    territorialGarrisonExpenseGp,
    territorialLiturgyExpenseGp,
    territorialTitheExpenseGp,
    territorialUpkeepExpenseGp,
    territorialCommExpenseGp,
    territorialTotalExpenseGp,
    territorialNetCashGp,
    externalRegalianRevenueGp,
    externalSurfaceRevenueGp,
    privateGewerkenSurplusGp,
    freeholderXpAdjustmentGp,
    totalXpIncomeGp,
    isOverridden,
    formulaSummary,
    warnings,
    sourceRef: 'BtA pp. 211–221; JJ p. 406, 434; C1028 HUMAN_MINING_AND_BERGRECHT.md',
  };
}
