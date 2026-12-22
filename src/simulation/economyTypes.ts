import type { HexResolutionMiles, TerrainType } from '../campaign/hexData';
import type { HexSplitAxis } from '../geometry/polygonIntersection';
import type { DomainLevySummary, DwarvenVaultSummary } from '../politics/dwarvenVault';
import type { TributeMode } from '../politics/politicsTypes';

// ---------------------------------------------------------------------------
// 1. Hex Land Value Data & Breakdown Contracts (RULES.md §3.2)
// ---------------------------------------------------------------------------

/**
 * Per-hex Ore / Quarry mode toggle (RULES.md §3.2):
 * - 'bta_mines': By This Axe active -> ore features do NOT modify LV (reserved for Stage 9 mines)
 * - 'jj_lv_bonus': By This Axe inactive -> ore features modify LV per JJ p. 63
 */
export type HexOreMode = 'bta_mines' | 'jj_lv_bonus';

/**
 * Judges Journal p. 63 Ore deposit grade when oreMode === 'jj_lv_bonus':
 * - 'standard': stone / iron / copper / silver-lead -> +1 LV (min 5)
 * - 'precious': gemstones / gold -> +2 LV (min 7)
 */
export type JjOreGrade = 'standard' | 'precious';

/**
 * Sparse per-hex land value settings stored on `HexRecord.landValue`.
 * Absent/null means unrolled default terrain dice, oreMode = 'bta_mines',
 * improvementBonus = 0, and no GM override.
 */
export interface HexLandValueData {
  /** Base rolled land value from Terrain × River dice (null = unrolled). */
  baseRoll: number | null;
  /** Formula string recorded when rolled (e.g. '3d3', '2d3+3', '2d4', '2d3'). */
  rolledFormula?: string | null;
  /** Per-hex Ore / Quarry mode (default 'bta_mines'). */
  oreMode: HexOreMode;
  /**
   * Optional explicit JJ p. 63 ore grade when `oreMode === 'jj_lv_bonus'`.
   * When null/undefined, auto-inferred from valuable:ore feature names/notes (gold/gem -> precious, else standard).
   */
  jjOreGrade?: JjOreGrade | null;
  /** Land improvement bonus 0..3 gp (+1 per 25,000 gp invested, max LV 9; RR p. 341, BtA p. 183). */
  improvementBonus: number;
  /** Non-destructive GM override for effective land value (null = use computed effectiveLV). */
  landValueOverride: number | null;
}

export function createDefaultHexLandValueData(): HexLandValueData {
  return {
    baseRoll: null,
    rolledFormula: null,
    oreMode: 'bta_mines',
    jjOreGrade: null,
    improvementBonus: 0,
    landValueOverride: null,
  };
}

export function hasNonEmptyLandValue(lv: HexLandValueData | null | undefined): boolean {
  if (!lv) return false;
  return (
    lv.baseRoll !== null ||
    lv.oreMode !== 'bta_mines' ||
    (lv.jjOreGrade !== null && lv.jjOreGrade !== undefined) ||
    lv.improvementBonus !== 0 ||
    lv.landValueOverride !== null
  );
}

export interface TerrainLandValueDice {
  count: number;
  sides: number;
  bonus: number;
  label: string;
  min: number;
  max: number;
  expected: number;
  isRiverOverride: boolean;
}

/**
 * Returns the C1028 Terrain × River Land Value dice specification (RULES.md §3.2; BtA p. 177).
 * - `water`: `null` (0 gp/fam)
 * - Any non-water terrain + `hasRiver`: `2d3+3` (overrides base terrain dice)
 * - `farmland | plains | forest | dense_forest | scrubland` (or unset + `civilized`): `3d3`
 * - `hills | jungle | marsh`: `2d4`
 * - `wasteland | desert | mountains | tundra`: `2d3`
 * - Unset (`terrain === null && !hasRiver && !civilized`): `null`
 */
export function getTerrainLandValueDice(
  terrain: TerrainType | null,
  hasRiver: boolean,
  civilized = false,
): TerrainLandValueDice | null {
  if (terrain === 'water') {
    return null;
  }

  if (hasRiver) {
    return {
      count: 2,
      sides: 3,
      bonus: 3,
      label: '2d3+3',
      min: 5,
      max: 9,
      expected: 7,
      isRiverOverride: true,
    };
  }

  if (terrain === null) {
    if (civilized) {
      return {
        count: 3,
        sides: 3,
        bonus: 0,
        label: '3d3',
        min: 3,
        max: 9,
        expected: 6,
        isRiverOverride: false,
      };
    }
    return null;
  }

  switch (terrain) {
    case 'farmland':
    case 'plains':
    case 'forest':
    case 'dense_forest':
    case 'scrubland':
      return {
        count: 3,
        sides: 3,
        bonus: 0,
        label: '3d3',
        min: 3,
        max: 9,
        expected: 6,
        isRiverOverride: false,
      };

    case 'hills':
    case 'jungle':
    case 'marsh':
      return {
        count: 2,
        sides: 4,
        bonus: 0,
        label: '2d4',
        min: 2,
        max: 8,
        expected: 5,
        isRiverOverride: false,
      };

    case 'wasteland':
    case 'desert':
    case 'mountains':
    case 'tundra':
      return {
        count: 2,
        sides: 3,
        bonus: 0,
        label: '2d3',
        min: 2,
        max: 6,
        expected: 4,
        isRiverOverride: false,
      };
  }
}

export interface HexLandValueBreakdown {
  /** Terrain × River dice spec, or null for water / completely unset non-civilized hexes. */
  dice: TerrainLandValueDice | null;
  /** Human-readable dice formula (e.g. '2d3+3', '3d3', '2d4', '2d3', '0 (Water)'). */
  diceFormula: string;
  /** True when `hasRiver` overrode the terrain's base dice to 2d3+3 (RULES.md §3.2). */
  isRiverOverride: boolean;
  /** True when `baseRoll` has been explicitly rolled; false when using expected terrain mean. */
  isRolled: boolean;
  /** Base land value before feature & improvement modifiers (rolled or expected default). */
  baseValue: number;
  /** Number of `dangerous:wasteland` GeoFeatureRecords in this hex. */
  wastelandCount: number;
  /** Effective negative LV delta from wasteland features (<= 0; respects min 3 floor). */
  wastelandPenalty: number;
  /** Active per-hex Ore / Quarry mode. */
  oreMode: HexOreMode;
  /** Number of `valuable:ore` GeoFeatureRecords in this hex. */
  oreFeatureCount: number;
  /** Effective ore grade when oreMode === 'jj_lv_bonus' and oreFeatureCount > 0. */
  oreGrade: JjOreGrade | null;
  /** Configured per-hex JJ ore grade setting (null = 'auto'), preserving inheritance accurately. */
  jjOreGradeSetting: JjOreGrade | null;
  /** Effective positive LV delta from JJ p. 63 ore bonus (>= 0). */
  oreBonus: number;
  /** Raw improvement bonus requested (0..3). */
  improvementBonusRequested: number;
  /** Effective LV delta from land improvement (capped so LV never exceeds 9). */
  improvementBonusApplied: number;
  /** Computed effective LV before GM override. */
  computedLV: number;
  /** Final effective LV used in revenue calculations (equals landValueOverride when set). */
  effectiveLV: number;
  /** True when non-destructive GM `landValueOverride` is active. */
  isOverridden: boolean;
  /** True when land value data was inherited from a coarser resolution layer. */
  isInherited: boolean;
  /** Concise inspectable formula summary string. */
  formulaSummary: string;
  /** ACKS II / C1028 source citation. */
  sourceRef: string;
}

// ---------------------------------------------------------------------------
// 2. Domain Fiscal Settings & Domain Monopolies (DomainRecord.fiscal)
// ---------------------------------------------------------------------------

export type DomainMonopolyTier = 'common' | 'generic' | 'precious' | 'custom';

export type DomainMonopolyScope = 'personal_domain' | 'whole_realm';

export interface DomainMonopolyTierMeta {
  id: DomainMonopolyTier;
  label: string;
  shortLabel: string;
  defaultRateGp: number;
}

/**
 * Community homebrew presets for generic Charters of Monopoly (Helgeran):
 * - Common Merchandise: 0.17 gp / urban family / month
 * - Generic Merchandise: 0.31 gp / urban family / month
 * - Precious Merchandise: 0.64 gp / urban family / month
 * - Custom: GM-specified gp / urban family / month
 */
export const DOMAIN_MONOPOLY_TIER_CATALOG: readonly DomainMonopolyTierMeta[] = [
  { id: 'common', label: 'Common Merchandise', shortLabel: 'Common', defaultRateGp: 0.17 },
  { id: 'generic', label: 'Generic Merchandise', shortLabel: 'Generic', defaultRateGp: 0.31 },
  { id: 'precious', label: 'Precious Merchandise', shortLabel: 'Precious', defaultRateGp: 0.64 },
  { id: 'custom', label: 'Custom Rate', shortLabel: 'Custom', defaultRateGp: 0 },
] as const;

export const DOMAIN_MONOPOLY_TIER_BY_ID: Record<DomainMonopolyTier, DomainMonopolyTierMeta> =
  Object.fromEntries(
    DOMAIN_MONOPOLY_TIER_CATALOG.map((item) => [item.id, item]),
  ) as Record<DomainMonopolyTier, DomainMonopolyTierMeta>;

export function isDomainMonopolyTier(value: unknown): value is DomainMonopolyTier {
  return typeof value === 'string' && Object.hasOwn(DOMAIN_MONOPOLY_TIER_BY_ID, value);
}

export function isDomainMonopolyScope(value: unknown): value is DomainMonopolyScope {
  return value === 'personal_domain' || value === 'whole_realm';
}

export interface DomainMonopolyRecord {
  /** Stable identifier for this charter within the domain. */
  id: string;
  /** Merchandise or charter label (e.g. "Salt", "Gems"). */
  name: string;
  /** Preset tier: 'common' (0.17), 'generic' (0.31), 'precious' (0.64), or 'custom'. */
  tier: DomainMonopolyTier;
  /** Monthly revenue rate in gp per qualifying urban family. */
  ratePerFamilyGp: number;
  /** Scope: 'personal_domain' (direct domain only) or 'whole_realm' (direct + subordinate vassals). */
  scope: DomainMonopolyScope;
  /** Optional: when true, qualifying Free Cities within scope are included (default false). */
  includeFreeCities: boolean;
  /** Optional GM notes describing the charter, grantor, or terms. */
  notes: string;
}

export function createDefaultDomainMonopolyRecord(
  overrides: Partial<DomainMonopolyRecord> & { id: string },
): DomainMonopolyRecord {
  const tier: DomainMonopolyTier = isDomainMonopolyTier(overrides.tier)
    ? overrides.tier
    : 'common';
  const defaultRate = DOMAIN_MONOPOLY_TIER_BY_ID[tier].defaultRateGp;
  const ratePerFamilyGp =
    typeof overrides.ratePerFamilyGp === 'number' && Number.isFinite(overrides.ratePerFamilyGp)
      ? Math.max(0, overrides.ratePerFamilyGp)
      : defaultRate;
  return {
    id: overrides.id,
    name: typeof overrides.name === 'string' ? overrides.name : '',
    tier,
    ratePerFamilyGp,
    scope: isDomainMonopolyScope(overrides.scope) ? overrides.scope : 'personal_domain',
    includeFreeCities: overrides.includeFreeCities === true,
    notes: typeof overrides.notes === 'string' ? overrides.notes : '',
  };
}

export interface DomainFiscalSettings {
  /** Monthly tax per rural peasant family in gp (default 2, ACKS II RR p. 341). */
  ruralTaxRateGp: number;
  /** Default monthly tax per urban family in gp unless overridden per settlement (default 2, RR p. 352). */
  defaultUrbanTaxRateGp: number;
  /** Monthly liturgy expense per eligible family in gp (default 1, RR p. 342). */
  liturgyRateGp: number;
  /** Monthly tithe expense per eligible family in gp (default 1, RR p. 342). */
  titheRateGp: number;
  /** Monthly upkeep & maintenance per eligible family in gp (default 1, RR p. 342). */
  upkeepRateGp: number;
  /** Monthly garrison expense per total family in gp (default 2, RR p. 341). */
  garrisonRateGp: number;
  /**
   * Optional stronghold value in gp (default 0).
   * When > 0, adds 0.5% / month (0.005 × strongholdValueGp) to Upkeep & Maintenance.
   * Note: ACKS II RR p. 342 models landed stronghold maintenance via 1 gp/family while
   * RR p. 338 tracks Minimum Stronghold Value (15k Civilized / 22.5k Borderlands / 30k Outlands per 6-mi hex).
   */
  strongholdValueGp: number;
  /**
   * When true, assumes the domain's RR p. 338 minimum stronghold value has been built:
   * clears the Insufficient Stronghold morale penalty and benchmark shortfall WITHOUT
   * adding extra 0.5%/mo stronghold maintenance (per RR p. 342, landed stronghold upkeep
   * is already covered by 1 gp/family). Defaults to false / omitted.
   */
  assumeMinimumStrongholdBuilt?: boolean;
  /** External / off-map monthly tribute received in gp (additive with in-realm vassal tribute, default 0). */
  manualTributeReceivedGp: number;
  /** External / off-map monthly tribute paid in gp (additive with in-realm liege tribute, default 0). */
  manualTributePaidGp: number;
  /** Manual monthly mining labor revenue in gp (Stage 9 medieval mining placeholder, default 0). */
  manualMiningRevenueGp: number;
  /**
   * Optional list of domain-level monopoly charters (e.g. Salt 0.17, Gems 0.64 gp/urban fam/mo).
   * Additive alongside any per-settlement local `monopolyRatePerFamilyGp` overrides.
   */
  monopolies?: DomainMonopolyRecord[];
}

export function createDefaultDomainFiscalSettings(): DomainFiscalSettings {
  return {
    ruralTaxRateGp: 2,
    defaultUrbanTaxRateGp: 2,
    liturgyRateGp: 1,
    titheRateGp: 1,
    upkeepRateGp: 1,
    garrisonRateGp: 2,
    strongholdValueGp: 0,
    manualTributeReceivedGp: 0,
    manualTributePaidGp: 0,
    manualMiningRevenueGp: 0,
  };
}

export const DEFAULT_DOMAIN_FISCAL_SETTINGS: Readonly<DomainFiscalSettings> =
  createDefaultDomainFiscalSettings();

/** Monthly stronghold maintenance fraction when strongholdValueGp > 0 (0.5% / month). */
export const STRONGHOLD_MAINTENANCE_RATE_MONTHLY = 0.005;

/**
 * ACKS II Revised Rulebook pp. 338–339 Minimum Stronghold Value per 6-mile hex by domain
 * classification: Civilized 15,000 gp · Borderlands 22,500 gp · Outlands 30,000 gp.
 */
export const MINIMUM_STRONGHOLD_VALUE_PER_6MI_HEX_GP: Readonly<
  Record<'outlands' | 'borderlands' | 'civilized', number>
> = {
  civilized: 15000,
  borderlands: 22500,
  outlands: 30000,
};

/**
 * Computes ACKS II RR p. 338 Minimum Stronghold Value benchmark for a domain's
 * effective 6-mile hex area (scaled proportionally for half-hexes & 3-mi/1-mi enclaves).
 */
export function computeMinimumStrongholdValueGp(
  classification: 'outlands' | 'borderlands' | 'civilized',
  effectiveSixMileHexes: number,
): number {
  if (!Number.isFinite(effectiveSixMileHexes) || effectiveSixMileHexes <= 0) {
    return 0;
  }
  const perHex = MINIMUM_STRONGHOLD_VALUE_PER_6MI_HEX_GP[classification] ?? 15000;
  return Math.round(perHex * effectiveSixMileHexes);
}

// ---------------------------------------------------------------------------
// 3. Domain Fiscal Ledger & Ecclesiastical Side-Readout Contracts
// ---------------------------------------------------------------------------

export interface SerfFreeholderEquivalence {
  ruralFamilies: number;
  secularFamilies: number;
  churchFamilies: number;
  /** N_serf_eq = N_sec_full + (2/3)*N_sec_2/3 + (1/3)*N_sec_1/3. */
  serfEquivalent: number;
  /** N_free_eq = (1/3)*N_sec_2/3 + (2/3)*N_sec_1/3 + N_sec_free + N_church. */
  freeholderEquivalent: number;
}

export interface SettlementFiscalLineItem {
  settlementId: string;
  name: string;
  urbanFamilies: number;
  isFreeCity: boolean;
  isFortified: boolean;
  /** Per-settlement stronghold construction value in gp (0 when unset). */
  strongholdValueGp: number;
  effectiveMarketClass: string;
  effectiveUrbanTaxRateGp: number;
  isCustomUrbanTaxRate: boolean;
  effectiveTradeRateGp: number;
  baseTradeRateGp: number;
  racialTradeBonusGp: number;
  /** RR p. 354: True when a Transitional domain capped this settlement's trade revenue at 1 gp/family. */
  transitionalTradeCapped?: boolean;
  monopolyRatePerFamilyGp: number;
  monopolyNotes: string;
  selfPaidLiturgies: boolean;
  serviceRevenueGp: number;
  taxRevenueGp: number;
  tradeRevenueGp: number;
  monopolyRevenueGp: number;
  grossRevenueGp: number;
  garrisonExpenseGp: number;
  liturgyExpenseGp: number;
  titheExpenseGp: number;
  upkeepExpenseGp: number;
  totalExpensesGp: number;
  netContributionGp: number;
}

export interface DomainMonopolyLineItem {
  monopolyId: string;
  name: string;
  tier: DomainMonopolyTier;
  ratePerFamilyGp: number;
  scope: DomainMonopolyScope;
  includeFreeCities: boolean;
  /** Qualifying non-Free-City urban families in the charter holder's personal domain. */
  directUrbanFamilies: number;
  /** Qualifying non-Free-City urban families in subordinate vassal domains (0 when scope === 'personal_domain'). */
  subordinateUrbanFamilies: number;
  /** Qualifying Free City urban families included when includeFreeCities === true (0 otherwise). */
  freeCityUrbanFamilies: number;
  /** Total qualifying urban families taxed by this monopoly charter. */
  totalUrbanFamilies: number;
  /** Monthly monopoly revenue in gp (totalUrbanFamilies × ratePerFamilyGp). */
  monthlyRevenueGp: number;
  notes: string;
  formulaSummary: string;
}

export interface HexRuralFiscalContribution {
  resolution: HexResolutionMiles;
  cellKey: string;
  areaFraction: number;
  effectiveLV: number;
  ruralFamilies: number;
  minerFamilies: number;
  serfEquivalent: number;
  freeholderEquivalent: number;
  churchFamilies: number;
  churchSerfEquivalent: number;
  ruralLandRevenueGp: number;
  churchEstateRevenueGp: number;
  freeholderXpAdjustmentGp: number;
}

export interface DomainFiscalLedger {
  domainId: string;
  fiscal: DomainFiscalSettings;

  // Family bases (zero double-counting: ruralFamilies === serfEquivalent + freeholderEquivalent)
  ruralFamilies: number;
  secularRuralFamilies: number;
  churchRuralFamilies: number;
  serfEquivalent: number;
  freeholderEquivalent: number;
  /** Included (non-free-city) urban families belonging directly to this domain. */
  urbanFamilies: number;
  /** Urban families eligible for fiscal calculations, excluding unfortified hamlets below 75. */
  fiscalUrbanFamilies: number;
  /** Standard rates apply to these bases. Mine records contribute their own charter charges. */
  garrisonBaseFamilies: number;
  liturgyBaseFamilies: number;
  titheBaseFamilies: number;
  miningGarrisonExpenseGp: number;
  miningLiturgyExpenseGp: number;
  miningTitheExpenseGp: number;
  /** Urban families in non-free-city settlements where selfPaidLiturgies === false. */
  domainPaidLiturgyUrbanFamilies: number;
  /** Free miner families across the domain's hexes (Stage 9 hook). */
  minerFamilies: number;
  /** Total direct domain families = rural + included urban + miners (unfortified <75 hamlets are excluded from fiscal garrison/tribute bases). */
  totalFamilies: number;
  /** Weighted average effective LV across serf-equivalent families before Transitional half-LV discount (null if serfEquivalent === 0). */
  weightedAverageLV: number | null;
  /** RR p. 354: Rural families exceeding 125/6-mi hex in a Transitional domain (0 for non-transitional). */
  transitionalExcessRuralFamilies?: number;
  /** RR p. 354: Monthly land revenue reduction (gp/mo) from halving LV on transitional excess families. */
  transitionalHalfLandRevDiscountGp?: number;

  // Secular Revenue (gp/mo)
  ruralLandRevenueGp: number;
  manualMiningRevenueGp: number;
  landRevenueGp: number;
  /** Stage 9 total secular gross revenue from MineRecord entities (territorial + regalian + secular Erbkux). */
  miningRevenueGp: number;
  /** Crown Bergregal (Zehnt + Mint Preemption) portion of miningRevenueGp received by this domain. */
  miningRegalianRevenueGp: number;
  /** Secular Surface Owner Erbkux / Quarry Gale portion of miningRevenueGp received by this domain. */
  miningErbkuxRevenueGp: number;
  ruralServiceRevenueGp: number;
  urbanServiceRevenueGp: number;
  serviceRevenueGp: number;
  ruralTaxRevenueGp: number;
  urbanTaxRevenueGp: number;
  taxRevenueGp: number;
  tradeRevenueGp: number;
  /** Monthly revenue from per-settlement local monopolyRatePerFamilyGp overrides. */
  settlementMonopolyRevenueGp: number;
  /** Monthly revenue from domain-level monopoly charters (DomainFiscalSettings.monopolies). */
  domainMonopolyRevenueGp: number;
  /** Combined monthly monopoly revenue = settlementMonopolyRevenueGp + domainMonopolyRevenueGp. */
  monopolyRevenueGp: number;
  /** Stage 7 automatic feudal tribute received from direct vassal domains after RR p. 347 inefficiency. */
  autoTributeReceivedGp: number;
  /** Manual / external tribute received (DomainFiscalSettings.manualTributeReceivedGp). */
  manualTributeReceivedGp: number;
  /** Combined tribute received = autoTributeReceivedGp + manualTributeReceivedGp. */
  tributeReceivedGp: number;
  /** ACKS II RR p. 347 tribute efficiency multiplier (1.00 for <=8 direct vassals). */
  tributeEfficiencyRate: number;
  totalRevenueGp: number;

  // Secular Expenses (gp/mo)
  garrisonExpenseGp: number;
  ruralLiturgyExpenseGp: number;
  urbanLiturgyExpenseGp: number;
  minerLiturgyExpenseGp: number;
  liturgyExpenseGp: number;
  titheExpenseGp: number;
  familyUpkeepExpenseGp: number;
  /** Sum of strongholdValueGp across included (non-Free-City) direct settlements. */
  settlementStrongholdValueGp: number;
  /** Standalone / rural domain-level strongholdValueGp (DomainFiscalSettings.strongholdValueGp). */
  domainExtraStrongholdValueGp: number;
  /** Combined stronghold value = settlementStrongholdValueGp + domainExtraStrongholdValueGp (no double-counting). */
  totalStrongholdValueGp: number;
  /** Effective 6-mile hex area of this domain (accounting for half-hexes & finer enclaves). */
  effectiveSixMileHexes: number;
  /** ACKS II RR p. 338 Minimum Stronghold Value benchmark (15k Civ / 22.5k Bord / 30k Out × effectiveSixMileHexes). */
  minimumStrongholdValueGp: number;
  /** True when the domain assumes its minimum stronghold is built (clears morale penalty & shortfall without extra 0.5%/mo upkeep). */
  assumeMinimumStrongholdBuilt: boolean;
  /** Effective benchmark delta (>= 0 meets RR p. 338 benchmark; never negative when assumeMinimumStrongholdBuilt is true). */
  strongholdBenchmarkDeltaGp: number;
  strongholdMaintenanceGp: number;
  upkeepExpenseGp: number;
  /** True when this domain is a vassal of another domain in the feudal network. */
  hasLiege: boolean;
  /** Effective feudal tribute mode ('rr_formula' | 'custom_gp' | 'exempt'). */
  tributeMode: TributeMode;
  /** ACKS II RR p. 344 reference tribute estimate (18 × realmFiscalFamilies^0.6), always computed for vassals. */
  rrBenchmarkTributeGp: number;
  /** Signed difference between feudal tribute paid and RR p. 344 benchmark (paid − benchmark). */
  tributeDeltaFromBenchmarkGp: number;
  /** Percentage deviation from positive RR benchmark ((paid − benchmark) / benchmark × 100), or null. */
  tributeDeviationPct: number | null;
  /** GM advisory when negotiated/exempt tribute deviates from RR benchmark by >= configured threshold. */
  tributeDeviationWarning: string | null;
  /** True when the domain switched lieges and its tribute agreement was reset pending renegotiation. */
  tributeNeedsRenegotiation: boolean;
  /** Optional negotiated treaty / tribute terms note stored on DomainRecord. */
  tributeNotes: string;
  /** Stage 7 automatic feudal tribute paid to liege domain (RR p. 344 18×F^0.6 or negotiated override). */
  autoTributePaidGp: number;
  /** External / off-map tribute paid (DomainFiscalSettings.manualTributePaidGp). */
  manualTributePaidGp: number;
  /** Combined tribute paid = autoTributePaidGp + manualTributePaidGp. */
  tributePaidGp: number;
  /** Inspectable formula describing feudal tribute paid to liege. */
  tributePaidFormula: string;
  totalExpensesGp: number;
  totalExpensesExcludingGarrisonGp: number;

  // Net & XP Income (gp/mo)
  netMonthlyIncomeGp: number;
  /** Σ (hex_N_free_eq × (hex_effectiveLV + 4 − (liturgy + tithe + upkeep))) + miningFreeholderXpAdjustmentGp. */
  freeholderXpAdjustmentGp: number;
  /** Stage 9 private Gewerken / Bergsmän surplus add-back (JJ p. 406). */
  miningFreeholderXpAdjustmentGp: number;
  /** Net Monthly Income + freeholderXpAdjustmentGp (JJ p. 406; GM spreadsheet row 29). */
  incomeForXpPurposesGp: number;
  incomeForXpFormulaSummary: string;

  // Ecclesiastical Estates Side-Readout (strictly separate from secular treasury!)
  ecclesiasticalEstates: {
    churchFamilies: number;
    churchSerfEquivalent: number;
    churchFreeholderEquivalent: number;
    /** Stage 9 Church surface-owner Erbkux / Quarry Gale revenue (gp/mo). */
    estimatedMiningErbkuxGp: number;
    /** Estimated landlord revenue = Σ (hex_N_church_serf_eq × (hex_effectiveLV + 4)) + estimatedMiningErbkuxGp. */
    estimatedLandlordRevenueGp: number;
    formulaSummary: string;
  };

  // Inspectable line items
  includedSettlements: SettlementFiscalLineItem[];
  excludedFreeCities: SettlementFiscalLineItem[];
  domainMonopolyContributions: DomainMonopolyLineItem[];
  mineContributions: import('./miningTypes').DomainMineFiscalLineItem[];
  ruralContributions: HexRuralFiscalContribution[];
  /** BtA Ch. 9: Dwarven Vault underground mushroom-farming families (0 for non-dwarven domains). */
  piltgarinFamilies?: number;
  /** BtA Ch. 9: Monthly piltgarin land revenue (4 gp/fam, or 5 gp/fam with experimental mycoculture). */
  piltgarinLandRevenueGp?: number;
  /** RR pp. 341, 355: Automatic trained militia garrison credit (+2 gp/fam for native-garrisoned Dwarven Vaults & Elven Fastnesses). */
  autoMilitiaGarrisonCreditGp?: number;
  /** Pure ACKS II / BtA Ch. 7–9 Dwarven Vault summary (populated only for domainType === 'dwarven'). */
  dwarvenVaultSummary?: DwarvenVaultSummary;
  /** Inspectable RR pp. 341, 353–355, 432–439 domain levy / militia summary across all 5 domain types. */
  levySummary?: DomainLevySummary;
}

// ---------------------------------------------------------------------------
// 4. Thematic Map Overlay Economy Sample (Land Value & Rural Revenue)
// ---------------------------------------------------------------------------

export interface HexOverlayEconomySample {
  effectiveLV: number;
  isRolled: boolean;
  isOverridden: boolean;
  isWater: boolean;
  ruralFamilies: number;
  serfEquivalent: number;
  /** Monthly secular rural revenue = serf_eq × (effectiveLV + 4) + rural × ruralTaxRate. */
  ruralRevenueGp: number;
}

export interface HexOverlayEconomyResult {
  whole: HexOverlayEconomySample;
  halfSplit?: {
    axis: HexSplitAxis;
    negative: HexOverlayEconomySample;
    positive: HexOverlayEconomySample;
  };
}
