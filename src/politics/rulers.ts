import { normalizeTags } from '../campaign/hexData';
import type { Point } from '../map/viewport';
import {
  DOMAIN_COLOR_PALETTE,
  getEffectiveDomainType,
  type DomainClassification,
  type DomainRecord,
  type DomainRenderGeometry,
} from './domains';
import {
  DEFAULT_POLITICS_RULES,
  DOMAIN_TYPE_BY_ID,
  NOBLE_TITLE_TIER_BY_ID,
  NOBLE_TITLE_TIER_CATALOG,
  createDefaultPoliticsRules,
  createDefaultRulerProficiencies,
  isCharacterAlignment,
  isCharacterRace,
  isTitleCultureSet,
  type CharacterAlignment,
  type DomainType,
  type NobleTitleTier,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
  type RulerProficiencies,
  type TitleCultureSet,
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
  return MONTHLY_XP_THRESHOLD_BY_LEVEL[idx];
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
    if (income <= PERSONAL_AUTHORITY_COLUMN_MAX_GP[i]) {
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
    if (f >= tier.minRealmFamilies || d >= tier.minDomainsRuled) {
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

/**
 * Strips dangling `liegeDomainId` references and breaks any cycles deterministically
 * (keeping earlier-ordered links intact).
 */
export function sanitizeDomainVassalLinks(domains: readonly DomainRecord[]): DomainRecord[] {
  const validIds = new Set(domains.map((d) => d.id));
  const working = domains.map((d) => ({ ...d }));
  const byId = new Map(working.map((d) => [d.id, d]));

  for (const dom of working) {
    if (!dom.liegeDomainId) continue;
    if (!validIds.has(dom.liegeDomainId) || dom.liegeDomainId === dom.id) {
      delete dom.liegeDomainId;
      continue;
    }
    // Check if walking ancestors hits dom.id or a cycle
    const seen = new Set<string>([dom.id]);
    let curr: string | null | undefined = dom.liegeDomainId;
    let cyclic = false;
    while (curr) {
      if (seen.has(curr)) {
        cyclic = true;
        break;
      }
      seen.add(curr);
      curr = byId.get(curr)?.liegeDomainId ?? null;
    }
    if (cyclic) {
      delete dom.liegeDomainId;
    }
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
  return DOMAIN_COLOR_PALETTE[existingRulers.length % DOMAIN_COLOR_PALETTE.length];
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
  liegeCharismaMod: number;
  bloodOfAncientKingsMod: number;
  ceremonialOfficeMod: number;
  liegeCustomMod: number;
  /** Optional GM opt-in penalty when an Elven vassal serves a Human overlord (default 0 / OFF). */
  elvenUnderHumanMod: number;
  elvenUnderHumanApplicable: boolean;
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
  politicsRules?: PoliticsRulesConfig;
}): VassalLoyaltyBreakdown {
  const {
    vassalDomain,
    liegeDomain,
    vassalRuler,
    liegeRuler,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const rel = vassalDomain.vassalageRelationship ?? 'henchman';
  const baseRelationshipMod = rel === 'henchman' ? 0 : rel === 'non_henchman' ? -2 : -4;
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

  const rawTotal =
    baseRelationshipMod +
    liegeCharismaMod +
    bloodOfAncientKingsMod +
    ceremonialOfficeMod +
    liegeCustomMod +
    elvenUnderHumanMod;
  const effectiveLoyalty = Math.max(-4, Math.min(4, rawTotal));

  const parts: string[] = [`Base ${baseRelationshipMod >= 0 ? '+' : ''}${baseRelationshipMod}`];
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
  const formulaSummary = `${parts.join(' ')} = ${effectiveLoyalty >= 0 ? '+' : ''}${effectiveLoyalty}${
    rawTotal !== effectiveLoyalty ? ` (raw ${rawTotal >= 0 ? '+' : ''}${rawTotal}, clamped ±4)` : ''
  }`;

  return {
    baseRelationshipMod,
    liegeCharismaMod,
    bloodOfAncientKingsMod,
    ceremonialOfficeMod,
    liegeCustomMod,
    elvenUnderHumanMod,
    elvenUnderHumanApplicable,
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
  additionalGarrisonMod: number;
  alignmentMod: number;
  clanholdOverlordMod: number;
  rulerCustomMod: number;
  /** Stage 8 C1028 freedom morale modifier (+0 / +1 / +2, or 0 if undefined). */
  freedomMoraleMod: number;
  /** ACKS II RR pp. 347–348 Base Morale before C1028 freedom modifier. */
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
 * Computes inspectable Base Domain Morale preview per ACKS II RR pp. 347–348, 354
 * plus Stage 8 C1028 Freedom Morale (+0/+1/+2).
 */
export function evaluateDomainBaseMorale(params: {
  domain: DomainRecord;
  ruler: RulerCharacterRecord | null;
  liegeDomain: DomainRecord | null;
  /** True if any ancestor liege up to the sovereign is a Barbarian Clanhold (falls back to direct liegeDomain). */
  hasBarbarianOverlord?: boolean;
  monthlyDomainIncomeGp: number;
  totalStrongholdValueGp: number;
  minimumStrongholdValueGp: number;
  garrisonRateGp: number;
  freedomMoraleMod: number | null;
  politicsRules?: PoliticsRulesConfig;
}): DomainBaseMoraleBreakdown {
  const {
    domain,
    ruler,
    liegeDomain,
    hasBarbarianOverlord,
    monthlyDomainIncomeGp,
    totalStrongholdValueGp,
    minimumStrongholdValueGp,
    garrisonRateGp,
    freedomMoraleMod,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const domainType = getEffectiveDomainType(domain);
  const effectiveClass: DomainClassification =
    domainType === 'barbarian' ? 'outlands' : domain.classification;

  const rulerCharismaMod = ruler
    ? getCharismaModifier(ruler.charisma, ruler.charismaModOverride)
    : 0;
  const personalAuthorityMod = ruler
    ? computePersonalAuthorityModifier(ruler.level, monthlyDomainIncomeGp)
    : 0;
  const leadershipMod = ruler?.proficiencies.leadership ? 1 : 0;

  // RR p. 348 Insufficient Stronghold: -1 if >= 1/2 min, -2 if >= 1/4 min, -3 if < 1/4 min
  let strongholdMod = 0;
  if (minimumStrongholdValueGp > 0 && totalStrongholdValueGp < minimumStrongholdValueGp) {
    const ratio = totalStrongholdValueGp / minimumStrongholdValueGp;
    if (ratio >= 0.5) strongholdMod = -1;
    else if (ratio >= 0.25) strongholdMod = -2;
    else strongholdMod = -3;
  }

  // RR p. 348 Classification & Additional Troops
  const classificationMod =
    effectiveClass === 'outlands' ? -2 : effectiveClass === 'borderlands' ? -1 : 0;
  const extraGarrisonGp = Math.max(0, garrisonRateGp - 2);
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

  // RR p. 354 Ordinary human/demi-human domain subject to Barbarian Clanhold rule: -2 base morale
  const underBarbarianOverlord =
    typeof hasBarbarianOverlord === 'boolean'
      ? hasBarbarianOverlord
      : liegeDomain !== null && getEffectiveDomainType(liegeDomain) === 'barbarian';
  const clanholdOverlordMod =
    politicsRules.enableClanholdOverOrdinaryMoralePenalty &&
    domainType !== 'barbarian' &&
    underBarbarianOverlord
      ? -2
      : 0;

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
    clanholdOverlordMod +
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
  if (additionalGarrisonMod !== 0) parts.push(fmt('Garrison', additionalGarrisonMod));
  if (alignmentMod !== 0) parts.push(fmt('Alignment', alignmentMod));
  if (clanholdOverlordMod !== 0) parts.push('Clanhold Overlord -2');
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
    additionalGarrisonMod,
    alignmentMod,
    clanholdOverlordMod,
    rulerCustomMod,
    freedomMoraleMod: freedomMod,
    acksBaseMorale,
    totalBaseMorale,
    formulaSummary,
  };
}

// ---------------------------------------------------------------------------
// 5. Feudal Realm Hierarchy, Bottom-Up Tribute Flow & Personal Union Summaries
// ---------------------------------------------------------------------------

export interface DomainFeudalDirectMetrics {
  directFamilies: number;
  directSixMileHexes: number;
  directGrossRevenueGp: number;
  directNetIncomeBeforeTributeGp: number;
  /** Optional Barbarian Clanhold compliance check inputs. */
  directRuralFamilies?: number;
  directUrbanFamilies?: number;
  maxUrbanSettlementFamilies?: number;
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
  /** 0 = independent sovereign, 1 = direct vassal of sovereign, 2 = sub-vassal, etc. */
  feudalDepth: number;
  directVassalDomainIds: string[];
  allSubordinateDomainIds: string[];
  /** Total domains in this realm including self (1 + allSubordinateDomainIds.length). */
  totalDomainsInRealm: number;

  // Direct vs. Subordinate Realm Distinction (PROJECT.md §4 & §10)
  directFamilies: number;
  subordinateFamilies: number;
  /** Total families in realm (direct + all subordinates); tribute base per RR pp. 343–344. */
  realmTotalFamilies: number;
  directSixMileHexes: number;
  realmTotalSixMileHexes: number;
  /** Gross economic revenue generated by subordinate vassals (informational only; NOT liege treasury!). */
  subordinateGrossRevenueGp: number;

  // Automatic Feudal Tribute Flow (RR pp. 344, 347)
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

  // Domain-Type Compliance Warnings (e.g. RR p. 353 Barbarian Clanhold limits)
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
 * tribute inefficiency (`RR` p. 347), Noble Title Tiers (`RR` p. 343), and vassal loyalty.
 */
export function computeFeudalRealmNetwork(params: {
  domains: readonly DomainRecord[];
  rulers: readonly RulerCharacterRecord[];
  directMetricsByDomainId: ReadonlyMap<string, DomainFeudalDirectMetrics>;
  politicsRules?: PoliticsRulesConfig;
}): FeudalRealmNetwork {
  const {
    domains,
    rulers,
    directMetricsByDomainId,
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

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
  const visited = new Set<string>();

  const dfs = (id: string, depth: number, sovId: string, ancestorIsBarbarian: boolean) => {
    if (visited.has(id)) return;
    visited.add(id);
    depthById.set(id, depth);
    sovereignById.set(id, sovId);
    hasBarbarianOverlordById.set(id, ancestorIsBarbarian);
    const selfDom = domainById.get(id);
    const nextAncestorBarbarian =
      ancestorIsBarbarian || (selfDom ? getEffectiveDomainType(selfDom) === 'barbarian' : false);
    for (const childId of childrenByLiege.get(id) ?? []) {
      dfs(childId, depth + 1, sovId, nextAncestorBarbarian);
    }
    bottomUpOrder.push(id);
  };

  for (const sovId of sovereignDomainIds) {
    dfs(sovId, 0, sovId, false);
  }
  for (const d of cleanDomains) {
    if (!visited.has(d.id)) {
      dfs(d.id, 0, d.id, false);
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
    let subordinateHexes = 0;
    let subordinateGrossRevenueGp = 0;
    let grossVassalTributeOwedGp = 0;

    for (const childId of directVassalDomainIds) {
      const childNode = byDomainId.get(childId);
      if (!childNode) continue;
      allSubordinateDomainIds.push(childId, ...childNode.allSubordinateDomainIds);
      subordinateFamilies += childNode.realmTotalFamilies;
      subordinateHexes += childNode.realmTotalSixMileHexes;
      const childDirect = directMetricsByDomainId.get(childId);
      subordinateGrossRevenueGp +=
        (childDirect?.directGrossRevenueGp ?? 0) + childNode.subordinateGrossRevenueGp;
      grossVassalTributeOwedGp += childNode.tributePaidToLiegeGp;
    }

    const directFamilies = Math.max(0, direct.directFamilies);
    const realmTotalFamilies = normalizeZero(directFamilies + subordinateFamilies);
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
    let tributePaidToLiegeGp = 0;
    let tributePaidFormula = 'Independent sovereign (no liege tribute)';
    if (liegeDomain) {
      const mode = dom.tributeMode ?? 'rr_formula';
      if (mode === 'exempt') {
        tributePaidToLiegeGp = 0;
        tributePaidFormula = `Exempt from tribute to ${liegeDomain.name}`;
      } else if (mode === 'custom_gp') {
        tributePaidToLiegeGp = Math.max(0, dom.customTributeGp ?? 0);
        tributePaidFormula = `Custom tribute ${tributePaidToLiegeGp.toLocaleString()} gp/mo -> ${liegeDomain.name}`;
      } else {
        tributePaidToLiegeGp = computeRrTributeGp(
          realmTotalFamilies,
          politicsRules.tributeRoundingMode,
        );
        tributePaidFormula = `18 × ${Math.round(realmTotalFamilies).toLocaleString()}^0.6 = ${tributePaidToLiegeGp.toLocaleString()} gp/mo -> ${liegeDomain.name}`;
      }
    }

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
    const vassalLoyalty = liegeDomain
      ? evaluateVassalLoyalty({
          vassalDomain: dom,
          liegeDomain,
          vassalRuler,
          liegeRuler,
          politicsRules,
        })
      : null;

    // Domain-type rules advisories (RR pp. 353–355)
    const warnings: string[] = [];
    if (domainType === 'barbarian') {
      if (dom.classification !== 'outlands') {
        warnings.push(
          'Barbarian Clanholds are always classified as Outlands domains (RR p. 353).',
        );
      }
      const ruralFam = direct.directRuralFamilies ?? 0;
      const urbanFam = direct.directUrbanFamilies ?? 0;
      if (directSixMileHexes > EPS && ruralFam / directSixMileHexes > 125 + EPS) {
        warnings.push(
          `Barbarian Clanhold density (${(ruralFam / directSixMileHexes).toFixed(1)} rural fam/6-mi hex) exceeds RR p. 353 cap of 125 fam/hex.`,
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
      }
    }

    byDomainId.set(id, {
      domainId: id,
      domainType,
      rulerId: dom.rulerId ?? null,
      liegeDomainId: liegeDomain ? liegeDomain.id : null,
      sovereignDomainId: sovereignById.get(id) ?? id,
      hasBarbarianOverlord: hasBarbarianOverlordById.get(id) ?? false,
      feudalDepth: depthById.get(id) ?? 0,
      directVassalDomainIds,
      allSubordinateDomainIds,
      totalDomainsInRealm,
      directFamilies,
      subordinateFamilies: normalizeZero(subordinateFamilies),
      realmTotalFamilies,
      directSixMileHexes,
      realmTotalSixMileHexes,
      subordinateGrossRevenueGp: normalizeZero(subordinateGrossRevenueGp),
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

    // Avoid double-counting subordinate families if a ruler holds both a liege domain AND its vassal domain
    const topHeldDomains = heldDomains.filter((d) => {
      let curr = d.liegeDomainId ?? null;
      while (curr) {
        if (heldSet.has(curr)) return false;
        curr = domainById.get(curr)?.liegeDomainId ?? null;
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

function canonicalEdgeKey(a: Point, b: Point): string {
  const ax = Math.round(a.x * 4);
  const ay = Math.round(a.y * 4);
  const bx = Math.round(b.x * 4);
  const by = Math.round(b.y * 4);
  if (ax < bx || (ax === bx && ay <= by)) {
    return `${ax},${ay}|${bx},${by}`;
  }
  return `${bx},${by}|${ax},${ay}`;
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
        wx: 0,
        wy: 0,
        weight: 0,
      };
      groups.set(groupKey, acc);
    }

    for (const poly of geom.polygons) {
      acc.polygons.push(poly);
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
          const a = poly.vertices[i];
          const b = poly.vertices[(i + 1) % poly.vertices.length];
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
      labelPoint: acc.weight > 0 ? { x: acc.wx / acc.weight, y: acc.wy / acc.weight } : null,
    });
  }
  return out;
}
