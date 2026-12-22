/**
 * Stage 7: Rulers, Titles, Vassalage, Realms & ACKS II Domain Types (RR pp. 18, 108–117, 166–170, 343–355).
 * Pure data contracts and rule tables kept free of circular dependencies.
 */

// ---------------------------------------------------------------------------
// 1. ACKS II Domain Types (RR pp. 353–355)
// ---------------------------------------------------------------------------

/**
 * Primary ACKS II domain types (RR Ch. 7):
 * - 'regular': Ordinary settled/feudal domain (Outlands / Borderlands / Civilized)
 * - 'barbarian': Barbarian Clanhold (RR pp. 353–354; Outlands, max 125 fam/6-mi hex, Class VI <250 urban cap)
 * - 'transitional': Transitional / Semi-Barbarian Domain (RR p. 354; Borderlands/Civilized allowed in realm,
 *   >125 fam/hex at half LV, urban investment halved, trade capped <= 1 gp/fam, no -2 morale on ordinary vassals)
 * - 'dwarven': Dwarven Vault (RR pp. 354–355; underground vault, BtA mining default, heavy infantry militia)
 * - 'elven': Elven Fastness (RR p. 355; natural majesty site, light infantry militia, wildlife harmony)
 */
export type DomainType = 'regular' | 'barbarian' | 'transitional' | 'dwarven' | 'elven';

export interface DomainTypeMeta {
  id: DomainType;
  label: string;
  shortLabel: string;
  mapColor: string;
  summary: string;
  sourceRef: string;
}

export const DOMAIN_TYPE_CATALOG: readonly DomainTypeMeta[] = [
  {
    id: 'regular',
    label: 'Regular Domain',
    shortLabel: 'Regular',
    mapColor: '#3e78b2',
    summary:
      'Standard ACKS II settled/feudal domain (Outlands, Borderlands, or Civilized). Full range of favors, duties, and urban growth.',
    sourceRef: 'RR pp. 338–352',
  },
  {
    id: 'barbarian',
    label: 'Barbarian Clanhold',
    shortLabel: 'Barbarian',
    mapColor: '#b85d3b',
    summary:
      'Always Outlands; capped at 125 peasant fam/6-mi hex; settlements <250 fam (Class VI) and <=12.5% of rural pop (no urban investment growth, no Monopoly Charters); levies clanhold warriors (1/fam, 1/3 vets); imposes -2 base morale on ordinary vassal domains.',
    sourceRef: 'RR pp. 353–354',
  },
  {
    id: 'transitional',
    label: 'Transitional / Semi-Barbarian',
    shortLabel: 'Transitional',
    mapColor: '#c98c42',
    summary:
      'Irrevocable halfway stage from Clanhold to Ordinary (req. >=150 urban fam; 20 yrs to convert): may be Borderlands/Civilized in realm; excess families >125/hex pay half land revenue; urban investment halved (2,000 gp/1d10); trade capped <=1 gp/fam; levies militia/conscripts & no -2 penalty on ordinary vassals.',
    sourceRef: 'RR p. 354',
  },
  {
    id: 'dwarven',
    label: 'Dwarven Vault',
    shortLabel: 'Dwarven',
    mapColor: '#9b6b3c',
    summary:
      'Underground dwarven stronghold (<=25% above-ground value); auto 2 gp/fam heavy-infantry militia credit (0/1/2 gp cash garrison); piltgarin mushroom farming (BtA Ch. 9, LV 4, 1:4 Need-to-Feed); dwarven garrison required for morale; defaults new mines to BtA dwarven rules (no work gangs).',
    sourceRef: 'RR pp. 341, 354–355; BtA Ch. 7–9',
  },
  {
    id: 'elven',
    label: 'Elven Fastness',
    shortLabel: 'Elven',
    mapColor: '#4e9a63',
    summary:
      'Harmonious stronghold at a site of natural majesty; auto 2 gp/fam light-infantry militia credit (0/1/2 gp cash garrison); elven garrison & ruler preserve Animal Friendship (-2 to enemy spies/thieves within 3 mi).',
    sourceRef: 'RR pp. 341, 355; JJ p. 121',
  },
] as const;

export const DOMAIN_TYPE_BY_ID: Record<DomainType, DomainTypeMeta> = Object.fromEntries(
  DOMAIN_TYPE_CATALOG.map((item) => [item.id, item]),
) as Record<DomainType, DomainTypeMeta>;

export function isDomainType(value: unknown): value is DomainType {
  return typeof value === 'string' && Object.hasOwn(DOMAIN_TYPE_BY_ID, value);
}

/**
 * Pure ACKS II / By This Axe (BtA Ch. 7–9, RR pp. 354–355) Dwarven Vault domain configuration.
 * Stored optionally on `DomainRecord.dwarvenVault` (omitted when all fields are default to preserve save parity).
 */
export interface DwarvenVaultConfig {
  /** BtA Ch. 9 (pp. 226–230): Underground mushroom-farming piltgarin families (exempt from surface ag caps; LV 4 gp fixed, +4 service, +2 tax). */
  piltgarinFamilies: number;
  /** BtA pp. 229–230: Experimental mushroom farming (req. >=100 piltgarin & morale >= +1): +1 gp/piltgarin LV (5 gp), -1 Base Morale, monthly mutation check. */
  experimentalMycoculture: boolean;
  /** BtA p. 227: Optional manual override for qualifying forest hexes (null = auto-count owned + adjacent 6-mi forest/dense_forest hexes; 300 farms/forest hex). */
  qualifyingForestHexesOverride: number | null;
  /** BtA p. 177 / RR p. 354: Value of above-ground earth/stone structures (must be <= 25% of total stronghold value). */
  aboveGroundStrongholdValueGp: number;
  /** RR p. 355: True if non-dwarven troops garrison the vault (0 gp morale credit; clears automatic dwarven militia credit). */
  hasNonDwarvenGarrison: boolean;
  /** BtA pp. 194, 212, 227: True when connected by trade route to a non-dwarven realm of >= population (waives Need to Feed cap). */
  hasNonDwarvenFoodTradeRoute: boolean;
}

export function createDefaultDwarvenVaultConfig(): DwarvenVaultConfig {
  return {
    piltgarinFamilies: 0,
    experimentalMycoculture: false,
    qualifyingForestHexesOverride: null,
    aboveGroundStrongholdValueGp: 0,
    hasNonDwarvenGarrison: false,
    hasNonDwarvenFoodTradeRoute: false,
  };
}

export const DEFAULT_DWARVEN_VAULT_CONFIG: Readonly<DwarvenVaultConfig> = Object.freeze(
  createDefaultDwarvenVaultConfig(),
);

export function isDwarvenVaultConfigDefault(
  cfg: DwarvenVaultConfig | null | undefined,
): boolean {
  if (!cfg) return true;
  return (
    cfg.piltgarinFamilies === 0 &&
    !cfg.experimentalMycoculture &&
    cfg.qualifyingForestHexesOverride === null &&
    cfg.aboveGroundStrongholdValueGp === 0 &&
    !cfg.hasNonDwarvenGarrison &&
    !cfg.hasNonDwarvenFoodTradeRoute
  );
}

export function sanitizeDwarvenVaultConfig(raw: unknown): DwarvenVaultConfig | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const piltgarinFamilies =
    typeof obj.piltgarinFamilies === 'number' && Number.isFinite(obj.piltgarinFamilies)
      ? Math.max(0, Math.round(obj.piltgarinFamilies))
      : 0;
  const experimentalMycoculture = obj.experimentalMycoculture === true;
  const qualifyingForestHexesOverride =
    typeof obj.qualifyingForestHexesOverride === 'number' &&
    Number.isFinite(obj.qualifyingForestHexesOverride)
      ? Math.max(0, Math.round(obj.qualifyingForestHexesOverride))
      : null;
  const aboveGroundStrongholdValueGp =
    typeof obj.aboveGroundStrongholdValueGp === 'number' &&
    Number.isFinite(obj.aboveGroundStrongholdValueGp)
      ? Math.max(0, Math.round(obj.aboveGroundStrongholdValueGp))
      : 0;
  const hasNonDwarvenGarrison = obj.hasNonDwarvenGarrison === true;
  const hasNonDwarvenFoodTradeRoute = obj.hasNonDwarvenFoodTradeRoute === true;

  const clean: DwarvenVaultConfig = {
    piltgarinFamilies,
    experimentalMycoculture,
    qualifyingForestHexesOverride,
    aboveGroundStrongholdValueGp,
    hasNonDwarvenGarrison,
    hasNonDwarvenFoodTradeRoute,
  };
  return isDwarvenVaultConfigDefault(clean) ? undefined : clean;
}

// ---------------------------------------------------------------------------
// 2. Ruler Character Types, Attributes & Proficiencies (RR pp. 18, 106–117, 166)
// ---------------------------------------------------------------------------

export type CharacterAlignment = 'lawful' | 'neutral' | 'chaotic';

export const CHARACTER_ALIGNMENTS: readonly { id: CharacterAlignment; label: string }[] = [
  { id: 'lawful', label: 'Lawful' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'chaotic', label: 'Chaotic' },
] as const;

export function isCharacterAlignment(value: unknown): value is CharacterAlignment {
  return value === 'lawful' || value === 'neutral' || value === 'chaotic';
}

export type CharacterRace = 'human' | 'elf' | 'dwarf' | 'halfling' | 'beastman' | 'other';

export const CHARACTER_RACES: readonly { id: CharacterRace; label: string }[] = [
  { id: 'human', label: 'Human' },
  { id: 'elf', label: 'Elf' },
  { id: 'dwarf', label: 'Dwarf' },
  { id: 'halfling', label: 'Halfling' },
  { id: 'beastman', label: 'Beastman' },
  { id: 'other', label: 'Other / Custom' },
] as const;

export function isCharacterRace(value: unknown): value is CharacterRace {
  return (
    value === 'human' ||
    value === 'elf' ||
    value === 'dwarf' ||
    value === 'halfling' ||
    value === 'beastman' ||
    value === 'other'
  );
}

/**
 * ACKS II RR domain-, loyalty-, and realm-relevant character proficiencies & class powers.
 */
export interface RulerProficiencies {
  /** RR p. 114, 347–348: +1 max henchmen/vassals and +1 Base Domain Morale on every domain ruled. */
  leadership: boolean;
  /** RR p. 108: +2 morale to henchmen, mercenaries, and troops. */
  command: boolean;
  /** RR p. 109: +1 reaction rolls when parleying (non-stacking with Intimidation/Seduction). */
  diplomacy: boolean;
  /** RR p. 112: +1 reaction rolls when threatening. */
  intimidation: boolean;
  /** RR p. 117: +1 reaction rolls where applicable. */
  seduction: boolean;
  /** RR p. 115: +1 reaction rolls to impress/intimidate (stacks with Diplomacy/Intimidation/Seduction). */
  mysticAura: boolean;
  /** RR p. 352–353: Enables Inspecting & Overseeing Troop Training (+1 morale). */
  manualOfArms: boolean;
  /** RR p. 166 (Nobiran / lineage power): +1 loyalty score to all henchmen & vassals. */
  bloodOfAncientKings: boolean;
  /** RR p. 115: Ranks 0..3 -> +0..+3 Strategic Ability. */
  militaryStrategyRanks: number;
  /** RR p. 106: Ranks 0..3 -> 10% buy/sell discount & +2/rank negotiation rolls. */
  bargainingRanks: number;
}

export function createDefaultRulerProficiencies(): RulerProficiencies {
  return {
    leadership: false,
    command: false,
    diplomacy: false,
    intimidation: false,
    seduction: false,
    mysticAura: false,
    manualOfArms: false,
    bloodOfAncientKings: false,
    militaryStrategyRanks: 0,
    bargainingRanks: 0,
  };
}

export interface RulerCharacterRecord {
  /** Stable persistent identifier ('rlr-...'). */
  id: string;
  name: string;
  /** Optional honorific / personal style (e.g. 'Duke', 'Baroness', 'High Thane'). */
  honorific: string;
  /** Noble house, clan, or dynasty name. */
  dynasty: string;
  race: CharacterRace;
  customRaceLabel?: string;
  /** ACKS II class name (e.g. 'Fighter', 'Paladin', 'Elven Spellsword', 'Dwarven Vaultguard'). */
  characterClass: string;
  /** ACKS II character class level (0..14). */
  level: number;
  alignment: CharacterAlignment;
  /** Charisma ability score (3..18, RR p. 18). */
  charisma: number;
  /** Optional explicit override for Charisma modifier (-3..+3; null = derived from charisma). */
  charismaModOverride?: number | null;
  proficiencies: RulerProficiencies;
  /** Explicit GM custom bonus to Base Domain Morale on all domains ruled (default 0). */
  customDomainMoraleMod: number;
  /** Explicit GM custom bonus to Loyalty of all direct vassals (default 0). */
  customVassalLoyaltyMod: number;
  /** Explicit GM custom bonus to Max Henchman Vassals (default 0). */
  customMaxVassalsMod: number;
  /** Heraldic color used in the "Political: Rulers (Personal Union)" map mode. */
  color: string;
  tags: string[];
  notes: string;
}

// ---------------------------------------------------------------------------
// 3. Vassalage, Tribute & Titles of Nobility (RR pp. 343–348)
// ---------------------------------------------------------------------------

/**
 * ACKS II RR p. 347 vassal relationship to liege (with C1028 configurable penalties):
 * - 'henchman': Base loyalty 0 (counts against liege's max henchmen = 4 + Cha + Leadership)
 * - 'non_henchman': Base loyalty configured by `PoliticsRulesConfig.nonHenchmanBaseLoyalty` (C1028 default -1; ACKS II RAW -2; 0 for no penalty)
 * - 'distant_non_henchman': `nonHenchmanBaseLoyalty + distantVassalLoyaltyPenalty` (outside range of trade of liege's largest urban settlement, RR p. 347; default -1 + -2 = -3)
 */
export type VassalageRelationship = 'henchman' | 'non_henchman' | 'distant_non_henchman';

export const VASSALAGE_RELATIONSHIPS: readonly {
  id: VassalageRelationship;
  shortLabel: string;
  label: string;
  baseLoyalty: number;
  description: string;
}[] = [
  {
    id: 'henchman',
    shortLabel: 'Henchman Vassal',
    label: 'Henchman Vassal (Base Loyalty 0)',
    baseLoyalty: 0,
    description: 'Sworn henchman; counts against liege max henchmen (4 + CHA + Leadership); 1 free duty/mo.',
  },
  {
    id: 'non_henchman',
    shortLabel: 'Non-Henchman Vassal',
    label: 'Non-Henchman Vassal (Base Loyalty −1)',
    baseLoyalty: -1,
    description: 'Independent noble/appointee within liege trade range; configurable base loyalty (C1028 default −1; ACKS II RAW −2; RR p. 347).',
  },
  {
    id: 'distant_non_henchman',
    shortLabel: 'Distant Non-Henchman',
    label: 'Distant Non-Henchman (Base Loyalty −3)',
    baseLoyalty: -3,
    description: 'Non-henchman vassal outside the range of trade of liege’s largest urban settlement (RR p. 347; base + distance penalty).',
  },
] as const;

export function getVassalageRelationshipBaseLoyalty(
  rel: VassalageRelationship,
  politicsRules?: Pick<PoliticsRulesConfig, 'nonHenchmanBaseLoyalty' | 'distantVassalLoyaltyPenalty'>,
): number {
  if (rel === 'henchman') return 0;
  const nonHenchman = politicsRules?.nonHenchmanBaseLoyalty ?? -1;
  if (rel === 'non_henchman') return nonHenchman;
  const distPenalty = politicsRules?.distantVassalLoyaltyPenalty ?? -2;
  return nonHenchman + distPenalty;
}

export function isVassalageRelationship(value: unknown): value is VassalageRelationship {
  return (
    value === 'henchman' ||
    value === 'non_henchman' ||
    value === 'distant_non_henchman'
  );
}

/**
 * How a vassal domain's monthly feudal tribute to its liege domain is determined:
 * - 'rr_formula': ACKS II RR p. 344 reference estimate `18 × realmFamilies^0.6` (rounded per PoliticsRulesConfig)
 * - 'custom_gp': Negotiated / GM-overridden fixed monthly tribute (`customTributeGp`), insulated from unmeasured population drift
 * - 'exempt': 0 gp monthly tribute (e.g. autonomous march or tributary-free ally)
 */
export type TributeMode = 'rr_formula' | 'custom_gp' | 'exempt';

export function isTributeMode(value: unknown): value is TributeMode {
  return value === 'rr_formula' || value === 'custom_gp' || value === 'exempt';
}

export type NobleTitleTier =
  | 'baron'
  | 'viscount'
  | 'count'
  | 'duke'
  | 'prince'
  | 'king'
  | 'emperor';

export type TitleCultureSet =
  | 'common'
  | 'auran'
  | 'elven'
  | 'somirean'
  | 'jutlandic'
  | 'dwarven';

export const TITLE_CULTURE_SETS: readonly { id: TitleCultureSet; label: string }[] = [
  { id: 'common', label: 'Common (Baron → Emperor)' },
  { id: 'auran', label: 'Auran Empire (Castellan → Tarkaun)' },
  { id: 'elven', label: 'Argollëan Elven (Taoiseach → Forlámhaí)' },
  { id: 'somirean', label: 'Somirean (Jagir → Maharaja)' },
  { id: 'jutlandic', label: 'Jutlandic (Thane → High King)' },
  { id: 'dwarven', label: 'Dwarven Vault (Steward → High King, BtA p. 185)' },
] as const;

export function isTitleCultureSet(value: unknown): value is TitleCultureSet {
  return (
    value === 'common' ||
    value === 'auran' ||
    value === 'elven' ||
    value === 'somirean' ||
    value === 'jutlandic' ||
    value === 'dwarven'
  );
}

export function isNobleTitleTier(value: unknown): value is NobleTitleTier {
  return (
    value === 'baron' ||
    value === 'viscount' ||
    value === 'count' ||
    value === 'duke' ||
    value === 'prince' ||
    value === 'king' ||
    value === 'emperor'
  );
}

export interface NobleTitleTierMeta {
  id: NobleTitleTier;
  rank: number;
  minRealmFamilies: number;
  minDomainsRuled: number;
  typicalPersonalFamilies: number;
  musterTimePeriod: 'Week' | 'Month' | 'Season';
  labels: Record<TitleCultureSet, string>;
}

/** ACKS II RR pp. 343, 346 & BtA p. 185 Titles of Nobility & Muster Time Period table. */
export const NOBLE_TITLE_TIER_CATALOG: readonly NobleTitleTierMeta[] = [
  {
    id: 'baron',
    rank: 1,
    minRealmFamilies: 0,
    minDomainsRuled: 1,
    typicalPersonalFamilies: 160,
    musterTimePeriod: 'Week',
    labels: {
      common: 'Baron',
      auran: 'Castellan',
      elven: 'Taoiseach',
      somirean: 'Jagir',
      jutlandic: 'Thane',
      dwarven: 'Steward',
    },
  },
  {
    id: 'viscount',
    rank: 2,
    minRealmFamilies: 960,
    minDomainsRuled: 5,
    typicalPersonalFamilies: 320,
    musterTimePeriod: 'Week',
    labels: {
      common: 'Viscount',
      auran: 'Tribune',
      elven: 'Tiarna',
      somirean: 'Sardar',
      jutlandic: 'Reeve',
      dwarven: 'Chief',
    },
  },
  {
    id: 'count',
    rank: 3,
    minRealmFamilies: 3600,
    minDomainsRuled: 21,
    typicalPersonalFamilies: 780,
    musterTimePeriod: 'Week',
    labels: {
      common: 'Count',
      auran: 'Legate',
      elven: 'Ard-tiarna',
      somirean: 'Mansab',
      jutlandic: 'Jarl',
      dwarven: 'Lord',
    },
  },
  {
    id: 'duke',
    rank: 4,
    minRealmFamilies: 20000,
    minDomainsRuled: 85,
    typicalPersonalFamilies: 1500,
    musterTimePeriod: 'Month',
    labels: {
      common: 'Duke',
      auran: 'Palatine',
      elven: 'Rí',
      somirean: 'Zammin',
      jutlandic: 'Duke',
      dwarven: 'High Lord',
    },
  },
  {
    id: 'prince',
    rank: 5,
    minRealmFamilies: 87000,
    minDomainsRuled: 341,
    typicalPersonalFamilies: 7500,
    musterTimePeriod: 'Month',
    labels: {
      common: 'Prince',
      auran: 'Prefect',
      elven: 'Rí-ruirech',
      somirean: 'Deshmukh',
      jutlandic: 'Prince',
      dwarven: 'Prince',
    },
  },
  {
    id: 'king',
    rank: 6,
    minRealmFamilies: 364000,
    minDomainsRuled: 1365,
    typicalPersonalFamilies: 12500,
    musterTimePeriod: 'Season',
    labels: {
      common: 'King',
      auran: 'Exarch',
      elven: 'Ard-rí',
      somirean: 'Raja',
      jutlandic: 'King',
      dwarven: 'King',
    },
  },
  {
    id: 'emperor',
    rank: 7,
    minRealmFamilies: 2000000,
    minDomainsRuled: 5461,
    typicalPersonalFamilies: 12500,
    musterTimePeriod: 'Season',
    labels: {
      common: 'Emperor',
      auran: 'Tarkaun',
      elven: 'Forlámhaí',
      somirean: 'Maharaja',
      jutlandic: 'High King',
      dwarven: 'High King',
    },
  },
] as const;

export const NOBLE_TITLE_TIER_BY_ID: Record<NobleTitleTier, NobleTitleTierMeta> = Object.fromEntries(
  NOBLE_TITLE_TIER_CATALOG.map((item) => [item.id, item]),
) as Record<NobleTitleTier, NobleTitleTierMeta>;

// ---------------------------------------------------------------------------
// 4. Campaign-Level Politics Rules Config (Configurable & GM-Adjudicated)
// ---------------------------------------------------------------------------

export interface PoliticsRulesConfig {
  /**
   * C1028 Homebrew (GM Ruling 2026-12-05): Configurable base loyalty for non-henchman vassals.
   * Defaults to -1 (reduced from ACKS II RR p. 347 RAW -2; configurable -4..0, e.g. 0 / -1 / -2).
   */
  nonHenchmanBaseLoyalty: number;
  /**
   * ACKS II RR p. 347: Extra loyalty penalty for non-henchman vassals outside the range of trade
   * of their liege's largest urban settlement (default -2; configurable -4..0).
   */
  distantVassalLoyaltyPenalty: number;
  /**
   * GM Ruling (2026-11-29): Optional negative loyalty modifier when an Elven domain or
   * Elven-ruled vassal serves a Human overlord. OFF by default (explicit opt-in only).
   */
  enableElvenUnderHumanLoyaltyPenalty: boolean;
  /** Magnitude of the optional Elven-under-Human loyalty modifier when enabled (default -2). */
  elvenUnderHumanLoyaltyPenalty: number;
  /**
   * ACKS II RR p. 354: Ordinary (regular/dwarven/elven) domains subject to a Barbarian Clanhold
   * overlord suffer -2 to Base Domain Morale (default true).
   */
  enableClanholdOverOrdinaryMoralePenalty: boolean;
  /** ACKS II RR p. 347: Apply Tribute Inefficiency table when a liege has > 8 direct vassals (default true). */
  enableTributeInefficiency: boolean;
  /** ACKS II RR p. 344: Round `18 × realmFamilies^0.6` to nearest 5 gp (matching RR table) or keep exact. */
  tributeRoundingMode: 'nearest_5' | 'exact';
  /**
   * Default tribute mode applied when a domain newly swears fealty or switches lieges:
   * - 'rr_formula' (default): follow RR p. 344 reference formula until GM locks/overrides
   * - 'custom_gp': automatically lock at the current RR p. 344 estimate upon swearing fealty
   * - 'exempt': start exempt (0 gp/mo)
   */
  defaultVassalTributeMode: TributeMode;
  /**
   * C1028 optional homebrew: apply a stepped vassal loyalty modifier (-2..+2) when a vassal's
   * negotiated/exempt tribute deviates from the RR p. 344 benchmark by >= tributeDeviationThresholdPct.
   * OFF by default; GM advisories/warnings are always exposed regardless of this toggle.
   */
  enableTributeDeviationLoyaltyMod: boolean;
  /** Percentage deviation from RR p. 344 benchmark that triggers a tribute warning & optional loyalty step (5..100, default 25). */
  tributeDeviationThresholdPct: number;
  /** Cultural naming set for derived Titles of Nobility (RR p. 343). */
  titleCultureSet: TitleCultureSet;
}

export function createDefaultPoliticsRules(): PoliticsRulesConfig {
  return {
    nonHenchmanBaseLoyalty: -1,
    distantVassalLoyaltyPenalty: -2,
    enableElvenUnderHumanLoyaltyPenalty: false,
    elvenUnderHumanLoyaltyPenalty: -2,
    enableClanholdOverOrdinaryMoralePenalty: true,
    enableTributeInefficiency: true,
    tributeRoundingMode: 'nearest_5',
    defaultVassalTributeMode: 'rr_formula',
    enableTributeDeviationLoyaltyMod: false,
    tributeDeviationThresholdPct: 25,
    titleCultureSet: 'common',
  };
}

export const DEFAULT_POLITICS_RULES: Readonly<PoliticsRulesConfig> = createDefaultPoliticsRules();

// ---------------------------------------------------------------------------
// 5. Senatorial Republic Governance Layer (ACKS II RR pp. 355–358)
// ---------------------------------------------------------------------------

export interface SenateFactionRecord {
  id: string;
  name: string;
  alignment: CharacterAlignment;
  agenda: string;
  color: string;
}

export interface SenateSenatorRecord {
  id: string;
  name: string;
  /** Optional linked ruler character (RulerCharacterRecord.id). */
  rulerId?: string | null;
  /** Optional linked domain represented by this senator (DomainRecord.id). */
  domainId?: string | null;
  /** Optional faction membership (SenateFactionRecord.id). */
  factionId?: string | null;
  /** Influence votes controlled by this leading senator (RR p. 356). */
  influenceVotes: number;
  /** True when the senator holds a formal Office (RR p. 346 requires a senate seat). */
  isOfficeholder?: boolean;
  /** Freeform or RR p. 357 policy objectives. */
  policyObjectives: string;
  notes: string;
}

export interface DomainSenateConfig {
  /** Whether this domain/realm is governed as a Senatorial Republic (RR p. 355). */
  enabled: boolean;
  /** Deliberative assembly name (e.g. 'Imperial Senate', 'Grand Council', 'Eldermoot'). */
  name: string;
  /** Total seats/votes in the senate (RR p. 356 Size of the Senate table). */
  totalSeats: number;
  /**
   * RR pp. 356, 358: When true, the ruler defied or bypassed the senate; the realm is
   * in dispute and temporarily loses all senatorial republic benefits (+1 morale, 0 base loyalty).
   */
  inDispute: boolean;
  /** Optional campaign year when the senate was established (RR p. 357). */
  establishedYear?: number | null;
  /** Qualification rules for holding a seat (RR pp. 356–357 Requirements of Office). */
  requirementsOfOffice: string;
  factions: SenateFactionRecord[];
  leadingSenators: SenateSenatorRecord[];
  notes: string;
}

export function createDefaultDomainSenateConfig(domainName = ''): DomainSenateConfig {
  return {
    enabled: false,
    name: domainName ? `Senate of ${domainName}` : 'Realm Senate',
    totalSeats: 15,
    inDispute: false,
    establishedYear: null,
    requirementsOfOffice: '',
    factions: [],
    leadingSenators: [],
    notes: '',
  };
}

export interface SenateSizeBracket {
  minRealmFamilies: number;
  maxRealmFamilies: number;
  minSeats: number;
  maxSeats: number;
  label: string;
}

/** ACKS II RR p. 356 Size of the Senate table (continuous family thresholds). */
export const SENATE_SIZE_TABLE: readonly SenateSizeBracket[] = [
  { minRealmFamilies: 0, maxRealmFamilies: 4599, minSeats: 4, maxSeats: 15, label: '< 4,600 fam' },
  { minRealmFamilies: 4600, maxRealmFamilies: 52999, minSeats: 4, maxSeats: 50, label: '4,600 – 52,000 fam' },
  { minRealmFamilies: 53000, maxRealmFamilies: 363999, minSeats: 16, maxSeats: 225, label: '53,000 – 363,000 fam' },
  { minRealmFamilies: 364000, maxRealmFamilies: 1499999, minSeats: 51, maxSeats: 1500, label: '364,000 – 1,499,000 fam' },
  { minRealmFamilies: 1500000, maxRealmFamilies: Number.POSITIVE_INFINITY, minSeats: 225, maxSeats: 6000, label: '1,500,000+ fam' },
] as const;

export interface SenateCharacteristicsTier {
  minSeats: number;
  maxSeats: number;
  /** Minimum senator level = max(1, rulerLevel - rulerLevelDelta). */
  rulerLevelDelta: number;
  leadingSenatorsDice: string;
  influenceVotesDice: string;
  label: string;
}

/** ACKS II RR p. 356 Senate Characteristics table. */
export const SENATE_CHARACTERISTICS_TABLE: readonly SenateCharacteristicsTier[] = [
  { minSeats: 4, maxSeats: 15, rulerLevelDelta: 1, leadingSenatorsDice: '1d4', influenceVotesDice: '2d3', label: '4 – 15 seats' },
  { minSeats: 16, maxSeats: 50, rulerLevelDelta: 3, leadingSenatorsDice: '2d6', influenceVotesDice: '2d6', label: '16 – 50 seats' },
  { minSeats: 51, maxSeats: 225, rulerLevelDelta: 5, leadingSenatorsDice: '2d6+3', influenceVotesDice: '2d6×3', label: '51 – 225 seats' },
  { minSeats: 226, maxSeats: 1500, rulerLevelDelta: 7, leadingSenatorsDice: '3d6+2', influenceVotesDice: '2d10×5', label: '226 – 1,500 seats' },
  { minSeats: 1501, maxSeats: Number.POSITIVE_INFINITY, rulerLevelDelta: 9, leadingSenatorsDice: '4d6+1', influenceVotesDice: '2d10×20', label: '1,501+ seats' },
] as const;

/** ACKS II RR p. 357 Policy Objectives table (1d20). */
export const SENATE_POLICY_OBJECTIVES_TABLE: readonly string[] = [
  'Establish overland trade routes',
  'Establish maritime trade routes',
  'Increase size of army',
  'Decrease size of army',
  'Increase size of navy',
  'Decrease size of navy',
  'Replace realm ruler with new ruler',
  'Preserve current realm ruler',
  'Conquer neighboring realm',
  'Make peace with neighboring realm',
  'Build strongholds on border with neighboring realm',
  'Decrease taxes on peasants in realm',
  'Increase taxes on peasants in realm',
  'Eliminate slavery in realm (institute, if none)',
  'Re-distribute land from nobility to peasants',
  'Support existing faith of the realm',
  'Introduce new faith to the realm',
  'Increase size of urban settlements in personal realm',
  'Increase territory and population of personal realm',
  'Gain monopolies over merchandise in personal realm',
] as const;
