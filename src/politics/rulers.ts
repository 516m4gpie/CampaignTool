import { normalizeTags } from '../campaign/hexData';
import type { BoundingBox } from '../geometry/polygonIntersection';
import type { Point } from '../map/viewport';
import {
  DOMAIN_COLOR_PALETTE,
  canonicalEdgeKey,
  getEffectiveDomainClassification,
  getEffectiveDomainType,
  type DomainRecord,
  type DomainRenderGeometry,
} from './domains';
import {
  getAutoMilitiaGarrisonCreditGp,
  type DwarvenVaultSummary,
} from './dwarvenVault';
import {
  DEFAULT_POLITICS_RULES,
  DOMAIN_TYPE_BY_ID,
  NOBLE_TITLE_TIER_BY_ID,
  NOBLE_TITLE_TIER_CATALOG,
  SENATE_CHARACTERISTICS_TABLE,
  SENATE_SIZE_TABLE,
  createDefaultPoliticsRules,
  createDefaultRulerProficiencies,
  isCharacterAlignment,
  isCharacterRace,
  isTitleCultureSet,
  isTributeMode,
  type CharacterAlignment,
  type DomainSenateConfig,
  type DomainType,
  type NobleTitleTier,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
  type RulerProficiencies,
  type SenateCharacteristicsTier,
  type SenateSizeBracket,
  type TitleCultureSet,
  type TributeMode,
} from './politicsTypes';

const EPS = 1e-6;

function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

// ---------------------------------------------------------------------------
// 1. Character Modifiers, Personal Authority & XP Thresholds (RR pp. 18, 114, 166, 347–348, 423)
// ---------------------------------------------------------------------------

/** ACKS II RR p. 18 Charisma modifier table (3–18 -> -3..+3). */
export function getCharismaModifier(
  charisma: number,
  override?: number | null,
): number {
  if (typeof override === 'number' && Number.isFinite(override)) {
    return clampInt(override, -4, 4);
  }
  const cha = clampInt(charisma, 3, 18);
  if (cha <= 3) return -3;
  if (cha <= 5) return -2;
  if (cha <= 8) return -1;
  if (cha <= 12) return 0;
  if (cha <= 15) return 1;
  if (cha <= 17) return 2;
  return 3;
}

/**
 * ACKS II RR pp. 18, 114 maximum henchmen / henchman vassals:
 * 4 + CHA modifier + (Leadership proficiency ? 1 : 0) + customMaxVassalsMod (minimum 1).
 */
export function getRulerMaxHenchmanVassals(
  ruler: Pick<
    RulerCharacterRecord,
    'charisma' | 'charismaModOverride' | 'proficiencies' | 'customMaxVassalsMod'
  >,
): number {
  const chaMod = getCharismaModifier(ruler.charisma, ruler.charismaModOverride);
  const leadershipBonus = ruler.proficiencies.leadership ? 1 : 0;
  const custom = Number.isFinite(ruler.customMaxVassalsMod)
    ? Math.round(ruler.customMaxVassalsMod)
    : 0;
  return Math.max(1, 4 + chaMod + leadershipBonus + custom);
}

/** ACKS II RR p. 423 / JJ p. 199 Monthly Campaign XP Thresholds by character level (0..14). */
export const MONTHLY_XP_THRESHOLD_BY_LEVEL: readonly number[] = [
  25, // Level 0 (0th-level uses 25 gp base bracket matching RR p. 348 Personal Authority)
  25, // Level 1
  75, // Level 2
  150, // Level 3
  300, // Level 4
  600, // Level 5
  1200, // Level 6
  2400, // Level 7
  5000, // Level 8
  10000, // Level 9
  20000, // Level 10
  45000, // Level 11
  75000, // Level 12
  150000, // Level 13
  425000, // Level 14
] as const;

export function getRulerMonthlyXpThreshold(level: number): number {
  const idx = clampInt(level, 0, 14);
  return MONTHLY_XP_THRESHOLD_BY_LEVEL[idx] ?? 0;
}

/**
 * Upper bounds of the 15 income columns on the ACKS II RR p. 348 Personal Authority Table.
 * Column k corresponds to threshold level k+1 (0: <=25, 1: 26–75, ..., 13: 150,001–425,000, 14: 425,001+).
 */
const PERSONAL_AUTHORITY_COLUMN_MAX_GP: readonly number[] = [
  25,
  75,
  150,
  300,
  600,
  1200,
  2400,
  5000,
  10000,
  20000,
  45000,
  75000,
  150000,
  425000,
  Number.POSITIVE_INFINITY,
] as const;

/**
 * Exact ACKS II RR p. 348 Personal Authority Table:
 * Cross-references character level (0..14) against monthly domain income (gp/mo).
 * Diagonal matches `level - (colIdx + 1)` clamped to [-4, +4].
 */
export function computePersonalAuthorityModifier(
  level: number,
  monthlyDomainIncomeGp: number,
): number {
  const clampedLevel = clampInt(level, 0, 14);
  const income = Number.isFinite(monthlyDomainIncomeGp) ? Math.max(0, monthlyDomainIncomeGp) : 0;
  let colIdx = 0;
  for (let i = 0; i < PERSONAL_AUTHORITY_COLUMN_MAX_GP.length; i++) {
    const colMax = PERSONAL_AUTHORITY_COLUMN_MAX_GP[i];
    if (colMax !== undefined && income <= colMax) {
      colIdx = i;
      break;
    }
  }
  const raw = clampedLevel - (colIdx + 1);
  return Math.max(-4, Math.min(4, raw));
}

// ---------------------------------------------------------------------------
// 2. ACKS II Tribute Formula, Inefficiency & Noble Title Tiers (RR pp. 343–347)
// ---------------------------------------------------------------------------

/**
 * ACKS II RR p. 344 Precise Tribute formula:
 * `18 gp × realmFamilies^0.6`, rounded to nearest 5 gp when `roundingMode === 'nearest_5'`
 * (matching the Tribute by Realm Families table on RR p. 344).
 */
export function computeRrTributeGp(
  realmFamilies: number,
  roundingMode: 'nearest_5' | 'exact' = 'nearest_5',
): number {
  if (!Number.isFinite(realmFamilies) || realmFamilies <= EPS) {
    return 0;
  }
  const exact = 18 * Math.pow(realmFamilies, 0.6);
  if (roundingMode === 'exact') {
    return normalizeZero(Math.round(exact * 100) / 100);
  }
  return Math.round(exact / 5) * 5;
}

/** ACKS II RR p. 347 Tribute Inefficiency table by direct vassal count. */
export function getTributeEfficiencyRate(
  directVassalCount: number,
  enableInefficiency = true,
): number {
  if (!enableInefficiency) return 1.0;
  const n = Math.max(0, Math.floor(directVassalCount));
  if (n <= 8) return 1.0;
  if (n <= 16) return 0.66;
  if (n <= 63) return 0.5;
  if (n <= 216) return 0.33;
  if (n <= 1024) return 0.2;
  if (n <= 4095) return 0.1;
  if (n <= 16384) return 0.05;
  return 0.01;
}

/**
 * Derives Noble Title Tier from overall realm families and total domains ruled
 * (RR p. 343 Titles of Nobility table). Uses the highest tier whose family threshold
 * OR domain-count threshold is satisfied.
 */
export function deriveNobleTitleTier(
  realmFamilies: number,
  totalDomainsRuled: number,
): NobleTitleTier {
  const f = Number.isFinite(realmFamilies) ? Math.max(0, realmFamilies) : 0;
  const d = Number.isFinite(totalDomainsRuled) ? Math.max(1, Math.floor(totalDomainsRuled)) : 1;
  for (let i = NOBLE_TITLE_TIER_CATALOG.length - 1; i >= 0; i--) {
    const tier = NOBLE_TITLE_TIER_CATALOG[i];
    if (tier && (f >= tier.minRealmFamilies || d >= tier.minDomainsRuled)) {
      return tier.id;
    }
  }
  return 'baron';
}

export function getNobleTitleLabel(
  tier: NobleTitleTier,
  cultureSet: TitleCultureSet = 'common',
): string {
  return NOBLE_TITLE_TIER_BY_ID[tier].labels[cultureSet] ?? NOBLE_TITLE_TIER_BY_ID[tier].labels.common;
}

// ---------------------------------------------------------------------------
// 3. Cycle Detection & Sanitization (Acyclic Domain Vassalage DAG)
// ---------------------------------------------------------------------------

/** Returns true if setting `domainId.liegeDomainId = candidateLiegeId` would create a cycle. */
export function wouldCreateVassalCycle(
  domains: readonly Pick<DomainRecord, 'id' | 'liegeDomainId'>[],
  domainId: string,
  candidateLiegeId: string | null,
): boolean {
  if (!candidateLiegeId) return false;
  if (candidateLiegeId === domainId) return true;
  const byId = new Map(domains.map((d) => [d.id, d]));
  const visited = new Set<string>([domainId]);
  let curr: string | null | undefined = candidateLiegeId;
  while (curr) {
    if (visited.has(curr)) return true;
    visited.add(curr);
    curr = byId.get(curr)?.liegeDomainId ?? null;
  }
  return false;
}

export interface TributeDeviationAssessment {
  /** Signed percentage deviation ((paid - benchmark) / benchmark * 100), or null when benchmark is 0. */
  deviationPct: number | null;
  /** Inspectable GM warning when negotiated/exempt tribute deviates >= threshold from RR p. 344 benchmark. */
  warning: string | null;
  /**
   * Optional C1028 homebrew loyalty modifier (-2..+2) when `politicsRules.enableTributeDeviationLoyaltyMod` is true.
   * Always 0 when the toggle is off or in 'rr_formula' mode.
   */
  loyaltyMod: number;
}

/**
 * Evaluates how a vassal's negotiated/exempt tribute compares to the ACKS II RR p. 344
 * reference estimate (`18 × F^0.6`), exposing an advisory warning whenever the deviation
 * meets or exceeds `politicsRules.tributeDeviationThresholdPct` and an optional stepped
 * loyalty modifier (`±1` at ≥ 1× threshold, `±2` at ≥ 2× threshold) when opted in.
 */
export function computeTributeDeviationAssessment(params: {
  tributeMode: TributeMode;
  tributePaidToLiegeGp: number;
  rrBenchmarkTributeGp: number;
  politicsRules?: Pick<
    PoliticsRulesConfig,
    'enableTributeDeviationLoyaltyMod' | 'tributeDeviationThresholdPct'
  >;
}): TributeDeviationAssessment {
  const {
    tributeMode,
    tributePaidToLiegeGp,
    rrBenchmarkTributeGp,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const thresholdPct = Number.isFinite(politicsRules.tributeDeviationThresholdPct)
    ? clampInt(politicsRules.tributeDeviationThresholdPct, 5, 100)
    : 25;
  const optInLoyalty = politicsRules.enableTributeDeviationLoyaltyMod === true;

  if (tributeMode === 'rr_formula') {
    return { deviationPct: 0, warning: null, loyaltyMod: 0 };
  }

  const paid = Math.max(0, Number.isFinite(tributePaidToLiegeGp) ? tributePaidToLiegeGp : 0);
  const bench = Math.max(0, Number.isFinite(rrBenchmarkTributeGp) ? rrBenchmarkTributeGp : 0);

  if (bench <= EPS) {
    if (paid > EPS) {
      const loyaltyMod = optInLoyalty ? -1 : 0;
      return {
        deviationPct: null,
        warning: `Negotiated tribute (${paid.toLocaleString()} gp/mo) is demanded from a domain with 0 gp RR p. 344 benchmark (no fiscal families).`,
        loyaltyMod,
      };
    }
    return { deviationPct: null, warning: null, loyaltyMod: 0 };
  }

  const rawPct = ((paid - bench) / bench) * 100;
  const deviationPct = normalizeZero(Math.round(rawPct * 10) / 10);
  const absPct = Math.abs(rawPct);

  if (absPct + EPS < thresholdPct) {
    return { deviationPct, warning: null, loyaltyMod: 0 };
  }

  const direction = rawPct > 0 ? 'above' : 'below';
  const roundedPct = Math.round(absPct);
  const steps = absPct + EPS >= thresholdPct * 2 ? 2 : 1;
  const signedSteps = rawPct > 0 ? -steps : steps;
  const loyaltyMod = optInLoyalty ? signedSteps : 0;

  const modeLabel = tributeMode === 'exempt' ? 'Exempt tribute (0 gp/mo)' : `Negotiated tribute (${paid.toLocaleString()} gp/mo)`;
  const warning = `${modeLabel} is ${roundedPct}% ${direction} the RR p. 344 estimate (${bench.toLocaleString()} gp/mo)${
    optInLoyalty
      ? ` -> ${loyaltyMod > 0 ? '+' : ''}${loyaltyMod} vassal loyalty`
      : ''
  }.`;

  return { deviationPct, warning, loyaltyMod };
}

/**
 * Resolves tribute reset/seeding/flagging rules whenever a domain patch updates `liegeDomainId`
 * or tribute fields:
 * - Switching from one liege to a different liege resets tribute to `politicsRules.defaultVassalTributeMode`
 *   (seeding `customTributeGp` from `currentRrBenchmarkGp` when default is `'custom_gp'`), clears old
 *   `tributeNotes`, and flags `tributeNeedsRenegotiation = true`.
 * - Becoming independent clears tribute override, notes, and renegotiation flag.
 * - Newly swearing fealty applies `politicsRules.defaultVassalTributeMode` cleanly.
 * - Explicitly updating `tributeMode` or `customTributeGp` automatically clears `tributeNeedsRenegotiation`.
 */
export function resolveDomainTributePatch(params: {
  existing: Pick<
    DomainRecord,
    'liegeDomainId' | 'tributeMode' | 'customTributeGp' | 'tributeNotes' | 'tributeNeedsRenegotiation'
  >;
  patch: Partial<DomainRecord>;
  currentRrBenchmarkGp: number;
  politicsRules?: Pick<PoliticsRulesConfig, 'defaultVassalTributeMode'>;
}): Partial<DomainRecord> {
  const {
    existing,
    patch,
    currentRrBenchmarkGp,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const nextPatch: Partial<DomainRecord> = { ...patch };
  const prevLiegeId = existing.liegeDomainId ?? null;
  const liegeChanged =
    'liegeDomainId' in patch && (patch.liegeDomainId ?? null) !== prevLiegeId;
  const nextLiegeId = liegeChanged ? (patch.liegeDomainId ?? null) : prevLiegeId;
  const defaultMode: TributeMode = isTributeMode(politicsRules.defaultVassalTributeMode)
    ? politicsRules.defaultVassalTributeMode
    : 'rr_formula';
  const benchmark = Math.max(0, Number.isFinite(currentRrBenchmarkGp) ? currentRrBenchmarkGp : 0);

  if (liegeChanged) {
    // A treaty belongs to one pair of domains. Never carry it to a new liege.
    const mode = nextLiegeId ? defaultMode : 'rr_formula';
    if (!('tributeMode' in patch)) nextPatch.tributeMode = mode === 'rr_formula' ? undefined : mode;
    if (!('customTributeGp' in patch)) {
      nextPatch.customTributeGp = nextLiegeId && nextPatch.tributeMode === 'custom_gp' ? benchmark : undefined;
    }
    if (!('tributeNotes' in patch)) nextPatch.tributeNotes = undefined;
    if (!('tributeNeedsRenegotiation' in patch)) {
      nextPatch.tributeNeedsRenegotiation = prevLiegeId && nextLiegeId ? true : undefined;
    }
  } else if ('tributeMode' in patch || 'customTributeGp' in patch) {
    // Both editors seed the first negotiated amount from the formula, but
    // switching back to a previous agreement must also restore a fixed zero.
    if (patch.tributeMode === 'custom_gp' && (existing.tributeMode ?? 'rr_formula') === 'rr_formula' &&
        existing.customTributeGp === undefined && !('customTributeGp' in patch)) {
      nextPatch.customTributeGp = benchmark;
    }
    if (existing.tributeNeedsRenegotiation && !('tributeNeedsRenegotiation' in patch)) {
      nextPatch.tributeNeedsRenegotiation = undefined;
    }
  }

  return nextPatch;
}

/**
 * Snapshots every formula-driven (`tributeMode === 'rr_formula'`) vassal domain in scope
 * into fixed negotiated tribute (`tributeMode: 'custom_gp'`) using its current RR p. 344
 * benchmark estimate, clearing any pending `tributeNeedsRenegotiation` flag.
 * Already-fixed (`custom_gp`), `exempt`, and independent sovereign domains are left untouched.
 */
export function lockFormulaVassalTributes(params: {
  domains: readonly DomainRecord[];
  realmNetwork: FeudalRealmNetwork;
  targetDomainIds?: readonly string[];
}): { domains: DomainRecord[]; lockedCount: number } {
  const { domains, realmNetwork, targetDomainIds } = params;
  const targetSet = targetDomainIds ? new Set(targetDomainIds) : null;
  let lockedCount = 0;

  const nextDomains = domains.map((dom) => {
    if (targetSet && !targetSet.has(dom.id)) return dom;
    const node = realmNetwork.byDomainId.get(dom.id);
    if (!node || !node.liegeDomainId) return dom;
    if ((dom.tributeMode ?? 'rr_formula') !== 'rr_formula') return dom;
    lockedCount += 1;
    const next: DomainRecord = {
      ...dom,
      tributeMode: 'custom_gp',
      customTributeGp: Math.max(0, node.rrBenchmarkTributeGp),
    };
    delete next.tributeNeedsRenegotiation;
    return next;
  });

  return { domains: nextDomains, lockedCount };
}

/**
 * Remove dangling links and break each cycle at its first encountered member.
 * A vassal leading into a cycle still has a valid treaty with its direct liege.
 */
export function sanitizeDomainVassalLinks(domains: readonly DomainRecord[]): DomainRecord[] {
  const working = domains.map((d) => ({ ...d }));
  const byId = new Map(working.map((d) => [d.id, d]));
  const checked = new Set<string>();

  for (const start of working) {
    if (checked.has(start.id)) continue;
    const path = new Set<string>();
    let current = start;
    while (!checked.has(current.id)) {
      path.add(current.id);
      const parent = current.liegeDomainId ? byId.get(current.liegeDomainId) : undefined;
      if (!parent) {
        if (current.liegeDomainId) delete current.liegeDomainId;
        delete current.tributeNeedsRenegotiation;
        break;
      }
      if (path.has(parent.id)) {
        delete parent.liegeDomainId;
        delete parent.tributeNeedsRenegotiation;
        break;
      }
      current = parent;
    }
    for (const id of path) checked.add(id);
  }
  return working;
}

export function sanitizeRulerProficiencies(raw: unknown): RulerProficiencies {
  const def = createDefaultRulerProficiencies();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return def;
  }
  const obj = raw as Record<string, unknown>;
  return {
    leadership: obj.leadership === true,
    command: obj.command === true,
    diplomacy: obj.diplomacy === true,
    intimidation: obj.intimidation === true,
    seduction: obj.seduction === true,
    mysticAura: obj.mysticAura === true,
    manualOfArms: obj.manualOfArms === true,
    bloodOfAncientKings: obj.bloodOfAncientKings === true,
    militaryStrategyRanks:
      typeof obj.militaryStrategyRanks === 'number' && Number.isFinite(obj.militaryStrategyRanks)
        ? clampInt(obj.militaryStrategyRanks, 0, 3)
        : 0,
    bargainingRanks:
      typeof obj.bargainingRanks === 'number' && Number.isFinite(obj.bargainingRanks)
        ? clampInt(obj.bargainingRanks, 0, 3)
        : 0,
  };
}

export function pickNextRulerColor(existingRulers: readonly RulerCharacterRecord[]): string {
  const used = new Set(existingRulers.map((r) => r.color.toLowerCase()));
  for (const color of DOMAIN_COLOR_PALETTE) {
    if (!used.has(color.toLowerCase())) {
      return color;
    }
  }
  return DOMAIN_COLOR_PALETTE[existingRulers.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b';
}

export function sanitizeRulerRecord(
  raw: Partial<RulerCharacterRecord> & { id: string },
  fallbackColor: string,
): RulerCharacterRecord {
  const charisma =
    typeof raw.charisma === 'number' && Number.isFinite(raw.charisma)
      ? clampInt(raw.charisma, 3, 18)
      : 10;
  const charismaModOverride =
    typeof raw.charismaModOverride === 'number' && Number.isFinite(raw.charismaModOverride)
      ? clampInt(raw.charismaModOverride, -4, 4)
      : null;

  return {
    id: raw.id.trim(),
    name:
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name.trim()
        : 'Unnamed Ruler',
    honorific: typeof raw.honorific === 'string' ? raw.honorific.trim() : '',
    dynasty: typeof raw.dynasty === 'string' ? raw.dynasty.trim() : '',
    race: isCharacterRace(raw.race) ? raw.race : 'human',
    ...(typeof raw.customRaceLabel === 'string' && raw.customRaceLabel.trim().length > 0
      ? { customRaceLabel: raw.customRaceLabel.trim() }
      : {}),
    characterClass:
      typeof raw.characterClass === 'string' && raw.characterClass.trim().length > 0
        ? raw.characterClass.trim()
        : 'Fighter',
    level:
      typeof raw.level === 'number' && Number.isFinite(raw.level)
        ? clampInt(raw.level, 0, 14)
        : 5,
    alignment: isCharacterAlignment(raw.alignment) ? raw.alignment : 'lawful',
    charisma,
    ...(charismaModOverride !== null ? { charismaModOverride } : {}),
    proficiencies: sanitizeRulerProficiencies(raw.proficiencies),
    customDomainMoraleMod:
      typeof raw.customDomainMoraleMod === 'number' && Number.isFinite(raw.customDomainMoraleMod)
        ? clampInt(raw.customDomainMoraleMod, -10, 10)
        : 0,
    customVassalLoyaltyMod:
      typeof raw.customVassalLoyaltyMod === 'number' && Number.isFinite(raw.customVassalLoyaltyMod)
        ? clampInt(raw.customVassalLoyaltyMod, -10, 10)
        : 0,
    customMaxVassalsMod:
      typeof raw.customMaxVassalsMod === 'number' && Number.isFinite(raw.customMaxVassalsMod)
        ? clampInt(raw.customMaxVassalsMod, -10, 20)
        : 0,
    color:
      typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
        ? raw.color.trim()
        : fallbackColor,
    tags: Array.isArray(raw.tags)
      ? normalizeTags(raw.tags.filter((t): t is string => typeof t === 'string'))
      : [],
    notes: typeof raw.notes === 'string' ? raw.notes : '',
  };
}

export function createDefaultRulerRecord(
  id: string,
  name: string,
  existingRulers: readonly RulerCharacterRecord[] = [],
): RulerCharacterRecord {
  return sanitizeRulerRecord(
    {
      id,
      name,
      honorific: '',
      dynasty: '',
      race: 'human',
      characterClass: 'Fighter',
      level: 7,
      alignment: 'lawful',
      charisma: 13,
      proficiencies: createDefaultRulerProficiencies(),
      customDomainMoraleMod: 0,
      customVassalLoyaltyMod: 0,
      customMaxVassalsMod: 0,
      color: pickNextRulerColor(existingRulers),
      tags: [],
      notes: '',
    },
    pickNextRulerColor(existingRulers),
  );
}

export function sanitizePoliticsRules(raw: unknown): PoliticsRulesConfig {
  const def = createDefaultPoliticsRules();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return def;
  }
  const obj = raw as Record<string, unknown>;
  return {
    nonHenchmanBaseLoyalty:
      typeof obj.nonHenchmanBaseLoyalty === 'number' &&
      Number.isFinite(obj.nonHenchmanBaseLoyalty)
        ? clampInt(obj.nonHenchmanBaseLoyalty, -4, 0)
        : def.nonHenchmanBaseLoyalty,
    distantVassalLoyaltyPenalty:
      typeof obj.distantVassalLoyaltyPenalty === 'number' &&
      Number.isFinite(obj.distantVassalLoyaltyPenalty)
        ? clampInt(obj.distantVassalLoyaltyPenalty, -4, 0)
        : def.distantVassalLoyaltyPenalty,
    enableElvenUnderHumanLoyaltyPenalty: obj.enableElvenUnderHumanLoyaltyPenalty === true,
    elvenUnderHumanLoyaltyPenalty:
      typeof obj.elvenUnderHumanLoyaltyPenalty === 'number' &&
      Number.isFinite(obj.elvenUnderHumanLoyaltyPenalty)
        ? clampInt(obj.elvenUnderHumanLoyaltyPenalty, -6, 0)
        : def.elvenUnderHumanLoyaltyPenalty,
    enableClanholdOverOrdinaryMoralePenalty:
      typeof obj.enableClanholdOverOrdinaryMoralePenalty === 'boolean'
        ? obj.enableClanholdOverOrdinaryMoralePenalty
        : def.enableClanholdOverOrdinaryMoralePenalty,
    enableTributeInefficiency:
      typeof obj.enableTributeInefficiency === 'boolean'
        ? obj.enableTributeInefficiency
        : def.enableTributeInefficiency,
    tributeRoundingMode: obj.tributeRoundingMode === 'exact' ? 'exact' : 'nearest_5',
    defaultVassalTributeMode: isTributeMode(obj.defaultVassalTributeMode)
      ? obj.defaultVassalTributeMode
      : def.defaultVassalTributeMode,
    enableTributeDeviationLoyaltyMod: obj.enableTributeDeviationLoyaltyMod === true,
    tributeDeviationThresholdPct:
      typeof obj.tributeDeviationThresholdPct === 'number' &&
      Number.isFinite(obj.tributeDeviationThresholdPct)
        ? clampInt(obj.tributeDeviationThresholdPct, 5, 100)
        : def.tributeDeviationThresholdPct,
    titleCultureSet: isTitleCultureSet(obj.titleCultureSet)
      ? obj.titleCultureSet
      : def.titleCultureSet,
  };
}

// ---------------------------------------------------------------------------
// 4. Inspectable Vassal Loyalty & Base Domain Morale (RR pp. 166, 346–348, 354)
// ---------------------------------------------------------------------------

export interface VassalLoyaltyBreakdown {
  baseRelationshipMod: number;
  /** ACKS II RR p. 355: +2 loyalty for non-henchman vassals in an active Senatorial Republic. */
  senateLoyaltyMod: number;
  liegeCharismaMod: number;
  bloodOfAncientKingsMod: number;
  ceremonialOfficeMod: number;
  liegeCustomMod: number;
  /** Optional GM opt-in penalty when an Elven vassal serves a Human overlord (default 0 / OFF). */
  elvenUnderHumanMod: number;
  elvenUnderHumanApplicable: boolean;
  /** Optional GM opt-in modifier (-2..+2) when negotiated/exempt tribute deviates from RR p. 344 benchmark. */
  tributeDeviationMod: number;
  /** Signed percentage deviation of feudal tribute from RR p. 344 benchmark, or null. */
  tributeDeviationPct: number | null;
  rawTotal: number;
  /** ACKS II loyalty is clamped to [-4, +4] (RR p. 166). */
  effectiveLoyalty: number;
  formulaSummary: string;
}

export function evaluateVassalLoyalty(params: {
  vassalDomain: DomainRecord;
  liegeDomain: DomainRecord;
  vassalRuler: RulerCharacterRecord | null;
  liegeRuler: RulerCharacterRecord | null;
  /** True when the domain belongs to a Senatorial Republic whose senate is NOT in dispute (RR pp. 355, 358). */
  inActiveSenatorialRealm?: boolean;
  /** Optional feudal tribute figures used when politicsRules.enableTributeDeviationLoyaltyMod is enabled. */
  tributeMode?: TributeMode;
  tributePaidToLiegeGp?: number;
  rrBenchmarkTributeGp?: number;
  politicsRules?: PoliticsRulesConfig;
}): VassalLoyaltyBreakdown {
  const {
    vassalDomain,
    liegeDomain,
    vassalRuler,
    liegeRuler,
    inActiveSenatorialRealm = false,
    tributeMode = vassalDomain.tributeMode ?? 'rr_formula',
    tributePaidToLiegeGp,
    rrBenchmarkTributeGp,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const rel = vassalDomain.vassalageRelationship ?? 'henchman';
  const nonHenchmanBase = Number.isFinite(politicsRules.nonHenchmanBaseLoyalty)
    ? clampInt(politicsRules.nonHenchmanBaseLoyalty, -4, 0)
    : -1;
  const distancePenalty = Number.isFinite(politicsRules.distantVassalLoyaltyPenalty)
    ? clampInt(politicsRules.distantVassalLoyaltyPenalty, -4, 0)
    : -2;
  const baseRelationshipMod =
    rel === 'henchman'
      ? 0
      : rel === 'non_henchman'
        ? nonHenchmanBase
        : nonHenchmanBase + distancePenalty;
  const senateLoyaltyMod = inActiveSenatorialRealm && rel !== 'henchman' ? 2 : 0;
  const liegeCharismaMod = liegeRuler
    ? getCharismaModifier(liegeRuler.charisma, liegeRuler.charismaModOverride)
    : 0;
  const bloodOfAncientKingsMod = liegeRuler?.proficiencies.bloodOfAncientKings ? 1 : 0;
  const ceremonialOfficeMod = liegeDomain.holdsCeremonialOffice ? 1 : 0;
  const liegeCustomMod = liegeRuler?.customVassalLoyaltyMod ?? 0;

  // Optional GM opt-in ONLY (never automatic unless politicsRules.enableElvenUnderHumanLoyaltyPenalty === true)
  const vassalIsElven =
    getEffectiveDomainType(vassalDomain) === 'elven' || vassalRuler?.race === 'elf';
  const liegeIsHuman =
    liegeRuler !== null
      ? liegeRuler.race === 'human'
      : getEffectiveDomainType(liegeDomain) === 'regular';
  const elvenUnderHumanApplicable = vassalIsElven && liegeIsHuman;
  const elvenUnderHumanMod =
    elvenUnderHumanApplicable && politicsRules.enableElvenUnderHumanLoyaltyPenalty
      ? politicsRules.elvenUnderHumanLoyaltyPenalty
      : 0;

  const tributeAssessment =
    typeof tributePaidToLiegeGp === 'number' && typeof rrBenchmarkTributeGp === 'number'
      ? computeTributeDeviationAssessment({
          tributeMode,
          tributePaidToLiegeGp,
          rrBenchmarkTributeGp,
          politicsRules,
        })
      : { deviationPct: null, warning: null, loyaltyMod: 0 };
  const tributeDeviationMod = tributeAssessment.loyaltyMod;
  const tributeDeviationPct = tributeAssessment.deviationPct;

  const rawTotal =
    baseRelationshipMod +
    senateLoyaltyMod +
    liegeCharismaMod +
    bloodOfAncientKingsMod +
    ceremonialOfficeMod +
    liegeCustomMod +
    elvenUnderHumanMod +
    tributeDeviationMod;
  const effectiveLoyalty = Math.max(-4, Math.min(4, rawTotal));

  const parts: string[] = [`Base ${baseRelationshipMod >= 0 ? '+' : ''}${baseRelationshipMod}`];
  if (senateLoyaltyMod !== 0) {
    parts.push(`Senate +${senateLoyaltyMod}`);
  }
  if (liegeCharismaMod !== 0) {
    parts.push(`Liege CHA ${liegeCharismaMod >= 0 ? '+' : ''}${liegeCharismaMod}`);
  }
  if (bloodOfAncientKingsMod !== 0) parts.push('Blood of Ancient Kings +1');
  if (ceremonialOfficeMod !== 0) parts.push('Liege Office +1');
  if (liegeCustomMod !== 0) {
    parts.push(`Custom ${liegeCustomMod >= 0 ? '+' : ''}${liegeCustomMod}`);
  }
  if (elvenUnderHumanMod !== 0) {
    parts.push(`Elven under Human (opt-in) ${elvenUnderHumanMod}`);
  }
  if (tributeDeviationMod !== 0) {
    const pctNote =
      tributeDeviationPct !== null
        ? ` (${tributeDeviationPct > 0 ? '+' : ''}${Math.round(tributeDeviationPct)}% vs RR)`
        : '';
    parts.push(
      `Tribute ${tributeDeviationMod > 0 ? '+' : ''}${tributeDeviationMod}${pctNote}`,
    );
  }
  const formulaSummary = `${parts.join(' ')} = ${effectiveLoyalty >= 0 ? '+' : ''}${effectiveLoyalty}${
    rawTotal !== effectiveLoyalty ? ` (raw ${rawTotal >= 0 ? '+' : ''}${rawTotal}, clamped ±4)` : ''
  }`;

  return {
    baseRelationshipMod,
    senateLoyaltyMod,
    liegeCharismaMod,
    bloodOfAncientKingsMod,
    ceremonialOfficeMod,
    liegeCustomMod,
    elvenUnderHumanMod,
    elvenUnderHumanApplicable,
    tributeDeviationMod,
    tributeDeviationPct,
    rawTotal,
    effectiveLoyalty,
    formulaSummary,
  };
}

export interface DomainBaseMoraleBreakdown {
  rulerCharismaMod: number;
  personalAuthorityMod: number;
  leadershipMod: number;
  strongholdMod: number;
  classificationMod: number;
  /** ACKS II RR pp. 341, 355: Automatic trained militia garrison credit (+2 gp/fam for native-garrisoned Dwarven Vaults & Elven Fastnesses). */
  autoMilitiaGarrisonCreditGp: number;
  additionalGarrisonMod: number;
  alignmentMod: number;
  /** ACKS II JJ p. 121: -2 base morale for a non-dwarf ruling a Dwarven Vault or a non-elf ruling an Elven Fastness. */
  nonNativeRulerMod: number;
  /** BtA p. 230: -1 base morale for active Experimental Mushroom Farming in a Dwarven Vault. */
  experimentalMycocultureMod: number;
  clanholdOverlordMod: number;
  /** ACKS II RR p. 355: Permanent +1 Base Domain Morale in an active Senatorial Republic (0 if in dispute). */
  senateMoraleMod: number;
  rulerCustomMod: number;
  /** Stage 8 C1028 freedom morale modifier (+0 / +1 / +2, or 0 if undefined). */
  freedomMoraleMod: number;
  /** ACKS II RR pp. 347–348, 355 Base Morale before C1028 freedom modifier. */
  acksBaseMorale: number;
  /** Combined Base Morale including Stage 8 freedom modifier. */
  totalBaseMorale: number;
  formulaSummary: string;
}

function alignmentMismatchPenalty(
  rulerAlign: CharacterAlignment,
  domainAlign: CharacterAlignment,
): number {
  if (rulerAlign === domainAlign) return 0;
  if (
    (rulerAlign === 'lawful' && domainAlign === 'chaotic') ||
    (rulerAlign === 'chaotic' && domainAlign === 'lawful')
  ) {
    return -2;
  }
  return -1;
}

/**
 * Computes inspectable Base Domain Morale preview per ACKS II RR pp. 347–348, 354–355
 * plus Stage 8 C1028 Freedom Morale (+0/+1/+2).
 */
export function evaluateDomainBaseMorale(params: {
  domain: DomainRecord;
  ruler: RulerCharacterRecord | null;
  liegeDomain: DomainRecord | null;
  /** True if any ancestor liege up to the sovereign is a Barbarian Clanhold (falls back to direct liegeDomain). */
  hasBarbarianOverlord?: boolean;
  /** True if the domain belongs to a Senatorial Republic whose senate is NOT in dispute (RR pp. 355, 358). */
  inActiveSenatorialRealm?: boolean;
  monthlyDomainIncomeGp: number;
  totalStrongholdValueGp: number;
  minimumStrongholdValueGp: number;
  /** When true (or domain.fiscal.assumeMinimumStrongholdBuilt === true), clears RR p. 348 stronghold penalty. */
  assumeMinimumStrongholdBuilt?: boolean;
  garrisonRateGp: number;
  freedomMoraleMod: number | null;
  politicsRules?: PoliticsRulesConfig;
}): DomainBaseMoraleBreakdown {
  const {
    domain,
    ruler,
    liegeDomain,
    hasBarbarianOverlord,
    inActiveSenatorialRealm,
    monthlyDomainIncomeGp,
    totalStrongholdValueGp,
    minimumStrongholdValueGp,
    assumeMinimumStrongholdBuilt,
    garrisonRateGp,
    freedomMoraleMod,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const domainType = getEffectiveDomainType(domain);
  const effectiveClass = getEffectiveDomainClassification(domain);

  const rulerCharismaMod = ruler
    ? getCharismaModifier(ruler.charisma, ruler.charismaModOverride)
    : 0;
  const personalAuthorityMod = ruler
    ? computePersonalAuthorityModifier(ruler.level, monthlyDomainIncomeGp)
    : 0;
  const leadershipMod = ruler?.proficiencies.leadership ? 1 : 0;

  // RR p. 348 Insufficient Stronghold: -1 if >= 1/2 min, -2 if >= 1/4 min, -3 if < 1/4 min
  // Cleared when assumeMinimumStrongholdBuilt is enabled for the domain.
  const minStrongholdAssumed =
    assumeMinimumStrongholdBuilt ?? (domain.fiscal?.assumeMinimumStrongholdBuilt === true);
  let strongholdMod = 0;
  if (
    !minStrongholdAssumed &&
    minimumStrongholdValueGp > 0 &&
    totalStrongholdValueGp < minimumStrongholdValueGp
  ) {
    const ratio = totalStrongholdValueGp / minimumStrongholdValueGp;
    if (ratio >= 0.5) strongholdMod = -1;
    else if (ratio >= 0.25) strongholdMod = -2;
    else strongholdMod = -3;
  }

  // RR pp. 341, 348, 355 Classification, Auto Militia Credit & Additional Troops
  const classificationMod =
    effectiveClass === 'outlands' ? -2 : effectiveClass === 'borderlands' ? -1 : 0;
  const autoMilitiaGarrisonCreditGp = getAutoMilitiaGarrisonCreditGp(domain);
  // RR p. 355: Non-dwarven garrison troops count as 0 gp toward Dwarven Vault domain morale.
  const effectiveGarrisonGp =
    domainType === 'dwarven' && domain.dwarvenVault?.hasNonDwarvenGarrison
      ? 0
      : Math.max(0, garrisonRateGp) + autoMilitiaGarrisonCreditGp;
  const extraGarrisonGp = Math.max(0, effectiveGarrisonGp - 2);
  let additionalGarrisonMod = 0;
  if (effectiveClass === 'borderlands' && extraGarrisonGp >= 1) {
    additionalGarrisonMod = 1;
  } else if (effectiveClass === 'outlands') {
    if (extraGarrisonGp >= 2) additionalGarrisonMod = 2;
    else if (extraGarrisonGp >= 1) additionalGarrisonMod = 1;
  }

  // RR pp. 347–348 Alignment mismatch
  const domainAlignment = domain.domainAlignment ?? 'lawful';
  const alignmentMod = ruler ? alignmentMismatchPenalty(ruler.alignment, domainAlignment) : 0;

  // JJ p. 121: Non-dwarf ruling a Dwarven Vault or non-elf ruling an Elven Fastness -> -2 base morale.
  const nonNativeRulerMod =
    ruler &&
    ((domainType === 'dwarven' && ruler.race !== 'dwarf') ||
      (domainType === 'elven' && ruler.race !== 'elf'))
      ? -2
      : 0;

  // BtA p. 230: Experimental mushroom farming in a Dwarven Vault -> -1 base morale.
  const experimentalMycocultureMod =
    domainType === 'dwarven' && domain.dwarvenVault?.experimentalMycoculture === true ? -1 : 0;

  // RR p. 354 Ordinary human/demi-human domain subject to Barbarian Clanhold rule: -2 base morale.
  // Transitional domains do NOT impose this penalty on ordinary vassals (RR p. 354).
  const underBarbarianOverlord =
    typeof hasBarbarianOverlord === 'boolean'
      ? hasBarbarianOverlord
      : liegeDomain !== null && getEffectiveDomainType(liegeDomain) === 'barbarian';
  const clanholdOverlordMod =
    politicsRules.enableClanholdOverOrdinaryMoralePenalty &&
    domainType !== 'barbarian' &&
    domainType !== 'transitional' &&
    underBarbarianOverlord
      ? -2
      : 0;

  // RR p. 355 Senatorial Republic: +1 permanent base morale on every domain in the realm (unless in dispute)
  const senateActive =
    typeof inActiveSenatorialRealm === 'boolean'
      ? inActiveSenatorialRealm
      : Boolean(domain.senate?.enabled && !domain.senate.inDispute);
  const senateMoraleMod = senateActive ? 1 : 0;

  const rulerCustomMod = ruler?.customDomainMoraleMod ?? 0;
  const freedomMod = freedomMoraleMod ?? 0;

  const acksBaseMorale =
    rulerCharismaMod +
    personalAuthorityMod +
    leadershipMod +
    strongholdMod +
    classificationMod +
    additionalGarrisonMod +
    alignmentMod +
    nonNativeRulerMod +
    experimentalMycocultureMod +
    clanholdOverlordMod +
    senateMoraleMod +
    rulerCustomMod;
  const totalBaseMorale = acksBaseMorale + freedomMod;

  const fmt = (label: string, v: number) => `${label} ${v >= 0 ? '+' : ''}${v}`;
  const parts: string[] = [];
  if (ruler) {
    parts.push(fmt('CHA', rulerCharismaMod));
    parts.push(fmt('Authority', personalAuthorityMod));
    if (leadershipMod !== 0) parts.push('Leadership +1');
  }
  if (strongholdMod !== 0) parts.push(fmt('Stronghold', strongholdMod));
  if (classificationMod !== 0) parts.push(fmt(effectiveClass, classificationMod));
  if (additionalGarrisonMod !== 0) {
    parts.push(
      autoMilitiaGarrisonCreditGp > 0
        ? fmt(`Garrison (+${autoMilitiaGarrisonCreditGp} militia)`, additionalGarrisonMod)
        : fmt('Garrison', additionalGarrisonMod),
    );
  }
  if (alignmentMod !== 0) parts.push(fmt('Alignment', alignmentMod));
  if (nonNativeRulerMod !== 0) {
    parts.push(domainType === 'dwarven' ? 'Non-Dwarf Ruler -2' : 'Non-Elf Ruler -2');
  }
  if (experimentalMycocultureMod !== 0) parts.push('Experimental Mycoculture -1');
  if (clanholdOverlordMod !== 0) parts.push('Clanhold Overlord -2');
  if (senateMoraleMod !== 0) parts.push('Senate +1');
  if (rulerCustomMod !== 0) parts.push(fmt('Ruler Custom', rulerCustomMod));
  if (freedomMod !== 0) parts.push(fmt('Freedom', freedomMod));
  const formulaSummary =
    parts.length > 0
      ? `${parts.join(' · ')} = ${totalBaseMorale >= 0 ? '+' : ''}${totalBaseMorale}`
      : 'Base 0 (no modifiers)';

  return {
    rulerCharismaMod,
    personalAuthorityMod,
    leadershipMod,
    strongholdMod,
    classificationMod,
    autoMilitiaGarrisonCreditGp,
    additionalGarrisonMod,
    alignmentMod,
    nonNativeRulerMod,
    experimentalMycocultureMod,
    clanholdOverlordMod,
    senateMoraleMod,
    rulerCustomMod,
    freedomMoraleMod: freedomMod,
    acksBaseMorale,
    totalBaseMorale,
    formulaSummary,
  };
}

// ---------------------------------------------------------------------------
// 4b. Senatorial Republic Evaluation Helpers (ACKS II RR pp. 355–358)
// ---------------------------------------------------------------------------

/** Returns the ACKS II RR p. 356 Size of the Senate bracket for a realm's total families. */
export function getRecommendedSenateBounds(realmFamilies: number): SenateSizeBracket {
  const f = Number.isFinite(realmFamilies) ? Math.max(0, realmFamilies) : 0;
  for (const bracket of SENATE_SIZE_TABLE) {
    if (f <= bracket.maxRealmFamilies) {
      return bracket;
    }
  }
  return SENATE_SIZE_TABLE[SENATE_SIZE_TABLE.length - 1]!;
}

export interface SenateCharacteristicsEval {
  tier: SenateCharacteristicsTier;
  minSenatorLevel: number | null;
  leadingSenatorsDice: string;
  influenceVotesDice: string;
}

/** Returns the ACKS II RR p. 356 Senate Characteristics tier & minimum senator level. */
export function getSenateCharacteristics(
  totalSeats: number,
  rulerLevel: number | null,
): SenateCharacteristicsEval {
  const seats = Number.isFinite(totalSeats) ? Math.max(1, Math.round(totalSeats)) : 4;
  let tier = SENATE_CHARACTERISTICS_TABLE[0]!;
  for (const row of SENATE_CHARACTERISTICS_TABLE) {
    if (seats <= row.maxSeats) {
      tier = row;
      break;
    }
  }
  const minSenatorLevel =
    typeof rulerLevel === 'number' && Number.isFinite(rulerLevel)
      ? Math.max(1, Math.round(rulerLevel) - tier.rulerLevelDelta)
      : null;
  return {
    tier,
    minSenatorLevel,
    leadingSenatorsDice: tier.leadingSenatorsDice,
    influenceVotesDice: tier.influenceVotesDice,
  };
}

export interface SenateFactionTally {
  factionId: string;
  name: string;
  alignment: CharacterAlignment;
  color: string;
  agenda: string;
  senatorCount: number;
  votes: number;
  voteSharePct: number;
  isRulingFaction: boolean;
}

export interface SenateSummary {
  enabled: boolean;
  inDispute: boolean;
  benefitsActive: boolean;
  totalSeats: number;
  leadingSenatorCount: number;
  leadingSenatorVotes: number;
  /** True when leading senator influence votes exceed totalSeats (leadership withheld). */
  seatAllocationInvalid: boolean;
  independentMinorSeats: number;
  unaffiliatedLeadingVotes: number;
  officeholderCount: number;
  recommendedSizeBracket: SenateSizeBracket;
  characteristics: SenateCharacteristicsEval;
  factionTallies: SenateFactionTally[];
  /** Faction controlling strictly > 50% of total senate seats when seat allocation is valid (RR p. 356). */
  rulingFactionId: string | null;
  /** Sole largest faction when no faction holds a strict majority (> 50%) and allocation is valid. */
  leadingFactionId: string | null;
  /** Faction IDs tied for the plurality lead when no sole leading/ruling faction exists. */
  tiedLeadingFactionIds: string[];
  warnings: string[];
}

export function evaluateSenateSummary(
  senate: DomainSenateConfig,
  realmFamilies: number,
  rulerLevel: number | null,
): SenateSummary {
  const totalSeats = Math.max(1, Math.round(senate.totalSeats));
  const recommendedSizeBracket = getRecommendedSenateBounds(realmFamilies);
  const characteristics = getSenateCharacteristics(totalSeats, rulerLevel);

  const votesByFaction = new Map<string, { count: number; votes: number }>();
  for (const f of senate.factions) {
    votesByFaction.set(f.id, { count: 0, votes: 0 });
  }

  let leadingSenatorVotes = 0;
  let unaffiliatedLeadingVotes = 0;
  let officeholderCount = 0;

  for (const s of senate.leadingSenators) {
    const v = Math.max(1, Math.round(s.influenceVotes));
    leadingSenatorVotes += v;
    if (s.isOfficeholder) officeholderCount += 1;
    if (s.factionId && votesByFaction.has(s.factionId)) {
      const bucket = votesByFaction.get(s.factionId)!;
      bucket.count += 1;
      bucket.votes += v;
    } else {
      unaffiliatedLeadingVotes += v;
    }
  }

  const seatAllocationInvalid = leadingSenatorVotes > totalSeats;
  const independentMinorSeats = Math.max(0, totalSeats - leadingSenatorVotes);
  const factionTallies: SenateFactionTally[] = senate.factions
    .map((f) => {
      const bucket = votesByFaction.get(f.id) ?? { count: 0, votes: 0 };
      const voteSharePct = totalSeats > 0 ? (bucket.votes / totalSeats) * 100 : 0;
      return {
        factionId: f.id,
        name: f.name,
        alignment: f.alignment,
        color: f.color,
        agenda: f.agenda,
        senatorCount: bucket.count,
        votes: bucket.votes,
        voteSharePct,
        isRulingFaction: !seatAllocationInvalid && bucket.votes > totalSeats / 2,
      };
    })
    .sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));

  const rulingFaction = !seatAllocationInvalid
    ? factionTallies.find((f) => f.isRulingFaction) ?? null
    : null;
  let leadingFaction: SenateFactionTally | null = null;
  let tiedLeadingFactionIds: string[] = [];
  const topTally = factionTallies[0];
  if (!seatAllocationInvalid && !rulingFaction && topTally && topTally.votes > 0) {
    const topVotes = topTally.votes;
    const topFactions = factionTallies.filter((f) => f.votes === topVotes);
    if (topFactions.length === 1) {
      leadingFaction = topFactions[0] ?? null;
    } else {
      tiedLeadingFactionIds = topFactions.map((f) => f.factionId);
    }
  }

  const warnings: string[] = [];
  if (senate.enabled) {
    if (senate.inDispute) {
      warnings.push(
        'Realm is in dispute with the Senate (RR p. 358): +1 morale and +2 non-henchman vassal loyalty benefits are temporarily suspended.',
      );
    }
    if (totalSeats < recommendedSizeBracket.minSeats || totalSeats > recommendedSizeBracket.maxSeats) {
      warnings.push(
        `Senate size (${totalSeats} seats) is outside the RR p. 356 guideline (${recommendedSizeBracket.minSeats}–${recommendedSizeBracket.maxSeats} seats for ${recommendedSizeBracket.label}).`,
      );
    }
    if (seatAllocationInvalid) {
      warnings.push(
        `Leading senator influence votes (${leadingSenatorVotes}) exceed total senate seats (${totalSeats}); majority/plurality leadership withheld until reconciled.`,
      );
    }
  }

  return {
    enabled: senate.enabled,
    inDispute: senate.inDispute,
    benefitsActive: senate.enabled && !senate.inDispute,
    totalSeats,
    leadingSenatorCount: senate.leadingSenators.length,
    leadingSenatorVotes,
    seatAllocationInvalid,
    independentMinorSeats,
    unaffiliatedLeadingVotes,
    officeholderCount,
    recommendedSizeBracket,
    characteristics,
    factionTallies,
    rulingFactionId: rulingFaction ? rulingFaction.factionId : null,
    leadingFactionId: leadingFaction ? leadingFaction.factionId : null,
    tiedLeadingFactionIds,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 5. Feudal Realm Hierarchy, Bottom-Up Tribute Flow & Personal Union Summaries
// ---------------------------------------------------------------------------

export interface DomainFeudalDirectMetrics {
  /** All resident families, including small unfortified hamlets. */
  directFamilies: number;
  /** Families eligible for tribute. Defaults to all residents if no exclusions apply. */
  directFiscalFamilies?: number;
  directSixMileHexes: number;
  directGrossRevenueGp: number;
  directNetIncomeBeforeTributeGp: number;
  /** Optional Barbarian Clanhold / Transitional / Dwarven Vault compliance check inputs. */
  directRuralFamilies?: number;
  directUrbanFamilies?: number;
  maxUrbanSettlementFamilies?: number;
  hasMonopolyCharters?: boolean;
  dwarvenVaultSummary?: DwarvenVaultSummary | null;
}

export interface DomainRealmNode {
  domainId: string;
  domainType: DomainType;
  rulerId: string | null;
  liegeDomainId: string | null;
  /** Top sovereign domain in this feudal chain (equals domainId if independent). */
  sovereignDomainId: string;
  /** True if any ancestor liege up to the sovereign is a Barbarian Clanhold (RR p. 354). */
  hasBarbarianOverlord: boolean;
  /** Nearest domain (self or ancestor) hosting an enabled Senate (RR pp. 355–358). */
  senatorialHostDomainId: string | null;
  /** True when the governing Senate is currently in dispute (RR p. 358). */
  senatorialInDispute: boolean;
  /** True when this domain enjoys active Senatorial Republic benefits (+1 morale, etc.). */
  senatorialBenefitsActive: boolean;
  /** Evaluated Senate breakdown when this domain itself hosts an enabled Senate. */
  senateSummary: SenateSummary | null;
  /** 0 = independent sovereign, 1 = direct vassal of sovereign, 2 = sub-vassal, etc. */
  feudalDepth: number;
  directVassalDomainIds: string[];
  allSubordinateDomainIds: string[];
  /** Total domains in this realm including self (1 + allSubordinateDomainIds.length). */
  totalDomainsInRealm: number;

  // Direct vs. Subordinate Realm Distinction (PROJECT.md §4 & §10)
  directFamilies: number;
  subordinateFamilies: number;
  /** Residents determine realm size, titles and senate representation. */
  realmTotalFamilies: number;
  directFiscalFamilies: number;
  realmFiscalFamilies: number;
  directSixMileHexes: number;
  realmTotalSixMileHexes: number;
  /** Gross economic revenue generated by subordinate vassals (informational only; NOT liege treasury!). */
  subordinateGrossRevenueGp: number;

  // Feudal Tribute Flow & Negotiated Benchmark Comparison (RR pp. 344, 347)
  tributeMode: TributeMode;
  rrBenchmarkTributeGp: number;
  tributeDeltaFromBenchmarkGp: number;
  tributeDeviationPct: number | null;
  tributeDeviationWarning: string | null;
  tributeNeedsRenegotiation: boolean;
  tributePaidToLiegeGp: number;
  tributePaidFormula: string;
  grossVassalTributeOwedGp: number;
  tributeEfficiencyRate: number;
  autoTributeReceivedGp: number;
  tributeLostToInefficiencyGp: number;

  // Derived Title Tier (RR p. 343)
  derivedTitleTier: NobleTitleTier;
  effectiveTitleTier: NobleTitleTier;
  effectiveTitleLabel: string;
  musterTimePeriod: 'Week' | 'Month' | 'Season';

  // Vassal Loyalty (null if sovereign / independent)
  vassalLoyalty: VassalLoyaltyBreakdown | null;

  // Domain-Type Compliance Warnings (e.g. RR p. 353 Barbarian Clanhold, RR p. 354 Transitional, RR p. 356 Senate)
  warnings: string[];
}

export interface FeudalRealmNetwork {
  byDomainId: Map<string, DomainRealmNode>;
  sovereignDomainIds: string[];
  /** Domains in bottom-up topological order (leaves first, sovereigns last). */
  bottomUpOrder: string[];
}

/**
 * Computes the complete acyclic feudal realm graph, distinguishing direct holdings
 * from subordinate realm totals, computing bottom-up ACKS II tribute (`18 × F^0.6`),
 * tribute inefficiency (`RR` p. 347), Noble Title Tiers (`RR` p. 343), vassal loyalty,
 * and Senatorial Republic realm propagation (`RR` pp. 355–358).
 */
export function computeFeudalRealmNetwork(params: {
  domains: readonly DomainRecord[];
  rulers: readonly RulerCharacterRecord[];
  directMetricsByDomainId: ReadonlyMap<string, DomainFeudalDirectMetrics>;
  politicsRules?: PoliticsRulesConfig;
  barbarianMaxFamiliesPer6Mi?: number;
}): FeudalRealmNetwork {
  const {
    domains,
    rulers,
    directMetricsByDomainId,
    politicsRules = DEFAULT_POLITICS_RULES,
    barbarianMaxFamiliesPer6Mi = 125,
  } = params;
  const effectiveBarbarianCap =
    Number.isFinite(barbarianMaxFamiliesPer6Mi) && barbarianMaxFamiliesPer6Mi >= 0
      ? Math.round(barbarianMaxFamiliesPer6Mi)
      : 125;

  const cleanDomains = sanitizeDomainVassalLinks(domains);
  const domainById = new Map(cleanDomains.map((d) => [d.id, d]));
  const rulerById = new Map(rulers.map((r) => [r.id, r]));
  const childrenByLiege = new Map<string, string[]>();
  const sovereignDomainIds: string[] = [];

  for (const d of cleanDomains) {
    childrenByLiege.set(d.id, []);
  }
  for (const d of cleanDomains) {
    if (d.liegeDomainId && domainById.has(d.liegeDomainId)) {
      childrenByLiege.get(d.liegeDomainId)!.push(d.id);
    } else {
      sovereignDomainIds.push(d.id);
    }
  }

  // Deterministic DFS post-order gives exact leaves-first bottom-up order
  const bottomUpOrder: string[] = [];
  const depthById = new Map<string, number>();
  const sovereignById = new Map<string, string>();
  const hasBarbarianOverlordById = new Map<string, boolean>();
  const senateHostById = new Map<string, string | null>();
  const senateInDisputeById = new Map<string, boolean>();
  const liegeSenateActiveById = new Map<string, boolean>();
  const visited = new Set<string>();

  const dfs = (
    id: string,
    depth: number,
    sovId: string,
    ancestorIsBarbarian: boolean,
    inheritedSenateHostId: string | null,
    inheritedSenateInDispute: boolean,
  ) => {
    if (visited.has(id)) return;
    visited.add(id);
    depthById.set(id, depth);
    sovereignById.set(id, sovId);
    hasBarbarianOverlordById.set(id, ancestorIsBarbarian);

    const selfDom = domainById.get(id);
    const selfHostsSenate = Boolean(selfDom?.senate?.enabled);
    const activeSenateHostId = selfHostsSenate ? id : inheritedSenateHostId;
    const activeSenateInDispute = selfHostsSenate
      ? Boolean(selfDom?.senate?.inDispute)
      : inheritedSenateInDispute;

    senateHostById.set(id, activeSenateHostId);
    senateInDisputeById.set(id, activeSenateHostId !== null && activeSenateInDispute);
    liegeSenateActiveById.set(id, inheritedSenateHostId !== null && !inheritedSenateInDispute);

    // RR p. 354: Only Barbarian Clanhold overlords impose -2 base morale on ordinary vassals (NOT Transitional).
    const nextAncestorBarbarian =
      ancestorIsBarbarian || (selfDom ? getEffectiveDomainType(selfDom) === 'barbarian' : false);
    for (const childId of childrenByLiege.get(id) ?? []) {
      dfs(
        childId,
        depth + 1,
        sovId,
        nextAncestorBarbarian,
        activeSenateHostId,
        activeSenateInDispute,
      );
    }
    bottomUpOrder.push(id);
  };

  for (const sovId of sovereignDomainIds) {
    dfs(sovId, 0, sovId, false, null, false);
  }
  for (const d of cleanDomains) {
    if (!visited.has(d.id)) {
      dfs(d.id, 0, d.id, false, null, false);
    }
  }

  const byDomainId = new Map<string, DomainRealmNode>();

  for (const id of bottomUpOrder) {
    const dom = domainById.get(id)!;
    const domainType = getEffectiveDomainType(dom);
    const direct = directMetricsByDomainId.get(id) ?? {
      directFamilies: 0,
      directSixMileHexes: 0,
      directGrossRevenueGp: 0,
      directNetIncomeBeforeTributeGp: 0,
    };

    const directVassalDomainIds = childrenByLiege.get(id) ?? [];
    const allSubordinateDomainIds: string[] = [];
    let subordinateFamilies = 0;
    let subordinateFiscalFamilies = 0;
    let subordinateHexes = 0;
    let subordinateGrossRevenueGp = 0;
    let grossVassalTributeOwedGp = 0;

    for (const childId of directVassalDomainIds) {
      const childNode = byDomainId.get(childId);
      if (!childNode) continue;
      allSubordinateDomainIds.push(childId, ...childNode.allSubordinateDomainIds);
      subordinateFamilies += childNode.realmTotalFamilies;
      subordinateFiscalFamilies += childNode.realmFiscalFamilies;
      subordinateHexes += childNode.realmTotalSixMileHexes;
      const childDirect = directMetricsByDomainId.get(childId);
      subordinateGrossRevenueGp +=
        (childDirect?.directGrossRevenueGp ?? 0) + childNode.subordinateGrossRevenueGp;
      grossVassalTributeOwedGp += childNode.tributePaidToLiegeGp;
    }

    const directFamilies = Math.max(0, direct.directFamilies);
    const realmTotalFamilies = normalizeZero(directFamilies + subordinateFamilies);
    const directFiscalFamilies = Math.max(0, direct.directFiscalFamilies ?? directFamilies);
    const realmFiscalFamilies = normalizeZero(directFiscalFamilies + subordinateFiscalFamilies);
    const directSixMileHexes = Math.max(0, direct.directSixMileHexes);
    const realmTotalSixMileHexes = normalizeZero(directSixMileHexes + subordinateHexes);
    const totalDomainsInRealm = 1 + allSubordinateDomainIds.length;

    const tributeEfficiencyRate = getTributeEfficiencyRate(
      directVassalDomainIds.length,
      politicsRules.enableTributeInefficiency,
    );
    const autoTributeReceivedGp = normalizeZero(
      Math.round(grossVassalTributeOwedGp * tributeEfficiencyRate * 100) / 100,
    );
    const tributeLostToInefficiencyGp = normalizeZero(
      Math.round((grossVassalTributeOwedGp - autoTributeReceivedGp) * 100) / 100,
    );

    // Tribute paid to liege (only if this domain has a liege domain)
    const liegeDomain = dom.liegeDomainId ? domainById.get(dom.liegeDomainId) ?? null : null;
    const tributeMode: TributeMode = liegeDomain ? (dom.tributeMode ?? 'rr_formula') : 'rr_formula';
    const rrBenchmarkTributeGp = liegeDomain
      ? computeRrTributeGp(realmFiscalFamilies, politicsRules.tributeRoundingMode)
      : 0;
    let tributePaidToLiegeGp = 0;
    let tributePaidFormula = 'Independent sovereign (no liege tribute)';
    if (liegeDomain) {
      if (tributeMode === 'exempt') {
        tributePaidToLiegeGp = 0;
        tributePaidFormula = `Exempt (0 gp/mo) -> ${liegeDomain.name} (RR benchmark ${rrBenchmarkTributeGp.toLocaleString()} gp/mo)`;
      } else if (tributeMode === 'custom_gp') {
        tributePaidToLiegeGp = Math.max(0, dom.customTributeGp ?? 0);
        const rawDelta = normalizeZero(
          Math.round((tributePaidToLiegeGp - rrBenchmarkTributeGp) * 100) / 100,
        );
        const deltaText =
          rawDelta === 0
            ? 'matches RR benchmark'
            : `${rawDelta > 0 ? '+' : '−'}${Math.abs(rawDelta).toLocaleString()} gp vs RR ${rrBenchmarkTributeGp.toLocaleString()} gp`;
        tributePaidFormula = `Negotiated ${tributePaidToLiegeGp.toLocaleString()} gp/mo -> ${liegeDomain.name} (${deltaText})`;
      } else {
        tributePaidToLiegeGp = rrBenchmarkTributeGp;
        tributePaidFormula = `18 × ${Math.round(realmFiscalFamilies).toLocaleString()}^0.6 = ${tributePaidToLiegeGp.toLocaleString()} gp/mo -> ${liegeDomain.name}`;
      }
    }
    const tributeDeltaFromBenchmarkGp = liegeDomain
      ? normalizeZero(Math.round((tributePaidToLiegeGp - rrBenchmarkTributeGp) * 100) / 100)
      : 0;
    const tributeDeviation = liegeDomain
      ? computeTributeDeviationAssessment({
          tributeMode,
          tributePaidToLiegeGp,
          rrBenchmarkTributeGp,
          politicsRules,
        })
      : { deviationPct: null, warning: null, loyaltyMod: 0 };
    const tributeNeedsRenegotiation = Boolean(liegeDomain && dom.tributeNeedsRenegotiation);

    const derivedTitleTier = deriveNobleTitleTier(realmTotalFamilies, totalDomainsInRealm);
    const effectiveTitleTier = dom.titleTierOverride ?? derivedTitleTier;
    const effectiveTitleLabel = getNobleTitleLabel(
      effectiveTitleTier,
      politicsRules.titleCultureSet,
    );
    const musterTimePeriod = NOBLE_TITLE_TIER_BY_ID[effectiveTitleTier].musterTimePeriod;

    const vassalRuler = dom.rulerId ? rulerById.get(dom.rulerId) ?? null : null;
    const liegeRuler =
      liegeDomain && liegeDomain.rulerId ? rulerById.get(liegeDomain.rulerId) ?? null : null;
    const senatorialHostDomainId = senateHostById.get(id) ?? null;
    const senatorialInDispute = senateInDisputeById.get(id) ?? false;
    const senatorialBenefitsActive = senatorialHostDomainId !== null && !senatorialInDispute;
    const liegeSenateActive = liegeSenateActiveById.get(id) ?? false;

    const vassalLoyalty = liegeDomain
      ? evaluateVassalLoyalty({
          vassalDomain: dom,
          liegeDomain,
          vassalRuler,
          liegeRuler,
          inActiveSenatorialRealm: liegeSenateActive,
          tributeMode,
          tributePaidToLiegeGp,
          rrBenchmarkTributeGp,
          politicsRules,
        })
      : null;

    const senateSummary =
      dom.senate?.enabled
        ? evaluateSenateSummary(dom.senate, realmTotalFamilies, vassalRuler?.level ?? null)
        : null;

    // Domain-type, Senate & negotiated tribute advisories (RR pp. 344, 353–358; JJ p. 121; BtA Ch. 7–9)
    const warnings: string[] = [];
    if (domainType === 'barbarian') {
      if (dom.classification !== 'outlands') {
        warnings.push(
          'Barbarian Clanholds are always classified as Outlands domains (RR p. 353).',
        );
      }
      const ruralFam = direct.directRuralFamilies ?? 0;
      const urbanFam = direct.directUrbanFamilies ?? 0;
      if (directSixMileHexes > EPS && ruralFam / directSixMileHexes > effectiveBarbarianCap + EPS) {
        warnings.push(
          `Barbarian Clanhold density (${(ruralFam / directSixMileHexes).toFixed(1)} rural fam/6-mi hex) exceeds ${effectiveBarbarianCap === 125 ? 'RR p. 353 ' : ''}cap of ${effectiveBarbarianCap} fam/hex.`,
        );
      }
      if ((direct.maxUrbanSettlementFamilies ?? 0) >= 250) {
        warnings.push(
          'Barbarian Clanhold urban settlements are limited to < 250 families (Class VI, RR p. 353).',
        );
      }
      if (ruralFam > 0 && urbanFam > ruralFam * 0.125 + EPS) {
        warnings.push(
          'Barbarian Clanhold urban population exceeds 12.5% of peasant population (RR p. 353).',
        );
      } else if (urbanFam >= 75 && ruralFam < 600) {
        warnings.push(
          `Barbarian Clanhold requires ≥ 600 peasant families to sustain a ≥ 75-family Class VI urban settlement at 12.5% (currently ${Math.round(ruralFam)} rural fam, RR p. 353).`,
        );
      }
      if (direct.hasMonopolyCharters || (dom.fiscal?.monopolies?.length ?? 0) > 0) {
        warnings.push(
          'Barbarian Clanholds cannot offer Monopoly Charters (RR p. 354).',
        );
      }
    } else if (domainType === 'transitional') {
      const ruralFam = direct.directRuralFamilies ?? 0;
      if (directSixMileHexes > EPS && ruralFam / directSixMileHexes > 125 + EPS) {
        warnings.push(
          `Transitional density (${(ruralFam / directSixMileHexes).toFixed(1)} rural fam/6-mi hex): families above 125/hex generate half land revenue (RR p. 354).`,
        );
      }
      if ((direct.maxUrbanSettlementFamilies ?? 0) < 150) {
        warnings.push(
          'Transitional decree requires an urban settlement of ≥ 150 families (RR p. 354).',
        );
      }
      if ((direct.maxUrbanSettlementFamilies ?? 0) >= 250) {
        warnings.push(
          'Transitional urban trade revenue is capped at 1 gp/family regardless of market class (RR p. 354).',
        );
      }
    } else if (domainType === 'dwarven') {
      const vault = direct.dwarvenVaultSummary;
      if (dom.dwarvenVault?.hasNonDwarvenGarrison) {
        warnings.push(
          'Non-dwarven garrison troops count as 0 gp toward Dwarven Vault morale and disable automatic 2 gp/fam militia credit (RR p. 355).',
        );
      }
      if (vassalRuler && vassalRuler.race !== 'dwarf') {
        warnings.push(
          `Non-dwarf ruler (${vassalRuler.name}) suffers −2 domain morale in a Dwarven Vault and triggers hostility from other vaults (JJ p. 121).`,
        );
      }
      if (vault) {
        if (vault.aboveGroundExceedsCap) {
          warnings.push(
            `Above-ground stronghold value (${vault.aboveGroundSharePct.toFixed(1)}%) exceeds the 25% Dwarven Vault limit (RR p. 354; BtA p. 177).`,
          );
        }
        if (vault.needToFeedShortfall > EPS) {
          warnings.push(
            `Need to Feed shortfall (${Math.round(vault.needToFeedDemand).toLocaleString()} urban+mining > ${Math.round(vault.needToFeedSupply).toLocaleString()} peasant + 4×piltgarin; BtA pp. 194, 212, 227).`,
          );
        }
        if (vault.piltgarinExceedsCap) {
          warnings.push(
            `Piltgarin mushroom farms (${vault.piltgarinFamilies.toLocaleString()}) exceed sustainable timber cap (${vault.piltgarinCap.toLocaleString()} across ${vault.qualifyingForestHexes} forest hexes, 300/hex; causes despoiling, BtA p. 227).`,
          );
        }
        if (vault.experimentalMycoculture && vault.piltgarinFamilies < 100) {
          warnings.push(
            'Experimental mushroom farming requires ≥ 100 piltgarin families and morale ≥ +1 (BtA p. 229).',
          );
        }
        if (vault.piltgarinFamilies > 0 && vassalRuler && vassalRuler.race !== 'dwarf') {
          warnings.push(
            'Piltgarin mushroom farming requires a dwarven ruler (BtA p. 226).',
          );
        }
        if (vault.workGangMineCount > 0) {
          warnings.push(
            `Dwarven Vaults forbid slave/conscripted work gangs (${vault.workGangMineCount} work-gang mine${vault.workGangMineCount === 1 ? '' : 's'} active, BtA pp. 219–220).`,
          );
        }
      }
      const ruralFam = direct.directRuralFamilies ?? 0;
      const urbanFam = direct.directUrbanFamilies ?? 0;
      if (urbanFam >= 75 && ruralFam < 250) {
        warnings.push(
          `By This Axe p. 194 dwarven urban founding benchmark is ≥ 250 peasant families (currently ${Math.round(ruralFam)}).`,
        );
      }
    } else if (domainType === 'elven') {
      if (dom.hasNonElvenGarrison) {
        warnings.push(
          'Non-elven garrison troops immediately end Elven Fastness Animal Friendship (−2 enemy spies/thieves) and disable automatic 2 gp/fam militia credit (RR p. 355).',
        );
      }
      if (vassalRuler && vassalRuler.race !== 'elf') {
        warnings.push(
          `Non-elf ruler (${vassalRuler.name}) suffers −2 domain morale and loses Animal Friendship in an Elven Fastness (JJ p. 121).`,
        );
      }
    }
    if (senateSummary) {
      warnings.push(...senateSummary.warnings);
    }
    if (tributeNeedsRenegotiation && liegeDomain) {
      warnings.push(
        `Allegiance changed to ${liegeDomain.name}: previous tribute terms were reset pending renegotiation.`,
      );
    }
    if (tributeDeviation.warning) {
      warnings.push(tributeDeviation.warning);
    }

    byDomainId.set(id, {
      domainId: id,
      domainType,
      rulerId: dom.rulerId ?? null,
      liegeDomainId: liegeDomain ? liegeDomain.id : null,
      sovereignDomainId: sovereignById.get(id) ?? id,
      hasBarbarianOverlord: hasBarbarianOverlordById.get(id) ?? false,
      senatorialHostDomainId,
      senatorialInDispute,
      senatorialBenefitsActive,
      senateSummary,
      feudalDepth: depthById.get(id) ?? 0,
      directVassalDomainIds,
      allSubordinateDomainIds,
      totalDomainsInRealm,
      directFamilies,
      subordinateFamilies: normalizeZero(subordinateFamilies),
      realmTotalFamilies,
      directFiscalFamilies,
      realmFiscalFamilies,
      directSixMileHexes,
      realmTotalSixMileHexes,
      subordinateGrossRevenueGp: normalizeZero(subordinateGrossRevenueGp),
      tributeMode,
      rrBenchmarkTributeGp: normalizeZero(rrBenchmarkTributeGp),
      tributeDeltaFromBenchmarkGp,
      tributeDeviationPct: tributeDeviation.deviationPct,
      tributeDeviationWarning: tributeDeviation.warning,
      tributeNeedsRenegotiation,
      tributePaidToLiegeGp: normalizeZero(tributePaidToLiegeGp),
      tributePaidFormula,
      grossVassalTributeOwedGp: normalizeZero(grossVassalTributeOwedGp),
      tributeEfficiencyRate,
      autoTributeReceivedGp,
      tributeLostToInefficiencyGp,
      derivedTitleTier,
      effectiveTitleTier,
      effectiveTitleLabel,
      musterTimePeriod,
      vassalLoyalty,
      warnings,
    });
  }

  return {
    byDomainId,
    sovereignDomainIds,
    bottomUpOrder,
  };
}

// ---------------------------------------------------------------------------
// 6. Per-Ruler Personal Union Summaries (PROJECT.md §4; RR pp. 18, 347–348, 423)
// ---------------------------------------------------------------------------

export interface RulerSummary {
  rulerId: string;
  charismaMod: number;
  maxHenchmanVassals: number;
  heldDomainIds: string[];
  directHenchmanVassalCount: number;
  directNonHenchmanVassalCount: number;
  totalDirectVassalCount: number;
  overHenchmanLimit: boolean;
  /** Distinct liege domains to which this ruler's held domains owe fealty. */
  liegeDomainIds: string[];
  directFamiliesTotal: number;
  realmFamiliesTotal: number;
  combinedNetMonthlyIncomeGp: number;
  combinedIncomeForXpGp: number;
  monthlyXpThresholdGp: number;
  estimatedMonthlyXpEarned: number;
  personalAuthorityMod: number;
  highestTitleLabel: string | null;
}

export function computeRulerSummaries(params: {
  rulers: readonly RulerCharacterRecord[];
  domains: readonly DomainRecord[];
  realmNetwork: FeudalRealmNetwork;
  domainNetIncomeById: ReadonlyMap<string, { netMonthlyIncomeGp: number; incomeForXpPurposesGp: number }>;
  politicsRules?: PoliticsRulesConfig;
}): Map<string, RulerSummary> {
  const {
    rulers,
    domains,
    realmNetwork,
    domainNetIncomeById,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const domainById = new Map(domains.map((d) => [d.id, d]));
  const result = new Map<string, RulerSummary>();

  for (const ruler of rulers) {
    const heldDomains = domains.filter((d) => d.rulerId === ruler.id);
    const heldDomainIds = heldDomains.map((d) => d.id);
    const heldSet = new Set(heldDomainIds);

    const directVassalSet = new Set<string>();
    const liegeSet = new Set<string>();
    let directFamiliesTotal = 0;
    let combinedNetMonthlyIncomeGp = 0;
    let combinedIncomeForXpGp = 0;
    let highestRank = 0;
    let highestTitleTier: NobleTitleTier | null = null;

    // Avoid double-counting subordinate families if a ruler holds both a liege domain AND its vassal domain.
    // Guard against cyclic raw `domains` input via a visited set and prefer sanitized `realmNetwork` links.
    const topHeldDomains = heldDomains.filter((d) => {
      const visited = new Set<string>([d.id]);
      const getLiege = (id: string): string | null => {
        const node = realmNetwork.byDomainId.get(id);
        return node ? node.liegeDomainId : (domainById.get(id)?.liegeDomainId ?? null);
      };
      let curr = getLiege(d.id);
      while (curr) {
        if (visited.has(curr)) break;
        if (heldSet.has(curr)) return false;
        visited.add(curr);
        curr = getLiege(curr);
      }
      return true;
    });
    let realmFamiliesTotal = 0;
    for (const topDom of topHeldDomains) {
      realmFamiliesTotal += realmNetwork.byDomainId.get(topDom.id)?.realmTotalFamilies ?? 0;
    }

    for (const dom of heldDomains) {
      const node = realmNetwork.byDomainId.get(dom.id);
      if (node) {
        directFamiliesTotal += node.directFamilies;
        const rank = NOBLE_TITLE_TIER_BY_ID[node.effectiveTitleTier].rank;
        if (rank > highestRank) {
          highestRank = rank;
          highestTitleTier = node.effectiveTitleTier;
        }
        if (node.liegeDomainId && !heldSet.has(node.liegeDomainId)) {
          liegeSet.add(node.liegeDomainId);
        }
        for (const vId of node.directVassalDomainIds) {
          if (!heldSet.has(vId)) {
            directVassalSet.add(vId);
          }
        }
      }
      const fin = domainNetIncomeById.get(dom.id);
      if (fin) {
        combinedNetMonthlyIncomeGp += fin.netMonthlyIncomeGp;
        combinedIncomeForXpGp += fin.incomeForXpPurposesGp;
      }
    }

    let directHenchmanVassalCount = 0;
    let directNonHenchmanVassalCount = 0;
    for (const vId of directVassalSet) {
      const vDom = domainById.get(vId);
      const rel = vDom?.vassalageRelationship ?? 'henchman';
      if (rel === 'henchman') directHenchmanVassalCount += 1;
      else directNonHenchmanVassalCount += 1;
    }

    const charismaMod = getCharismaModifier(ruler.charisma, ruler.charismaModOverride);
    const maxHenchmanVassals = getRulerMaxHenchmanVassals(ruler);
    const monthlyXpThresholdGp = getRulerMonthlyXpThreshold(ruler.level);
    const estimatedMonthlyXpEarned = Math.max(
      0,
      Math.round((combinedIncomeForXpGp - monthlyXpThresholdGp) * 100) / 100,
    );
    const personalAuthorityMod = computePersonalAuthorityModifier(
      ruler.level,
      Math.max(0, combinedIncomeForXpGp),
    );

    result.set(ruler.id, {
      rulerId: ruler.id,
      charismaMod,
      maxHenchmanVassals,
      heldDomainIds,
      directHenchmanVassalCount,
      directNonHenchmanVassalCount,
      totalDirectVassalCount: directVassalSet.size,
      overHenchmanLimit: directHenchmanVassalCount > maxHenchmanVassals,
      liegeDomainIds: Array.from(liegeSet),
      directFamiliesTotal: normalizeZero(directFamiliesTotal),
      realmFamiliesTotal: normalizeZero(realmFamiliesTotal),
      combinedNetMonthlyIncomeGp: normalizeZero(combinedNetMonthlyIncomeGp),
      combinedIncomeForXpGp: normalizeZero(combinedIncomeForXpGp),
      monthlyXpThresholdGp,
      estimatedMonthlyXpEarned,
      personalAuthorityMod,
      highestTitleLabel: highestTitleTier
        ? getNobleTitleLabel(highestTitleTier, politicsRules.titleCultureSet)
        : null,
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// 7. Non-Destructive Political Map Mode Projections (PROJECT.md §11)
// ---------------------------------------------------------------------------

export type PoliticalMapOverlayMode =
  | 'political'
  | 'political_realms'
  | 'political_rulers'
  | 'political_domain_types';

export function isPoliticalOverlayMode(mode: string | undefined): mode is PoliticalMapOverlayMode {
  return (
    mode === 'political' ||
    mode === 'political_realms' ||
    mode === 'political_rulers' ||
    mode === 'political_domain_types'
  );
}

/**
 * Projects direct `DomainRenderGeometry[]` into alternative political map modes
 * without mutating any underlying domain or territory records:
 * - 'political': Direct Domains (pass-through)
 * - 'political_realms': Merged contiguous realms colored & labeled by Sovereign (top-liege) domain
 * - 'political_rulers': Grouped by Ruler Character (highlights personal unions across lieges)
 * - 'political_domain_types': Colored by ACKS II Domain Type (Regular / Barbarian / Dwarven / Elven)
 */
export function projectPoliticalMapGeometries(params: {
  mode: PoliticalMapOverlayMode;
  baseGeometries: readonly DomainRenderGeometry[];
  domains: readonly DomainRecord[];
  rulers: readonly RulerCharacterRecord[];
  realmNetwork: FeudalRealmNetwork;
}): DomainRenderGeometry[] {
  const { mode, baseGeometries, domains, rulers, realmNetwork } = params;
  if (mode === 'political') {
    return [...baseGeometries];
  }

  const domainById = new Map(domains.map((d) => [d.id, d]));
  const rulerById = new Map(rulers.map((r) => [r.id, r]));

  if (mode === 'political_domain_types') {
    return baseGeometries.map((geom) => {
      const dt = getEffectiveDomainType(geom.domain);
      const meta = DOMAIN_TYPE_BY_ID[dt];
      return {
        ...geom,
        domain: {
          ...geom.domain,
          color: meta.mapColor,
          name: `${geom.domain.name} (${meta.shortLabel})`,
        },
      };
    });
  }

  // Group polygons by sovereign realm or by ruler character and cancel shared internal borders
  interface GroupAcc {
    syntheticDomain: DomainRecord;
    polygons: DomainRenderGeometry['polygons'];
    edgeMaps: Record<6 | 3 | 1, Map<string, { count: number; edge: [Point, Point] }>>;
    bounds: BoundingBox | null;
    wx: number;
    wy: number;
    weight: number;
  }

  const groups = new Map<string, GroupAcc>();

  for (const geom of baseGeometries) {
    if (geom.polygons.length === 0) continue;

    let groupKey: string;
    let displayName: string;
    let displayColor: string;
    let representativeDomain: DomainRecord = geom.domain;

    if (mode === 'political_realms') {
      const sovId = realmNetwork.byDomainId.get(geom.domain.id)?.sovereignDomainId ?? geom.domain.id;
      const sovDom = domainById.get(sovId) ?? geom.domain;
      groupKey = `realm:${sovId}`;
      displayName = sovDom.name;
      displayColor = sovDom.color;
      representativeDomain = sovDom;
    } else {
      // 'political_rulers'
      const ruler = geom.domain.rulerId ? rulerById.get(geom.domain.rulerId) ?? null : null;
      if (ruler) {
        groupKey = `ruler:${ruler.id}`;
        displayName = ruler.honorific ? `${ruler.honorific} ${ruler.name}` : ruler.name;
        displayColor = ruler.color;
      } else {
        groupKey = `unruled:${geom.domain.id}`;
        displayName = `${geom.domain.name} (No Ruler)`;
        displayColor = '#6c7580';
      }
    }

    let acc = groups.get(groupKey);
    if (!acc) {
      acc = {
        syntheticDomain: {
          ...representativeDomain,
          name: displayName,
          color: displayColor,
        },
        polygons: [],
        edgeMaps: { 6: new Map(), 3: new Map(), 1: new Map() },
        bounds: null,
        wx: 0,
        wy: 0,
        weight: 0,
      };
      groups.set(groupKey, acc);
    }

    for (const poly of geom.polygons) {
      acc.polygons.push(poly);
      if (poly.bounds) {
        if (!acc.bounds) {
          acc.bounds = { ...poly.bounds };
        } else {
          if (poly.bounds.minX < acc.bounds.minX) acc.bounds.minX = poly.bounds.minX;
          if (poly.bounds.minY < acc.bounds.minY) acc.bounds.minY = poly.bounds.minY;
          if (poly.bounds.maxX > acc.bounds.maxX) acc.bounds.maxX = poly.bounds.maxX;
          if (poly.bounds.maxY > acc.bounds.maxY) acc.bounds.maxY = poly.bounds.maxY;
        }
      }
      if (poly.vertices.length >= 3) {
        let cx = 0;
        let cy = 0;
        for (const pt of poly.vertices) {
          cx += pt.x;
          cy += pt.y;
        }
        cx /= poly.vertices.length;
        cy /= poly.vertices.length;
        const areaW = poly.piece.resolution === 6 ? 36 : poly.piece.resolution === 3 ? 9 : 1;
        const halfFactor = poly.piece.part.kind === 'half' ? 0.5 : 1;
        const w = areaW * halfFactor;
        acc.wx += cx * w;
        acc.wy += cy * w;
        acc.weight += w;

        const edgeMap = acc.edgeMaps[poly.piece.resolution];
        for (let i = 0; i < poly.vertices.length; i++) {
          const a = poly.vertices[i]!;
          const b = poly.vertices[(i + 1) % poly.vertices.length]!;
          if (Math.hypot(b.x - a.x, b.y - a.y) < 0.25) continue;
          const ek = canonicalEdgeKey(a, b);
          const existing = edgeMap.get(ek);
          if (existing) existing.count += 1;
          else edgeMap.set(ek, { count: 1, edge: [a, b] });
        }
      }
    }
  }

  const out: DomainRenderGeometry[] = [];
  for (const acc of groups.values()) {
    const outerEdges: Array<[Point, Point]> = [];
    for (const res of [6, 3, 1] as const) {
      for (const entry of acc.edgeMaps[res].values()) {
        if (entry.count === 1) {
          outerEdges.push(entry.edge);
        }
      }
    }
    out.push({
      domain: acc.syntheticDomain,
      polygons: acc.polygons,
      outerEdges,
      bounds: acc.bounds,
      labelPoint: acc.weight > 0 ? { x: acc.wx / acc.weight, y: acc.wy / acc.weight } : null,
    });
  }
  return out;
}
