/**
 * Stage 11: ACKS II Monthly Domain Morale, Independent City Morale (C1028 Homebrew),
 * and Peasant Population Growth / Shrinkage Simulation.
 *
 * Verified rulebook citations (ACKS II Revised Rulebook, 2nd Printing):
 * - RR p. 339: Immigration from Investment (+1d10 fam per 1,000 gp/mo)
 * - RR p. 340: Immigration from Prestige (+5d20 .. +1d10; Dwarven +1 cat, Elven +2 cat),
 *              Population Growth & Shrinkage (two 1d10! rolls per 1,000 fam rounded up),
 *              Optional Stagnant Domains rule (morale 0 skips natural +/- 1d10! rolls)
 * - RR pp. 348–351: Current Domain Morale (-4 Rebellious .. +4 Stalwart),
 *                   2d6 Domain Morale Roll (nat 2 = -2, nat 12 = +2, repression cap 0),
 *                   Monthly Morale Modifiers, and Effects of Current Morale (+/-1d10..4d10 per 1,000 fam)
 * - RR p. 353: Barbarian Clanhold fast prestige growth (-2 population categories when chieftain adventures/raids)
 * - RULES.md §3.6 (C1028 Homebrew): Independent morale score for large cities above configurable threshold
 */

import {
  createDefaultHexRecord,
  hexKey,
  getLayerForResolution,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  type HexHalfSide,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import {
  getEffectiveDomainType,
  getTerritoryPiecePolygon,
  sanitizeDomainFiscalSettings,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import { getAutoMilitiaGarrisonCreditGp } from '../politics/dwarvenVault';
import {
  evaluateDomainBaseMorale,
  type DomainBaseMoraleBreakdown,
  type DomainRealmNode,
} from '../politics/rulers';
import type {
  DomainType,
  PoliticsRulesConfig,
  RulerCharacterRecord,
} from '../politics/politicsTypes';
import {
  createDefaultHexDemographics,
  type DemographicRulesConfig,
  type DomainDemographicSummary,
  type HexDemographics,
  type RoundingMode,
  type RuralDemographicProfile,
} from './demographicTypes';
import {
  applyRoundingMode,
  buildDisjointCarvingAtResolution,
  computeUncarvedAreaPx2,
  ownsFineProfile,
  makePolyEntry,
  mergeHalfDemographicsIntoWhole,
  normalizeSerfdomCounts,
  computeDomainRuralTotals,
  splitWholeDemographicsToHalves,
  type PolyEntry,
} from './demographics';
import {
  applyForeignEnclaveFreezes,
  allocateRawFamilies,
  compareRuralSlots,
  sampleInheritedCell,
  collectForeignEnclaveFreezes,
} from './domainBigBrush';
import type { DomainFiscalLedger } from './economyTypes';
import { createSeededRng } from './prng';

export { createSeededRng };

// ---------------------------------------------------------------------------
// 1. Seeded Deterministic PRNG & ACKS II Dice Helpers
// ---------------------------------------------------------------------------

export function rollDie(sides: number, rng: () => number): number {
  return Math.floor(rng() * sides) + 1;
}

export interface DiceRollResult {
  dice: number[];
  total: number;
  formula: string;
}

/**
 * Maximum dice rolled individually with full `dice[]` inspection output.
 * Above this threshold (e.g. massive empires > 500k rural families or huge investment inputs),
 * `rollNdS` and `rollExplodingNd10` use an O(1) deterministic seeded normal approximation
 * so UI recalculation stays responsive.
 */
export const MAX_INDIVIDUAL_DICE = 500;
export const MAX_AGRICULTURAL_INVESTMENT_GP = 10_000_000;

function sampleStandardNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function rollNdS(count: number, sides: number, rng: () => number): DiceRollResult {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n === 0) return { dice: [], total: 0, formula: '0' };
  if (n > MAX_INDIVIDUAL_DICE) {
    const meanPerDie = (sides + 1) / 2;
    const varPerDie = (sides * sides - 1) / 12;
    const approx = Math.round(n * meanPerDie + sampleStandardNormal(rng) * Math.sqrt(n * varPerDie));
    const total = Math.max(n, Math.min(n * sides, approx));
    return { dice: [], total, formula: `${n}d${sides} (approx)` };
  }
  const dice: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = rollDie(sides, rng);
    dice.push(r);
    total += r;
  }
  return { dice, total, formula: `${n}d${sides}` };
}

/**
 * ACKS II RR p. 340 exploding d10 (`Nd10!`): each die rolling a 10 rolls again
 * and adds to the total (capped at 12 explosions per die for safety).
 */
export function rollExplodingNd10(count: number, rng: () => number): DiceRollResult {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (n === 0) return { dice: [], total: 0, formula: '0' };
  if (n > MAX_INDIVIDUAL_DICE) {
    // Exact moments for 1d10! = 10*K + U (K ~ Geom(0.9), U ~ Unif{1..9}):
    // E[X] = 55/9, Var[X] = 1540/81
    const meanPerDie = 55 / 9;
    const varPerDie = 1540 / 81;
    const approx = Math.round(n * meanPerDie + sampleStandardNormal(rng) * Math.sqrt(n * varPerDie));
    const total = Math.max(n, approx);
    return { dice: [], total, formula: `${n}d10! (approx)` };
  }
  const dice: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    let r = rollDie(10, rng);
    dice.push(r);
    total += r;
    let guard = 0;
    while (r === 10 && guard < 12) {
      r = rollDie(10, rng);
      dice.push(r);
      total += r;
      guard += 1;
    }
  }
  return { dice, total, formula: `${n}d10!` };
}

// ---------------------------------------------------------------------------
// 2. ACKS II Domain Morale Levels & Simulation Rules Config (RR pp. 348–351)
// ---------------------------------------------------------------------------

export interface MoraleLevelMeta {
  score: number;
  label: string;
  /** Signed multiplier for extra d10s per 1,000 families (-4..+4). */
  extraGrowthD10Per1000: number;
  /** True only at -4 (Rebellious): blocks all natural/prestige/investment growth. */
  blocksGrowth: boolean;
  /** Income multiplier per RR p. 350 (1.0 normal, 0.8 Turbulent, 0.5 Defiant, 0 Rebellious). */
  incomeFactor: number;
  vassalLoyaltyMod: number;
  spyPenalty: number;
  recruitmentMod: number;
  summary: string;
}

export const MORALE_LEVEL_CATALOG: readonly MoraleLevelMeta[] = [
  {
    score: -4,
    label: 'Rebellious',
    extraGrowthD10Per1000: -4,
    blocksGrowth: true,
    incomeFactor: 0,
    vassalLoyaltyMod: -2,
    spyPenalty: 0,
    recruitmentMod: -20,
    summary:
      'Open revolt: 0 income, no growth, −4d10 fam/1,000 lost/mo, no militia, −2 vassal loyalty, 10%/mo rebel leader.',
  },
  {
    score: -3,
    label: 'Defiant',
    extraGrowthD10Per1000: -3,
    blocksGrowth: false,
    incomeFactor: 0.5,
    vassalLoyaltyMod: -1,
    spyPenalty: 0,
    recruitmentMod: -10,
    summary:
      'Violent unrest: income halved, −3d10 fam/1,000 lost/mo, no militia, −1 vassal loyalty, 5%/mo rebel leader.',
  },
  {
    score: -2,
    label: 'Turbulent',
    extraGrowthD10Per1000: -2,
    blocksGrowth: false,
    incomeFactor: 0.8,
    vassalLoyaltyMod: 0,
    spyPenalty: 0,
    recruitmentMod: -5,
    summary:
      'Widespread unrest: −20% income, −2d10 fam/1,000 lost/mo, no militia, 1%/mo rebel leader.',
  },
  {
    score: -1,
    label: 'Demoralized',
    extraGrowthD10Per1000: -1,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 0,
    spyPenalty: 0,
    recruitmentMod: 0,
    summary: 'Disgruntled populace: −1d10 fam/1,000 lost/mo, −1 conscript/militia morale.',
  },
  {
    score: 0,
    label: 'Apathetic',
    extraGrowthD10Per1000: 0,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 0,
    spyPenalty: 0,
    recruitmentMod: 0,
    summary: 'Neutral baseline: pays dues normally; −1 conscript/militia morale.',
  },
  {
    score: 1,
    label: 'Loyal',
    extraGrowthD10Per1000: 1,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 0,
    spyPenalty: -1,
    recruitmentMod: 0,
    summary: 'Respected ruler: +1d10 fam/1,000 growth/mo; −1 to enemy spies/thieves.',
  },
  {
    score: 2,
    label: 'Dedicated',
    extraGrowthD10Per1000: 2,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 0,
    spyPenalty: -2,
    recruitmentMod: 5,
    summary: 'Strong loyalty: +2d10 fam/1,000 growth/mo; −2 to enemy spies; +5 recruitment.',
  },
  {
    score: 3,
    label: 'Steadfast',
    extraGrowthD10Per1000: 3,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 1,
    spyPenalty: -3,
    recruitmentMod: 10,
    summary:
      'Strident support: +3d10 fam/1,000 growth/mo; −3 enemy spies; +10 recruitment; +1 militia & vassal loyalty.',
  },
  {
    score: 4,
    label: 'Stalwart',
    extraGrowthD10Per1000: 4,
    blocksGrowth: false,
    incomeFactor: 1,
    vassalLoyaltyMod: 2,
    spyPenalty: -4,
    recruitmentMod: 20,
    summary:
      'Beloved sovereign: +4d10 fam/1,000 growth/mo; −4 enemy spies; +20 recruitment; +1 militia; +2 vassal loyalty.',
  },
] as const;

export function clampMoraleScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(-4, Math.min(4, Math.round(score)));
}

export function getMoraleLevelMeta(score: number): MoraleLevelMeta {
  const clamped = clampMoraleScore(score);
  return MORALE_LEVEL_CATALOG[clamped + 4]!;
}

export interface SimulationRulesConfig {
  /**
   * C1028 Homebrew (RULES.md §3.6): Large cities above `independentCityMoraleMinFamilies`
   * maintain their own independent morale score separate from rural domain morale.
   */
  enableIndependentCityMorale: boolean;
  /** Minimum urban families for independent city morale (default 2,500 = Class III Small City). */
  independentCityMoraleMinFamilies: number;
  /**
   * ACKS II RR p. 340 optional Stagnant Domains rule: when enabled, domains at morale 0
   * skip the paired natural +/- 1d10! growth/shrinkage rolls (net natural change = 0).
   */
  useStagnantDomainsRule: boolean;
  /**
   * ACKS II RR p. 349 optional default calamity modifier (0 default; -1 optional for NPC realms).
   */
  defaultCalamityPenalty: number;
}

export function createDefaultSimulationRules(): SimulationRulesConfig {
  return {
    enableIndependentCityMorale: true,
    independentCityMoraleMinFamilies: 2500,
    useStagnantDomainsRule: false,
    defaultCalamityPenalty: 0,
  };
}

export const DEFAULT_SIMULATION_RULES: Readonly<SimulationRulesConfig> =
  createDefaultSimulationRules();

export function sanitizeSimulationRules(raw: unknown): SimulationRulesConfig {
  const def = createDefaultSimulationRules();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return def;
  }
  const obj = raw as Record<string, unknown>;
  return {
    enableIndependentCityMorale:
      typeof obj.enableIndependentCityMorale === 'boolean'
        ? obj.enableIndependentCityMorale
        : def.enableIndependentCityMorale,
    independentCityMoraleMinFamilies:
      typeof obj.independentCityMoraleMinFamilies === 'number' &&
      Number.isFinite(obj.independentCityMoraleMinFamilies)
        ? Math.max(75, Math.min(100_000, Math.round(obj.independentCityMoraleMinFamilies)))
        : def.independentCityMoraleMinFamilies,
    useStagnantDomainsRule:
      typeof obj.useStagnantDomainsRule === 'boolean'
        ? obj.useStagnantDomainsRule
        : def.useStagnantDomainsRule,
    defaultCalamityPenalty:
      typeof obj.defaultCalamityPenalty === 'number' &&
      Number.isFinite(obj.defaultCalamityPenalty)
        ? Math.max(-4, Math.min(0, Math.round(obj.defaultCalamityPenalty)))
        : def.defaultCalamityPenalty,
  };
}

// ---------------------------------------------------------------------------
// 3. Monthly Morale Roll Mechanics (RR pp. 348–349)
// ---------------------------------------------------------------------------

export type NewReligionMode = 'none' | 'first_month' | 'ongoing';

export interface DomainMonthlyTurnInputs {
  /** RR p. 349: Ruler or magistrate administered domain this month (+1 morale roll). */
  rulerAdministersDomain: boolean;
  /** RR p. 349: Additional gp/family in troops repressing peasantry (+1/gp; caps morale at 0). */
  repressingTroopsGpPerFam: number;
  /** RR p. 349: Consecutive months occupied by enemy army (0..5; 0 first mo, then -1/mo max -4). */
  occupationMonths: number;
  /** RR p. 349: Pillaged by enemy army this month (-4, in lieu of occupation penalty). */
  pillagedThisMonth: boolean;
  /** RR p. 349: Demanding worship of different-alignment deity (-4 first mo, -2 ongoing). */
  newReligionMode: NewReligionMode;
  /** RR p. 349: Calamity penalty (-4..0). */
  calamityPenalty: number;
  /** Explicit GM custom modifier to this month's 2d6 morale roll. */
  customMoraleRollMod: number;
  /** RR pp. 340, 353: Ruler actively adventured/raided & kept domain secure (+prestige growth). */
  rulerAdventuredThisMonth: boolean;
  /** RR p. 339: Agricultural investment gp spent this month (+1d10 fam per 1,000 gp). */
  agriculturalInvestmentGp: number;
}

export function createDefaultDomainMonthlyTurnInputs(
  rules: SimulationRulesConfig = DEFAULT_SIMULATION_RULES,
): DomainMonthlyTurnInputs {
  return {
    rulerAdministersDomain: false,
    repressingTroopsGpPerFam: 0,
    occupationMonths: 0,
    pillagedThisMonth: false,
    newReligionMode: 'none',
    calamityPenalty: rules.defaultCalamityPenalty,
    customMoraleRollMod: 0,
    rulerAdventuredThisMonth: false,
    agriculturalInvestmentGp: 0,
  };
}

export interface MoraleRollEvaluation {
  die1: number;
  die2: number;
  naturalTotal: number;
  modifierBreakdown: Array<{ label: string; value: number }>;
  totalModifier: number;
  adjustedTotal: number;
  startingMorale: number;
  baseMorale: number;
  moraleDelta: number;
  proposedMorale: number;
  cappedByRepression: boolean;
  outcomeNote: string;
}

/**
 * Evaluates a single ACKS II RR p. 348–349 2d6 Domain Morale Roll.
 * Natural 2 always lowers morale by 2; natural 12 always raises morale by 2.
 * Adjusted 6–8 shifts morale 1 step toward base morale.
 * Repressing troops caps resulting current morale at 0 (Apathetic).
 */
export function resolveMoraleRoll(params: {
  die1: number;
  die2: number;
  modifierBreakdown: Array<{ label: string; value: number }>;
  startingMorale: number;
  baseMorale: number;
  isRepressed: boolean;
}): MoraleRollEvaluation {
  const { isRepressed } = params;
  const die1 = Number.isFinite(params.die1)
    ? Math.max(1, Math.min(6, Math.round(params.die1)))
    : 3;
  const die2 = Number.isFinite(params.die2)
    ? Math.max(1, Math.min(6, Math.round(params.die2)))
    : 4;
  const modifierBreakdown = params.modifierBreakdown.map((m) => ({
    label: m.label,
    value: Number.isFinite(m.value) ? m.value : 0,
  }));
  const startingMorale = clampMoraleScore(params.startingMorale);
  const baseMorale = clampMoraleScore(params.baseMorale);
  const naturalTotal = die1 + die2;
  const totalModifier = modifierBreakdown.reduce((acc, m) => acc + m.value, 0);
  const adjustedTotal = Number.isFinite(naturalTotal + totalModifier)
    ? naturalTotal + totalModifier
    : naturalTotal;

  let moraleDelta: number;
  let outcomeNote: string;

  if (naturalTotal === 2) {
    moraleDelta = -2;
    outcomeNote = 'Natural 2: morale reduced by 2';
  } else if (naturalTotal === 12) {
    moraleDelta = 2;
    outcomeNote = 'Natural 12: morale increased by 2';
  } else if (adjustedTotal <= 2) {
    moraleDelta = -2;
    outcomeNote = `Adjusted ${adjustedTotal} (≤2): morale reduced by 2`;
  } else if (adjustedTotal <= 5) {
    moraleDelta = -1;
    outcomeNote = `Adjusted ${adjustedTotal} (3–5): morale reduced by 1`;
  } else if (adjustedTotal <= 8) {
    if (startingMorale < baseMorale) {
      moraleDelta = 1;
      outcomeNote = `Adjusted ${adjustedTotal} (6–8): shifts +1 toward base (${baseMorale >= 0 ? '+' : ''}${baseMorale})`;
    } else if (startingMorale > baseMorale) {
      moraleDelta = -1;
      outcomeNote = `Adjusted ${adjustedTotal} (6–8): shifts −1 toward base (${baseMorale >= 0 ? '+' : ''}${baseMorale})`;
    } else {
      moraleDelta = 0;
      outcomeNote = `Adjusted ${adjustedTotal} (6–8): holds steady at base (${baseMorale >= 0 ? '+' : ''}${baseMorale})`;
    }
  } else if (adjustedTotal <= 11) {
    moraleDelta = 1;
    outcomeNote = `Adjusted ${adjustedTotal} (9–11): morale increased by 1`;
  } else {
    moraleDelta = 2;
    outcomeNote = `Adjusted ${adjustedTotal} (12+): morale increased by 2`;
  }

  let proposedMorale = clampMoraleScore(startingMorale + moraleDelta);
  let cappedByRepression = false;
  if (isRepressed && proposedMorale > 0) {
    proposedMorale = 0;
    cappedByRepression = true;
    outcomeNote += ' (capped at 0 Apathetic by repression)';
  }

  return {
    die1,
    die2,
    naturalTotal,
    modifierBreakdown,
    totalModifier,
    adjustedTotal,
    startingMorale,
    baseMorale,
    moraleDelta: proposedMorale - startingMorale,
    proposedMorale,
    cappedByRepression,
    outcomeNote,
  };
}

/** Builds the ACKS II RR p. 349 Monthly Morale Roll modifier breakdown for a domain. */
export function buildDomainMonthlyMoraleModifiers(params: {
  garrisonRateGp: number;
  /** RR pp. 341, 355: Automatic trained militia credit (+2 gp/fam for native-garrisoned Dwarven Vaults & Elven Fastnesses). */
  autoMilitiaGarrisonCreditGp?: number;
  /** RR p. 355: True when non-dwarven troops garrison a Dwarven Vault (0 gp morale credit). */
  hasNonDwarvenGarrison?: boolean;
  liturgyRateGp: number;
  taxRateGp: number;
  titheRateGp: number;
  inputs: DomainMonthlyTurnInputs;
}): Array<{ label: string; value: number }> {
  const { inputs } = params;
  const rawCashGarrisonGp = Number.isFinite(params.garrisonRateGp)
    ? Math.max(0, params.garrisonRateGp)
    : 2;
  const autoMilitiaCreditGp = Number.isFinite(params.autoMilitiaGarrisonCreditGp)
    ? Math.max(0, params.autoMilitiaGarrisonCreditGp!)
    : 0;
  const effectiveGarrisonGp = params.hasNonDwarvenGarrison
    ? 0
    : rawCashGarrisonGp + autoMilitiaCreditGp;
  const liturgyRateGp = Number.isFinite(params.liturgyRateGp)
    ? Math.max(0, params.liturgyRateGp)
    : 1;
  const taxRateGp = Number.isFinite(params.taxRateGp) ? Math.max(0, params.taxRateGp) : 2;
  const titheRateGp = Number.isFinite(params.titheRateGp) ? Math.max(0, params.titheRateGp) : 1;
  const mods: Array<{ label: string; value: number }> = [];

  if (effectiveGarrisonGp < 2) {
    const shortfall = Math.round((2 - effectiveGarrisonGp) * 1000) / 1000;
    const pen = -Math.ceil(shortfall);
    if (pen !== 0) {
      mods.push({
        label: params.hasNonDwarvenGarrison
          ? 'Non-dwarven garrison (0 gp morale credit)'
          : `Low garrison (${effectiveGarrisonGp} gp/fam)`,
        value: pen,
      });
    }
  }
  const litDiff = Math.round(liturgyRateGp - 1);
  if (litDiff !== 0) {
    mods.push({ label: `Liturgies (${liturgyRateGp} gp/fam)`, value: litDiff });
  }
  const taxDiff = Math.round(2 - taxRateGp);
  if (taxDiff !== 0) {
    mods.push({ label: `Taxes (${taxRateGp} gp/fam)`, value: taxDiff });
  }
  if (titheRateGp < 1) {
    mods.push({ label: 'Tithes unpaid (<1 gp/fam)', value: -1 });
  }

  if (inputs.rulerAdministersDomain) {
    mods.push({ label: 'Ruler administers domain', value: 1 });
  }
  const rawRep = Number.isFinite(inputs.repressingTroopsGpPerFam)
    ? inputs.repressingTroopsGpPerFam
    : 0;
  const repGp = Math.max(0, Math.floor(rawRep));
  if (repGp > 0) {
    mods.push({ label: `Repressing peasantry (${repGp} gp/fam)`, value: repGp });
  }
  const rawOcc = Number.isFinite(inputs.occupationMonths) ? inputs.occupationMonths : 0;
  if (inputs.pillagedThisMonth) {
    mods.push({ label: 'Pillaged by enemy army', value: -4 });
  } else if (rawOcc >= 2) {
    // RR p. 349: 0 in month 1, then -1/mo starting month 2 up to -4
    const occPen = -Math.min(4, Math.floor(rawOcc) - 1);
    mods.push({ label: `Enemy occupation (mo ${Math.floor(rawOcc)})`, value: occPen });
  }
  if (inputs.newReligionMode === 'first_month') {
    mods.push({ label: 'New alignment religion (1st mo)', value: -4 });
  } else if (inputs.newReligionMode === 'ongoing') {
    mods.push({ label: 'New alignment religion (ongoing)', value: -2 });
  }
  const rawCalamity = Number.isFinite(inputs.calamityPenalty) ? inputs.calamityPenalty : 0;
  if (rawCalamity !== 0) {
    mods.push({ label: 'Calamity', value: Math.max(-4, Math.min(0, Math.round(rawCalamity))) });
  }
  const rawCustom = Number.isFinite(inputs.customMoraleRollMod) ? inputs.customMoraleRollMod : 0;
  if (rawCustom !== 0) {
    mods.push({ label: 'GM custom mod', value: Math.round(rawCustom) });
  }

  return mods;
}

// ---------------------------------------------------------------------------
// 4. ACKS II Population Growth & Shrinkage Proposal (RR pp. 339–340, 350–353)
// ---------------------------------------------------------------------------

const PRESTIGE_GROWTH_CATEGORIES: readonly { count: number; sides: number }[] = [
  { count: 5, sides: 20 }, // 0: 1–100 families -> +5d20
  { count: 5, sides: 10 }, // 1: 101–200 -> +5d10
  { count: 4, sides: 10 }, // 2: 201–300 -> +4d10
  { count: 3, sides: 10 }, // 3: 301–400 -> +3d10
  { count: 2, sides: 10 }, // 4: 401–500 -> +2d10
  { count: 1, sides: 10 }, // 5: 501+ -> +1d10
];

export function getPrestigeGrowthDice(
  ruralFamilies: number,
  domainType: DomainType,
): { count: number; sides: number; categoryIndex: number } {
  const f = Math.max(1, ruralFamilies);
  let baseIdx = 5;
  if (f <= 100) baseIdx = 0;
  else if (f <= 200) baseIdx = 1;
  else if (f <= 300) baseIdx = 2;
  else if (f <= 400) baseIdx = 3;
  else if (f <= 500) baseIdx = 4;

  // RR pp. 340, 353–354 category shifts (Transitional functions like clanhold unless exempted)
  const shift =
    domainType === 'elven'
      ? 2
      : domainType === 'dwarven'
        ? 1
        : domainType === 'barbarian' || domainType === 'transitional'
          ? -2
          : 0;
  const effectiveIdx = Math.max(0, Math.min(5, baseIdx + shift));
  return { ...PRESTIGE_GROWTH_CATEGORIES[effectiveIdx]!, categoryIndex: effectiveIdx };
}

export interface DomainPopulationGrowthProposal {
  startingRuralFamilies: number;
  /** Known rural carrying capacity (including explicit 0 cap), or null if demographic summary is unavailable. */
  carryingCapacity: number | null;
  /** Effective morale score used to compute growth (either rolled morale or GM morale override). */
  effectiveMoraleUsed: number;
  thousandsBlocks: number;
  stagnantSkipped: boolean;
  rebelliousBlockedGrowth: boolean;
  naturalIncrease: DiceRollResult;
  naturalDecrease: DiceRollResult;
  moraleChange: DiceRollResult & { sign: -1 | 0 | 1 };
  prestigeIncrease: DiceRollResult;
  investmentIncrease: DiceRollResult;
  uncappedDelta: number;
  proposedDelta: number;
  proposedRuralFamilies: number;
  cappedByCarryingCapacity: boolean;
  formulaSummary: string;
}

export interface DomainMonthlyTurnProposal {
  domainId: string;
  domainName: string;
  baseMoraleBreakdown: DomainBaseMoraleBreakdown;
  moraleRoll: MoraleRollEvaluation;
  populationGrowth: DomainPopulationGrowthProposal;
}

export function proposeDomainMonthlyTurn(params: {
  domain: DomainRecord;
  ruler: RulerCharacterRecord | null;
  liegeDomain: DomainRecord | null;
  realmNode: DomainRealmNode | null;
  demo: DomainDemographicSummary | null;
  ledger: DomainFiscalLedger | null;
  politicsRules: PoliticsRulesConfig;
  simulationRules: SimulationRulesConfig;
  inputs: DomainMonthlyTurnInputs;
  seed: string;
  /** Optional GM morale override (-4..+4); when set, dependent growth recalculates from this score. */
  moraleOverride?: number | null;
}): DomainMonthlyTurnProposal {
  const {
    domain,
    ruler,
    liegeDomain,
    realmNode,
    demo,
    ledger,
    politicsRules,
    simulationRules,
    inputs,
    seed,
    moraleOverride,
  } = params;

  const rng = createSeededRng(`${seed}|dom:${domain.id}`);
  const growthRng = createSeededRng(`${seed}|dom:${domain.id}|growth`);
  const domainType = getEffectiveDomainType(domain);

  const effectiveFiscal = ledger?.fiscal ?? sanitizeDomainFiscalSettings(domain.fiscal);

  // 1. Base Morale (RR pp. 347–348, 355 + Stage 8 Freedom)
  const baseMoraleBreakdown = evaluateDomainBaseMorale({
    domain,
    ruler,
    liegeDomain,
    hasBarbarianOverlord: realmNode?.hasBarbarianOverlord,
    inActiveSenatorialRealm: realmNode?.senatorialBenefitsActive,
    monthlyDomainIncomeGp: ledger?.incomeForXpPurposesGp ?? 0,
    totalStrongholdValueGp: ledger?.totalStrongholdValueGp ?? 0,
    minimumStrongholdValueGp: ledger?.minimumStrongholdValueGp ?? 0,
    garrisonRateGp: effectiveFiscal.garrisonRateGp,
    freedomMoraleMod: demo?.freedomMorale.moraleModifier ?? null,
    politicsRules,
  });

  const baseMorale = clampMoraleScore(baseMoraleBreakdown.totalBaseMorale);
  const startingMorale =
    typeof domain.currentMoraleScore === 'number' && Number.isFinite(domain.currentMoraleScore)
      ? clampMoraleScore(domain.currentMoraleScore)
      : baseMorale;

  // 2. Monthly 2d6 Domain Morale Roll (RR pp. 348–349, 355)
  const autoMilitiaGarrisonCreditGp = getAutoMilitiaGarrisonCreditGp(domain);
  const hasNonDwarvenGarrison =
    domainType === 'dwarven' && domain.dwarvenVault?.hasNonDwarvenGarrison === true;
  const modBreakdown = buildDomainMonthlyMoraleModifiers({
    garrisonRateGp: effectiveFiscal.garrisonRateGp,
    autoMilitiaGarrisonCreditGp,
    hasNonDwarvenGarrison,
    liturgyRateGp: effectiveFiscal.liturgyRateGp,
    taxRateGp: effectiveFiscal.ruralTaxRateGp,
    titheRateGp: effectiveFiscal.titheRateGp,
    inputs,
  });
  const die1 = rollDie(6, rng);
  const die2 = rollDie(6, rng);
  const moraleRoll = resolveMoraleRoll({
    die1,
    die2,
    modifierBreakdown: modBreakdown,
    startingMorale,
    baseMorale,
    isRepressed: inputs.repressingTroopsGpPerFam >= 1,
  });

  // 3. Monthly Peasant Population Growth & Shrinkage (RR pp. 339–340, 350–354; BtA p. 181)
  const startingRuralFamilies = Math.max(0, Math.round(demo?.ruralFamilies ?? ledger?.ruralFamilies ?? 0));
  const carryingCapacity: number | null =
    demo != null && Number.isFinite(demo.ruralCarryingCapacity)
      ? Math.max(0, Math.round(demo.ruralCarryingCapacity))
      : null;
  // BtA p. 181: Dwarven Vault natural growth rolls include peasant + piltgarin + mining families.
  const vaultPiltgarinFamilies =
    domainType === 'dwarven'
      ? Math.max(0, Math.round(domain.dwarvenVault?.piltgarinFamilies ?? 0))
      : 0;
  const vaultMinerFamilies =
    domainType === 'dwarven'
      ? Math.max(0, Math.round(demo?.minerFamilies ?? ledger?.minerFamilies ?? 0))
      : 0;
  const growthBaseFamilies =
    domainType === 'dwarven'
      ? startingRuralFamilies + vaultPiltgarinFamilies + vaultMinerFamilies
      : startingRuralFamilies;
  const thousandsBlocks = growthBaseFamilies > 0 ? Math.ceil(growthBaseFamilies / 1000) : 0;
  const effectiveMorale =
    typeof moraleOverride === 'number' && Number.isFinite(moraleOverride)
      ? clampMoraleScore(moraleOverride)
      : moraleRoll.proposedMorale;
  const moraleMeta = getMoraleLevelMeta(effectiveMorale);
  const rebelliousBlockedGrowth = moraleMeta.blocksGrowth;
  const stagnantSkipped =
    simulationRules.useStagnantDomainsRule && effectiveMorale === 0;

  let naturalIncrease: DiceRollResult = { dice: [], total: 0, formula: '0' };
  let naturalDecrease: DiceRollResult = { dice: [], total: 0, formula: '0' };

  if (thousandsBlocks > 0 && !stagnantSkipped) {
    if (!rebelliousBlockedGrowth) {
      naturalIncrease = rollExplodingNd10(thousandsBlocks, growthRng);
    }
    naturalDecrease = rollExplodingNd10(thousandsBlocks, growthRng);
  }

  let moraleChange: DiceRollResult & { sign: -1 | 0 | 1 } = {
    dice: [],
    total: 0,
    formula: '0',
    sign: 0,
  };
  if (thousandsBlocks > 0 && moraleMeta.extraGrowthD10Per1000 !== 0) {
    const sign: -1 | 1 = moraleMeta.extraGrowthD10Per1000 > 0 ? 1 : -1;
    const count = Math.abs(moraleMeta.extraGrowthD10Per1000) * thousandsBlocks;
    const rolled = rollNdS(count, 10, growthRng);
    moraleChange = { ...rolled, sign };
  }

  let prestigeIncrease: DiceRollResult = { dice: [], total: 0, formula: '0' };
  if (
    growthBaseFamilies > 0 &&
    inputs.rulerAdventuredThisMonth &&
    !rebelliousBlockedGrowth
  ) {
    const spec = getPrestigeGrowthDice(growthBaseFamilies, domainType);
    prestigeIncrease = rollNdS(spec.count, spec.sides, growthRng);
  }

  // RR p. 354: Investment value is halved in Transitional domains (2,000 gp per 1d10 instead of 1,000 gp).
  const investGpPerD10 = domainType === 'transitional' ? 2000 : 1000;
  const safeInvestGp = Number.isFinite(inputs.agriculturalInvestmentGp)
    ? Math.max(0, Math.min(MAX_AGRICULTURAL_INVESTMENT_GP, inputs.agriculturalInvestmentGp))
    : 0;
  let investmentIncrease: DiceRollResult = { dice: [], total: 0, formula: '0' };
  const investBlocks = Math.max(0, Math.floor(safeInvestGp / investGpPerD10));
  if (investBlocks > 0 && !rebelliousBlockedGrowth) {
    investmentIncrease = rollNdS(investBlocks, 10, growthRng);
  }

  const uncappedDelta =
    naturalIncrease.total -
    naturalDecrease.total +
    moraleChange.sign * moraleChange.total +
    prestigeIncrease.total +
    investmentIncrease.total;

  let proposedDelta = uncappedDelta;
  let cappedByCarryingCapacity = false;
  if (carryingCapacity !== null && proposedDelta > 0) {
    const headroom = Math.max(0, carryingCapacity - startingRuralFamilies);
    if (proposedDelta > headroom) {
      proposedDelta = headroom;
      cappedByCarryingCapacity = true;
    }
  }
  if (startingRuralFamilies + proposedDelta < 0) {
    proposedDelta = -startingRuralFamilies;
  }

  const proposedRuralFamilies = Math.max(0, startingRuralFamilies + proposedDelta);

  const parts: string[] = [];
  if (growthBaseFamilies === 0) {
    parts.push('0 rural fam');
  } else if (stagnantSkipped) {
    parts.push('Natural 0 (Stagnant rule, morale 0)');
  } else {
    parts.push(
      rebelliousBlockedGrowth
        ? `Natural 0 (Rebellious) − ${naturalDecrease.total} (${naturalDecrease.formula})`
        : `Natural +${naturalIncrease.total} (${naturalIncrease.formula}) − ${naturalDecrease.total} (${naturalDecrease.formula})`,
    );
  }
  if (moraleChange.sign !== 0) {
    parts.push(
      `Morale (${moraleMeta.label}) ${moraleChange.sign > 0 ? '+' : '−'}${moraleChange.total} (${moraleChange.formula})`,
    );
  }
  if (prestigeIncrease.total > 0) {
    parts.push(`Prestige +${prestigeIncrease.total} (${prestigeIncrease.formula})`);
  }
  if (investmentIncrease.total > 0) {
    parts.push(`Investment +${investmentIncrease.total} (${investmentIncrease.formula})`);
  }
  const formulaSummary = `${parts.join(' · ')} = ${proposedDelta >= 0 ? '+' : ''}${proposedDelta} fam${
    cappedByCarryingCapacity && carryingCapacity !== null
      ? ` (capped at ${carryingCapacity.toLocaleString()} cap)`
      : ''
  }`;

  return {
    domainId: domain.id,
    domainName: domain.name,
    baseMoraleBreakdown,
    moraleRoll,
    populationGrowth: {
      startingRuralFamilies,
      carryingCapacity,
      effectiveMoraleUsed: effectiveMorale,
      thousandsBlocks,
      stagnantSkipped,
      rebelliousBlockedGrowth,
      naturalIncrease,
      naturalDecrease,
      moraleChange,
      prestigeIncrease,
      investmentIncrease,
      uncappedDelta,
      proposedDelta,
      proposedRuralFamilies,
      cappedByCarryingCapacity,
      formulaSummary,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. C1028 Independent City Morale Proposal (RULES.md §3.6 Homebrew)
// ---------------------------------------------------------------------------

export interface CityMonthlyMoraleProposal {
  settlementId: string;
  settlementName: string;
  urbanFamilies: number;
  domainId: string | null;
  domainName: string;
  moraleRoll: MoraleRollEvaluation;
}

export function proposeCityMonthlyTurn(params: {
  settlement: SettlementRecord;
  owningDomain: DomainRecord | null;
  owningDomainBaseMorale: number;
  owningDomainLedger: DomainFiscalLedger | null;
  domainInputs: DomainMonthlyTurnInputs;
  seed: string;
}): CityMonthlyMoraleProposal {
  const {
    settlement,
    owningDomain,
    owningDomainBaseMorale,
    owningDomainLedger,
    domainInputs,
    seed,
  } = params;

  const rng = createSeededRng(`${seed}|city:${settlement.id}`);
  const baseMorale = clampMoraleScore(owningDomainBaseMorale);
  const startingMorale =
    typeof settlement.currentMoraleScore === 'number' &&
    Number.isFinite(settlement.currentMoraleScore)
      ? clampMoraleScore(settlement.currentMoraleScore)
      : baseMorale;

  const fallbackFiscal = sanitizeDomainFiscalSettings(owningDomain?.fiscal);
  const taxRateGp =
    typeof settlement.customUrbanTaxRateGp === 'number' &&
    Number.isFinite(settlement.customUrbanTaxRateGp)
      ? settlement.customUrbanTaxRateGp
      : (owningDomainLedger?.fiscal.defaultUrbanTaxRateGp ?? fallbackFiscal.defaultUrbanTaxRateGp);
  const liturgyRateGp = settlement.selfPaidLiturgies
    ? 1
    : (owningDomainLedger?.fiscal.liturgyRateGp ?? fallbackFiscal.liturgyRateGp);
  const garrisonRateGp = owningDomainLedger?.fiscal.garrisonRateGp ?? fallbackFiscal.garrisonRateGp;
  const titheRateGp = owningDomainLedger?.fiscal.titheRateGp ?? fallbackFiscal.titheRateGp;
  const autoMilitiaGarrisonCreditGp = owningDomain
    ? getAutoMilitiaGarrisonCreditGp(owningDomain)
    : 0;
  const hasNonDwarvenGarrison = Boolean(
    owningDomain &&
      getEffectiveDomainType(owningDomain) === 'dwarven' &&
      owningDomain.dwarvenVault?.hasNonDwarvenGarrison,
  );

  const modBreakdown = buildDomainMonthlyMoraleModifiers({
    garrisonRateGp,
    autoMilitiaGarrisonCreditGp,
    hasNonDwarvenGarrison,
    liturgyRateGp,
    taxRateGp,
    titheRateGp,
    inputs: domainInputs,
  });

  const die1 = rollDie(6, rng);
  const die2 = rollDie(6, rng);
  const moraleRoll = resolveMoraleRoll({
    die1,
    die2,
    modifierBreakdown: modBreakdown,
    startingMorale,
    baseMorale,
    isRepressed: domainInputs.repressingTroopsGpPerFam >= 1,
  });

  return {
    settlementId: settlement.id,
    settlementName: settlement.name,
    urbanFamilies: settlement.urbanFamilies,
    domainId: owningDomain?.id ?? null,
    domainName: owningDomain?.name ?? 'Independent',
    moraleRoll,
  };
}

// ---------------------------------------------------------------------------
// 6. Conservation-Safe Rural Delta Application to Authoritative Hex Layers
// ---------------------------------------------------------------------------

/**
 * Scales a RuralDemographicProfile proportionally to a new integer `targetRuralFamilies`,
 * preserving church share and exact 4-category serfdom counts (`sum === targetRuralFamilies`).
 */
export function scaleRuralProfileToFamilies(
  profile: RuralDemographicProfile,
  targetRuralFamilies: number,
  roundingMode: RoundingMode = 'round',
): RuralDemographicProfile {
  const safeTarget = Number.isFinite(targetRuralFamilies) ? targetRuralFamilies : 0;
  const target = Math.max(0, Math.round(safeTarget));
  const safeSharePct = Number.isFinite(profile.churchSharePct)
    ? Math.max(0, Math.min(100, profile.churchSharePct))
    : 0;

  if (target === 0) {
    return {
      ...profile,
      ruralFamilies: 0,
      churchFamilies: 0,
      churchSharePct: profile.churchMode === 'percent' ? safeSharePct : 0,
      secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
    };
  }

  const oldTotal = Number.isFinite(profile.ruralFamilies) ? Math.max(0, profile.ruralFamilies) : 0;
  const oldChurch = Number.isFinite(profile.churchFamilies)
    ? Math.max(0, profile.churchFamilies)
    : 0;
  const churchTarget =
    profile.churchMode === 'percent'
      ? Math.max(
          0,
          Math.min(target, applyRoundingMode((target * safeSharePct) / 100, roundingMode)),
        )
      : oldTotal > 0
        ? Math.max(
            0,
            Math.min(target, applyRoundingMode((oldChurch / oldTotal) * target, roundingMode)),
          )
        : Math.max(0, Math.min(target, applyRoundingMode(oldChurch, roundingMode)));
  const secularTarget = target - churchTarget;
  const nextChurchSharePct =
    profile.churchMode === 'percent'
      ? safeSharePct
      : Math.round((churchTarget / target) * 1000) / 10;

  return {
    ...profile,
    ruralFamilies: target,
    churchFamilies: churchTarget,
    churchSharePct: nextChurchSharePct,
    secularSerfdom: normalizeSerfdomCounts(profile.secularSerfdom, secularTarget),
    churchSerfdom: normalizeSerfdomCounts(profile.churchSerfdom, churchTarget),
  };
}

function roundSymmetric(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const rounded = value < 0 ? -Math.round(-value) : Math.round(value);
  return rounded === 0 ? 0 : rounded;
}

interface RuralTurnContext {
  territories: readonly DomainTerritoryPiece[];
  hexLayers: MultiscaleHexLayers;
  baseConfig?: HexGridConfig;
  calibration?: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
}

interface RuralChange {
  domainId: string;
  deltaFamilies: number;
}

interface RuralResult {
  appliedDelta: number;
  unallocatedDelta: number;
}

interface TargetSlot {
  resolution: HexResolutionMiles;
  key: string;
  q: number;
  r: number;
  halfSide: 'whole' | HexHalfSide;
  splitAxis: HexSplitAxis | null;
  /** Effective families owned by `domainId` in this slot (accounting for half splits & carving). */
  currentFamilies: number;
  /** Ratio of uncarved area to the slot's full polygon area in (0, 1]. */
  uncarvedFraction: number;
  /** Seed demographics sampled from coarser layers when no direct demographics existed. */
  seededDemo: HexDemographics | null;
}

/** Plan against the immutable pre-turn world. No change is applied here. */
function planDomainRuralDelta(
  { territories, hexLayers, baseConfig, calibration, demographicRules }: RuralTurnContext,
  domainId: string,
  delta: number,
) {
  const roundingMode = demographicRules?.churchRoundingMode ?? 'round';
  const hasGeoContext = Boolean(baseConfig && calibration);

  const origLayerFor = (res: HexResolutionMiles): Record<string, HexRecord> =>
    res === 6 ? hexLayers.hexes6mi : res === 3 ? hexLayers.hexes3mi : hexLayers.hexes1mi;

  // Pre-build carving polygons when multiscale geometry context is available
  const demoKeys3 = new Set(
    Object.entries(hexLayers.hexes3mi)
      .filter(([, r]) => r?.demographics != null)
      .map(([k]) => k),
  );
  const demoKeys1 = new Set(
    Object.entries(hexLayers.hexes1mi)
      .filter(([, r]) => r?.demographics != null)
      .map(([k]) => k),
  );
  let terrPolys3: Array<PolyEntry & { piece: DomainTerritoryPiece }> = [];
  let terrPolys1: Array<PolyEntry & { piece: DomainTerritoryPiece }> = [];
  let carve3For6: PolyEntry[] = [];
  let carve1ForCoarse: PolyEntry[] = [];
  if (hasGeoContext && baseConfig && calibration) {
    const terrPolysForRes = (res: HexResolutionMiles) => {
      const out: Array<PolyEntry & { piece: DomainTerritoryPiece }> = [];
      for (const p of territories) {
        if (p.resolution !== res) continue;
        const entry = makePolyEntry(getTerritoryPiecePolygon(p, baseConfig, calibration));
        if (entry) out.push({ ...entry, piece: p });
      }
      return out;
    };
    terrPolys3 = terrPolysForRes(3);
    terrPolys1 = terrPolysForRes(1);
    carve3For6 = buildDisjointCarvingAtResolution(
      3,
      demoKeys3,
      terrPolys3,
      baseConfig,
      calibration,
    );
    carve1ForCoarse = buildDisjointCarvingAtResolution(
      1,
      demoKeys1,
      terrPolys1,
      baseConfig,
      calibration,
    );
  }

  // Group this domain's pieces so we can detect when it owns both halves of the same hex
  const domainPieces = territories.filter((p) => p.domainId === domainId);
  const ownedSidesByCell = new Map<string, { axis: HexSplitAxis; sides: Set<HexHalfSide> }>();
  for (const piece of domainPieces) {
    if (piece.part.kind !== 'half') continue;
    const cellId = `${piece.resolution}:${hexKey({ q: piece.q, r: piece.r })}`;
    const existing = ownedSidesByCell.get(cellId);
    if (existing && existing.axis === piece.part.axis) {
      existing.sides.add(piece.part.side);
    } else if (!existing) {
      ownedSidesByCell.set(cellId, {
        axis: piece.part.axis,
        sides: new Set([piece.part.side]),
      });
    }
  }

  const slots: TargetSlot[] = [];
  const seen = new Set<string>();
  const computeSlotUncarvedFraction = (piece: DomainTerritoryPiece): number => {
    if (!hasGeoContext || !baseConfig || !calibration || piece.resolution === 1) {
      return 1;
    }
    const carve3 = piece.resolution === 6 ? carve3For6 : [];
    const carve1 = carve1ForCoarse;
    if (carve3.length === 0 && carve1.length === 0) return 1;
    const poly = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
    if (!poly || poly.areaPx2 <= 1e-6) return 0;
    const uncarved = computeUncarvedAreaPx2(poly, carve3, carve1);
    return Math.max(0, Math.min(1, uncarved / poly.areaPx2));
  };

  for (const piece of domainPieces) {
    const key = hexKey({ q: piece.q, r: piece.r });
    const layer = origLayerFor(piece.resolution);
    const rec = layer[key];
    const directDemo = rec?.demographics ?? null;
    const seededDemo = !directDemo && baseConfig && calibration
      ? sampleInheritedCell(
          piece, piece.resolution, hexLayers, baseConfig, calibration, roundingMode,
          piece.part.kind === 'half' ? piece.part.axis : null,
        )
      : null;
    const effectiveDemo = directDemo ?? seededDemo;
    // Repainting ownership on a different axis can put both owners inside
    // either profile. Never rotate or flatten those profiles implicitly.
    if (piece.part.kind === 'half' && effectiveDemo?.halfOverrides &&
        effectiveDemo.halfOverrides.axis !== piece.part.axis) {
      continue;
    }

    const cellId = `${piece.resolution}:${key}`;
    const ownedHalves = ownedSidesByCell.get(cellId);
    const ownsBothHalves =
      piece.part.kind === 'half' &&
      ownedHalves != null &&
      ownedHalves.axis === piece.part.axis &&
      ownedHalves.sides.size >= 2;

    if (piece.part.kind === 'full' && effectiveDemo?.halfOverrides != null) {
      const axis = effectiveDemo.halfOverrides.axis;
      for (const side of ['negative', 'positive'] as const) {
        const slotKey = `${piece.resolution}:${key}:${side}`;
        if (seen.has(slotKey)) continue;
        seen.add(slotKey);

        const halfPiece: DomainTerritoryPiece = {
          ...piece,
          part: { kind: 'half', axis, side },
        };
        const halfUncarvedFraction = computeSlotUncarvedFraction(halfPiece);
        if (halfUncarvedFraction <= 1e-6) continue;

        const rawHalfFamilies = Math.max(
          0,
          Math.round(effectiveDemo.halfOverrides[side].ruralFamilies),
        );
        const effectiveFamilies = rawHalfFamilies * halfUncarvedFraction;
        if (effectiveFamilies > 1e-6 || delta > 0) {
          slots.push({
            resolution: piece.resolution,
            key,
            q: piece.q,
            r: piece.r,
            halfSide: side,
            splitAxis: axis,
            currentFamilies: effectiveFamilies,
            uncarvedFraction: halfUncarvedFraction,
            seededDemo,
          });
        }
      }
    } else if (
      piece.part.kind === 'half' &&
      (!ownsBothHalves || effectiveDemo?.halfOverrides != null)
    ) {
      const uncarvedFraction = computeSlotUncarvedFraction(piece);
      if (uncarvedFraction <= 1e-6) continue;

      const side = piece.part.side;
      const slotKey = `${piece.resolution}:${key}:${side}`;
      if (seen.has(slotKey)) continue;
      seen.add(slotKey);

      let rawHalfFamilies = 0;
      if (effectiveDemo?.halfOverrides && effectiveDemo.halfOverrides.axis === piece.part.axis) {
        rawHalfFamilies = Math.max(0, Math.round(effectiveDemo.halfOverrides[side].ruralFamilies));
      } else if (effectiveDemo) {
        const splitHalves = splitWholeDemographicsToHalves(
          effectiveDemo.whole,
          piece.part.axis,
          roundingMode,
        );
        rawHalfFamilies = Math.max(0, Math.round(splitHalves[side].ruralFamilies));
      }

      const effectiveFamilies = rawHalfFamilies * uncarvedFraction;
      if (effectiveFamilies > 1e-6 || delta > 0) {
        slots.push({
          resolution: piece.resolution,
          key,
          q: piece.q,
          r: piece.r,
          halfSide: side,
          splitAxis: piece.part.axis,
          currentFamilies: effectiveFamilies,
          uncarvedFraction,
          seededDemo,
        });
      }
    } else {
      const uncarvedFraction = computeSlotUncarvedFraction(
        ownsBothHalves ? { ...piece, part: { kind: 'full' } } : piece,
      );
      if (uncarvedFraction <= 1e-6) continue;

      const slotKey = `${piece.resolution}:${key}:whole`;
      if (seen.has(slotKey)) continue;
      seen.add(slotKey);

      const rawWholeFamilies = effectiveDemo
        ? Math.max(0, Math.round(effectiveDemo.whole.ruralFamilies))
        : 0;
      const effectiveFamilies = rawWholeFamilies * uncarvedFraction;
      if (effectiveFamilies > 1e-6 || delta > 0) {
        slots.push({
          resolution: piece.resolution,
          key,
          q: piece.q,
          r: piece.r,
          halfSide: 'whole',
          splitAxis: null,
          currentFamilies: effectiveFamilies,
          uncarvedFraction,
          seededDemo,
        });
      }
    }
  }

  // H-01: Also discover exclusively-owned fine (3-mi / 1-mi) demographic override cells
  // sitting under this domain's coarser territory pieces (matching planDomainBigBrush)
  // so 100%-overridden coarse hexes never drop monthly rural growth or shrinkage.
  if (hasGeoContext && baseConfig && calibration && (demoKeys3.size > 0 || demoKeys1.size > 0)) {
    const domainCoarsePolys: Array<{ res: HexResolutionMiles; poly: PolyEntry }> = [];
    for (const piece of domainPieces) {
      if (piece.resolution === 1) continue;
      const entry = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
      if (entry) domainCoarsePolys.push({ res: piece.resolution, poly: entry });
    }

    if (domainCoarsePolys.length > 0) {
      const emptySet = new Set<string>();
      const carve3TerrOnly = buildDisjointCarvingAtResolution(
        3,
        emptySet,
        terrPolys3,
        baseConfig,
        calibration,
      );
      const carve1TerrOnly = buildDisjointCarvingAtResolution(
        1,
        emptySet,
        terrPolys1,
        baseConfig,
        calibration,
      );

      for (const fineRes of [3, 1] as const) {
        const fineLayer = origLayerFor(fineRes);
        const fineKeys = fineRes === 3 ? demoKeys3 : demoKeys1;
        if (fineKeys.size === 0) continue;
        const relevantCoarse = domainCoarsePolys.filter((cp) => cp.res > fineRes);
        if (relevantCoarse.length === 0) continue;
        const fineCfg = gridConfigForResolution(baseConfig, fineRes);

        for (const fKey of fineKeys) {
          const rec = fineLayer[fKey];
          if (!rec?.demographics) continue;
          const wholeSlotKey = `${fineRes}:${fKey}:whole`;
          if (seen.has(wholeSlotKey)) continue;

          const coord = { q: rec.q, r: rec.r };
          const fullVerts = getHexVertices(coord, fineCfg, calibration);
          const centerPt = hexToImagePoint(coord, fineCfg, calibration);

          const candidates: Array<{
            slotKey: string;
            halfSide: 'whole' | HexHalfSide;
            splitAxis: HexSplitAxis | null;
            poly: PolyEntry;
            rawFamilies: number;
          }> = [];

          if (rec.demographics.halfOverrides) {
            const { axis, negative, positive } = rec.demographics.halfOverrides;
            for (const side of ['negative', 'positive'] as const) {
              const subKey = `${fineRes}:${fKey}:${side}`;
              if (seen.has(subKey)) continue;
              const halfPoly = makePolyEntry(
                getHexPartPolygon(fullVerts, centerPt, { kind: 'half', axis, side }),
              );
              if (!halfPoly || halfPoly.areaPx2 <= 1e-6) continue;
              const prof = side === 'negative' ? negative : positive;
              candidates.push({
                slotKey: subKey,
                halfSide: side,
                splitAxis: axis,
                poly: halfPoly,
                rawFamilies: Math.max(0, Math.round(prof.ruralFamilies)),
              });
            }
          } else {
            const finePoly = makePolyEntry(fullVerts);
            if (finePoly && finePoly.areaPx2 > 1e-6) {
              candidates.push({
                slotKey: wholeSlotKey,
                halfSide: 'whole',
                splitAxis: null,
                poly: finePoly,
                rawFamilies: Math.max(0, Math.round(rec.demographics.whole.ruralFamilies)),
              });
            }
          }

          for (const cand of candidates) {
            let ownedAreaPx2 = 0;
            for (const cp of relevantCoarse) {
              if (!boxesOverlap(cp.poly.box, cand.poly.box)) continue;
              const clipped = makePolyEntry(clipConvexPolygon(cp.poly.polygon, cand.poly.polygon));
              if (!clipped || clipped.areaPx2 <= 1e-6) continue;
              const carve3 = cp.res === 6 ? carve3TerrOnly : [];
              const carve1 = fineRes === 3 ? carve1ForCoarse : carve1TerrOnly;
              const eff =
                carve3.length > 0 || carve1.length > 0
                  ? computeUncarvedAreaPx2(clipped, carve3, carve1)
                  : clipped.areaPx2;
              ownedAreaPx2 += eff;
            }
            const ownedFrac = Math.max(0, Math.min(1, ownedAreaPx2 / cand.poly.areaPx2));
            // Only mutate fine override cells exclusively inside this domain (never mutate shared neighbor cells)
            if (!ownsFineProfile(fineRes, cand.poly, ownedAreaPx2, carve1ForCoarse)) continue;

            seen.add(cand.slotKey);
            const effectiveFamilies = cand.rawFamilies * ownedFrac;
            if (effectiveFamilies > 1e-6 || delta > 0) {
              slots.push({
                resolution: fineRes,
                key: fKey,
                q: rec.q,
                r: rec.r,
                halfSide: cand.halfSide,
                splitAxis: cand.splitAxis,
                currentFamilies: effectiveFamilies,
                uncarvedFraction: ownedFrac,
                seededDemo: null,
              });
            }
          }
        }
      }
    }
  }

  slots.sort(compareRuralSlots);
  const weights = slots.map((s) => s.currentFamilies);
  const available = weights.reduce((sum, count) => sum + count, 0);
  const raw = allocateRawFamilies(
    delta < 0 ? Math.min(-delta, available) : delta,
    weights,
    slots.map((s) => s.uncarvedFraction),
    delta < 0 ? slots.map((s) => Math.round(s.currentFamilies / s.uncarvedFraction)) : undefined,
  );
  return slots.map((slot, i) => ({
    ...slot,
    domainId,
    add: Math.sign(delta) * raw[i]!,
  })).filter((slot) => slot.add !== 0);
}

/**
 * Plan every domain before writing. A shared split cell can receive two
 * independent changes, so merge updated sides rather than replacing records.
 */
export function applyMonthlyRuralDeltas(
  context: RuralTurnContext,
  changes: readonly RuralChange[],
): { hexLayers: MultiscaleHexLayers; byDomain: Map<string, RuralResult> } {
  const { hexLayers, territories, baseConfig, calibration, demographicRules } = context;
  const roundingMode = demographicRules?.churchRoundingMode ?? 'round';
  const requested = new Map<string, number>();
  for (const { domainId, deltaFamilies } of changes) {
    requested.set(domainId, (requested.get(domainId) ?? 0) + roundSymmetric(deltaFamilies));
  }
  const byDomain = new Map<string, RuralResult>();
  const writes = [...requested.keys()].sort().flatMap((domainId) => {
    const delta = requested.get(domainId)!;
    byDomain.set(domainId, { appliedDelta: 0, unallocatedDelta: delta });
    return delta ? planDomainRuralDelta(context, domainId, delta) : [];
  });
  if (!writes.length) return { hexLayers, byDomain };

  const nextLayers = {
    hexes6mi: { ...hexLayers.hexes6mi },
    hexes3mi: { ...hexLayers.hexes3mi },
    hexes1mi: { ...hexLayers.hexes1mi },
  };
  const geometry = baseConfig && calibration ? { baseConfig, calibration, roundingMode } : null;
  const pendingFreezes = geometry ? collectForeignEnclaveFreezes({
    modifiedSlots: writes, territories, hexLayers, ...geometry,
  }) : [];

  for (const slot of writes) {
    const layer = getLayerForResolution(nextLayers, slot.resolution);
    const record = layer[slot.key] ?? createDefaultHexRecord(slot);
    const demo = record.demographics ?? slot.seededDemo ??
      createDefaultHexDemographics(0, { explicitOverride: slot.resolution < 6 });
    const scale = (profile: RuralDemographicProfile) =>
      scaleRuralProfileToFamilies(profile, profile.ruralFamilies + slot.add, roundingMode);
    let halfOverrides = null;
    if (slot.halfSide !== 'whole' && slot.splitAxis) {
      const halves = demo.halfOverrides?.axis === slot.splitAxis
        ? demo.halfOverrides
        : splitWholeDemographicsToHalves(demo.whole, slot.splitAxis, roundingMode);
      halfOverrides = { ...halves, [slot.halfSide]: scale(halves[slot.halfSide]) };
    }
    layer[slot.key] = {
      ...record,
      demographics: {
        ...demo,
        whole: halfOverrides ? mergeHalfDemographicsIntoWhole(halfOverrides, roundingMode) : scale(demo.whole),
        halfOverrides,
        ...(slot.resolution < 6 ? { explicitOverride: true } : {}),
      },
    };
    if (!geometry) byDomain.get(slot.domainId)!.appliedDelta += slot.add;
  }

  if (geometry) {
    applyForeignEnclaveFreezes({ pendingFreezes, nextLayers, ...geometry });
    // Measure both worlds with exactly the same polygon coverage as the
    // domain ledger. A raw integer change may have fractional effective size.
    const totals = (layers: MultiscaleHexLayers) => computeDomainRuralTotals(
      territories, layers, geometry.baseConfig, geometry.calibration, roundingMode,
    );
    const before = totals(hexLayers);
    const after = totals(nextLayers);
    for (const [id, result] of byDomain) {
      const actual = (after.get(id) ?? 0) - (before.get(id) ?? 0);
      result.appliedDelta = Math.round(actual * 1e8) / 1e8 || 0;
    }
  }
  for (const [id, result] of byDomain) {
    result.unallocatedDelta = requested.get(id)! - result.appliedDelta;
  }
  return { hexLayers: nextLayers, byDomain };
}

/** Single-domain entry point for callers outside the monthly turn. */
export function applyDomainRuralDeltaToHexLayers(
  params: RuralTurnContext & RuralChange,
): RuralResult & { hexLayers: MultiscaleHexLayers } {
  const { hexLayers, byDomain } = applyMonthlyRuralDeltas(params, [params]);
  return { hexLayers, ...byDomain.get(params.domainId)! };
}
