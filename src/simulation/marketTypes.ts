import type { MarketClass } from '../campaign/worldEntities';

// ---------------------------------------------------------------------------
// 1. ACKS II Merchandise Categories (RR p. 374, p. 380)
// ---------------------------------------------------------------------------

export type CommodityTier = 'common' | 'precious';
export type HarvestCycle = 'year_round' | 'biannual' | 'annual';

export type CommodityId =
  | 'grain_vegetables'
  | 'salt'
  | 'beer_ale'
  | 'pottery'
  | 'common_wood'
  | 'wine_spirits'
  | 'oils_sauces'
  | 'preserved_fish'
  | 'preserved_meat'
  | 'glassware'
  | 'rare_wood'
  | 'common_metal'
  | 'common_furs'
  | 'textiles'
  | 'dye_pigment'
  | 'botanicals'
  | 'clothing'
  | 'tools'
  | 'armor_weapons'
  | 'monster_parts'
  | 'ivory'
  | 'rare_furs'
  | 'spices'
  | 'fine_porcelain'
  | 'precious_metals'
  | 'silk'
  | 'rare_books_art'
  | 'semiprecious_stones'
  | 'gems';

export interface CommodityMeta {
  id: CommodityId;
  name: string;
  shortName: string;
  tier: CommodityTier;
  container: string;
  /** ACKS II base price in gp per stone (RR p. 374). */
  basePriceGp: number;
  /** ACKS II price step in gp per stone (~10% of base price, RR p. 374). */
  priceStepGp: number;
  /** Daily base stones available at Market Impact 1 by Market Class (RR p. 374). */
  baseStonesByClass: Record<MarketClass, number>;
  /** True only for Gems in Class V–VI (RR p. 374*: 0.01 st only if DM >= +2 sell or DM <= -2 buy). */
  gemsLowClassDmGated?: boolean;
  /** RR p. 374 Designer's Note harvest/stock cycle. */
  harvestCycle: HarvestCycle;
  /** Reference continuous urban monthly demand d_g in st / urban family / month (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.2 A1). */
  referenceUrbanDemandStPerFamMo: number;
  /** Price elasticity of demand ε_p for optional C1028 dynamic DM engine. */
  priceElasticity: number;
  /** Default carryover stock in months (Campbell & Ó Gráda / RR p. 374). */
  defaultCarryoverMonths: number;
  /** Inclusive 1d100 roll bounds on RR p. 380 Common Merchandise table (null for precious goods). */
  rr380CommonRange: readonly [number, number] | null;
  /** Inclusive 1d100 roll bounds on RR p. 380 Precious Merchandise table (null for common goods; 100 = 1d4 split). */
  rr380PreciousRange: readonly [number, number] | null;
}

export const COMMODITY_CATALOG: readonly CommodityMeta[] = [
  {
    id: 'grain_vegetables',
    name: 'Grain & vegetables',
    shortName: 'Grain & veg',
    tier: 'common',
    container: 'Bags',
    basePriceGp: 0.12,
    priceStepGp: 0.01,
    baseStonesByClass: { I: 2000, II: 500, III: 250, IV: 60, V: 25, VI: 10 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 1.9,
    priceElasticity: -0.73,
    defaultCarryoverMonths: 5.0,
    rr380CommonRange: [1, 20],
    rr380PreciousRange: null,
  },
  {
    id: 'salt',
    name: 'Salt',
    shortName: 'Salt',
    tier: 'common',
    container: 'Bricks',
    basePriceGp: 0.15,
    priceStepGp: 0.02,
    baseStonesByClass: { I: 1000, II: 250, III: 125, IV: 30, V: 12, VI: 5 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.95,
    priceElasticity: -0.55,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [21, 30],
    rr380PreciousRange: null,
  },
  {
    id: 'beer_ale',
    name: 'Beer & ale',
    shortName: 'Beer & ale',
    tier: 'common',
    container: 'Amphorae',
    basePriceGp: 0.15,
    priceStepGp: 0.02,
    baseStonesByClass: { I: 1000, II: 250, III: 125, IV: 30, V: 12, VI: 5 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.95,
    priceElasticity: -1.0,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [31, 40],
    rr380PreciousRange: null,
  },
  {
    id: 'pottery',
    name: 'Pottery',
    shortName: 'Pottery',
    tier: 'common',
    container: 'Crates',
    basePriceGp: 0.15,
    priceStepGp: 0.02,
    baseStonesByClass: { I: 1000, II: 250, III: 125, IV: 30, V: 12, VI: 5 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.95,
    priceElasticity: -1.1,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [41, 50],
    rr380PreciousRange: null,
  },
  {
    id: 'common_wood',
    name: 'Common wood',
    shortName: 'Common wood',
    tier: 'common',
    container: 'Bundles',
    basePriceGp: 0.17,
    priceStepGp: 0.02,
    baseStonesByClass: { I: 1000, II: 250, III: 125, IV: 30, V: 12, VI: 5 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.95,
    priceElasticity: -0.85,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [51, 60],
    rr380PreciousRange: null,
  },
  {
    id: 'wine_spirits',
    name: 'Wine & spirits',
    shortName: 'Wine & spirits',
    tier: 'common',
    container: 'Amphorae',
    basePriceGp: 0.19,
    priceStepGp: 0.02,
    baseStonesByClass: { I: 1000, II: 250, III: 125, IV: 30, V: 12, VI: 5 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 0.95,
    priceElasticity: -1.15,
    defaultCarryoverMonths: 6.0,
    rr380CommonRange: [61, 70],
    rr380PreciousRange: null,
  },
  {
    id: 'oils_sauces',
    name: 'Oils & sauces',
    shortName: 'Oils & sauces',
    tier: 'common',
    container: 'Amphorae',
    basePriceGp: 0.3,
    priceStepGp: 0.03,
    baseStonesByClass: { I: 500, II: 125, III: 60, IV: 15, V: 6, VI: 3 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 0.465,
    priceElasticity: -0.95,
    defaultCarryoverMonths: 6.0,
    rr380CommonRange: [71, 75],
    rr380PreciousRange: null,
  },
  {
    id: 'preserved_fish',
    name: 'Preserved fish',
    shortName: 'Pres. fish',
    tier: 'common',
    container: 'Amphorae',
    basePriceGp: 0.45,
    priceStepGp: 0.04,
    baseStonesByClass: { I: 500, II: 125, III: 60, IV: 15, V: 6, VI: 3 },
    harvestCycle: 'biannual',
    referenceUrbanDemandStPerFamMo: 0.465,
    priceElasticity: -0.9,
    defaultCarryoverMonths: 3.0,
    rr380CommonRange: [76, 80],
    rr380PreciousRange: null,
  },
  {
    id: 'preserved_meat',
    name: 'Preserved meat',
    shortName: 'Pres. meat',
    tier: 'common',
    container: 'Amphorae',
    basePriceGp: 1.0,
    priceStepGp: 0.1,
    baseStonesByClass: { I: 500, II: 125, III: 60, IV: 15, V: 6, VI: 3 },
    harvestCycle: 'biannual',
    referenceUrbanDemandStPerFamMo: 0.465,
    priceElasticity: -1.05,
    defaultCarryoverMonths: 3.0,
    rr380CommonRange: [81, 84],
    rr380PreciousRange: null,
  },
  {
    id: 'glassware',
    name: 'Glassware',
    shortName: 'Glassware',
    tier: 'common',
    container: 'Crates',
    basePriceGp: 1.5,
    priceStepGp: 0.15,
    baseStonesByClass: { I: 250, II: 60, III: 30, IV: 8, V: 3, VI: 1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.24,
    priceElasticity: -1.4,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [85, 87],
    rr380PreciousRange: null,
  },
  {
    id: 'rare_wood',
    name: 'Rare wood',
    shortName: 'Rare wood',
    tier: 'common',
    container: 'Bundles',
    basePriceGp: 2.0,
    priceStepGp: 0.2,
    baseStonesByClass: { I: 150, II: 40, III: 20, IV: 5, V: 2, VI: 1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.155,
    priceElasticity: -1.4,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [88, 89],
    rr380PreciousRange: null,
  },
  {
    id: 'common_metal',
    name: 'Common metal',
    shortName: 'Common metal',
    tier: 'common',
    container: 'Chests',
    basePriceGp: 2.0,
    priceStepGp: 0.2,
    baseStonesByClass: { I: 150, II: 40, III: 20, IV: 5, V: 2, VI: 1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.155,
    priceElasticity: -0.9,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [90, 91],
    rr380PreciousRange: null,
  },
  {
    id: 'common_furs',
    name: 'Common furs',
    shortName: 'Common furs',
    tier: 'common',
    container: 'Bundles',
    basePriceGp: 4.5,
    priceStepGp: 0.45,
    baseStonesByClass: { I: 100, II: 25, III: 12, IV: 3, V: 1, VI: 1 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 0.093,
    priceElasticity: -1.3,
    defaultCarryoverMonths: 6.0,
    rr380CommonRange: [92, 92],
    rr380PreciousRange: null,
  },
  {
    id: 'textiles',
    name: 'Textiles',
    shortName: 'Textiles',
    tier: 'common',
    container: 'Rolls',
    basePriceGp: 7.5,
    priceStepGp: 0.75,
    baseStonesByClass: { I: 100, II: 25, III: 12, IV: 3, V: 1, VI: 1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.093,
    priceElasticity: -1.2,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [93, 93],
    rr380PreciousRange: null,
  },
  {
    id: 'dye_pigment',
    name: 'Dye & pigment',
    shortName: 'Dye & pigment',
    tier: 'common',
    container: 'Jars',
    basePriceGp: 10.0,
    priceStepGp: 1.0,
    baseStonesByClass: { I: 75, II: 20, III: 10, IV: 2, V: 1, VI: 0.4 },
    harvestCycle: 'biannual',
    referenceUrbanDemandStPerFamMo: 0.07,
    priceElasticity: -1.5,
    defaultCarryoverMonths: 3.0,
    rr380CommonRange: [94, 94],
    rr380PreciousRange: null,
  },
  {
    id: 'botanicals',
    name: 'Botanicals',
    shortName: 'Botanicals',
    tier: 'common',
    container: 'Bags',
    basePriceGp: 15.0,
    priceStepGp: 1.5,
    baseStonesByClass: { I: 75, II: 20, III: 10, IV: 2, V: 1, VI: 0.4 },
    harvestCycle: 'biannual',
    referenceUrbanDemandStPerFamMo: 0.07,
    priceElasticity: -1.4,
    defaultCarryoverMonths: 3.0,
    rr380CommonRange: [95, 95],
    rr380PreciousRange: null,
  },
  {
    id: 'clothing',
    name: 'Clothing',
    shortName: 'Clothing',
    tier: 'common',
    container: 'Bags',
    basePriceGp: 15.0,
    priceStepGp: 1.5,
    baseStonesByClass: { I: 75, II: 20, III: 10, IV: 2, V: 1, VI: 0.4 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.07,
    priceElasticity: -1.2,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [96, 96],
    rr380PreciousRange: null,
  },
  {
    id: 'tools',
    name: 'Tools',
    shortName: 'Tools',
    tier: 'common',
    container: 'Crates',
    basePriceGp: 15.0,
    priceStepGp: 1.5,
    baseStonesByClass: { I: 75, II: 20, III: 10, IV: 2, V: 1, VI: 0.4 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.07,
    priceElasticity: -1.0,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [97, 97],
    rr380PreciousRange: null,
  },
  {
    id: 'armor_weapons',
    name: 'Armor & weapons',
    shortName: 'Armor & wpn',
    tier: 'common',
    container: 'Crates',
    basePriceGp: 22.0,
    priceStepGp: 2.2,
    baseStonesByClass: { I: 75, II: 20, III: 10, IV: 2, V: 1, VI: 0.4 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.07,
    priceElasticity: -1.1,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: [98, 98],
    rr380PreciousRange: null,
  },
  // Precious Merchandise (10 categories, RR p. 374)
  {
    id: 'monster_parts',
    name: 'Monster parts',
    shortName: 'Monster parts',
    tier: 'precious',
    container: 'Metamphorae',
    basePriceGp: 60.0,
    priceStepGp: 6.0,
    baseStonesByClass: { I: 33, II: 8, III: 4, IV: 1, V: 0.4, VI: 0.2 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.031,
    priceElasticity: -1.6,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [1, 20],
  },
  {
    id: 'ivory',
    name: 'Ivory',
    shortName: 'Ivory',
    tier: 'precious',
    container: 'Tusk wrapping',
    basePriceGp: 100.0,
    priceStepGp: 10.0,
    baseStonesByClass: { I: 20, II: 5, III: 3, IV: 1, V: 0.25, VI: 0.1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.027,
    priceElasticity: -1.7,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [21, 34],
  },
  {
    id: 'rare_furs',
    name: 'Rare furs',
    shortName: 'Rare furs',
    tier: 'precious',
    container: 'Bundles',
    basePriceGp: 100.0,
    priceStepGp: 10.0,
    baseStonesByClass: { I: 20, II: 5, III: 3, IV: 1, V: 0.25, VI: 0.1 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 0.027,
    priceElasticity: -1.6,
    defaultCarryoverMonths: 6.0,
    rr380CommonRange: null,
    rr380PreciousRange: [35, 48],
  },
  {
    id: 'spices',
    name: 'Spices',
    shortName: 'Spices',
    tier: 'precious',
    container: 'Amphorae',
    basePriceGp: 100.0,
    priceStepGp: 10.0,
    baseStonesByClass: { I: 20, II: 5, III: 3, IV: 1, V: 0.25, VI: 0.1 },
    harvestCycle: 'annual',
    referenceUrbanDemandStPerFamMo: 0.027,
    priceElasticity: -1.5,
    defaultCarryoverMonths: 6.0,
    rr380CommonRange: null,
    rr380PreciousRange: [49, 62],
  },
  {
    id: 'fine_porcelain',
    name: 'Fine porcelain',
    shortName: 'Porcelain',
    tier: 'precious',
    container: 'Crates',
    basePriceGp: 100.0,
    priceStepGp: 10.0,
    baseStonesByClass: { I: 20, II: 5, III: 3, IV: 1, V: 0.25, VI: 0.1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.027,
    priceElasticity: -1.6,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [63, 76],
  },
  {
    id: 'precious_metals',
    name: 'Precious metals',
    shortName: 'Prec. metals',
    tier: 'precious',
    container: 'Chests',
    basePriceGp: 100.0,
    priceStepGp: 10.0,
    baseStonesByClass: { I: 20, II: 5, III: 3, IV: 1, V: 0.25, VI: 0.1 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.027,
    priceElasticity: -1.2,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [77, 90],
  },
  {
    id: 'silk',
    name: 'Silk',
    shortName: 'Silk',
    tier: 'precious',
    container: 'Rolls',
    basePriceGp: 333.0,
    priceStepGp: 33.0,
    baseStonesByClass: { I: 6, II: 2, III: 1, IV: 0.2, V: 0.1, VI: 0.03 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.007,
    priceElasticity: -1.7,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [91, 95],
  },
  {
    id: 'rare_books_art',
    name: 'Rare books & art',
    shortName: 'Rare books',
    tier: 'precious',
    container: 'Boxes',
    basePriceGp: 333.0,
    priceStepGp: 33.0,
    baseStonesByClass: { I: 6, II: 2, III: 1, IV: 0.2, V: 0.1, VI: 0.03 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.007,
    priceElasticity: -1.8,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [96, 99],
  },
  {
    id: 'semiprecious_stones',
    name: 'Semiprecious stones',
    shortName: 'Semipr. stones',
    tier: 'precious',
    container: 'Boxes',
    basePriceGp: 1000.0,
    priceStepGp: 100.0,
    baseStonesByClass: { I: 2, II: 1, III: 0.25, IV: 0.06, V: 0.03, VI: 0.01 },
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.0019,
    priceElasticity: -1.8,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: [100, 100],
  },
  {
    id: 'gems',
    name: 'Gems',
    shortName: 'Gems',
    tier: 'precious',
    container: 'Boxes',
    basePriceGp: 7500.0,
    priceStepGp: 750.0,
    baseStonesByClass: { I: 0.25, II: 0.07, III: 0.03, IV: 0.01, V: 0.01, VI: 0.01 },
    gemsLowClassDmGated: true,
    harvestCycle: 'year_round',
    referenceUrbanDemandStPerFamMo: 0.00027,
    priceElasticity: -2.0,
    defaultCarryoverMonths: 1.0,
    rr380CommonRange: null,
    rr380PreciousRange: null,
  },
] as const;

export const COMMODITY_IDS: readonly CommodityId[] = COMMODITY_CATALOG.map((c) => c.id);

export const COMMODITY_BY_ID: Record<CommodityId, CommodityMeta> = Object.fromEntries(
  COMMODITY_CATALOG.map((c) => [c.id, c]),
) as Record<CommodityId, CommodityMeta>;

export function isCommodityId(value: unknown): value is CommodityId {
  return typeof value === 'string' && Object.hasOwn(COMMODITY_BY_ID, value);
}

// ---------------------------------------------------------------------------
// 2. ACKS II Market Class Characteristics (RR pp. 124, 352, 370-379, 383; JJ pp. 200, 203, 218-219)
// ---------------------------------------------------------------------------

export interface MarketClassCharacteristics {
  id: MarketClass;
  label: string;
  /** Equipment availability per item per party across price tiers (RR p. 124). */
  equipmentAvailability: {
    upTo1Gp: string;
    from2To10Gp: string;
    from11To100Gp: string;
    from101To1000Gp: string;
    from1001To10000Gp: string;
    over10000Gp: string;
  };
  /** Baseline cargo stone for Market Impact 1 (RR p. 370; JJ p. 218). */
  baselineCargoSt: number;
  /** Toll rate in cp per stone (RR p. 372). */
  tollCpPerSt: number;
  /** Tariff % of base cost for Common goods (Grain & vegetables is always 0%, RR p. 372). */
  commonTariffPct: number;
  /** Tariff % of base cost for Precious goods (RR p. 372). */
  preciousTariffPct: number;
  /** Consignment cargo available per day at Market Impact 1 (st/day, RR p. 379). */
  consignmentStPerDay: number;
  /** Passengers seeking passage per day (RR p. 379). */
  passengersPerDay: string;
  /** Maximum monthly capital/investment capacity in gp (RR p. 383; Class I per 20,000 urban fam). */
  maxMonthlyInvestmentGp: number;
  /** True when Class I values scale per 20,000 urban families. */
  scalesPer20kFamilies: boolean;
  /** Road Range of Trade in miles & exact 6-mi hexes (JJ p. 203; Class III fixed 96 mi = 16 hexes). */
  roadRangeMiles: number;
  roadRangeHexes6Mi: number;
  /** Water Range of Trade in miles & exact 6-mi hexes (JJ p. 203). */
  waterRangeMiles: number;
  waterRangeHexes6Mi: number;
  /** Dock moorage capacity in stone (JJ p. 218; Class I per 20,000 urban fam). */
  dockMoorageSt: number;
  /** Merchant guildhouse total deposits in gp (JJ p. 219; Class I per 20,000 urban fam). */
  guildhouseDepositsGp: number;
  /** Market class step modifier on monthly prices (RR p. 375: +1 I–II, 0 III–IV, -1 V–VI). */
  priceStepMod: -1 | 0 | 1;
}

export const MARKET_CLASS_DETAILS: Record<MarketClass, MarketClassCharacteristics> = {
  I: {
    id: 'I',
    label: 'Class I (Metropolis)',
    equipmentAvailability: {
      upTo1Gp: '2,750',
      from2To10Gp: '300',
      from11To100Gp: '20',
      from101To1000Gp: '7',
      from1001To10000Gp: '2',
      over10000Gp: '25%',
    },
    baselineCargoSt: 30000,
    tollCpPerSt: 0.2,
    commonTariffPct: 5,
    preciousTariffPct: 20,
    consignmentStPerDay: 4000,
    passengersPerDay: '(2d6+1)×10',
    maxMonthlyInvestmentGp: 100000,
    scalesPer20kFamilies: true,
    roadRangeMiles: 168,
    roadRangeHexes6Mi: 28,
    waterRangeMiles: 480,
    waterRangeHexes6Mi: 80,
    dockMoorageSt: 660000,
    guildhouseDepositsGp: 1500000,
    priceStepMod: 1,
  },
  II: {
    id: 'II',
    label: 'Class II (Large City)',
    equipmentAvailability: {
      upTo1Gp: '700',
      from2To10Gp: '70',
      from11To100Gp: '5',
      from101To1000Gp: '2',
      from1001To10000Gp: '1',
      over10000Gp: '10%',
    },
    baselineCargoSt: 7500,
    tollCpPerSt: 0.2,
    commonTariffPct: 5,
    preciousTariffPct: 20,
    consignmentStPerDay: 1000,
    passengersPerDay: '6d6',
    maxMonthlyInvestmentGp: 25000,
    scalesPer20kFamilies: false,
    roadRangeMiles: 144,
    roadRangeHexes6Mi: 24,
    waterRangeMiles: 360,
    waterRangeHexes6Mi: 60,
    dockMoorageSt: 165000,
    guildhouseDepositsGp: 375000,
    priceStepMod: 1,
  },
  III: {
    id: 'III',
    label: 'Class III (City)',
    equipmentAvailability: {
      upTo1Gp: '425',
      from2To10Gp: '35',
      from11To100Gp: '2',
      from101To1000Gp: '1',
      from1001To10000Gp: '25%',
      over10000Gp: '3%',
    },
    baselineCargoSt: 3750,
    tollCpPerSt: 0.2,
    commonTariffPct: 5,
    preciousTariffPct: 20,
    consignmentStPerDay: 500,
    passengersPerDay: '4d4',
    maxMonthlyInvestmentGp: 10000,
    scalesPer20kFamilies: false,
    roadRangeMiles: 96,
    roadRangeHexes6Mi: 16,
    waterRangeMiles: 240,
    waterRangeHexes6Mi: 40,
    dockMoorageSt: 85000,
    guildhouseDepositsGp: 187500,
    priceStepMod: 0,
  },
  IV: {
    id: 'IV',
    label: 'Class IV (Town / Small City)',
    equipmentAvailability: {
      upTo1Gp: '100',
      from2To10Gp: '10',
      from11To100Gp: '1',
      from101To1000Gp: '25%',
      from1001To10000Gp: '10%',
      over10000Gp: '1%',
    },
    baselineCargoSt: 1000,
    tollCpPerSt: 0.1,
    commonTariffPct: 5,
    preciousTariffPct: 20,
    consignmentStPerDay: 120,
    passengersPerDay: '2d3',
    maxMonthlyInvestmentGp: 5000,
    scalesPer20kFamilies: false,
    roadRangeMiles: 72,
    roadRangeHexes6Mi: 12,
    waterRangeMiles: 120,
    waterRangeHexes6Mi: 20,
    dockMoorageSt: 20000,
    guildhouseDepositsGp: 46875,
    priceStepMod: 0,
  },
  V: {
    id: 'V',
    label: 'Class V (Large Village)',
    equipmentAvailability: {
      upTo1Gp: '35',
      from2To10Gp: '3',
      from11To100Gp: '25%',
      from101To1000Gp: '10%',
      from1001To10000Gp: '5%',
      over10000Gp: '—',
    },
    baselineCargoSt: 400,
    tollCpPerSt: 0.1,
    commonTariffPct: 5,
    preciousTariffPct: 20,
    consignmentStPerDay: 50,
    passengersPerDay: '1d4',
    maxMonthlyInvestmentGp: 2000,
    scalesPer20kFamilies: false,
    roadRangeMiles: 48,
    roadRangeHexes6Mi: 8,
    waterRangeMiles: 96,
    waterRangeHexes6Mi: 16,
    dockMoorageSt: 8000,
    guildhouseDepositsGp: 18750,
    priceStepMod: -1,
  },
  VI: {
    id: 'VI',
    label: 'Class VI (Village / Stronghold)',
    equipmentAvailability: {
      upTo1Gp: '15',
      from2To10Gp: '1',
      from11To100Gp: '10%',
      from101To1000Gp: '5%',
      from1001To10000Gp: '1%',
      over10000Gp: '—',
    },
    baselineCargoSt: 150,
    tollCpPerSt: 0,
    commonTariffPct: 0,
    preciousTariffPct: 0,
    consignmentStPerDay: 20,
    passengersPerDay: '1d2−1',
    maxMonthlyInvestmentGp: 1000,
    scalesPer20kFamilies: false,
    roadRangeMiles: 24,
    roadRangeHexes6Mi: 4,
    waterRangeMiles: 48,
    waterRangeHexes6Mi: 8,
    dockMoorageSt: 3000,
    guildhouseDepositsGp: 6000,
    priceStepMod: -1,
  },
};

// ---------------------------------------------------------------------------
// 3. JJ p. 202 Environmental Adjustments to Demand (Exact 29 x 20 Matrix)
// ---------------------------------------------------------------------------

export type SettlementAgeBand =
  | 'age_0_20'
  | 'age_21_100'
  | 'age_101_1000'
  | 'age_1001_2000'
  | 'age_2001_plus';

export type JjWaterSource = 'none' | 'sea_coast' | 'lake_shore' | 'river_bank';

export type JjBiome =
  | 'rainforest'
  | 'savanna'
  | 'desert'
  | 'steppe'
  | 'scrub'
  | 'grasslands'
  | 'forest'
  | 'taiga'
  | 'tundra';

export type JjElevation = 'plains' | 'hills' | 'mountains';

export type JjEnvColumn =
  | SettlementAgeBand
  | Exclude<JjWaterSource, 'none'>
  | JjBiome
  | JjElevation;

export const SETTLEMENT_AGE_BANDS: readonly { id: SettlementAgeBand; label: string }[] = [
  { id: 'age_0_20', label: '0–20 years (Frontier)' },
  { id: 'age_21_100', label: '21–100 years (Young)' },
  { id: 'age_101_1000', label: '101–1,000 years (Established)' },
  { id: 'age_1001_2000', label: '1,001–2,000 years (Old)' },
  { id: 'age_2001_plus', label: '2,001+ years (Ancient)' },
] as const;

export const JJ_WATER_SOURCES: readonly { id: JjWaterSource; label: string }[] = [
  { id: 'none', label: 'Inland (No major water)' },
  { id: 'sea_coast', label: 'Sea Coast' },
  { id: 'lake_shore', label: 'Lake Shore' },
  { id: 'river_bank', label: 'River Bank' },
] as const;

export const JJ_BIOMES: readonly { id: JjBiome; label: string }[] = [
  { id: 'rainforest', label: 'Rainforest (Af/Am)' },
  { id: 'savanna', label: 'Savanna (Aw/As)' },
  { id: 'desert', label: 'Desert (BW/BSh)' },
  { id: 'steppe', label: 'Steppe (Dwc)' },
  { id: 'scrub', label: 'Scrub (Csa/Csb)' },
  { id: 'grasslands', label: 'Grasslands (BSk)' },
  { id: 'forest', label: 'Forest (Cfa/Dfa/Csc)' },
  { id: 'taiga', label: 'Taiga (Dfc/Dfb)' },
  { id: 'tundra', label: 'Tundra (ET/EF)' },
] as const;

export const JJ_ELEVATIONS: readonly { id: JjElevation; label: string }[] = [
  { id: 'plains', label: 'Plains' },
  { id: 'hills', label: 'Hills' },
  { id: 'mountains', label: 'Mountains' },
] as const;

const JJ_ENV_COLUMNS_ORDERED: readonly JjEnvColumn[] = [
  'age_0_20',
  'age_21_100',
  'age_101_1000',
  'age_1001_2000',
  'age_2001_plus',
  'sea_coast',
  'lake_shore',
  'river_bank',
  'rainforest',
  'savanna',
  'desert',
  'steppe',
  'scrub',
  'grasslands',
  'forest',
  'taiga',
  'tundra',
  'plains',
  'hills',
  'mountains',
] as const;

// Exact numeric rows from ACKS II Judge's Journal (2nd Printing) p. 202.
// Column order matches JJ_ENV_COLUMNS_ORDERED (5 Age, 3 Water, 9 Biome, 3 Elevation).
const JJ_P202_RAW_ROWS: Record<CommodityId, readonly number[]> = {
  grain_vegetables:   [-1,   -1,    0,    2,    3,    0,    0,   -1,    0,   0.5,   1,   0.5, -0.5, -1,  -0.5,  0.5,   1,  -0.5,  0,   0.5],
  salt:               [-1,  -0.5,   0,   0.5,   1,  -0.5, -0.5, -0.5,   1,    0,  -0.5, -0.5,   0,    0,    0,    0,    0,  -0.5,  0,    0 ],
  beer_ale:           [0.5, -0.5, -0.5, -0.5,   0,  -0.5, -0.5, -0.5,   1,    1,    1,    1,  -0.5,   0,  -0.5,   1,    1,  -0.5, -0.5, -0.5],
  pottery:            [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,  -0.5, -0.5, -0.5,   0,    0,    0,    0,    0,  -0.5,   0 ],
  common_wood:        [-1,  -0.5,   0,    1,    2,    0,    0,    0,   -1,    0,    1,   0.5,   0,   0.5,  -1,   -1,    1,  -0.5,  0,   0.5],
  wine_spirits:       [0.5, -0.5, -0.5, -0.5,   0,  -0.5, -0.5, -0.5,   1,    1,   0.5,   1,   -1,    1,  -0.5,  0.5,   1,   0.5, -0.5, -0.5],
  oils_sauces:        [0.5, -0.5, -0.5, -0.5,   0,  -0.5,   0,  -0.5, -0.5,   0,   0.5,  0.5,  -1,    1,    0,   -1,    0,   0.5, -0.5,   0 ],
  preserved_fish:     [0.5, -0.5, -0.5, -0.5,  0.5,  -1,  -0.5, -0.5,   0,   0.5,   1,   0.5,   0,   0.5, -0.5,   0,    0,    0,   0.5,   1 ],
  preserved_meat:     [0.5, -0.5, -0.5, -0.5,  0.5,   0,    0,    0,    1,    0,    1,   -1,    0,  -0.5,  -1,    0,  -0.5, -0.5,  0,    0 ],
  glassware:          [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,  -0.5,   0,  -0.5,   0,    0,    1,    1,    0,  -0.5,   0 ],
  rare_wood:          [-1.5,-0.5,   0,    1,    2,    0,    0,    0,   -1,    0,    1,   0.5,   0,   0.5,  -1,   -1,    1,  -0.5,  0,   0.5],
  common_metal:       [-1,  -0.5,   0,   0.5,   1,    0,    0,    0,  -0.5,   0,    0,    0,    0,    0,   0.5,   0,  -0.5,  0.5, -0.5, -0.5],
  common_furs:        [-1,  -0.5,   0,   0.5,   1,    0,    0,    0,    0,    0,    0,    0,    0,  -0.5,   0,  -0.5, -0.5, -0.5,  0,    0 ],
  textiles:           [-1,  -0.5,   0,   0.5,   1,    0,    0,  -0.5,   1,   0.5,   1,   0.5,   0,  -0.5,  -1,   -1,   0.5, -0.5, -0.5,   0 ],
  dye_pigment:        [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5, -0.5,   0,  -0.5,   0,    0,    0,    0,    1,    1,    0,  -0.5,   0 ],
  botanicals:         [-1,  -0.5,   0,   0.5,   1,  -0.5,   0,    0,   -1,  -0.5, -0.5,   0,    0,    0,   0.5,   1,    1,    0,  -0.5, -0.5],
  clothing:           [-1,  -0.5,   0,   0.5,   1,    0,    0,   -1,  -0.5,   0,   0.5,   0,  -0.5, -0.5, -0.5,   1,    1,  -0.5, -0.5,   0 ],
  tools:              [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,    1,    1,  -0.5, -0.5, -0.5,   1,    1,  -0.5, -0.5,   0 ],
  armor_weapons:      [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,    1,    1,  -0.5, -0.5, -0.5,   1,    1,  -0.5, -0.5,   0 ],
  monster_parts:      [-1,  -0.5,   0,   0.5,   1,    0,    0,    0,  -0.5, -0.5, -0.5,   0,    0,    0,  -0.5,   0,    0,    0,    0,   -1 ],
  ivory:              [-1,  -0.5,   0,    1,    2,    0,    0,    0,   -1,   -1,  -0.5, -0.5, -0.5,  0.5,  0.5,  0.5,   0,    0,   0.5,   1 ],
  rare_furs:          [-1,  -0.5,   0,    1,    2,    0,    0,    0,    0,    0,    0,    0,    0,  -0.5, -0.5, -0.5,  -1,    0,  -0.5, -0.5],
  spices:             [0.5, -0.5, -0.5, -0.5,   1,    0,    0,    0,   -1,  -0.5,   0,    0,    0,   0.5,   1,    1,    1,  -0.5,  0.5,   1 ],
  fine_porcelain:     [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,  -0.5, -0.5, -0.5,   0,    0,    0,    0,    0,  -0.5,   0 ],
  precious_metals:    [-1.5,-0.5,   0,   0.5,  1.5,   0,    0,    0,  -0.5,   0,  -0.5,   0,    0,    0,    0,    0,    0,    0,  -0.5, -0.5],
  silk:               [0.5, -0.5, -0.5, -0.5,   1,    0,    0,    0,   -1,  -0.5,  0.5,  0.5, -0.5,   1,  -0.5,   1,    1,    0,  -0.5,   0 ],
  rare_books_art:     [1,    0.5,   0,  -0.5,  -1,  -0.5, -0.5, -0.5,   1,    1,    1,    1,    0,    0,  -0.5,   1,    1,    0,  -0.5,   0 ],
  semiprecious_stones:[-1.5,-0.5,   0,   0.5,   2,    0,    0,    0,  -0.5,   0,  -0.5,   0,  -0.5,   0,    0,  -0.5,   0,    0,  -0.5, -0.5],
  gems:               [-1.5,-0.5,   0,   0.5,   2,    0,    0,    0,  -0.5,   0,  -0.5,   0,  -0.5,   0,    0,  -0.5,   0,    0,  -0.5, -0.5],
};

export const JJ_P202_ENVIRONMENTAL_DM: Record<CommodityId, Record<JjEnvColumn, number>> =
  Object.fromEntries(
    COMMODITY_IDS.map((id) => {
      const row = JJ_P202_RAW_ROWS[id];
      const map = Object.fromEntries(
        JJ_ENV_COLUMNS_ORDERED.map((col, idx) => [col, row[idx] ?? 0]),
      ) as Record<JjEnvColumn, number>;
      return [id, map];
    }),
  ) as Record<CommodityId, Record<JjEnvColumn, number>>;

// JJ p. 202 Racial Demand Modifiers (Dwarf / Elf ±2)
export const JJ_P202_DWARF_DM: Partial<Record<CommodityId, number>> = {
  beer_ale: -2,
  common_metal: -2,
  tools: -2,
  armor_weapons: -2,
  precious_metals: -2,
  semiprecious_stones: -2,
  gems: -2,
  common_wood: 2,
  common_furs: 2,
  grain_vegetables: 2,
  oils_sauces: 2,
  rare_furs: 2,
  rare_wood: 2,
  ivory: 2,
};

export const JJ_P202_ELF_DM: Partial<Record<CommodityId, number>> = {
  botanicals: -2,
  common_wood: -2,
  dye_pigment: -2,
  clothing: -2,
  glassware: -2,
  fine_porcelain: -2,
  textiles: -2,
  grain_vegetables: 2,
  monster_parts: 2,
  rare_books_art: 2,
  salt: 2,
  silk: 2,
  semiprecious_stones: 2,
  gems: 2,
};

// ---------------------------------------------------------------------------
// 4. Optional C1028 Craft Specialization & Settlement Market Persistence
// ---------------------------------------------------------------------------

export type CraftSpecializationTag =
  | 'none'
  | 'cloth_town'
  | 'ironworks_armory'
  | 'glass_porcelain'
  | 'timber_shipyard'
  | 'brewing_vintner'
  | 'university_scriptorium';

export const CRAFT_SPECIALIZATION_CATALOG: readonly {
  id: CraftSpecializationTag;
  label: string;
  summary: string;
}[] = [
  { id: 'none', label: 'None (Standard artisans)', summary: 'Default urban artisan mix' },
  {
    id: 'cloth_town',
    label: 'Cloth Town (Flanders / Florence)',
    summary: 'Boosts textiles & clothing supply; raises dye & raw textile input draw',
  },
  {
    id: 'ironworks_armory',
    label: 'Ironworks & Armory (Milan / Nuremberg)',
    summary: 'Boosts tools & armor/weapons supply; raises common metal & charcoal wood draw',
  },
  {
    id: 'glass_porcelain',
    label: 'Glass & Porcelain Center (Venice / Murano)',
    summary: 'Boosts glassware, fine porcelain & pottery supply; raises common wood draw',
  },
  {
    id: 'timber_shipyard',
    label: 'Timber & Shipyard Port (Hansa / Lübeck)',
    summary: 'Boosts preserved fish, beer & wood-working trade; raises common/rare wood draw',
  },
  {
    id: 'brewing_vintner',
    label: 'Brewing & Vintner Hub (Bordeaux / Rhineland)',
    summary: 'Boosts wine/spirits & beer/ale supply; raises grain & pottery container draw',
  },
  {
    id: 'university_scriptorium',
    label: 'University & Scriptorium (Paris / Bologna)',
    summary: 'Boosts rare books & art and botanicals supply; raises dye & silk demand',
  },
] as const;

export function isCraftSpecializationTag(value: unknown): value is CraftSpecializationTag {
  return (
    typeof value === 'string' && CRAFT_SPECIALIZATION_CATALOG.some((item) => item.id === value)
  );
}

export function isSettlementAgeBand(value: unknown): value is SettlementAgeBand {
  return typeof value === 'string' && SETTLEMENT_AGE_BANDS.some((item) => item.id === value);
}

export function isJjWaterSource(value: unknown): value is JjWaterSource {
  return typeof value === 'string' && JJ_WATER_SOURCES.some((item) => item.id === value);
}

export function isJjBiome(value: unknown): value is JjBiome {
  return typeof value === 'string' && JJ_BIOMES.some((item) => item.id === value);
}

export function isJjElevation(value: unknown): value is JjElevation {
  return typeof value === 'string' && JJ_ELEVATIONS.some((item) => item.id === value);
}

export type JjRacialProfile = 'human_default' | 'dwarf' | 'elf';

/** JJ Step 7A–D inputs reviewed and committed by the GM. Trade equalization stays derived. */
export interface MarketStartingProfile {
  seed: string;
  ageBand: SettlementAgeBand;
  waterSources: Exclude<JjWaterSource, 'none'>[];
  biomes: JjBiome[];
  elevation: JjElevation;
  landRevenue: number;
  racialProfile: JjRacialProfile;
  positivePicks: CommodityId[];
  negativePicks: CommodityId[];
}

export function getJjLandValuePickCounts(landRevenue: number) {
  const lv = Math.max(3, Math.min(9, Math.round(landRevenue)));
  return { plusCount: Math.max(1, 2 * (6 - lv)), minusCount: Math.max(1, 2 * (lv - 6)) };
}

function sanitizeStartingProfile(raw: unknown): MarketStartingProfile | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  if (typeof p.seed !== 'string' || !p.seed.trim() ||
      !isSettlementAgeBand(p.ageBand) || !isJjElevation(p.elevation) ||
      !Array.isArray(p.waterSources) || !Array.isArray(p.biomes) ||
      typeof p.landRevenue !== 'number' || !Number.isInteger(p.landRevenue) ||
      p.landRevenue < 3 || p.landRevenue > 9 ||
      (p.racialProfile !== 'human_default' && p.racialProfile !== 'dwarf' && p.racialProfile !== 'elf')) return undefined;
  const waterSources = [...new Set(p.waterSources.filter((v): v is Exclude<JjWaterSource, 'none'> => isJjWaterSource(v) && v !== 'none'))];
  const biomes = [...new Set(p.biomes.filter(isJjBiome))];
  if (!biomes.length) return undefined;
  const { plusCount, minusCount } = getJjLandValuePickCounts(p.landRevenue);
  if (!Array.isArray(p.positivePicks) || p.positivePicks.length !== plusCount || !p.positivePicks.every(isCommodityId) ||
      !Array.isArray(p.negativePicks) || p.negativePicks.length !== minusCount || !p.negativePicks.every(isCommodityId)) return undefined;
  return { seed: p.seed, ageBand: p.ageBand, waterSources, biomes, elevation: p.elevation, landRevenue: p.landRevenue,
    racialProfile: p.racialProfile, positivePicks: p.positivePicks, negativePicks: p.negativePicks };
}

/**
 * Optional per-settlement Stage 13c seasonal shock, siege/blockade, and war vagary state
 * (RR pp. 365-366, 375-376, 458-459; JJ pp. 111-115; docs/MARKETS_AND_DYNAMIC_TRADE.md §4.5).
 * Omitted when empty/inactive for 100% schemaVersion 11 backwards compatibility.
 */
export interface SettlementMarketShockState {
  /** Active siege or maritime/land blockade (zeroes inflows when Sub-Module D is active). */
  isBlockaded?: boolean;
  /** Elapsed months under continuous blockade (0..24; drives carryover drawdown). */
  blockadeMonths?: number;
  /** Optional smuggler hero/boss level (0..14; 3,000 gp/level relief per RR pp. 365-366). */
  smugglingHeroLevel?: number;
  /** Optional settlement-specific grain carryover stock in months (0..12; undefined = inherit campaign). */
  grainCarryoverMonths?: number;
  /** JJ pp. 111-115 War Vagary: Commerce Disrupted (-1 Market Class while > 0). */
  commerceDisruptedMonths?: number;
  /** JJ pp. 111-115 War Vagary: Commerce Improves (+1 Market Class while > 0). */
  commerceImprovedMonths?: number;
  /** JJ pp. 111-115 War Vagary: War Profiteers (+1 price step per stack, 0..6). */
  warProfiteersSteps?: number;
  /** GM situational monthly price-step vagary (-6..+6). */
  customVagarySteps?: number;
}

export function isSettlementMarketShockStateEmpty(
  shock: SettlementMarketShockState | null | undefined,
): boolean {
  if (!shock) return true;
  if (shock.isBlockaded) return false;
  if (shock.blockadeMonths && shock.blockadeMonths > 0) return false;
  if (shock.smugglingHeroLevel && shock.smugglingHeroLevel > 0) return false;
  if (typeof shock.grainCarryoverMonths === 'number' && Number.isFinite(shock.grainCarryoverMonths)) {
    return false;
  }
  if (shock.commerceDisruptedMonths && shock.commerceDisruptedMonths > 0) return false;
  if (shock.commerceImprovedMonths && shock.commerceImprovedMonths > 0) return false;
  if (shock.warProfiteersSteps && shock.warProfiteersSteps > 0) return false;
  if (shock.customVagarySteps && shock.customVagarySteps !== 0) return false;
  return true;
}

export function sanitizeSettlementMarketShockState(
  raw: unknown,
): SettlementMarketShockState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: SettlementMarketShockState = {};
  if (obj.isBlockaded === true) out.isBlockaded = true;
  if (typeof obj.blockadeMonths === 'number' && Number.isFinite(obj.blockadeMonths)) {
    const v = Math.max(0, Math.min(24, Math.round(obj.blockadeMonths)));
    if (v > 0) out.blockadeMonths = v;
  }
  if (typeof obj.smugglingHeroLevel === 'number' && Number.isFinite(obj.smugglingHeroLevel)) {
    const v = Math.max(0, Math.min(14, Math.round(obj.smugglingHeroLevel)));
    if (v > 0) out.smugglingHeroLevel = v;
  }
  if (typeof obj.grainCarryoverMonths === 'number' && Number.isFinite(obj.grainCarryoverMonths)) {
    out.grainCarryoverMonths = Math.max(0, Math.min(12, Math.round(obj.grainCarryoverMonths * 10) / 10));
  }
  if (
    typeof obj.commerceDisruptedMonths === 'number' &&
    Number.isFinite(obj.commerceDisruptedMonths)
  ) {
    const v = Math.max(0, Math.min(24, Math.round(obj.commerceDisruptedMonths)));
    if (v > 0) out.commerceDisruptedMonths = v;
  }
  if (
    typeof obj.commerceImprovedMonths === 'number' &&
    Number.isFinite(obj.commerceImprovedMonths)
  ) {
    const v = Math.max(0, Math.min(24, Math.round(obj.commerceImprovedMonths)));
    if (v > 0) out.commerceImprovedMonths = v;
  }
  if (typeof obj.warProfiteersSteps === 'number' && Number.isFinite(obj.warProfiteersSteps)) {
    const v = Math.max(0, Math.min(6, Math.round(obj.warProfiteersSteps)));
    if (v > 0) out.warProfiteersSteps = v;
  }
  if (typeof obj.customVagarySteps === 'number' && Number.isFinite(obj.customVagarySteps)) {
    const v = Math.max(-6, Math.min(6, Math.round(obj.customVagarySteps)));
    if (v !== 0) out.customVagarySteps = v;
  }
  return isSettlementMarketShockStateEmpty(out) ? undefined : out;
}

/**
 * Optional per-settlement market metadata & GM overrides (Stage 13a–13c).
 * Omitted when empty for 100% schemaVersion 11 backwards compatibility.
 */
export interface SettlementMarketData {
  startingProfile?: MarketStartingProfile;
  /** Settlement age band for JJ p. 202 Environmental DM table (default 'age_101_1000'). */
  ageBand?: SettlementAgeBand;
  /** Optional GM override for JJ p. 202 Water Source (null/undefined = auto from hex flags). */
  envWaterOverride?: JjWaterSource | null;
  /** Optional GM override for JJ p. 202 Biome/Climate (null/undefined = auto from hex terrain). */
  envBiomeOverride?: JjBiome | null;
  /** Optional GM override for JJ p. 202 Elevation (null/undefined = auto from hex terrain). */
  envElevationOverride?: JjElevation | null;
  /** Optional C1028 urban craft specialization tag (used in Dynamic Production mode). */
  craftSpecialization?: CraftSpecializationTag;
  /** Optional deterministic seed override for this settlement's RAW DM rolls. */
  customSeed?: string;
  /** Non-destructive GM DM overrides per commodity (-8..+8). */
  dmOverrides?: Partial<Record<CommodityId, number>>;
  /** Optional GM market notes (guilds, fairs, charters, local quirks). */
  marketNotes?: string;
  /** Optional Stage 13c seasonal shock, blockade & war vagary state. */
  shockState?: SettlementMarketShockState;
}

export function isSettlementMarketDataEmpty(data: SettlementMarketData | null | undefined): boolean {
  if (!data) return true;
  if (data.startingProfile) return false;
  if (data.ageBand && data.ageBand !== 'age_101_1000') return false;
  if (data.envWaterOverride) return false;
  if (data.envBiomeOverride) return false;
  if (data.envElevationOverride) return false;
  if (data.craftSpecialization && data.craftSpecialization !== 'none') return false;
  if (data.customSeed && data.customSeed.trim().length > 0) return false;
  if (data.dmOverrides && Object.keys(data.dmOverrides).length > 0) return false;
  if (data.marketNotes && data.marketNotes.trim().length > 0) return false;
  if (!isSettlementMarketShockStateEmpty(data.shockState)) return false;
  return true;
}

export function sanitizeSettlementMarketData(raw: unknown): SettlementMarketData | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: SettlementMarketData = {};
  const startingProfile = sanitizeStartingProfile(obj.startingProfile);
  if (startingProfile) out.startingProfile = startingProfile;

  if (isSettlementAgeBand(obj.ageBand) && obj.ageBand !== 'age_101_1000') {
    out.ageBand = obj.ageBand;
  }
  if (isJjWaterSource(obj.envWaterOverride)) {
    out.envWaterOverride = obj.envWaterOverride;
  }
  if (isJjBiome(obj.envBiomeOverride)) {
    out.envBiomeOverride = obj.envBiomeOverride;
  }
  if (isJjElevation(obj.envElevationOverride)) {
    out.envElevationOverride = obj.envElevationOverride;
  }
  if (isCraftSpecializationTag(obj.craftSpecialization) && obj.craftSpecialization !== 'none') {
    out.craftSpecialization = obj.craftSpecialization;
  }
  if (typeof obj.customSeed === 'string' && obj.customSeed.trim().length > 0) {
    out.customSeed = obj.customSeed.trim().slice(0, 80);
  }
  if (typeof obj.dmOverrides === 'object' && obj.dmOverrides !== null) {
    const cleaned: Partial<Record<CommodityId, number>> = {};
    for (const [k, v] of Object.entries(obj.dmOverrides as Record<string, unknown>)) {
      if (isCommodityId(k) && typeof v === 'number' && Number.isFinite(v)) {
        const clamped = Math.max(-8, Math.min(8, Math.round(v)));
        cleaned[k] = clamped === 0 ? 0 : clamped;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      out.dmOverrides = cleaned;
    }
  }
  if (typeof obj.marketNotes === 'string' && obj.marketNotes.trim().length > 0) {
    out.marketNotes = obj.marketNotes.trim().slice(0, 600);
  }
  const shockState = sanitizeSettlementMarketShockState(obj.shockState);
  if (shockState) out.shockState = shockState;

  return isSettlementMarketDataEmpty(out) ? undefined : out;
}

// ---------------------------------------------------------------------------
// 5. Campaign-Level MarketRulesConfig (docs/MARKETS_AND_DYNAMIC_TRADE.md §6)
// ---------------------------------------------------------------------------

export type TransportCostPreset =
  | 'rr_20_5_1'
  | 'masschaele_road_anchor_8_4_1'
  | 'masschaele_river_anchor_8_4_1'
  | 'custom';

export type FreightWeightMode = 'value_equiv' | 'physical_bulk';
export type CatchmentMode = 'voronoi' | 'gravity';

export interface MarketRulesConfig {
  /** Master toggle: false = Pure ACKS II RAW (default); true = C1028 Dynamic Supply-Demand Layer. */
  dynamicMarketsEnabled: boolean;
  /** Sub-Module A: feed HexRecord hinterlands, Stage 9 mines & urban artisans into market S/D. */
  enableProductionBridge: boolean;
  /** Sub-Module B (Stage 13b): transport-cost-bounded inter-market flows. */
  enableDynamicTradeFlows: boolean;
  /** Sub-Module D (Stage 13c): seasonal harvest shocks, carryover stocks & blockade drawdown. */
  enableSeasonalShocks: boolean;
  /** Sub-Module E (strictly opt-in, default false): bounded fiscal feedback into Stage 10 domain trade. */
  enableFiscalMarketFeedback: boolean;
  /** Transport freight cost ratio preset (Pure RAW RR p. 380 20:5:1 default; Masschaele 8:4:1 selectable). */
  transportCostPreset: TransportCostPreset;
  /** Mining cargo tonnage mode: ACKS II RR p. 374 value-equivalent trade stones (default) vs. optional legacy BtA physical bulk. */
  freightWeightMode: FreightWeightMode;
  /** Rural hinterland assignment in Dynamic mode: nearest Voronoi (100% conserved) vs. Gravity (unused in Pure RAW). */
  catchmentMode: CatchmentMode;
  /** Optional price floor as fraction of BasePrice (null = Pure RAW unclamped default; e.g. 0.20 = max(PriceStep, 20% * BasePrice)). */
  priceFloorPct: number | null;
  /** Optional upper price ceiling in steps above BasePrice (null = Pure RAW unlimited default; e.g. 10). */
  priceCeilingSteps: number | null;
  /** Structural dynamic DM lower bound (default -4). */
  dmMinStructural: number;
  /** Structural dynamic DM upper bound (default +4). */
  dmMaxStructural: number;
  /** Acute shock DM upper bound (default +6). */
  dmMaxShock: number;
  /** Structural log-elasticity scaling factor β (default 0.45). */
  structuralBeta: number;
  /** Monthly trade-flow damping factor κ (default 0.40, Stage 13b). */
  tradeDampingKappa: number;
  /** Default grain carryover stock in months (default 5.0, Stage 13c). */
  grainCarryoverMonths: number;
  /** Net medieval grain price elasticity (default -0.73, Campbell & Ó Gráda). */
  grainElasticityNet: number;
  /** Track Stage 9 quarry stone (stone_std / stone_prized) in dedicated local building_stone readout. */
  enableBuildingStonePseudoGood: boolean;
  /** Optional RR p. 375 Exhaustion of Arbitrage (20% cumulative/day shift against trader). */
  enableExhaustionOfArbitrage: boolean;
  /** Optional RR p. 375 Price Reset (re-roll on entering new market / 10% cumulative/week). */
  enablePriceReset: boolean;
  /** Deterministic campaign seed for seeded RAW DM rolls (JJ pp. 201-202). */
  marketSeed: string;
}

export function createDefaultMarketRules(): MarketRulesConfig {
  return {
    dynamicMarketsEnabled: false,
    enableProductionBridge: true,
    enableDynamicTradeFlows: false,
    enableSeasonalShocks: false,
    enableFiscalMarketFeedback: false,
    transportCostPreset: 'rr_20_5_1',
    freightWeightMode: 'value_equiv',
    catchmentMode: 'voronoi',
    priceFloorPct: null,
    priceCeilingSteps: null,
    dmMinStructural: -4,
    dmMaxStructural: 4,
    dmMaxShock: 6,
    structuralBeta: 0.45,
    tradeDampingKappa: 0.4,
    grainCarryoverMonths: 5.0,
    grainElasticityNet: -0.73,
    enableBuildingStonePseudoGood: true,
    enableExhaustionOfArbitrage: false,
    enablePriceReset: false,
    marketSeed: 'c1028-markets',
  };
}

export const DEFAULT_MARKET_RULES: MarketRulesConfig = createDefaultMarketRules();

export function usesDynamicProduction(rules: MarketRulesConfig): boolean {
  return rules.dynamicMarketsEnabled && rules.enableProductionBridge;
}

export function setDynamicProduction(rules: MarketRulesConfig, enabled: boolean): MarketRulesConfig {
  return {
    ...rules,
    dynamicMarketsEnabled: enabled,
    enableProductionBridge: enabled || rules.enableProductionBridge,
  };
}

export function isDefaultMarketRules(rules: MarketRulesConfig | null | undefined): boolean {
  if (!rules) return true;
  const def = DEFAULT_MARKET_RULES;
  return (
    rules.dynamicMarketsEnabled === def.dynamicMarketsEnabled &&
    rules.enableProductionBridge === def.enableProductionBridge &&
    rules.enableDynamicTradeFlows === def.enableDynamicTradeFlows &&
    rules.enableSeasonalShocks === def.enableSeasonalShocks &&
    rules.enableFiscalMarketFeedback === def.enableFiscalMarketFeedback &&
    rules.transportCostPreset === def.transportCostPreset &&
    rules.freightWeightMode === def.freightWeightMode &&
    rules.catchmentMode === def.catchmentMode &&
    rules.priceFloorPct === def.priceFloorPct &&
    rules.priceCeilingSteps === def.priceCeilingSteps &&
    rules.dmMinStructural === def.dmMinStructural &&
    rules.dmMaxStructural === def.dmMaxStructural &&
    rules.dmMaxShock === def.dmMaxShock &&
    rules.structuralBeta === def.structuralBeta &&
    rules.tradeDampingKappa === def.tradeDampingKappa &&
    rules.grainCarryoverMonths === def.grainCarryoverMonths &&
    rules.grainElasticityNet === def.grainElasticityNet &&
    rules.enableBuildingStonePseudoGood === def.enableBuildingStonePseudoGood &&
    rules.enableExhaustionOfArbitrage === def.enableExhaustionOfArbitrage &&
    rules.enablePriceReset === def.enablePriceReset &&
    rules.marketSeed === def.marketSeed
  );
}

const VALID_TRANSPORT_PRESETS = new Set<TransportCostPreset>([
  'rr_20_5_1',
  'masschaele_road_anchor_8_4_1',
  'masschaele_river_anchor_8_4_1',
  'custom',
]);

export function sanitizeMarketRules(raw: unknown): MarketRulesConfig {
  const def = createDefaultMarketRules();
  if (typeof raw !== 'object' || raw === null) return def;
  const obj = raw as Record<string, unknown>;

  const num = (val: unknown, fallback: number, min: number, max: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : fallback;

  const dmMinStructural = Math.round(num(obj.dmMinStructural, def.dmMinStructural, -8, -1));
  const dmMaxStructural = Math.round(num(obj.dmMaxStructural, def.dmMaxStructural, 1, 8));
  const dmMaxShock = Math.round(num(obj.dmMaxShock, def.dmMaxShock, dmMaxStructural, 10));

  let priceFloorPct: number | null = def.priceFloorPct;
  if (obj.priceFloorPct === null) {
    priceFloorPct = null;
  } else if (typeof obj.priceFloorPct === 'number' && Number.isFinite(obj.priceFloorPct)) {
    priceFloorPct = obj.priceFloorPct <= 0 ? null : Math.max(0.01, Math.min(0.9, obj.priceFloorPct));
  }

  let priceCeilingSteps: number | null = def.priceCeilingSteps;
  if (obj.priceCeilingSteps === null) {
    priceCeilingSteps = null;
  } else if (typeof obj.priceCeilingSteps === 'number' && Number.isFinite(obj.priceCeilingSteps)) {
    priceCeilingSteps =
      obj.priceCeilingSteps <= 0 ? null : Math.max(1, Math.min(30, Math.round(obj.priceCeilingSteps)));
  }

  return {
    dynamicMarketsEnabled:
      typeof obj.dynamicMarketsEnabled === 'boolean'
        ? obj.dynamicMarketsEnabled
        : def.dynamicMarketsEnabled,
    enableProductionBridge:
      typeof obj.enableProductionBridge === 'boolean'
        ? obj.enableProductionBridge
        : def.enableProductionBridge,
    enableDynamicTradeFlows:
      typeof obj.enableDynamicTradeFlows === 'boolean'
        ? obj.enableDynamicTradeFlows
        : def.enableDynamicTradeFlows,
    enableSeasonalShocks:
      typeof obj.enableSeasonalShocks === 'boolean'
        ? obj.enableSeasonalShocks
        : def.enableSeasonalShocks,
    enableFiscalMarketFeedback:
      typeof obj.enableFiscalMarketFeedback === 'boolean'
        ? obj.enableFiscalMarketFeedback
        : def.enableFiscalMarketFeedback,
    transportCostPreset:
      typeof obj.transportCostPreset === 'string' &&
      VALID_TRANSPORT_PRESETS.has(obj.transportCostPreset as TransportCostPreset)
        ? (obj.transportCostPreset as TransportCostPreset)
        : def.transportCostPreset,
    freightWeightMode:
      obj.freightWeightMode === 'physical_bulk' ? 'physical_bulk' : 'value_equiv',
    catchmentMode: obj.catchmentMode === 'gravity' ? 'gravity' : 'voronoi',
    priceFloorPct,
    priceCeilingSteps,
    dmMinStructural,
    dmMaxStructural,
    dmMaxShock,
    structuralBeta: num(obj.structuralBeta, def.structuralBeta, 0.1, 1.5),
    tradeDampingKappa: num(obj.tradeDampingKappa, def.tradeDampingKappa, 0.05, 1.0),
    grainCarryoverMonths: num(obj.grainCarryoverMonths, def.grainCarryoverMonths, 0, 12),
    grainElasticityNet: num(obj.grainElasticityNet, def.grainElasticityNet, -2.0, -0.2),
    enableBuildingStonePseudoGood:
      typeof obj.enableBuildingStonePseudoGood === 'boolean'
        ? obj.enableBuildingStonePseudoGood
        : def.enableBuildingStonePseudoGood,
    enableExhaustionOfArbitrage:
      typeof obj.enableExhaustionOfArbitrage === 'boolean'
        ? obj.enableExhaustionOfArbitrage
        : def.enableExhaustionOfArbitrage,
    enablePriceReset:
      typeof obj.enablePriceReset === 'boolean' ? obj.enablePriceReset : def.enablePriceReset,
    marketSeed:
      typeof obj.marketSeed === 'string' && obj.marketSeed.trim().length > 0
        ? obj.marketSeed.trim().slice(0, 80)
        : def.marketSeed,
  };
}

// ---------------------------------------------------------------------------
// 6. Stage 13b: Trade Routes & Transport Graph (JJ p. 203; RR p. 380)
// ---------------------------------------------------------------------------

export type TradeRouteMode = 'road' | 'trail' | 'river' | 'sea';

export interface TradeRouteModeMeta {
  id: TradeRouteMode;
  label: string;
  shortLabel: string;
  /** Whether JJ p. 203 Range of Trade uses Road or Water span. */
  rangeKind: 'road' | 'water';
  /** Canvas stroke color when viewing Trade Roads mode. */
  color: string;
  /** Optional canvas dash pattern (empty = solid line). */
  dash: readonly number[];
}

export const TRADE_ROUTE_MODE_CATALOG: readonly TradeRouteModeMeta[] = [
  {
    id: 'road',
    label: 'Paved / Major Road',
    shortLabel: 'Road',
    rangeKind: 'road',
    color: '#e5b869',
    dash: [],
  },
  {
    id: 'trail',
    label: 'Track / Trail',
    shortLabel: 'Trail',
    rangeKind: 'road',
    color: '#c9975b',
    dash: [7, 5],
  },
  {
    id: 'river',
    label: 'Navigable River',
    shortLabel: 'River',
    rangeKind: 'water',
    color: '#5cc8ff',
    dash: [],
  },
  {
    id: 'sea',
    label: 'Sea / Coastal Lane',
    shortLabel: 'Sea',
    rangeKind: 'water',
    color: '#2dd4bf',
    dash: [10, 6],
  },
] as const;

export const TRADE_ROUTE_MODE_BY_ID: Record<TradeRouteMode, TradeRouteModeMeta> =
  Object.fromEntries(
    TRADE_ROUTE_MODE_CATALOG.map((m) => [m.id, m]),
  ) as Record<TradeRouteMode, TradeRouteModeMeta>;

export function isTradeRouteMode(value: unknown): value is TradeRouteMode {
  return typeof value === 'string' && Object.hasOwn(TRADE_ROUTE_MODE_BY_ID, value);
}

export interface TradeRouteWaypoint {
  x: number;
  y: number;
}

/**
 * Persistent Stage 13b trade route connecting two settlements via road, trail, river, or sea.
 * Strictly hidden on the map canvas unless the GM enters Trade Roads mode.
 */
export interface TradeRouteRecord {
  id: string;
  name: string;
  fromSettlementId: string;
  toSettlementId: string;
  mode: TradeRouteMode;
  /** Optional intermediate map-image pixel bend points along roads, rivers, or coastlines. */
  waypoints: TradeRouteWaypoint[];
  /** False when temporarily closed, blockaded, or impassable (preserved without deletion). */
  isActive: boolean;
  /** Cargo risk fraction from piracy, brigandage, or warfare (0..0.90; Sub-Module B). */
  riskPct: number;
  /** null = auto (0% tariff inside same sovereign realm), true = customs union, false = full tariff. */
  customsUnionOverride: boolean | null;
  /** Optional GM distance override in miles (null = polyline length / pixelsPerMile). */
  distanceMilesOverride: number | null;
  /** Optional monthly cargo capacity cap in st/mo (null = auto from smaller market baseline). */
  capacityStPerMonthOverride: number | null;
  notes: string;
}

export function createDefaultTradeRouteRecord(params: {
  id: string;
  fromSettlementId: string;
  toSettlementId: string;
  mode?: TradeRouteMode;
  name?: string;
  waypoints?: readonly TradeRouteWaypoint[];
}): TradeRouteRecord {
  return {
    id: params.id,
    name: params.name?.trim() ?? '',
    fromSettlementId: params.fromSettlementId,
    toSettlementId: params.toSettlementId,
    mode: params.mode ?? 'road',
    waypoints: (params.waypoints ?? []).map((p) => ({
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
    })),
    isActive: true,
    riskPct: 0,
    customsUnionOverride: null,
    distanceMilesOverride: null,
    capacityStPerMonthOverride: null,
    notes: '',
  };
}

export function sanitizeTradeRoutes(
  raw: unknown,
  validSettlementIds?: ReadonlySet<string>,
): TradeRouteRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const out: TradeRouteRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const id =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `trt-imported-${i + 1}`;
    if (seenIds.has(id)) continue;

    const fromId =
      typeof obj.fromSettlementId === 'string' ? obj.fromSettlementId.trim() : '';
    const toId =
      typeof obj.toSettlementId === 'string' ? obj.toSettlementId.trim() : '';
    if (!fromId || !toId || fromId === toId) continue;
    if (validSettlementIds && (!validSettlementIds.has(fromId) || !validSettlementIds.has(toId))) {
      continue;
    }

    seenIds.add(id);

    const waypoints: TradeRouteWaypoint[] = [];
    if (Array.isArray(obj.waypoints)) {
      for (const wp of obj.waypoints) {
        if (
          typeof wp === 'object' &&
          wp !== null &&
          typeof (wp as Record<string, unknown>).x === 'number' &&
          typeof (wp as Record<string, unknown>).y === 'number' &&
          Number.isFinite((wp as Record<string, unknown>).x) &&
          Number.isFinite((wp as Record<string, unknown>).y)
        ) {
          waypoints.push({
            x: Math.round(((wp as Record<string, unknown>).x as number) * 10) / 10,
            y: Math.round(((wp as Record<string, unknown>).y as number) * 10) / 10,
          });
        }
      }
    }

    const riskPct =
      typeof obj.riskPct === 'number' && Number.isFinite(obj.riskPct)
        ? Math.max(0, Math.min(0.9, Math.round(obj.riskPct * 1000) / 1000))
        : 0;
    const distanceMilesOverride =
      typeof obj.distanceMilesOverride === 'number' &&
      Number.isFinite(obj.distanceMilesOverride) &&
      obj.distanceMilesOverride > 0
        ? Math.round(obj.distanceMilesOverride * 10) / 10
        : null;
    const capacityStPerMonthOverride =
      typeof obj.capacityStPerMonthOverride === 'number' &&
      Number.isFinite(obj.capacityStPerMonthOverride) &&
      obj.capacityStPerMonthOverride > 0
        ? Math.round(obj.capacityStPerMonthOverride)
        : null;

    out.push({
      id,
      name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 100) : '',
      fromSettlementId: fromId,
      toSettlementId: toId,
      mode: isTradeRouteMode(obj.mode) ? obj.mode : 'road',
      waypoints,
      isActive: typeof obj.isActive === 'boolean' ? obj.isActive : true,
      riskPct,
      customsUnionOverride:
        typeof obj.customsUnionOverride === 'boolean' ? obj.customsUnionOverride : null,
      distanceMilesOverride,
      capacityStPerMonthOverride,
      notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 500) : '',
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 7. Stage 13c: Campaign Monthly Market State & Annual Harvest Carryover
//    (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.5, §5.3; RR pp. 375-376)
// ---------------------------------------------------------------------------

/** Recorded annual 2d6 harvest roll and carryover balance (Sub-Module D). */
export interface CampaignHarvestRecord {
  year: number;
  roll2d6: readonly [number, number];
  total: number;
  /** Annual harvest yield multiplier (0.50..1.30). */
  multiplier: number;
  label: string;
  /** Carryover grain stock entering this harvest year (months). */
  carryoverBeforeMonths: number;
  /** Carryover grain stock exiting this harvest year (months, 0..12). */
  carryoverAfterMonths: number;
  /** Effective annual available supply ratio (12*H + C_prev) / (12 + C_default). */
  availableRatio: number;
  /** Resulting grain shock DM delta before clamping into settlement totals. */
  grainShockDm: number;
  isManualOverride?: boolean;
}

/**
 * Campaign-level Stage 13c monthly market state.
 * Omitted from serialized schema v11 JSON when empty/default for byte-identical legacy export parity.
 */
export interface CampaignMarketState {
  activeHarvest: CampaignHarvestRecord | null;
  /** Incremented when the GM rerolls monthly 4d4-10 market prices for the current month. */
  monthlyPriceRollNonce: number;
  /** Optional per-settlement reset counter for RR p. 375 optional Price Reset. */
  priceResetNonceBySettlement: Record<string, number>;
}

export function createDefaultCampaignMarketState(): CampaignMarketState {
  return {
    activeHarvest: null,
    monthlyPriceRollNonce: 0,
    priceResetNonceBySettlement: {},
  };
}

export function isDefaultCampaignMarketState(
  state: CampaignMarketState | null | undefined,
): boolean {
  if (!state) return true;
  if (state.activeHarvest !== null) return false;
  if (state.monthlyPriceRollNonce !== 0) return false;
  if (Object.keys(state.priceResetNonceBySettlement).length > 0) return false;
  return true;
}

function sanitizeCampaignHarvestRecord(raw: unknown): CampaignHarvestRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.year !== 'number' ||
    !Number.isInteger(obj.year) ||
    typeof obj.multiplier !== 'number' ||
    !Number.isFinite(obj.multiplier) ||
    obj.multiplier <= 0
  ) {
    return null;
  }
  const rawRoll = Array.isArray(obj.roll2d6) ? obj.roll2d6 : [3, 4];
  const d1 =
    typeof rawRoll[0] === 'number' && Number.isFinite(rawRoll[0])
      ? Math.max(1, Math.min(6, Math.round(rawRoll[0])))
      : 3;
  const d2 =
    typeof rawRoll[1] === 'number' && Number.isFinite(rawRoll[1])
      ? Math.max(1, Math.min(6, Math.round(rawRoll[1])))
      : 4;
  const total =
    typeof obj.total === 'number' && Number.isFinite(obj.total)
      ? Math.max(2, Math.min(12, Math.round(obj.total)))
      : d1 + d2;
  const carryoverBeforeMonths =
    typeof obj.carryoverBeforeMonths === 'number' && Number.isFinite(obj.carryoverBeforeMonths)
      ? Math.max(0, Math.min(12, Math.round(obj.carryoverBeforeMonths * 100) / 100))
      : 5;
  const carryoverAfterMonths =
    typeof obj.carryoverAfterMonths === 'number' && Number.isFinite(obj.carryoverAfterMonths)
      ? Math.max(0, Math.min(12, Math.round(obj.carryoverAfterMonths * 100) / 100))
      : 5;
  const availableRatio =
    typeof obj.availableRatio === 'number' && Number.isFinite(obj.availableRatio) && obj.availableRatio > 0
      ? Math.round(obj.availableRatio * 10000) / 10000
      : 1;
  const rawShock =
    typeof obj.grainShockDm === 'number' && Number.isFinite(obj.grainShockDm)
      ? Math.max(-8, Math.min(10, Math.round(obj.grainShockDm)))
      : 0;
  const grainShockDm = rawShock === 0 ? 0 : rawShock;
  return {
    year: Math.max(-9999, Math.min(99999, obj.year)),
    roll2d6: [d1, d2],
    total,
    multiplier: Math.max(0.25, Math.min(2.0, Math.round(obj.multiplier * 1000) / 1000)),
    label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 60) : 'Normal',
    carryoverBeforeMonths,
    carryoverAfterMonths,
    availableRatio,
    grainShockDm,
    ...(obj.isManualOverride === true ? { isManualOverride: true } : {}),
  };
}

export function sanitizeCampaignMarketState(
  raw: unknown,
  validSettlementIds?: ReadonlySet<string>,
): CampaignMarketState {
  const def = createDefaultCampaignMarketState();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return def;
  const obj = raw as Record<string, unknown>;
  const activeHarvest = sanitizeCampaignHarvestRecord(obj.activeHarvest);
  const monthlyPriceRollNonce =
    typeof obj.monthlyPriceRollNonce === 'number' && Number.isFinite(obj.monthlyPriceRollNonce)
      ? Math.max(0, Math.min(999999, Math.trunc(obj.monthlyPriceRollNonce)))
      : 0;
  const priceResetNonceBySettlement: Record<string, number> = {};
  if (
    typeof obj.priceResetNonceBySettlement === 'object' &&
    obj.priceResetNonceBySettlement !== null &&
    !Array.isArray(obj.priceResetNonceBySettlement)
  ) {
    for (const [k, v] of Object.entries(obj.priceResetNonceBySettlement as Record<string, unknown>)) {
      if (validSettlementIds && !validSettlementIds.has(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) {
        const clean = Math.max(0, Math.min(999999, Math.trunc(v)));
        if (clean > 0) priceResetNonceBySettlement[k] = clean;
      }
    }
  }
  return {
    activeHarvest,
    monthlyPriceRollNonce,
    priceResetNonceBySettlement,
  };
}
