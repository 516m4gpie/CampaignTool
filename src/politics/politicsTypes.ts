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
 * - 'dwarven': Dwarven Vault (RR pp. 354–355; underground vault, BtA mining default, heavy infantry militia)
 * - 'elven': Elven Fastness (RR p. 355; natural majesty site, light infantry militia, wildlife harmony)
 *
 * Extensible for future increments (e.g. RR p. 354 Transitional / Semi-Barbarian & RR pp. 355–358 Senate layer).
 */
export type DomainType = 'regular' | 'barbarian' | 'dwarven' | 'elven';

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
      'Always Outlands; capped at 125 peasant fam/6-mi hex; settlements <250 fam (Class VI) and <=12.5% of rural pop; levies clanhold warriors; imposes -2 base morale on ordinary vassal domains.',
    sourceRef: 'RR pp. 353–354',
  },
  {
    id: 'dwarven',
    label: 'Dwarven Vault',
    shortLabel: 'Dwarven',
    mapColor: '#b8823c',
    summary:
      'Underground dwarven stronghold (<=25% above-ground value); calls 2 gp/fam heavy-infantry militia; dwarven garrison required for morale; defaults new mines to BtA dwarven rules.',
    sourceRef: 'RR pp. 354–355; BtA',
  },
  {
    id: 'elven',
    label: 'Elven Fastness',
    shortLabel: 'Elven',
    mapColor: '#4e9a63',
    summary:
      'Harmonious stronghold at a site of natural majesty; calls 2 gp/fam light-infantry militia; elven garrison preserves wildlife harmony (-2 to enemy spies/thieves).',
    sourceRef: 'RR p. 355',
  },
] as const;

export const DOMAIN_TYPE_BY_ID: Record<DomainType, DomainTypeMeta> = Object.fromEntries(
  DOMAIN_TYPE_CATALOG.map((item) => [item.id, item]),
) as Record<DomainType, DomainTypeMeta>;

export function isDomainType(value: unknown): value is DomainType {
  return typeof value === 'string' && value in DOMAIN_TYPE_BY_ID;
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
 * ACKS II RR p. 347 vassal relationship to liege:
 * - 'henchman': Base loyalty 0 (counts against liege's max henchmen = 4 + Cha + Leadership)
 * - 'non_henchman': Base loyalty -2 (RR p. 347; no free extra duty)
 * - 'distant_non_henchman': Base loyalty -4 (outside range of trade of liege's largest urban settlement)
 */
export type VassalageRelationship = 'henchman' | 'non_henchman' | 'distant_non_henchman';

export const VASSALAGE_RELATIONSHIPS: readonly {
  id: VassalageRelationship;
  label: string;
  baseLoyalty: number;
  description: string;
}[] = [
  {
    id: 'henchman',
    label: 'Henchman Vassal (Base Loyalty 0)',
    baseLoyalty: 0,
    description: 'Sworn henchman; counts against liege max henchmen (4 + CHA + Leadership); 1 free duty/mo.',
  },
  {
    id: 'non_henchman',
    label: 'Non-Henchman Vassal (Base Loyalty −2)',
    baseLoyalty: -2,
    description: 'Independent noble/appointee within liege trade range; no free duty without a favor (RR p. 347).',
  },
  {
    id: 'distant_non_henchman',
    label: 'Distant Non-Henchman (Base Loyalty −4)',
    baseLoyalty: -4,
    description: 'Non-henchman vassal outside the range of trade of liege’s largest urban settlement (RR p. 347).',
  },
] as const;

export function isVassalageRelationship(value: unknown): value is VassalageRelationship {
  return (
    value === 'henchman' ||
    value === 'non_henchman' ||
    value === 'distant_non_henchman'
  );
}

/**
 * How a vassal domain's monthly feudal tribute to its liege domain is calculated:
 * - 'rr_formula': ACKS II RR p. 344 formula `18 × realmFamilies^0.6` (rounded per PoliticsRulesConfig)
 * - 'custom_gp': Explicit GM/liege-set monthly tribute gp override (`customTributeGp`)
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

export type TitleCultureSet = 'common' | 'auran' | 'elven' | 'somirean' | 'jutlandic';

export const TITLE_CULTURE_SETS: readonly { id: TitleCultureSet; label: string }[] = [
  { id: 'common', label: 'Common (Baron → Emperor)' },
  { id: 'auran', label: 'Auran Empire (Castellan → Tarkaun)' },
  { id: 'elven', label: 'Argollëan Elven (Taoiseach → Forlámhaí)' },
  { id: 'somirean', label: 'Somirean (Jagir → Maharaja)' },
  { id: 'jutlandic', label: 'Jutlandic (Thane → High King)' },
] as const;

export function isTitleCultureSet(value: unknown): value is TitleCultureSet {
  return (
    value === 'common' ||
    value === 'auran' ||
    value === 'elven' ||
    value === 'somirean' ||
    value === 'jutlandic'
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

/** ACKS II RR pp. 343, 346 Titles of Nobility & Muster Time Period table. */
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
  /** Cultural naming set for derived Titles of Nobility (RR p. 343). */
  titleCultureSet: TitleCultureSet;
}

export function createDefaultPoliticsRules(): PoliticsRulesConfig {
  return {
    enableElvenUnderHumanLoyaltyPenalty: false,
    elvenUnderHumanLoyaltyPenalty: -2,
    enableClanholdOverOrdinaryMoralePenalty: true,
    enableTributeInefficiency: true,
    tributeRoundingMode: 'nearest_5',
    titleCultureSet: 'common',
  };
}

export const DEFAULT_POLITICS_RULES: Readonly<PoliticsRulesConfig> = createDefaultPoliticsRules();
