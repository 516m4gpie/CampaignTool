import {
  hexKey,
  parseHexKey,
  type HexRecord,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  MARKET_CLASSES,
  getEffectiveMarketClass,
  getEntityHexCoord,
  type GeoFeatureRecord,
  type MarketClass,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { evaluateHexLandValue } from './economy';
import {
  DEFAULT_MINING_RULES,
  MINE_DEPOSIT_BY_ID,
  type MineDepositType,
  type MineLaborRegime,
  type MineRecord,
  type MiningRulesConfig,
} from './miningTypes';
import { createSeededRng } from './prng';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  COMMODITY_IDS,
  DEFAULT_MARKET_RULES,
  JJ_P202_DWARF_DM,
  JJ_P202_ELF_DM,
  JJ_P202_ENVIRONMENTAL_DM,
  MARKET_CLASS_DETAILS,
  type CommodityId,
  type CraftSpecializationTag,
  type JjBiome,
  type JjElevation,
  type JjWaterSource,
  type MarketClassCharacteristics,
  type MarketRulesConfig,
  type SettlementAgeBand,
} from './marketTypes';

// ---------------------------------------------------------------------------
// 1. Helpers: Banker's Rounding, Market Impact & Price Engine (RR pp. 41, 374-376)
// ---------------------------------------------------------------------------

/** Banker's rounding (round half to even), as required by ACKS II RR p. 375. */
export function roundHalfEven(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const floor = Math.floor(value);
  const diff = value - floor;
  if (Math.abs(diff - 0.5) < 1e-9) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return Math.round(value);
}

function roundGp(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface MarketImpactResult {
  requestedMarketClass: MarketClass;
  effectiveMarketClass: MarketClass;
  rawRatio: number;
  baseImpact: number;
  steadyRouteBonus: number;
  effectiveImpact: number;
  maxImpact: number;
  steppedDownClass: boolean;
  shiftedUpClassBySteadyRoute: boolean;
  formulaSummary: string;
}

/**
 * Computes ACKS II Market Impact (RR p. 375) and optional Venturer Steady Trade Route
 * bonus & overflow (RR p. 41: +ceil(level/2), overflow reduces impact by 4 and steps up 1 class).
 */
export function computeMarketImpact(params: {
  totalCargoSt: number;
  marketClass: MarketClass;
  urbanFamilies: number;
  steadyRouteVenturerLevel?: number;
}): MarketImpactResult {
  const cargo = Math.max(0, Number.isFinite(params.totalCargoSt) ? params.totalCargoSt : 0);
  const urbanFam = Math.max(0, Number.isFinite(params.urbanFamilies) ? params.urbanFamilies : 0);
  let classIdx = MARKET_CLASSES.indexOf(params.marketClass);
  if (classIdx < 0) classIdx = MARKET_CLASSES.length - 1;

  let baseline = MARKET_CLASS_DETAILS[MARKET_CLASSES[classIdx]!].baselineCargoSt;
  let rawRatio = baseline > 0 ? cargo / baseline : 0;
  let impact = roundHalfEven(rawRatio);
  let steppedDownClass = false;

  // RR p. 375: if Market Impact rounds to 0, step down Market Class until >= 1 (floor Class VI @ 1)
  while (impact < 1 && classIdx < MARKET_CLASSES.length - 1) {
    classIdx += 1;
    steppedDownClass = true;
    baseline = MARKET_CLASS_DETAILS[MARKET_CLASSES[classIdx]!].baselineCargoSt;
    rawRatio = baseline > 0 ? cargo / baseline : 0;
    impact = roundHalfEven(rawRatio);
  }
  if (impact < 1) {
    impact = 1;
  }

  const baseImpact = impact;
  const venturerLvl = Math.max(0, Math.floor(params.steadyRouteVenturerLevel ?? 0));
  const steadyRouteBonus = venturerLvl > 0 ? Math.ceil(venturerLvl / 2) : 0;
  impact += steadyRouteBonus;

  let shiftedUpClassBySteadyRoute = false;
  // RR p. 41: Steady Trade Route overflow ("if impact > 10, reduce impact by 4 and shift up 1 class")
  while (steadyRouteBonus > 0 && impact > 10 && classIdx > 0) {
    classIdx -= 1;
    impact -= 4;
    shiftedUpClassBySteadyRoute = true;
  }

  const effectiveMarketClass = MARKET_CLASSES[classIdx]!;
  const maxImpact =
    effectiveMarketClass === 'I' ? Math.max(10, Math.floor(urbanFam / 2000)) : 10;
  const effectiveImpact = Math.min(maxImpact, Math.max(1, impact));

  const parts = [
    `${cargo.toLocaleString()} st ÷ ${baseline.toLocaleString()} st = ${rawRatio.toFixed(2)} → base impact ${baseImpact}`,
  ];
  if (steppedDownClass) {
    parts.push(`stepped down to Class ${effectiveMarketClass}`);
  }
  if (steadyRouteBonus > 0) {
    parts.push(`steady route +${steadyRouteBonus}`);
  }
  if (shiftedUpClassBySteadyRoute) {
    parts.push(`RR p. 41 overflow (−4 impact, Class ${effectiveMarketClass})`);
  }
  parts.push(`effective impact ${effectiveImpact} (max ${maxImpact})`);

  return {
    requestedMarketClass: params.marketClass,
    effectiveMarketClass,
    rawRatio,
    baseImpact,
    steadyRouteBonus,
    effectiveImpact,
    maxImpact,
    steppedDownClass,
    shiftedUpClassBySteadyRoute,
    formulaSummary: parts.join('; '),
  };
}

export interface CommodityPriceBreakdown {
  commodityId: CommodityId;
  basePriceGp: number;
  priceStepGp: number;
  dm: number;
  classStep: number;
  roll4d4Minus10: number;
  grainSeasonStep: number;
  steadyRouteStep: number;
  vagarySteps: number;
  totalSteps: number;
  unclampedPriceGp: number;
  priceFloorGp: number;
  priceCeilingGp: number | null;
  finalPriceGp: number;
  clampedByFloor: boolean;
  clampedByCeiling: boolean;
  formulaSummary: string;
}

/**
 * Computes ACKS II commodity price (RR p. 375) with software price floor/ceiling safeguards.
 * When `roll4d4Minus10` is omitted, defaults to 0 (expected baseline market price for that DM).
 */
export function computeCommodityPrice(params: {
  commodityId: CommodityId;
  dm: number;
  marketClass: MarketClass;
  rules?: MarketRulesConfig;
  roll4d4Minus10?: number;
  grainSeasonStep?: -1 | 0 | 1;
  steadyRouteStep?: -1 | 0 | 1;
  vagarySteps?: number;
}): CommodityPriceBreakdown {
  const rules = params.rules ?? DEFAULT_MARKET_RULES;
  const meta = COMMODITY_BY_ID[params.commodityId];
  const classStep = MARKET_CLASS_DETAILS[params.marketClass].priceStepMod;
  const roll = Math.round(params.roll4d4Minus10 ?? 0);
  const grainSeasonStep =
    params.commodityId === 'grain_vegetables' ? (params.grainSeasonStep ?? 0) : 0;
  const steadyRouteStep = params.steadyRouteStep ?? 0;
  const vagarySteps = Math.round(params.vagarySteps ?? 0);

  const totalSteps =
    roll + params.dm + classStep + grainSeasonStep + steadyRouteStep + vagarySteps;
  const unclampedPriceGp = roundGp(meta.basePriceGp + totalSteps * meta.priceStepGp);
  const priceFloorGp = roundGp(
    Math.max(meta.priceStepGp, rules.priceFloorPct * meta.basePriceGp),
  );
  const priceCeilingGp =
    rules.priceCeilingSteps !== null
      ? roundGp(meta.basePriceGp + rules.priceCeilingSteps * meta.priceStepGp)
      : null;

  let finalPriceGp = unclampedPriceGp;
  let clampedByFloor = false;
  let clampedByCeiling = false;

  if (finalPriceGp < priceFloorGp) {
    finalPriceGp = priceFloorGp;
    clampedByFloor = true;
  } else if (priceCeilingGp !== null && finalPriceGp > priceCeilingGp) {
    finalPriceGp = priceCeilingGp;
    clampedByCeiling = true;
  }

  const stepTerms: string[] = [`DM ${params.dm >= 0 ? '+' : ''}${params.dm}`];
  if (classStep !== 0) stepTerms.push(`Class ${params.marketClass} ${classStep > 0 ? '+1' : '-1'}`);
  if (roll !== 0) stepTerms.push(`4d4−10 ${roll > 0 ? `+${roll}` : roll}`);
  if (grainSeasonStep !== 0)
    stepTerms.push(`season ${grainSeasonStep > 0 ? '+1' : '-1'}`);
  if (steadyRouteStep !== 0)
    stepTerms.push(`steady route ${steadyRouteStep > 0 ? '+1' : '-1'}`);
  if (vagarySteps !== 0) stepTerms.push(`vagaries ${vagarySteps > 0 ? `+${vagarySteps}` : vagarySteps}`);

  let formulaSummary = `${meta.basePriceGp} gp + (${stepTerms.join(', ')}) × ${meta.priceStepGp} gp = ${unclampedPriceGp} gp/st`;
  if (clampedByFloor) formulaSummary += ` → floored at ${priceFloorGp} gp/st`;
  if (clampedByCeiling) formulaSummary += ` → capped at ${priceCeilingGp} gp/st`;

  return {
    commodityId: params.commodityId,
    basePriceGp: meta.basePriceGp,
    priceStepGp: meta.priceStepGp,
    dm: params.dm,
    classStep,
    roll4d4Minus10: roll,
    grainSeasonStep,
    steadyRouteStep,
    vagarySteps,
    totalSteps,
    unclampedPriceGp,
    priceFloorGp,
    priceCeilingGp,
    finalPriceGp,
    clampedByFloor,
    clampedByCeiling,
    formulaSummary,
  };
}

// ---------------------------------------------------------------------------
// 2. ACKS II RAW Seeded DM Generation (JJ pp. 201-202; RR p. 380)
// ---------------------------------------------------------------------------

export function inferJjWaterSourceFromHex(hex: HexRecord | undefined): JjWaterSource {
  if (!hex) return 'none';
  if (hex.hasMaritimeAccess) return 'sea_coast';
  if (hex.hasRiver) return 'river_bank';
  return 'none';
}

export function inferJjBiomeFromTerrain(terrain: TerrainType | undefined): JjBiome {
  switch (terrain) {
    case 'jungle':
      return 'rainforest';
    case 'desert':
    case 'wasteland':
      return 'desert';
    case 'scrubland':
      return 'scrub';
    case 'forest':
    case 'dense_forest':
    case 'marsh':
      return 'forest';
    case 'tundra':
      return 'tundra';
    case 'mountains':
      return 'taiga';
    case 'farmland':
    case 'plains':
    case 'hills':
    case 'water':
    default:
      return 'grasslands';
  }
}

export function inferJjElevationFromTerrain(terrain: TerrainType | undefined): JjElevation {
  if (terrain === 'mountains') return 'mountains';
  if (terrain === 'hills') return 'hills';
  return 'plains';
}

/** Rolls a single commodity on the RR p. 380 Random Merchandise table (Common 1-98, Precious 99-100). */
export function rollRandomMerchandiseRR380(rng: () => number): CommodityId {
  const roll = 1 + Math.floor(rng() * 100);
  if (roll <= 98) {
    for (const c of COMMODITY_CATALOG) {
      if (c.rr380CommonRange && roll >= c.rr380CommonRange[0] && roll <= c.rr380CommonRange[1]) {
        return c.id;
      }
    }
    return 'grain_vegetables';
  }
  const pRoll = 1 + Math.floor(rng() * 100);
  if (pRoll === 100) {
    const d4 = 1 + Math.floor(rng() * 4);
    return d4 === 4 ? 'gems' : 'semiprecious_stones';
  }
  for (const c of COMMODITY_CATALOG) {
    if (
      c.rr380PreciousRange &&
      pRoll >= c.rr380PreciousRange[0] &&
      pRoll <= c.rr380PreciousRange[1]
    ) {
      return c.id;
    }
  }
  return 'monster_parts';
}

/** JJ p. 201 Domain Land Revenue DM pick counts: { plusCount, minusCount }. */
function getJjLandValuePickCounts(effectiveLv: number): { plusCount: number; minusCount: number } {
  const lv = clamp(Math.round(effectiveLv), 3, 9);
  switch (lv) {
    case 3:
      return { plusCount: 6, minusCount: 1 };
    case 4:
      return { plusCount: 4, minusCount: 1 };
    case 5:
      return { plusCount: 2, minusCount: 1 };
    case 6:
      return { plusCount: 1, minusCount: 1 };
    case 7:
      return { plusCount: 1, minusCount: 2 };
    case 8:
      return { plusCount: 1, minusCount: 4 };
    case 9:
    default:
      return { plusCount: 1, minusCount: 6 };
  }
}

export interface RawCommodityDmBreakdown {
  baseRoll: number;
  envRawSum: number;
  envMod: number;
  lvMod: number;
  racialMod: number;
  total: number;
}

export interface RawSettlementDmResult {
  ageBand: SettlementAgeBand;
  waterSource: JjWaterSource;
  biome: JjBiome;
  elevation: JjElevation;
  effectiveLv: number;
  racialProfile: 'human_default' | 'dwarf' | 'elf';
  seedUsed: string;
  byCommodity: Record<CommodityId, RawCommodityDmBreakdown>;
}

/**
 * Generates deterministic ACKS II RAW Demand Modifiers for a settlement (JJ pp. 201-202).
 * Base 1d3-1d3 + truncated Environmental matrix + Domain LV picks + Dwarf/Elf racial modifiers.
 */
export function generateRawSettlementDms(params: {
  settlement: SettlementRecord;
  hostHex?: HexRecord;
  effectiveLv?: number;
  campaignSeed: string;
}): RawSettlementDmResult {
  const { settlement, hostHex } = params;
  const mData = settlement.market;
  const ageBand: SettlementAgeBand = mData?.ageBand ?? 'age_101_1000';
  const waterSource: JjWaterSource = mData?.envWaterOverride ?? inferJjWaterSourceFromHex(hostHex);
  const biome: JjBiome =
    mData?.envBiomeOverride ?? inferJjBiomeFromTerrain(hostHex?.terrain ?? undefined);
  const elevation: JjElevation =
    mData?.envElevationOverride ?? inferJjElevationFromTerrain(hostHex?.terrain ?? undefined);
  const effectiveLv =
    typeof params.effectiveLv === 'number' && Number.isFinite(params.effectiveLv) && params.effectiveLv > 0
      ? clamp(Math.round(params.effectiveLv), 3, 9)
      : 6;

  const seedUsed = mData?.customSeed?.trim() || `${params.campaignSeed}:${settlement.id}`;
  const rng = createSeededRng(seedUsed);

  // Step 1: 1d3 - 1d3 base roll per commodity (JJ p. 201)
  const baseRolls = {} as Record<CommodityId, number>;
  for (const id of COMMODITY_IDS) {
    const d1 = 1 + Math.floor(rng() * 3);
    const d2 = 1 + Math.floor(rng() * 3);
    baseRolls[id] = d1 - d2;
  }

  // Step 3: Domain Land Revenue picks (JJ p. 201) rolled on RR p. 380 table
  const lvMods = {} as Record<CommodityId, number>;
  for (const id of COMMODITY_IDS) lvMods[id] = 0;
  const { plusCount, minusCount } = getJjLandValuePickCounts(effectiveLv);
  for (let i = 0; i < plusCount; i++) {
    const picked = rollRandomMerchandiseRR380(rng);
    lvMods[picked] += 1;
  }
  for (let i = 0; i < minusCount; i++) {
    const picked = rollRandomMerchandiseRR380(rng);
    lvMods[picked] -= 1;
  }

  // Step 4: Racial DM profile (JJ p. 202)
  const dwarvesPct = settlement.raceComposition?.dwarves ?? 0;
  const elvesPct = settlement.raceComposition?.elves ?? 0;
  const racialProfile: 'human_default' | 'dwarf' | 'elf' =
    dwarvesPct >= 50 ? 'dwarf' : elvesPct >= 50 ? 'elf' : 'human_default';

  const byCommodity = {} as Record<CommodityId, RawCommodityDmBreakdown>;
  for (const id of COMMODITY_IDS) {
    const row = JJ_P202_ENVIRONMENTAL_DM[id];
    const envRawSum =
      row[ageBand] +
      (waterSource !== 'none' ? row[waterSource] : 0) +
      row[biome] +
      row[elevation];
    // JJ p. 201: "drop fractions" toward zero
    const envMod = Math.trunc(envRawSum);
    const racialMod =
      racialProfile === 'dwarf'
        ? (JJ_P202_DWARF_DM[id] ?? 0)
        : racialProfile === 'elf'
          ? (JJ_P202_ELF_DM[id] ?? 0)
          : 0;
    const total = baseRolls[id] + envMod + lvMods[id] + racialMod;
    byCommodity[id] = {
      baseRoll: baseRolls[id],
      envRawSum,
      envMod,
      lvMod: lvMods[id],
      racialMod,
      total,
    };
  }

  return {
    ageBand,
    waterSource,
    biome,
    elevation,
    effectiveLv,
    racialProfile,
    seedUsed,
    byCommodity,
  };
}

// ---------------------------------------------------------------------------
// 3. Optional C1028 Sub-Module A: Production-to-Market Bridge
//    (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.2 & §4.4)
// ---------------------------------------------------------------------------

/** Terrain yield multipliers matching HexData.TerrainType (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.2 A2). */
const TERRAIN_YIELD_MULT: Record<TerrainType, Partial<Record<CommodityId, number>>> = {
  farmland: {
    grain_vegetables: 1.45,
    beer_ale: 1.2,
    wine_spirits: 0.9,
    oils_sauces: 0.9,
    preserved_meat: 1.0,
    textiles: 0.9,
    common_wood: 0.3,
    rare_wood: 0.0,
    common_furs: 0.2,
    preserved_fish: 0.2,
    botanicals: 0.4,
    dye_pigment: 0.8,
  },
  plains: {
    grain_vegetables: 1.05,
    beer_ale: 1.0,
    wine_spirits: 0.5,
    oils_sauces: 0.6,
    preserved_meat: 1.4,
    textiles: 1.3,
    common_wood: 0.3,
    rare_wood: 0.0,
    common_furs: 0.5,
    preserved_fish: 0.2,
    botanicals: 0.6,
    dye_pigment: 0.7,
  },
  scrubland: {
    grain_vegetables: 0.55,
    beer_ale: 0.6,
    wine_spirits: 1.1,
    oils_sauces: 1.5,
    preserved_meat: 1.1,
    textiles: 1.1,
    common_wood: 0.4,
    rare_wood: 0.0,
    common_furs: 0.6,
    preserved_fish: 0.1,
    botanicals: 0.9,
    dye_pigment: 0.9,
  },
  forest: {
    grain_vegetables: 0.45,
    beer_ale: 0.8,
    wine_spirits: 0.3,
    oils_sauces: 0.4,
    preserved_meat: 0.9,
    textiles: 0.4,
    common_wood: 2.6,
    rare_wood: 1.8,
    common_furs: 1.8,
    preserved_fish: 0.3,
    botanicals: 1.4,
    dye_pigment: 0.7,
  },
  dense_forest: {
    grain_vegetables: 0.25,
    beer_ale: 0.6,
    wine_spirits: 0.1,
    oils_sauces: 0.2,
    preserved_meat: 0.8,
    textiles: 0.2,
    common_wood: 3.4,
    rare_wood: 2.8,
    common_furs: 2.6,
    preserved_fish: 0.3,
    botanicals: 1.8,
    dye_pigment: 0.5,
    rare_furs: 1.5,
  },
  jungle: {
    grain_vegetables: 0.35,
    beer_ale: 0.3,
    wine_spirits: 0.1,
    oils_sauces: 0.5,
    preserved_meat: 0.7,
    textiles: 0.2,
    common_wood: 2.8,
    rare_wood: 3.2,
    common_furs: 1.2,
    preserved_fish: 0.4,
    botanicals: 2.8,
    dye_pigment: 1.6,
    spices: 1.2,
    ivory: 1.0,
  },
  hills: {
    grain_vegetables: 0.5,
    beer_ale: 0.9,
    wine_spirits: 1.4,
    oils_sauces: 1.1,
    preserved_meat: 1.2,
    textiles: 1.2,
    common_wood: 0.8,
    rare_wood: 0.3,
    common_furs: 0.9,
    preserved_fish: 0.2,
    botanicals: 1.0,
    dye_pigment: 0.8,
  },
  mountains: {
    grain_vegetables: 0.2,
    beer_ale: 0.6,
    wine_spirits: 0.2,
    oils_sauces: 0.2,
    preserved_meat: 0.9,
    textiles: 0.7,
    common_wood: 0.9,
    rare_wood: 0.4,
    common_furs: 1.8,
    preserved_fish: 0.1,
    botanicals: 1.1,
    dye_pigment: 0.4,
    rare_furs: 1.8,
  },
  marsh: {
    grain_vegetables: 0.35,
    beer_ale: 0.5,
    wine_spirits: 0.1,
    oils_sauces: 0.3,
    preserved_meat: 0.7,
    textiles: 0.4,
    common_wood: 0.8,
    rare_wood: 0.3,
    common_furs: 1.4,
    preserved_fish: 2.0,
    botanicals: 1.8,
    dye_pigment: 0.9,
  },
  desert: {
    grain_vegetables: 0.15,
    beer_ale: 0.2,
    wine_spirits: 0.2,
    oils_sauces: 0.4,
    preserved_meat: 0.6,
    textiles: 0.6,
    common_wood: 0.1,
    rare_wood: 0.0,
    common_furs: 0.2,
    preserved_fish: 0.0,
    botanicals: 0.5,
    dye_pigment: 0.8,
    salt: 1.5,
    spices: 0.6,
  },
  tundra: {
    grain_vegetables: 0.05,
    beer_ale: 0.2,
    wine_spirits: 0.0,
    oils_sauces: 0.1,
    preserved_meat: 0.8,
    textiles: 0.3,
    common_wood: 0.3,
    rare_wood: 0.0,
    common_furs: 2.8,
    preserved_fish: 0.8,
    botanicals: 0.4,
    dye_pigment: 0.2,
    rare_furs: 2.4,
  },
  wasteland: {
    grain_vegetables: 0.05,
    beer_ale: 0.1,
    wine_spirits: 0.0,
    oils_sauces: 0.0,
    preserved_meat: 0.2,
    textiles: 0.1,
    common_wood: 0.1,
    rare_wood: 0.0,
    common_furs: 0.3,
    preserved_fish: 0.0,
    botanicals: 0.2,
    dye_pigment: 0.1,
  },
  water: {},
};

const BALANCED_COUNTY_MIX: readonly [TerrainType, number][] = [
  ['farmland', 0.5],
  ['plains', 0.2],
  ['forest', 0.2],
  ['hills', 0.1],
];

const RURAL_TARGET_FRAC: Partial<Record<CommodityId, number>> = {
  grain_vegetables: 1.0,
  beer_ale: 0.55,
  wine_spirits: 1.0,
  oils_sauces: 1.0,
  preserved_meat: 1.0,
  textiles: 0.6,
  common_wood: 1.0,
  rare_wood: 0.9,
  common_furs: 1.0,
  preserved_fish: 0.65,
  botanicals: 0.9,
  dye_pigment: 0.65,
};

// Exact calibrated base monthly surplus per rural family (st/fam/mo at terrain mult 1.0, LV 6)
// Anchored to balanced county (8:1 rural:urban, 50/20/20/10 farmland/plains/forest/hills => S/D = 1.00).
const RURAL_BASE_ST_PER_FAM_MO: Partial<Record<CommodityId, number>> = (() => {
  const out: Partial<Record<CommodityId, number>> = {};
  for (const [id, tf] of Object.entries(RURAL_TARGET_FRAC) as [CommodityId, number][]) {
    const avgMult = BALANCED_COUNTY_MIX.reduce(
      (sum, [terrain, weight]) => sum + weight * (TERRAIN_YIELD_MULT[terrain][id] ?? 0),
      0,
    );
    out[id] = (COMMODITY_BY_ID[id].referenceUrbanDemandStPerFamMo * tf) / (8.0 * Math.max(0.05, avgMult));
  }
  // Specialized exotic biome harvest baselines (dense_forest/mountains/tundra/jungle/desert extras)
  out.rare_furs = COMMODITY_BY_ID.rare_furs.referenceUrbanDemandStPerFamMo / 8.0;
  out.spices = COMMODITY_BY_ID.spices.referenceUrbanDemandStPerFamMo / 8.0;
  out.ivory = COMMODITY_BY_ID.ivory.referenceUrbanDemandStPerFamMo / 8.0;
  out.salt = (COMMODITY_BY_ID.salt.referenceUrbanDemandStPerFamMo * 0.5) / 8.0;
  return out;
})();

const AG_LV_SCALED_COMMODITIES = new Set<CommodityId>([
  'grain_vegetables',
  'beer_ale',
  'wine_spirits',
  'oils_sauces',
  'preserved_meat',
  'textiles',
  'dye_pigment',
]);

const URBAN_ARTISAN_BASE_FRAC: Partial<Record<CommodityId, number>> = {
  pottery: 1.0,
  beer_ale: 0.45,
  textiles: 0.4,
  dye_pigment: 0.35,
  glassware: 0.95,
  clothing: 1.0,
  tools: 1.0,
  armor_weapons: 1.0,
  rare_books_art: 0.8,
  botanicals: 0.1,
  rare_wood: 0.1,
};

const AMBIENT_REGIONAL_SUPPLY_FRAC: Partial<Record<CommodityId, number>> = {
  salt: 0.85,
  common_metal: 0.9,
  precious_metals: 0.9,
  semiprecious_stones: 0.9,
  gems: 0.9,
  monster_parts: 0.85,
  ivory: 0.85,
  rare_furs: 0.85,
  spices: 0.85,
  fine_porcelain: 0.85,
  silk: 0.85,
};

const CRAFT_SPECIALIZATION_BOOSTS: Record<
  CraftSpecializationTag,
  Partial<Record<CommodityId, number>>
> = {
  none: {},
  cloth_town: { textiles: 1.6, clothing: 0.9 },
  ironworks_armory: { tools: 1.2, armor_weapons: 1.2 },
  glass_porcelain: { glassware: 1.2, fine_porcelain: 1.0, pottery: 0.5 },
  timber_shipyard: { preserved_fish: 0.6, beer_ale: 0.5, common_wood: 0.4 },
  brewing_vintner: { wine_spirits: 1.2, beer_ale: 1.0 },
  university_scriptorium: { rare_books_art: 1.2, botanicals: 0.8 },
};

const MINER_CONSUMPTION_GOODS: readonly CommodityId[] = [
  'grain_vegetables',
  'salt',
  'beer_ale',
  'preserved_meat',
  'preserved_fish',
  'clothing',
  'tools',
  'pottery',
];

const MINE_COMMODITY_SHARES: Record<
  MineDepositType,
  readonly { commodityId: CommodityId; valueShare: number; physicalGpPerSt: number }[]
> = {
  stone_std: [],
  stone_prized: [],
  copper: [{ commodityId: 'common_metal', valueShare: 1.0, physicalGpPerSt: 10.0 }],
  iron: [{ commodityId: 'common_metal', valueShare: 1.0, physicalGpPerSt: 4.5 }],
  silver_lead: [
    { commodityId: 'precious_metals', valueShare: 2 / 3, physicalGpPerSt: 100.0 },
    { commodityId: 'common_metal', valueShare: 1 / 3, physicalGpPerSt: 0.125 },
  ],
  ornamental: [{ commodityId: 'semiprecious_stones', valueShare: 1.0, physicalGpPerSt: 566900 }],
  electrum: [{ commodityId: 'precious_metals', valueShare: 1.0, physicalGpPerSt: 500.0 }],
  gold: [{ commodityId: 'precious_metals', valueShare: 1.0, physicalGpPerSt: 1000.0 }],
  gem_semi: [{ commodityId: 'semiprecious_stones', valueShare: 1.0, physicalGpPerSt: 1809210 }],
  rock_salt: [{ commodityId: 'salt', valueShare: 1.0, physicalGpPerSt: 0.15 }],
  brilliant: [{ commodityId: 'gems', valueShare: 1.0, physicalGpPerSt: 6136363 }],
};

export interface MineMarketContribution {
  depositType: MineDepositType;
  laborRegime: MineLaborRegime;
  assignedFamilies: number;
  grossMonthlyGp: number;
  ftConsumerEquiv: number;
  smelterFtEquiv: number;
  /** Value-equivalent RR p. 374 trade stones per commodity (100% value-conserved). */
  valueEquivByCommodity: Partial<Record<CommodityId, number>>;
  /** Physical transport stones (BtA p. 213 actual weight / 10 lbs) per commodity. */
  physicalStByCommodity: Partial<Record<CommodityId, number>>;
  /** Local quarry building stone pseudo-good supply (st/mo) for stone_std / stone_prized. */
  buildingStoneSt: number;
  buildingStoneValueGp: number;
}

/**
 * Converts a Stage 9 MineRecord into monthly Value-Equivalent Trade Stones (for S/D & DM),
 * Physical Transport Stones (for freight), local Building Stone quarry output, FT consumer-equivalents,
 * and charcoal smelting FT-equivalents (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.2 A3).
 */
export function computeMineMarketContribution(mine: {
  depositType: MineDepositType;
  laborRegime: MineLaborRegime;
  assignedFamilies: number;
}): MineMarketContribution {
  const meta = MINE_DEPOSIT_BY_ID[mine.depositType];
  const nFam = Math.max(0, Number.isFinite(mine.assignedFamilies) ? mine.assignedFamilies : 0);

  let regimeGrossMult: number;
  let ftConsumerEquiv: number;
  let smelterFtEquiv = 0;

  if (mine.laborRegime === 'human_full_time') {
    regimeGrossMult = 0.7;
    ftConsumerEquiv = nFam;
    if (meta.isSmelted) smelterFtEquiv = nFam;
  } else if (mine.laborRegime === 'human_seasonal') {
    // Deep rock salt forbids seasonal working (BtA p. 221; miningTypes.ts)
    regimeGrossMult = meta.forbidsSeasonal ? 0 : 0.35;
    ftConsumerEquiv = 0; // Seasonal Bergsmän are food self-sufficient on their homestead
    if (meta.isSmelted && !meta.forbidsSeasonal) smelterFtEquiv = 0.5 * nFam;
  } else if (mine.laborRegime === 'dwarf_bta') {
    regimeGrossMult = 1.0;
    ftConsumerEquiv = nFam;
    if (meta.isSmelted) smelterFtEquiv = nFam;
  } else {
    // work_gang: 1 unit = 2.5 FT adult consumer-equivalents
    regimeGrossMult = 1.0;
    ftConsumerEquiv = nFam * 2.5;
    if (meta.isSmelted) smelterFtEquiv = nFam;
  }

  const grossMonthlyGp = meta.dwarfGrossMonthlyGp * regimeGrossMult * nFam;
  const valueEquivByCommodity: Partial<Record<CommodityId, number>> = {};
  const physicalStByCommodity: Partial<Record<CommodityId, number>> = {};

  let buildingStoneSt = 0;
  let buildingStoneValueGp = 0;

  if (meta.isQuarry) {
    const unitGpPerSt = mine.depositType === 'stone_prized' ? 0.01575 : 0.015;
    buildingStoneValueGp = grossMonthlyGp;
    buildingStoneSt = grossMonthlyGp / unitGpPerSt;
  } else {
    for (const share of MINE_COMMODITY_SHARES[mine.depositType]) {
      const shareGp = grossMonthlyGp * share.valueShare;
      const rrBase = COMMODITY_BY_ID[share.commodityId].basePriceGp;
      valueEquivByCommodity[share.commodityId] =
        (valueEquivByCommodity[share.commodityId] ?? 0) + shareGp / rrBase;
      physicalStByCommodity[share.commodityId] =
        (physicalStByCommodity[share.commodityId] ?? 0) + shareGp / share.physicalGpPerSt;
    }
  }

  return {
    depositType: mine.depositType,
    laborRegime: mine.laborRegime,
    assignedFamilies: nFam,
    grossMonthlyGp,
    ftConsumerEquiv,
    smelterFtEquiv,
    valueEquivByCommodity,
    physicalStByCommodity,
    buildingStoneSt,
    buildingStoneValueGp,
  };
}

/**
 * Symmetric log-elasticity Supply/Demand → integer DM conversion (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.4).
 * Returns DM = 0 when demand is 0 (never NaN).
 */
export function supplyDemandToDm(params: {
  supplySt: number;
  demandSt: number;
  elasticity: number;
  beta: number;
  dmMin: number;
  dmMax: number;
}): { dm: number; ratio: number } {
  const { supplySt, demandSt, elasticity, beta, dmMin, dmMax } = params;
  if (!Number.isFinite(demandSt) || demandSt <= 0) {
    return { dm: 0, ratio: 1.0 };
  }
  const actualRatio = Math.max(0, supplySt) / demandSt;
  const clampedRatio = clamp(actualRatio, 0.15, 6.0);
  const rawSteps = (beta * Math.log(clampedRatio)) / (elasticity * Math.log(1.1));
  const clamped = clamp(Math.round(rawSteps), dmMin, dmMax);
  const dm = clamped === 0 ? 0 : clamped;
  return { dm, ratio: actualRatio };
}

export interface DynamicHinterlandHexInput {
  terrain: TerrainType;
  ruralFamilies: number;
  effectiveLv: number;
  hasRiver: boolean;
  hasMaritimeAccess: boolean;
  /** Fractional catchment weight in (0, 1] (1.0 in Voronoi mode; sums to 1.0 across markets in Gravity mode). */
  weight: number;
}

export interface DynamicProductionResult {
  supplySt: Record<CommodityId, number>;
  demandSt: Record<CommodityId, number>;
  ratio: Record<CommodityId, number>;
  dm: Record<CommodityId, number>;
  physicalMiningSt: Record<CommodityId, number>;
  forestHexCount: number;
  assignedRuralFamilies: number;
  ftMinerConsumerEquiv: number;
  smelterFtEquiv: number;
  excessSmelterFtEquiv: number;
  buildingStoneSupplySt: number;
  buildingStoneValueGp: number;
  formulaNotes: Record<CommodityId, string>;
}

/**
 * Pure Sub-Module A Production-to-Market solver for a single settlement given its
 * already-assigned hinterland hexes and mines (100% conserved, zero double-counting).
 */
export function computeDynamicSettlementProduction(params: {
  urbanFamilies: number;
  hinterlandHexes: readonly DynamicHinterlandHexInput[];
  mines: readonly {
    depositType: MineDepositType;
    laborRegime: MineLaborRegime;
    assignedFamilies: number;
    weight?: number;
  }[];
  hasCoast: boolean;
  hasRiver: boolean;
  craftSpecialization?: CraftSpecializationTag;
  dwarvesPct?: number;
  elvesPct?: number;
  isIsolated?: boolean;
  woodlandSustainableCap?: number;
  rules?: MarketRulesConfig;
}): DynamicProductionResult {
  const rules = params.rules ?? DEFAULT_MARKET_RULES;
  const urbanFam = Math.max(0, Number.isFinite(params.urbanFamilies) ? params.urbanFamilies : 0);
  const woodlandCap = Math.max(1, params.woodlandSustainableCap ?? DEFAULT_MINING_RULES.woodlandSustainableCap);
  const craftTag: CraftSpecializationTag = params.craftSpecialization ?? 'none';

  const supplySt = {} as Record<CommodityId, number>;
  const demandSt = {} as Record<CommodityId, number>;
  const physicalMiningSt = {} as Record<CommodityId, number>;
  const ratio = {} as Record<CommodityId, number>;
  const dm = {} as Record<CommodityId, number>;
  const formulaNotes = {} as Record<CommodityId, string>;

  for (const id of COMMODITY_IDS) {
    supplySt[id] = 0;
    demandSt[id] = urbanFam * COMMODITY_BY_ID[id].referenceUrbanDemandStPerFamMo;
    physicalMiningSt[id] = 0;
    ratio[id] = 1.0;
    dm[id] = 0;
    formulaNotes[id] = '';
  }

  if (urbanFam <= 0) {
    return {
      supplySt,
      demandSt,
      ratio,
      dm,
      physicalMiningSt,
      forestHexCount: 0,
      assignedRuralFamilies: 0,
      ftMinerConsumerEquiv: 0,
      smelterFtEquiv: 0,
      excessSmelterFtEquiv: 0,
      buildingStoneSupplySt: 0,
      buildingStoneValueGp: 0,
      formulaNotes,
    };
  }

  // 1. Urban artisan baseline + optional craft specialization
  for (const [id, frac] of Object.entries(URBAN_ARTISAN_BASE_FRAC) as [CommodityId, number][]) {
    supplySt[id] += demandSt[id] * frac;
  }
  const craftBoosts = CRAFT_SPECIALIZATION_BOOSTS[craftTag] ?? {};
  for (const [id, mult] of Object.entries(craftBoosts) as [CommodityId, number][]) {
    supplySt[id] += demandSt[id] * mult;
    if (id === 'clothing') demandSt.textiles += demandSt.clothing * mult * 0.4;
    if (id === 'armor_weapons' || id === 'tools') {
      demandSt.common_metal += demandSt[id] * mult * 0.4;
    }
    if (id === 'textiles') demandSt.dye_pigment += demandSt.textiles * mult * 0.25;
  }

  // 2. Ambient regional trade supply for non-agricultural imports/minerals
  const isoMult = params.isIsolated ? 0.7 : 1.0;
  for (const [id, frac] of Object.entries(AMBIENT_REGIONAL_SUPPLY_FRAC) as [CommodityId, number][]) {
    supplySt[id] += demandSt[id] * frac * isoMult;
  }

  // 3. Rural hinterland production (HexRecord farming families only — zero double-counting)
  let forestHexCount = 0;
  let assignedRuralFamilies = 0;
  for (const hex of params.hinterlandHexes) {
    const w = clamp(hex.weight, 0, 1);
    if (w <= 0) continue;
    if (
      hex.terrain === 'forest' ||
      hex.terrain === 'dense_forest' ||
      hex.terrain === 'jungle'
    ) {
      forestHexCount += w;
    }
    const nFam = Math.max(0, hex.ruralFamilies) * w;
    if (nFam <= 0) continue;
    assignedRuralFamilies += nFam;
    const lvMult = Math.max(1, hex.effectiveLv) / 6.0;
    const ty = TERRAIN_YIELD_MULT[hex.terrain] ?? {};

    for (const [id, basePf] of Object.entries(RURAL_BASE_ST_PER_FAM_MO) as [CommodityId, number][]) {
      const m = ty[id] ?? 0;
      if (m <= 0) continue;
      const agScale = AG_LV_SCALED_COMMODITIES.has(id) ? lvMult : 1.0;
      supplySt[id] += nFam * basePf * m * agScale;
    }
    if (hex.hasRiver) {
      supplySt.preserved_fish += nFam * 0.05;
      supplySt.grain_vegetables += nFam * 0.05;
    }
    if (hex.hasMaritimeAccess) {
      supplySt.preserved_fish += nFam * 0.14;
      supplySt.salt += nFam * 0.18;
    }
  }

  // Settlement port/river landing bonus
  if (params.hasCoast) {
    supplySt.preserved_fish += demandSt.preserved_fish * 0.6;
    supplySt.salt += demandSt.salt * 0.45;
  }
  if (params.hasRiver) {
    supplySt.preserved_fish += demandSt.preserved_fish * 0.3;
  }

  // 4. Stage 9 Mines & Quarries (Value-Equivalent Trade Stones + Physical Stones + Building Stone)
  let ftMinerConsumerEquiv = 0;
  let smelterFtEquiv = 0;
  let buildingStoneSupplySt = 0;
  let buildingStoneValueGp = 0;

  for (const mine of params.mines) {
    const w = clamp(mine.weight ?? 1.0, 0, 1);
    if (w <= 0) continue;
    const contrib = computeMineMarketContribution(mine);
    ftMinerConsumerEquiv += contrib.ftConsumerEquiv * w;
    smelterFtEquiv += contrib.smelterFtEquiv * w;
    if (rules.enableBuildingStonePseudoGood) {
      buildingStoneSupplySt += contrib.buildingStoneSt * w;
      buildingStoneValueGp += contrib.buildingStoneValueGp * w;
    }
    for (const [id, st] of Object.entries(contrib.valueEquivByCommodity) as [CommodityId, number][]) {
      supplySt[id] += st * w;
    }
    for (const [id, st] of Object.entries(contrib.physicalStByCommodity) as [CommodityId, number][]) {
      physicalMiningSt[id] += st * w;
    }
  }

  // Full-time miner staple consumption
  if (ftMinerConsumerEquiv > 0) {
    for (const id of MINER_CONSUMPTION_GOODS) {
      demandSt[id] += ftMinerConsumerEquiv * COMMODITY_BY_ID[id].referenceUrbanDemandStPerFamMo * 0.6;
    }
  }

  // Coppice-aware charcoal wood draw tied to Stage 9 woodlandSustainableCap
  const sustainedSmelt = Math.min(smelterFtEquiv, forestHexCount * woodlandCap);
  const excessSmelterFtEquiv = Math.max(0, smelterFtEquiv - sustainedSmelt);
  if (smelterFtEquiv > 0) {
    demandSt.common_wood += sustainedSmelt * 0.6 + excessSmelterFtEquiv * 4.0;
  }

  // 5. Continuous Racial Mix Weighting (JJ p. 202 harmony)
  const wDwarf = clamp((params.dwarvesPct ?? 0) / 100, 0, 1);
  const wElf = clamp((params.elvesPct ?? 0) / 100, 0, 1);
  if (wDwarf > 0) {
    for (const id of [
      'common_metal',
      'tools',
      'armor_weapons',
      'beer_ale',
      'precious_metals',
    ] as const) {
      supplySt[id] += demandSt[id] * 0.55 * wDwarf;
    }
    for (const id of [
      'grain_vegetables',
      'common_wood',
      'rare_wood',
      'oils_sauces',
      'common_furs',
    ] as const) {
      demandSt[id] *= 1 + 0.45 * wDwarf;
    }
  }
  if (wElf > 0) {
    for (const id of [
      'botanicals',
      'common_wood',
      'dye_pigment',
      'clothing',
      'glassware',
      'fine_porcelain',
      'textiles',
    ] as const) {
      supplySt[id] += demandSt[id] * 0.65 * wElf;
    }
    for (const id of [
      'grain_vegetables',
      'salt',
      'silk',
      'rare_books_art',
      'semiprecious_stones',
      'gems',
    ] as const) {
      demandSt[id] *= 1 + 0.45 * wElf;
    }
  }

  // 6. Symmetric Log-Elasticity DM Pass
  for (const id of COMMODITY_IDS) {
    const eps =
      id === 'grain_vegetables'
        ? rules.grainElasticityNet
        : COMMODITY_BY_ID[id].priceElasticity;
    const res = supplyDemandToDm({
      supplySt: supplySt[id],
      demandSt: demandSt[id],
      elasticity: eps,
      beta: rules.structuralBeta,
      dmMin: rules.dmMinStructural,
      dmMax: rules.dmMaxStructural,
    });
    dm[id] = res.dm;
    ratio[id] = res.ratio;
  }

  // 7. Mild Input-Cost Spillover (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.4)
  const spillPairs: readonly [CommodityId, CommodityId][] = [
    ['tools', 'common_metal'],
    ['armor_weapons', 'common_metal'],
    ['clothing', 'textiles'],
  ];
  const spillApplied: Partial<Record<CommodityId, number>> = {};
  for (const [outId, inId] of spillPairs) {
    const spill = Math.round(dm[inId] * 0.35);
    if (spill !== 0) {
      dm[outId] = clamp(dm[outId] + spill, rules.dmMinStructural, rules.dmMaxStructural);
      spillApplied[outId] = spill;
    }
  }

  for (const id of COMMODITY_IDS) {
    const eps =
      id === 'grain_vegetables'
        ? rules.grainElasticityNet
        : COMMODITY_BY_ID[id].priceElasticity;
    const spill = spillApplied[id] ?? 0;
    const spillText = spill !== 0 ? ` · input spillover ${spill > 0 ? `+${spill}` : spill}` : '';
    formulaNotes[id] = `S ${supplySt[id].toFixed(1)} / D ${demandSt[id].toFixed(1)} st/mo (r=${ratio[id].toFixed(2)}, β=${rules.structuralBeta}, ε=${eps})${spillText} → DM ${dm[id] >= 0 ? `+${dm[id]}` : dm[id]}`;
  }

  return {
    supplySt,
    demandSt,
    ratio,
    dm,
    physicalMiningSt,
    forestHexCount,
    assignedRuralFamilies,
    ftMinerConsumerEquiv,
    smelterFtEquiv,
    excessSmelterFtEquiv,
    buildingStoneSupplySt,
    buildingStoneValueGp,
    formulaNotes,
  };
}

// ---------------------------------------------------------------------------
// 4. Campaign-Wide Catchment Assignment & Unified Settlement Market Evaluation
// ---------------------------------------------------------------------------

export interface CommodityMarketEvaluation {
  commodityId: CommodityId;
  rawDm: number;
  rawBreakdown: RawCommodityDmBreakdown;
  dynamicDm: number | null;
  overrideDm: number | null;
  effectiveDm: number;
  source: 'override' | 'dynamic' | 'raw';
  expectedPrice: CommodityPriceBreakdown;
  dailyBaseSt: number;
  gemsDmGatedUnavailable: boolean;
  monthlySupplySt: number | null;
  monthlyDemandSt: number | null;
  supplyDemandRatio: number | null;
  physicalMiningSt: number;
  formulaSummary: string;
}

export interface SettlementMarketEvaluation {
  settlementId: string;
  settlementName: string;
  urbanFamilies: number;
  effectiveMarketClass: MarketClass;
  hasActiveMarket: boolean;
  marketClassDetails: MarketClassCharacteristics;
  activeMode: 'raw' | 'dynamic_production';
  rawEnv: {
    ageBand: SettlementAgeBand;
    waterSource: JjWaterSource;
    biome: JjBiome;
    elevation: JjElevation;
    effectiveLv: number;
    racialProfile: 'human_default' | 'dwarf' | 'elf';
    seedUsed: string;
  };
  catchment: {
    mode: 'voronoi' | 'gravity';
    assignedHexCount: number;
    assignedRuralFamilies: number;
    assignedMineCount: number;
    forestHexCount: number;
    ftMinerConsumerEquiv: number;
    smelterFtEquiv: number;
    excessSmelterFtEquiv: number;
    buildingStoneSupplySt: number;
    buildingStoneValueGp: number;
  };
  commodities: Record<CommodityId, CommodityMarketEvaluation>;
  topExports: { commodityId: CommodityId; dm: number }[];
  topShortages: { commodityId: CommodityId; dm: number }[];
  overrideCount: number;
}

export interface HexCatchmentAssignment {
  primarySettlementId: string;
  primaryWeight: number;
  distanceMiles: number;
  viaWater: boolean;
}

export interface CampaignMarketsEvaluation {
  mode: 'raw' | 'dynamic_production';
  bySettlementId: Map<string, SettlementMarketEvaluation>;
  catchmentByHex6MiKey: Map<string, HexCatchmentAssignment>;
}

function get6MiRuralFamilies(hex: HexRecord): number {
  const demo = hex.demographics;
  if (!demo) return 0;
  if (demo.halfOverrides) {
    return (
      Math.max(0, demo.halfOverrides.negative.ruralFamilies) +
      Math.max(0, demo.halfOverrides.positive.ruralFamilies)
    );
  }
  return Math.max(0, demo.whole.ruralFamilies);
}

/**
 * Evaluates all settlement markets across the campaign in one deterministic pass.
 * Pure ACKS II RAW mode when `rules.dynamicMarketsEnabled` is false (default);
 * adds Sub-Module A hinterland & Stage 9 mining production bridge when enabled.
 * Strictly read-only: never mutates Stage 10 domain ledgers.
 */
export function evaluateCampaignMarkets(params: {
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  features: readonly GeoFeatureRecord[];
  mines: readonly MineRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  marketRules?: MarketRulesConfig;
  miningRules?: MiningRulesConfig;
}): CampaignMarketsEvaluation {
  const rules = params.marketRules ?? DEFAULT_MARKET_RULES;
  const miningRules = params.miningRules ?? DEFAULT_MINING_RULES;
  const useDynamic = Boolean(rules.dynamicMarketsEnabled && rules.enableProductionBridge);
  const mode: 'raw' | 'dynamic_production' = useDynamic ? 'dynamic_production' : 'raw';
  const pxPerMile = Math.max(0.001, params.calibration.pixelsPerMile);

  // Precompute settlement host 6-mi hexes and market eligibility
  interface PreparedSettlement {
    settlement: SettlementRecord;
    hostCoord: AxialCoord;
    hostHex?: HexRecord;
    effectiveMarketClass: MarketClass;
    hasActiveMarket: boolean;
    hasCoast: boolean;
    hasRiver: boolean;
    roadRangeMi: number;
    waterRangeMi: number;
    effectiveLv: number;
  }

  const lvCache = new Map<string, number>();
  const getHexLv = (coord: AxialCoord): number => {
    const key = hexKey(coord);
    const cached = lvCache.get(key);
    if (cached !== undefined) return cached;
    const lv = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: params.hexLayers,
      features: params.features,
      baseConfig: params.baseConfig,
      calibration: params.calibration,
    }).effectiveLV;
    const clean = lv > 0 ? lv : 6;
    lvCache.set(key, clean);
    return clean;
  };

  const prepared: PreparedSettlement[] = params.settlements.map((settlement) => {
    const hostCoord = getEntityHexCoord(
      { x: settlement.x, y: settlement.y },
      params.baseConfig,
      6,
      params.calibration,
    );
    const hostHex = params.hexLayers.hexes6mi[hexKey(hostCoord)];
    const effectiveMarketClass = getEffectiveMarketClass(settlement);
    const details = MARKET_CLASS_DETAILS[effectiveMarketClass];
    const hasActiveMarket = settlement.urbanFamilies >= 75 || settlement.isFortified;
    return {
      settlement,
      hostCoord,
      hostHex,
      effectiveMarketClass,
      hasActiveMarket,
      hasCoast: Boolean(hostHex?.hasMaritimeAccess),
      hasRiver: Boolean(hostHex?.hasRiver),
      roadRangeMi: details.roadRangeMiles,
      waterRangeMi: details.waterRangeMiles,
      effectiveLv: getHexLv(hostCoord),
    };
  });

  const activeMarkets = prepared.filter((p) => p.hasActiveMarket);
  // docs/MARKETS_AND_DYNAMIC_TRADE.md §4.2 A2: regional hinterlands & unlinked mines route to
  // populated market settlements (>= 75 urban families) so 0-family fortified keeps never swallow production.
  const catchmentMarkets = prepared.filter((p) => p.settlement.urbanFamilies >= 75);

  // Catchment assignment (always computed so Map Overlay can display catchments cleanly!)
  const catchmentByHex6MiKey = new Map<string, HexCatchmentAssignment>();
  const hexesBySettlementId = new Map<string, DynamicHinterlandHexInput[]>();
  const minesBySettlementId = new Map<
    string,
    { depositType: MineDepositType; laborRegime: MineLaborRegime; assignedFamilies: number; weight: number }[]
  >();

  for (const p of prepared) {
    hexesBySettlementId.set(p.settlement.id, []);
    minesBySettlementId.set(p.settlement.id, []);
  }

  if (catchmentMarkets.length > 0) {
    for (const [key, hex] of Object.entries(params.hexLayers.hexes6mi)) {
      if (!hex || hex.terrain === 'water') continue;
      const coord = parseHexKey(key);
      if (!coord) continue;
      const center = hexToImagePoint(coord, params.baseConfig, params.calibration);
      const ruralFamilies = get6MiRuralFamilies(hex);
      const isForest =
        hex.terrain === 'forest' ||
        hex.terrain === 'dense_forest' ||
        hex.terrain === 'jungle';

      // Candidate markets within their Range of Trade
      const candidates: {
        target: PreparedSettlement;
        distMiles: number;
        viaWater: boolean;
      }[] = [];

      for (const market of catchmentMarkets) {
        const dx = center.x - market.settlement.x;
        const dy = center.y - market.settlement.y;
        const distMiles = Math.hypot(dx, dy) / pxPerMile;
        const canWater =
          (Boolean(hex.hasMaritimeAccess) && market.hasCoast) ||
          (Boolean(hex.hasRiver) && market.hasRiver);
        const maxRange = canWater ? market.waterRangeMi : market.roadRangeMi;
        if (distMiles <= maxRange + 1e-6) {
          candidates.push({ target: market, distMiles, viaWater: canWater });
        }
      }

      if (candidates.length === 0) continue;
      candidates.sort(
        (a, b) =>
          a.distMiles - b.distMiles ||
          b.target.settlement.urbanFamilies - a.target.settlement.urbanFamilies ||
          a.target.settlement.id.localeCompare(b.target.settlement.id),
      );

      const effectiveLv = useDynamic && ruralFamilies > 0 ? getHexLv(coord) : 6;

      const resolvedTerrain: TerrainType =
        hex.terrain ?? (hex.civilized ? 'farmland' : 'plains');

      if (rules.catchmentMode === 'gravity' && candidates.length > 1) {
        const rawWeights = candidates.map((c) => {
          const d = Math.max(3, c.distMiles);
          return Math.max(1, c.target.settlement.urbanFamilies) / (d * d);
        });
        const totalW = rawWeights.reduce((acc, w) => acc + w, 0);
        let bestIdx = 0;
        for (let i = 1; i < rawWeights.length; i++) {
          if (rawWeights[i]! > rawWeights[bestIdx]!) bestIdx = i;
        }
        catchmentByHex6MiKey.set(key, {
          primarySettlementId: candidates[bestIdx]!.target.settlement.id,
          primaryWeight: totalW > 0 ? rawWeights[bestIdx]! / totalW : 1,
          distanceMiles: candidates[bestIdx]!.distMiles,
          viaWater: candidates[bestIdx]!.viaWater,
        });
        if (ruralFamilies > 0 || isForest) {
          for (let i = 0; i < candidates.length; i++) {
            const w = totalW > 0 ? rawWeights[i]! / totalW : 0;
            if (w <= 0) continue;
            hexesBySettlementId.get(candidates[i]!.target.settlement.id)!.push({
              terrain: resolvedTerrain,
              ruralFamilies,
              effectiveLv,
              hasRiver: Boolean(hex.hasRiver),
              hasMaritimeAccess: Boolean(hex.hasMaritimeAccess),
              weight: w,
            });
          }
        }
      } else {
        const nearest = candidates[0]!;
        catchmentByHex6MiKey.set(key, {
          primarySettlementId: nearest.target.settlement.id,
          primaryWeight: 1.0,
          distanceMiles: nearest.distMiles,
          viaWater: nearest.viaWater,
        });
        if (ruralFamilies > 0 || isForest) {
          hexesBySettlementId.get(nearest.target.settlement.id)!.push({
            terrain: resolvedTerrain,
            ruralFamilies,
            effectiveLv,
            hasRiver: Boolean(hex.hasRiver),
            hasMaritimeAccess: Boolean(hex.hasMaritimeAccess),
            weight: 1.0,
          });
        }
      }
    }

    // Assign Stage 9 mines to linked settlement (if Tier 4 linked) or nearest populated market within trade range
    if (useDynamic) {
      for (const mine of params.mines) {
        if (mine.assignedFamilies <= 0) continue;
        if (mine.linkedSettlementId && minesBySettlementId.has(mine.linkedSettlementId)) {
          minesBySettlementId.get(mine.linkedSettlementId)!.push({
            depositType: mine.depositType,
            laborRegime: mine.laborRegime,
            assignedFamilies: mine.assignedFamilies,
            weight: 1.0,
          });
          continue;
        }
        const mineCoord = getEntityHexCoord(
          { x: mine.x, y: mine.y },
          params.baseConfig,
          6,
          params.calibration,
        );
        const mineHex = params.hexLayers.hexes6mi[hexKey(mineCoord)];
        let bestMarket: PreparedSettlement | null = null;
        let bestDist = Infinity;
        for (const market of catchmentMarkets) {
          const distMiles = Math.hypot(mine.x - market.settlement.x, mine.y - market.settlement.y) / pxPerMile;
          const canWater =
            (Boolean(mineHex?.hasMaritimeAccess) && market.hasCoast) ||
            (Boolean(mineHex?.hasRiver) && market.hasRiver);
          const maxRange = canWater ? market.waterRangeMi : market.roadRangeMi;
          if (distMiles <= maxRange + 1e-6 && distMiles < bestDist) {
            bestDist = distMiles;
            bestMarket = market;
          }
        }
        if (bestMarket) {
          minesBySettlementId.get(bestMarket.settlement.id)!.push({
            depositType: mine.depositType,
            laborRegime: mine.laborRegime,
            assignedFamilies: mine.assignedFamilies,
            weight: 1.0,
          });
        }
      }
    }
  }

  // Evaluate each settlement
  const bySettlementId = new Map<string, SettlementMarketEvaluation>();

  for (const p of prepared) {
    const { settlement, hostHex, effectiveMarketClass, hasActiveMarket, effectiveLv } = p;
    const rawResult = generateRawSettlementDms({
      settlement,
      hostHex,
      effectiveLv,
      campaignSeed: rules.marketSeed,
    });

    const assignedHexes = hexesBySettlementId.get(settlement.id) ?? [];
    const assignedMines = minesBySettlementId.get(settlement.id) ?? [];

    // Check whether this settlement has another active market within mutual trade range (for ambient isolation)
    const isIsolated =
      activeMarkets.length > 1 &&
      !activeMarkets.some((other) => {
        if (other.settlement.id === settlement.id) return false;
        const distMi =
          Math.hypot(settlement.x - other.settlement.x, settlement.y - other.settlement.y) / pxPerMile;
        const mutualRoad = Math.min(p.roadRangeMi, other.roadRangeMi);
        const canWater = (p.hasCoast && other.hasCoast) || (p.hasRiver && other.hasRiver);
        const mutualWater = canWater ? Math.min(p.waterRangeMi, other.waterRangeMi) : 0;
        return distMi <= Math.max(mutualRoad, mutualWater) + 1e-6;
      });

    const dynamicResult = useDynamic
      ? computeDynamicSettlementProduction({
          urbanFamilies: settlement.urbanFamilies,
          hinterlandHexes: assignedHexes,
          mines: assignedMines,
          hasCoast: p.hasCoast,
          hasRiver: p.hasRiver,
          craftSpecialization: settlement.market?.craftSpecialization ?? 'none',
          dwarvesPct: settlement.raceComposition?.dwarves ?? 0,
          elvesPct: settlement.raceComposition?.elves ?? 0,
          isIsolated,
          woodlandSustainableCap: miningRules.woodlandSustainableCap,
          rules,
        })
      : null;

    const overrides = settlement.market?.dmOverrides ?? {};
    const commodities = {} as Record<CommodityId, CommodityMarketEvaluation>;
    let overrideCount = 0;

    for (const id of COMMODITY_IDS) {
      const meta = COMMODITY_BY_ID[id];
      const rawBreakdown = rawResult.byCommodity[id];
      const rawDm = rawBreakdown.total;
      const dynamicDm = dynamicResult ? dynamicResult.dm[id] : null;
      const overrideVal = overrides[id];
      const overrideDm =
        typeof overrideVal === 'number' && Number.isFinite(overrideVal) ? overrideVal : null;
      if (overrideDm !== null) overrideCount += 1;

      const source: 'override' | 'dynamic' | 'raw' =
        overrideDm !== null ? 'override' : dynamicDm !== null ? 'dynamic' : 'raw';
      const effectiveDm =
        overrideDm !== null ? overrideDm : dynamicDm !== null ? dynamicDm : rawDm;

      const expectedPrice = computeCommodityPrice({
        commodityId: id,
        dm: effectiveDm,
        marketClass: effectiveMarketClass,
        rules,
      });

      const gemsDmGatedUnavailable = Boolean(
        meta.gemsLowClassDmGated &&
          (effectiveMarketClass === 'V' || effectiveMarketClass === 'VI') &&
          Math.abs(effectiveDm) < 2,
      );

      let formulaSummary: string;
      if (source === 'override') {
        formulaSummary = `GM override DM ${effectiveDm >= 0 ? `+${effectiveDm}` : effectiveDm} (underlying ${dynamicDm !== null ? `dynamic ${dynamicDm >= 0 ? `+${dynamicDm}` : dynamicDm}` : `RAW ${rawDm >= 0 ? `+${rawDm}` : rawDm}`})`;
      } else if (source === 'dynamic' && dynamicResult) {
        formulaSummary = dynamicResult.formulaNotes[id];
      } else {
        const parts = [`1d3−1d3=${rawBreakdown.baseRoll >= 0 ? `+${rawBreakdown.baseRoll}` : rawBreakdown.baseRoll}`];
        if (rawBreakdown.envMod !== 0)
          parts.push(`env=${rawBreakdown.envMod > 0 ? `+${rawBreakdown.envMod}` : rawBreakdown.envMod}`);
        if (rawBreakdown.lvMod !== 0)
          parts.push(`LV ${rawResult.effectiveLv}=${rawBreakdown.lvMod > 0 ? `+${rawBreakdown.lvMod}` : rawBreakdown.lvMod}`);
        if (rawBreakdown.racialMod !== 0)
          parts.push(`race=${rawBreakdown.racialMod > 0 ? `+${rawBreakdown.racialMod}` : rawBreakdown.racialMod}`);
        formulaSummary = `ACKS II RAW (JJ pp. 201–202): ${parts.join(', ')} → DM ${rawDm >= 0 ? `+${rawDm}` : rawDm}`;
      }

      commodities[id] = {
        commodityId: id,
        rawDm,
        rawBreakdown,
        dynamicDm,
        overrideDm,
        effectiveDm,
        source,
        expectedPrice,
        dailyBaseSt: meta.baseStonesByClass[effectiveMarketClass],
        gemsDmGatedUnavailable,
        monthlySupplySt: dynamicResult ? dynamicResult.supplySt[id] : null,
        monthlyDemandSt: dynamicResult ? dynamicResult.demandSt[id] : null,
        supplyDemandRatio: dynamicResult ? dynamicResult.ratio[id] : null,
        physicalMiningSt: dynamicResult ? dynamicResult.physicalMiningSt[id] : 0,
        formulaSummary,
      };
    }

    const sortedByDm = COMMODITY_IDS.map((id) => ({
      commodityId: id,
      dm: commodities[id].effectiveDm,
    }));
    const topExports = sortedByDm
      .filter((x) => x.dm <= -1)
      .sort((a, b) => a.dm - b.dm || a.commodityId.localeCompare(b.commodityId))
      .slice(0, 5);
    const topShortages = sortedByDm
      .filter((x) => x.dm >= 1)
      .sort((a, b) => b.dm - a.dm || a.commodityId.localeCompare(b.commodityId))
      .slice(0, 5);

    bySettlementId.set(settlement.id, {
      settlementId: settlement.id,
      settlementName: settlement.name,
      urbanFamilies: settlement.urbanFamilies,
      effectiveMarketClass,
      hasActiveMarket,
      marketClassDetails: MARKET_CLASS_DETAILS[effectiveMarketClass],
      activeMode: mode,
      rawEnv: {
        ageBand: rawResult.ageBand,
        waterSource: rawResult.waterSource,
        biome: rawResult.biome,
        elevation: rawResult.elevation,
        effectiveLv: rawResult.effectiveLv,
        racialProfile: rawResult.racialProfile,
        seedUsed: rawResult.seedUsed,
      },
      catchment: {
        mode: rules.catchmentMode,
        assignedHexCount: assignedHexes.length,
        assignedRuralFamilies: dynamicResult
          ? Math.round(dynamicResult.assignedRuralFamilies)
          : Math.round(
              assignedHexes.reduce((sum, h) => sum + h.ruralFamilies * h.weight, 0),
            ),
        assignedMineCount: assignedMines.length,
        forestHexCount: dynamicResult ? dynamicResult.forestHexCount : 0,
        ftMinerConsumerEquiv: dynamicResult ? dynamicResult.ftMinerConsumerEquiv : 0,
        smelterFtEquiv: dynamicResult ? dynamicResult.smelterFtEquiv : 0,
        excessSmelterFtEquiv: dynamicResult ? dynamicResult.excessSmelterFtEquiv : 0,
        buildingStoneSupplySt: dynamicResult ? dynamicResult.buildingStoneSupplySt : 0,
        buildingStoneValueGp: dynamicResult ? dynamicResult.buildingStoneValueGp : 0,
      },
      commodities,
      topExports,
      topShortages,
      overrideCount,
    });
  }

  return {
    mode,
    bySettlementId,
    catchmentByHex6MiKey,
  };
}

/** Color scale for DM map overlay (-4 green surplus -> 0 neutral slate -> +4/+6 amber/crimson shortage). */
export function getDmOverlayColor(dm: number): string {
  if (dm <= -4) return '#15803d';
  if (dm === -3) return '#16a34a';
  if (dm === -2) return '#4ade80';
  if (dm === -1) return '#86efac';
  if (dm === 0) return '#94a3b8';
  if (dm === 1) return '#fde047';
  if (dm === 2) return '#fbbf24';
  if (dm === 3) return '#f97316';
  if (dm === 4) return '#ef4444';
  return '#b91c1c';
}

export function getMarketClassOverlayColor(marketClass: MarketClass): string {
  switch (marketClass) {
    case 'I':
      return '#f59e0b';
    case 'II':
      return '#fb923c';
    case 'III':
      return '#a855f7';
    case 'IV':
      return '#3b82f6';
    case 'V':
      return '#14b8a6';
    case 'VI':
    default:
      return '#64748b';
  }
}
