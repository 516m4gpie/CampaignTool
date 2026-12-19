import type { AxialCoord } from '../geometry/hexGrid';

// ---------------------------------------------------------------------------
// 1. Deposit Types & ACKS II / C1028 Calibrated Catalog
//    (docs/HUMAN_MINING_AND_BERGRECHT.md §4.3; BtA pp. 211–221; RULES.md §3.5)
// ---------------------------------------------------------------------------

export type MineDepositType =
  | 'stone_std'
  | 'copper'
  | 'iron'
  | 'stone_prized'
  | 'silver_lead'
  | 'ornamental'
  | 'electrum'
  | 'gold'
  | 'gem_semi'
  | 'rock_salt'
  | 'brilliant';

export type BergregalScope = 'none' | 'lower' | 'upper';

export interface MineDepositMeta {
  id: MineDepositType;
  label: string;
  shortLabel: string;
  color: string;
  /** Legal Bergregal classification: none (surface owner quarry), lower (base metals), upper (precious/salt/gems). */
  bergregalScope: BergregalScope;
  /** True for metals, salt, and gems subject to Crown Bergregal under Tier 3/4 charters. */
  isRegalian: boolean;
  /** True for building-stone quarries outside Bergregal (pay surface owner gale instead of Crown Zehnt). */
  isQuarry: boolean;
  /** True for smelted ores subject to woodland charcoal coppice sustainability limits. */
  isSmelted: boolean;
  /** True for monetary bullion ores subject to Crown Mint Preemption (Silver-Lead, Electrum, Gold). */
  hasMintPreemption: boolean;
  /** True for deep-vein deposits where Seasonal miners incur -2 gp/fam past shallow capacity/reserves. */
  isDeepVein: boolean;
  /** True when Seasonal working is impossible (deep Rock Salt hazard, BtA p. 221). */
  forbidsSeasonal: boolean;
  /** BtA Table 6 Dwarven monthly gross output per family (yearly gross / 2,400). */
  dwarfGrossMonthlyGp: number;
  /** BtA Table 6 Dwarven baseline Labor Revenue gp/family/month. */
  dwarfLrGp: number;
  /** Human full-time household operating cost gp/family/month (6.50 base, 7.25 bulk, 10.25 iron charcoal/finery). */
  humanFtCostGp: number;
  /** Calibrated baseline Human Full-Time Labor Revenue at 0.70x Dwarf Gross (gp/fam/mo). */
  humanFtLrBaseGp: number;
  /** Calibrated baseline Human Seasonal Labor Revenue (gp/fam/mo; 0 for Rock Salt). */
  humanSeasLrBaseGp: number;
  /** Relative despoiling accumulation multiplier (1.0 standard smelting, 0.25 quarries). */
  despoilRateMultiplier: number;
  /** BtA Table 5 base sustainable capacity die sides (for 100 + (1dN - 1)! * 100 human scale, or special salt). */
  capacityDieSides: 3 | 6 | 8;
}

export const MINE_DEPOSIT_CATALOG: readonly MineDepositMeta[] = [
  {
    id: 'stone_std',
    label: 'Stone Quarry (Standard)',
    shortLabel: 'Std Stone',
    color: '#9aa0a8',
    bergregalScope: 'none',
    isRegalian: false,
    isQuarry: true,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: false,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 23.833333333333332,
    dwarfLrGp: 10,
    humanFtCostGp: 7.25,
    humanFtLrBaseGp: 9,
    humanSeasLrBaseGp: 5,
    despoilRateMultiplier: 0.25,
    capacityDieSides: 3,
  },
  {
    id: 'copper',
    label: 'Copper Mine',
    shortLabel: 'Copper',
    color: '#c87544',
    bergregalScope: 'lower',
    isRegalian: true,
    isQuarry: false,
    isSmelted: true,
    hasMintPreemption: false,
    isDeepVein: false,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 23.333333333333332,
    dwarfLrGp: 10,
    humanFtCostGp: 7.25,
    humanFtLrBaseGp: 9,
    humanSeasLrBaseGp: 5,
    despoilRateMultiplier: 1.0,
    capacityDieSides: 3,
  },
  {
    id: 'iron',
    label: 'Iron Mine & Smelter',
    shortLabel: 'Iron',
    color: '#7e8894',
    bergregalScope: 'lower',
    isRegalian: true,
    isQuarry: false,
    isSmelted: true,
    hasMintPreemption: false,
    isDeepVein: false,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 28.125,
    dwarfLrGp: 10,
    humanFtCostGp: 10.25,
    humanFtLrBaseGp: 9,
    humanSeasLrBaseGp: 5,
    despoilRateMultiplier: 1.0,
    capacityDieSides: 3,
  },
  {
    id: 'stone_prized',
    label: 'Stone Quarry (Prized Color)',
    shortLabel: 'Prized Stone',
    color: '#c9b896',
    bergregalScope: 'none',
    isRegalian: false,
    isQuarry: true,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: false,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 25.083333333333332,
    dwarfLrGp: 12,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 11,
    humanSeasLrBaseGp: 6,
    despoilRateMultiplier: 0.25,
    capacityDieSides: 3,
  },
  {
    id: 'silver_lead',
    label: 'Silver-Lead Mine',
    shortLabel: 'Silver-Lead',
    color: '#c6d1dc',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: true,
    hasMintPreemption: true,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 25.0,
    dwarfLrGp: 12,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 11,
    humanSeasLrBaseGp: 5,
    despoilRateMultiplier: 1.0,
    capacityDieSides: 8,
  },
  {
    id: 'ornamental',
    label: 'Ornamental Stone Mine',
    shortLabel: 'Ornamental',
    color: '#7ab0a8',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 25.0,
    dwarfLrGp: 12,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 11,
    humanSeasLrBaseGp: 5,
    despoilRateMultiplier: 0.5,
    capacityDieSides: 6,
  },
  {
    id: 'electrum',
    label: 'Electrum Mine',
    shortLabel: 'Electrum',
    color: '#d9c675',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: true,
    hasMintPreemption: true,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 26.5625,
    dwarfLrGp: 13,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 12,
    humanSeasLrBaseGp: 6,
    despoilRateMultiplier: 1.0,
    capacityDieSides: 3,
  },
  {
    id: 'gold',
    label: 'Gold Mine',
    shortLabel: 'Gold',
    color: '#e6b83c',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: false,
    hasMintPreemption: true,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 27.5,
    dwarfLrGp: 14,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 13,
    humanSeasLrBaseGp: 6,
    despoilRateMultiplier: 0.75,
    capacityDieSides: 3,
  },
  {
    id: 'gem_semi',
    label: 'Semi-Precious Gem Mine',
    shortLabel: 'Gems',
    color: '#a974d1',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 27.5,
    dwarfLrGp: 14,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 13,
    humanSeasLrBaseGp: 6,
    despoilRateMultiplier: 0.5,
    capacityDieSides: 6,
  },
  {
    id: 'rock_salt',
    label: 'Rock Salt Mine',
    shortLabel: 'Rock Salt',
    color: '#e9ecef',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: true,
    forbidsSeasonal: true,
    dwarfGrossMonthlyGp: 27.5,
    dwarfLrGp: 14,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 13,
    humanSeasLrBaseGp: 0,
    despoilRateMultiplier: 0.5,
    capacityDieSides: 3,
  },
  {
    id: 'brilliant',
    label: 'Brilliant / Diamond Mine',
    shortLabel: 'Brilliants',
    color: '#70d6ff',
    bergregalScope: 'upper',
    isRegalian: true,
    isQuarry: false,
    isSmelted: false,
    hasMintPreemption: false,
    isDeepVein: true,
    forbidsSeasonal: false,
    dwarfGrossMonthlyGp: 33.75,
    dwarfLrGp: 20,
    humanFtCostGp: 6.5,
    humanFtLrBaseGp: 17,
    humanSeasLrBaseGp: 8,
    despoilRateMultiplier: 0.5,
    capacityDieSides: 6,
  },
] as const;

export const MINE_DEPOSIT_BY_ID: Record<MineDepositType, MineDepositMeta> = Object.fromEntries(
  MINE_DEPOSIT_CATALOG.map((m) => [m.id, m]),
) as Record<MineDepositType, MineDepositMeta>;

export function isMineDepositType(value: unknown): value is MineDepositType {
  return typeof value === 'string' && Object.hasOwn(MINE_DEPOSIT_BY_ID, value);
}

// ---------------------------------------------------------------------------
// 2. Labor Regimes & Bergrecht Charter Tiers
// ---------------------------------------------------------------------------

export type MineLaborRegime =
  | 'human_seasonal'
  | 'human_full_time'
  | 'dwarf_bta'
  | 'work_gang';

export interface MineLaborRegimeMeta {
  id: MineLaborRegime;
  label: string;
  shortLabel: string;
  description: string;
}

export const MINE_LABOR_REGIME_CATALOG: readonly MineLaborRegimeMeta[] = [
  {
    id: 'human_seasonal',
    label: 'Seasonal Farmer-Miners (Bergsmän)',
    shortLabel: 'Seasonal',
    description:
      '50% upland homestead (food self-sufficient) + off-season mining/charcoal/smelting. Beats full-time human iron/copper on LV 3–6 hexes.',
  },
  {
    id: 'human_full_time',
    label: 'Full-Time Free Miners (Bergknappen)',
    shortLabel: 'Full-Time',
    description:
      'Year-round specialized human mining households (0.70× Dwarf gross, 50% capacity vs. Dwarves, no Deep Delving). Best for deep silver/gold/salt.',
  },
  {
    id: 'dwarf_bta',
    label: 'Dwarven Vault Miners (BtA)',
    shortLabel: 'Dwarven',
    description:
      'Baseline By This Axe dwarven craftsmen: 10–20 gp LR, 2× capacity, 0 agricultural cap slots deducted, Deep Delving, and +4 gp improvements.',
  },
  {
    id: 'work_gang',
    label: 'Unfree / Slave Work Gangs (BtA Legacy)',
    shortLabel: 'Work Gangs',
    description:
      'Optional Roman/Chaotic penal work gangs (1 unit = 5 adult slaves = 2.5 peasant slots, BtA Table 6 output, morale penalties per BtA p. 220).',
  },
] as const;

export const MINE_LABOR_REGIME_BY_ID: Record<MineLaborRegime, MineLaborRegimeMeta> =
  Object.fromEntries(
    MINE_LABOR_REGIME_CATALOG.map((r) => [r.id, r]),
  ) as Record<MineLaborRegime, MineLaborRegimeMeta>;

export function isMineLaborRegime(value: unknown): value is MineLaborRegime {
  return typeof value === 'string' && Object.hasOwn(MINE_LABOR_REGIME_BY_ID, value);
}

export type BergrechtCharterTier = 1 | 2 | 3 | 4;

export interface BergrechtCharterMeta {
  tier: BergrechtCharterTier;
  label: string;
  shortLabel: string;
  historicalPrecedent: string;
  startupSummary: string;
  /** Exact integer freedom weight 0..3 for human miners under this charter (RULES.md §3.7). */
  freedomWeight: 0 | 1 | 2 | 3;
  description: string;
}

export const BERGRECHT_CHARTER_CATALOG: readonly BergrechtCharterMeta[] = [
  {
    tier: 1,
    label: 'Tier 1: Direct Control (Eigenbetrieb)',
    shortLabel: 'T1 Direct',
    historicalPrecedent: 'Crown/Abbey demesne works; manorial iron pits',
    startupSummary: 'Ruler funds 100% (10k / 2.5k gp)',
    freedomWeight: 0,
    description:
      'Ruler captures 100% of mining surplus and pays full 5 gp/fam expenses; miners count as full serfs (+0 freedom morale).',
  },
  {
    tier: 2,
    label: 'Tier 2: Customary Bergordnung (Bergsmän)',
    shortLabel: 'T2 Bergordnung',
    historicalPrecedent: 'Swedish Bergslagen (1347/1354), Forest of Dean, Mendip',
    startupSummary: '50% Ruler / 50% Miners (Hyttelag)',
    freedomWeight: 2,
    description:
      '1/3 serf status (weight 2, +2 morale if domain avg >= 2/3). Ruler collects tax + 50% mineral share and pays Garrison + 1/3 community expenses.',
  },
  {
    tier: 3,
    label: 'Tier 3: Full Bergfreiheit (128 Kuxe)',
    shortLabel: 'T3 Bergfreiheit',
    historicalPrecedent: 'Freiberg (1168), Iglau (1249), Bohemia (1300), Stannaries (1201)',
    startupSummary: '0 gp Ruler (100% private Gewerken)',
    freedomWeight: 3,
    description:
      'Freeholders (weight 3, +2 morale). Crown collects Zehnt + Mint Preemption; surface owner/Church collects 4/128 Erbkux (or 25% quarry gale); ruler pays Garrison only.',
  },
  {
    tier: 4,
    label: 'Tier 4: Chartered Freie Bergstadt',
    shortLabel: 'T4 Bergstadt',
    historicalPrecedent: 'Kutná Hora, Freiberg, Annaberg, Joachimsthal, Schwaz',
    startupSummary: '0 gp Ruler (Gewerken + Burghers)',
    freedomWeight: 3,
    description:
      'Full Bergfreiheit mine paired with a linked chartered mining town (SettlementRecord). Urban families are tracked on the settlement without double-counting.',
  },
] as const;

export const BERGRECHT_CHARTER_BY_TIER: Record<BergrechtCharterTier, BergrechtCharterMeta> =
  Object.fromEntries(
    BERGRECHT_CHARTER_CATALOG.map((c) => [c.tier, c]),
  ) as Record<BergrechtCharterTier, BergrechtCharterMeta>;

export function isBergrechtCharterTier(value: unknown): value is BergrechtCharterTier {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

// ---------------------------------------------------------------------------
// 3. Campaign-Level MiningRulesConfig (All 7 GM-Ratified Dials, 2026-11-29)
// ---------------------------------------------------------------------------

export type DefaultCharterTierMode = 'split_t2_t3' | 'all_t1';
export type BergregalPresetId = 'saxon_german' | 'bohemian_1300' | 'custom';
export type SeasonalAgCapSlot = 1.0 | 0.5;
export type MineSurfaceOwnerMode = 'territorial_lord' | 'church' | 'custom_domain';

export interface BergregalPresetMeta {
  id: Exclude<BergregalPresetId, 'custom'>;
  label: string;
  zehntRate: number;
  mintPreemptionRate: number;
  erbkuxShare: number;
  description: string;
}

export const BERGREGAL_PRESET_CATALOG: readonly BergregalPresetMeta[] = [
  {
    id: 'saxon_german',
    label: 'Saxon / German Bergrecht (10% Zehnt + 5% Mint)',
    zehntRate: 0.1,
    mintPreemptionRate: 0.05,
    erbkuxShare: 4 / 128,
    description:
      'Classic Freiberg / Agricola model: 10% Zehnt on gross + 5% Mint Preemption on Ag/El/Au + 4/128 Erbkux to surface owner. Keeps Tier 3 Gewerken Silver payback at ~32 mo (~37%/yr, matching ACKS II 1:33 capital ROI).',
  },
  {
    id: 'bohemian_1300',
    label: 'Bohemian Ius Regale Montanorum 1300 (12.5% Urbura + 10% Mint)',
    zehntRate: 0.125,
    mintPreemptionRate: 0.1,
    erbkuxShare: 4 / 128,
    description:
      'Kutná Hora royal treasury model: 12.5% Urbura (1/8 gross) + 10% Mint Preemption on Ag/El/Au + 4/128 Erbkux. Yields ~+1.3 gp/fam/mo more to the Crown on precious metals, but stretches min-cap Gewerken payback to ~54 mo.',
  },
] as const;

export const BERGREGAL_PRESET_BY_ID: Record<
  Exclude<BergregalPresetId, 'custom'>,
  BergregalPresetMeta
> = Object.fromEntries(
  BERGREGAL_PRESET_CATALOG.map((p) => [p.id, p]),
) as Record<Exclude<BergregalPresetId, 'custom'>, BergregalPresetMeta>;

export interface MiningRulesConfig {
  /** GM Ruling #1: Human full-time gross multiplier vs. Dwarven BtA gross (default 0.70). */
  humanGrossMultiplier: number;
  /** Fractional upland homestead share for Seasonal Bergsmän (default 0.50). */
  seasonalFarmShare: number;
  /** GM Ruling #2 (toggleable): Agricultural carrying-capacity slots deducted per Seasonal family (1.0 default | 0.5 dense upland). */
  seasonalAgCapSlot: SeasonalAgCapSlot;
  /** GM Ruling #3: Default charter tier when creating new human mines ('split_t2_t3' default | 'all_t1'). */
  defaultCharterTierMode: DefaultCharterTierMode;
  /** GM Ruling #4 (selectable w/ inline descriptions): Crown Bergregal royalty preset ('saxon_german' default | 'bohemian_1300' | 'custom'). */
  bergregalPreset: BergregalPresetId;
  /** Crown Zehnt / Urbura fraction of gross mineral output (used directly when preset === 'custom', kept synced otherwise). */
  zehntRate: number;
  /** Crown Mint Preemption fraction of gross output on Silver-Lead, Electrum, and Gold. */
  mintPreemptionRate: number;
  /** Surface landowner Erbkux share of post-regalian net labor revenue (default 4/128 = 0.03125). */
  erbkuxShare: number;
  /** Surface landowner quarry gale/lease fraction of net surplus on Tier 3/4 quarries (default 0.25). */
  quarryGaleRate: number;
  /** GM Ruling #5 (toggleable in campaign setup): Apply -50% landlocked Standard Stone (-2 gp Prized) transport friction. */
  enableQuarryTransportFriction: boolean;
  /** Fractional penalty applied to landlocked Standard Stone quarries when friction is enabled (default 0.50). */
  quarryLandlockedPenalty: number;
  /** Flat gp/fam/mo penalty applied to landlocked Prized Stone quarries when friction is enabled (default 2). */
  prizedStoneLandlockedPenaltyGp: number;
  /** GM Ruling #6: Max FT-equivalent smelters sustained indefinitely by managed woodland coppice in forested hexes (default 100 FT / 200 Seasonal). */
  woodlandSustainableCap: number;
  /**
   * GM Ruling #7 (timeline-aware): Whether human water-powered blast furnaces & stamp-mills are unlocked
   * for the campaign timeline (true = +2 gp FT / +1 gp Seasonal; false = +1 gp max for humans).
   * Dwarves in C1028 always have hydraulic/industrial tech unlocked up to +4 gp regardless of this toggle.
   */
  humanHydraulicTechUnlocked: boolean;
  /** Master toggle for optional Bergrecht charters (when false, human mines evaluate under Tier 1 Direct Control). */
  enableBergrechtCharters: boolean;
  /** Master toggle for BtA p. 216 Despoiling / Woodland coppice warnings & tracking. */
  enableDespoiling: boolean;
}

export function createDefaultMiningRules(): MiningRulesConfig {
  return {
    humanGrossMultiplier: 0.7,
    seasonalFarmShare: 0.5,
    seasonalAgCapSlot: 1.0,
    defaultCharterTierMode: 'split_t2_t3',
    bergregalPreset: 'saxon_german',
    zehntRate: 0.1,
    mintPreemptionRate: 0.05,
    erbkuxShare: 4 / 128,
    quarryGaleRate: 0.25,
    enableQuarryTransportFriction: true,
    quarryLandlockedPenalty: 0.5,
    prizedStoneLandlockedPenaltyGp: 2,
    woodlandSustainableCap: 100,
    humanHydraulicTechUnlocked: true,
    enableBergrechtCharters: true,
    enableDespoiling: true,
  };
}

export const DEFAULT_MINING_RULES: Readonly<MiningRulesConfig> = createDefaultMiningRules();

// ---------------------------------------------------------------------------
// 4. Coordinate-Anchored MineRecord (Schema v7, Multiscale-Safe)
// ---------------------------------------------------------------------------

export interface MineRecord {
  /** Stable persistent identifier (prefix 'min-'). */
  id: string;
  name: string;
  /** Authoritative map image X coordinate (px) — switching 6m/3m/1m never splits or duplicates mines. */
  x: number;
  /** Authoritative map image Y coordinate (px). */
  y: number;
  depositType: MineDepositType;
  laborRegime: MineLaborRegime;
  /** Active Bergrecht charter tier (1..4; ignored for Dwarven vaults / slave work gangs). */
  charterTier: BergrechtCharterTier;
  /**
   * Optional explicit domain holding Crown Bergregal rights (Zehnt + Mint Preemption).
   * When null/undefined, defaults to the territorial domain at (x, y).
   */
  regalianDomainId: string | null;
  /**
   * Who owns the surface land for Erbkux (4/128) or Quarry Gale (25%):
   * - 'territorial_lord': splits by enclosing hex's church share s (s -> Church Estate, 1-s -> Territorial Lord)
   * - 'church': 100% routed to Ecclesiastical Estates side-readout
   * - 'custom_domain': 100% routed to surfaceOwnerDomainId
   */
  surfaceOwnerMode: MineSurfaceOwnerMode;
  /** Explicit secular surface-owner domain ID when surfaceOwnerMode === 'custom_domain'. */
  surfaceOwnerDomainId: string | null;
  /** Active mining/quarrying families assigned (or work gangs when laborRegime === 'work_gang'). */
  assignedFamilies: number;
  /** Sustainable capacity in families (BtA Table 5; 50% for humans = 100+ commercial or <= 50 shallow Hyttelag). */
  sustainableCapacity: number;
  /** Remaining mineral reserves in family-months (BtA Table 5). */
  depositReserves: number;
  /** Initial deposit reserves used to determine whether >= 50% remains for shallow-phase seasonal work. */
  initialReserves: number;
  /**
   * Industrial improvement bonus gp/fam/mo (33 gp × Capacity per +1 gp):
   * clamped at runtime to +0..+1 (Seasonal or early-timeline human), +0..+2 (late-medieval human FT), +0..+4 (Dwarven).
   */
  industrialImprovementBonus: number;
  /**
   * Optional explicit shallow-phase override for Seasonal deep-vein deposits:
   * null/undefined = auto from assignedFamilies <= max(50, 0.5*Cap) && depositReserves >= 0.5*initialReserves.
   */
  isShallowPhaseOverride: boolean | null;
  /** Linked urban SettlementRecord ID for Tier 4 Freie Bergstadt charters (optional). */
  linkedSettlementId: string | null;
  /** True when an active Stronghold / Cathedral build is within 24 mi (waives landlocked quarry friction). */
  hasActiveConstructionNearby: boolean;
  /** True when surface owner / abbey denies timber access under Tier 3/4 (-1 gp/fam smelting penalty). */
  timberAccessDenied: boolean;
  /** Non-destructive GM monthly net revenue override in gp/mo (null = use computed formula). */
  manualRevenueOverrideGp: number | null;
  tags: string[];
  notes: string;
}

// ---------------------------------------------------------------------------
// 5. Inspectable Mine Evaluation & Domain Fiscal Line-Item Contracts
// ---------------------------------------------------------------------------

export type WoodlandCoppiceStatus = 'sustainable' | 'despoiling' | 'not_applicable';

export interface MineEvaluationBreakdown {
  mineId: string;
  mineName: string;
  depositType: MineDepositType;
  laborRegime: MineLaborRegime;
  effectiveCharterTier: BergrechtCharterTier;
  assignedFamilies: number;
  hexCoord6mi: AxialCoord;
  effectiveLV: number;
  hexOreMode: 'bta_mines' | 'jj_lv_bonus';

  // Authority routing
  territorialDomainId: string | null;
  regalianDomainId: string | null;
  surfaceOwnerDomainId: string | null;
  churchSurfaceShare: number;

  // Rates & Modifiers
  effectiveFtGrossGp: number;
  effectiveActiveLrGp: number;
  improvementCapGp: number;
  appliedImprovementBonusGp: number;
  isQuarryLandlocked: boolean;
  quarryTransportPenaltyApplied: boolean;
  isShallowPhaseActive: boolean;
  deepVeinPenaltyApplied: boolean;
  timberPenaltyApplied: boolean;
  woodlandCoppiceStatus: WoodlandCoppiceStatus;
  hexSmelterFtEquivTotal: number;
  despoilingMonthlyUnits: number;

  // Demographics & Serfdom integration
  agCapSlotsDeducted: number;
  freedomWeight: 0 | 1 | 2 | 3 | null;
  countsInFreedomMorale: boolean;

  // Per-family & Total Monthly Economics (gp/mo)
  garrisonRateGp: number;
  commExpenseRateGp: number;
  ruralTaxRateGp: number;
  totalEconomicSurplusGp: number;

  // Split Revenue Flows (gp/mo)
  regalianZehntGp: number;
  regalianMintPreemptionGp: number;
  regalianTotalGp: number;
  surfaceErbkuxOrGaleTotalGp: number;
  secularSurfaceErbkuxGp: number;
  churchSurfaceErbkuxGp: number;

  /**
   * Gross revenue collected by the territorial lord directly (excluding regalian/surface portions
   * routed to OTHER domains, and excluding Church Erbkux). When unified, includes regalian + secular Erbkux.
   */
  territorialDirectGrossGp: number;
  territorialGarrisonExpenseGp: number;
  territorialLiturgyExpenseGp: number;
  territorialTitheExpenseGp: number;
  territorialUpkeepExpenseGp: number;
  territorialCommExpenseGp: number;
  territorialTotalExpenseGp: number;
  /** Net monthly cash to the territorial domain (includes regalian/secular Erbkux only if same domain). */
  territorialNetCashGp: number;
  /** Net cash received by an external Crown regalian domain (0 if unified with territorial lord). */
  externalRegalianRevenueGp: number;
  /** Net cash received by an external secular surface-owner domain (0 if unified or church). */
  externalSurfaceRevenueGp: number;

  /** Private surplus retained by miners / Gewerken shareholders (gp/mo). */
  privateGewerkenSurplusGp: number;
  /** JJ p. 406 Campaign XP add-back for freeholder/Gewerken private surplus. */
  freeholderXpAdjustmentGp: number;
  /** Total conserved economic surplus / XP value of the mine (gp/mo). */
  totalXpIncomeGp: number;

  isOverridden: boolean;
  formulaSummary: string;
  warnings: string[];
  sourceRef: string;
}

/** Per-mine line item displayed inside a domain's Stage 10/9 fiscal ledger. */
export interface DomainMineFiscalLineItem {
  mineId: string;
  name: string;
  depositType: MineDepositType;
  depositShortLabel: string;
  laborRegime: MineLaborRegime;
  effectiveCharterTier: BergrechtCharterTier;
  assignedFamilies: number;
  role: 'territorial' | 'regalian_only' | 'surface_only';
  grossRevenueToDomainGp: number;
  regalianShareToDomainGp: number;
  surfaceErbkuxToDomainGp: number;
  expensesToDomainGp: number;
  netCashToDomainGp: number;
  privateGewerkenSurplusGp: number;
  churchErbkuxGp: number;
  xpContributionGp: number;
  warnings: string[];
}
