import {
  createDefaultHexRecord,
  hexKey,
  normalizeTags,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  FEATURE_PRESET_BY_ID,
  getEntityHexCoord,
  type FeatureCategory,
  type GeoFeatureRecord,
} from '../campaign/worldEntities';
import {
  computeHexMetrics,
  getHexVertices,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { clipConvexPolygon } from '../geometry/polygonIntersection';
import type { Point, Size } from '../map/viewport';
import { gridConfigForResolution, resolveHexAtResolution } from '../geometry/multiscale';
import {
  findDirectDomainAtPoint,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import { rollDie } from './moraleSimulation';
import { createSeededRng, shortSeedHash } from './prng';

// ---------------------------------------------------------------------------
// ACKS II Judges Journal (2nd Printing) Chapter 2 Random Feature Generation
// Verified citations: JJ pp. 42, 44, 63–69, 71–78, 471 (agent-forum #19)
// ---------------------------------------------------------------------------

export type StockingTerritoryClass = 'unsettled' | DomainClassification;

export type ClaimedOutlandPolicy =
  | 'unsettled_full'
  | 'jj_settled_max'
  | 'jj_unclaimed_only';

export type SingleHexGenerationMode = 'stock_hex' | 'single_feature';

export type BulkOutlandsScope = 'edited_outlands' | 'all_map_outlands' | 'selected_outlands';

export interface TerrainLairDiceSpec {
  /** Number of dice to roll (0 = exempt from land stocking, e.g. Water). */
  diceCount: number;
  /** Sides per die. */
  dieSides: number;
  /** Flat modifier applied to dice sum. */
  modifier: number;
  /** Human-readable formula (e.g. '2d4+1'). */
  formula: string;
  /** Corresponding Judges Journal p. 69 table row label. */
  jjRowLabel: string;
}

/**
 * Verified ACKS II Judges Journal p. 69 "Lairs per Hex" mapping for C1028 terrain types.
 * Water hexes are exempt from land hex stocking (JJ pp. 69, 71–78).
 */
export const TERRAIN_LAIR_DICE_TABLE: Readonly<Record<TerrainType, TerrainLairDiceSpec>> = {
  farmland: { diceCount: 1, dieSides: 3, modifier: 0, formula: '1d3', jjRowLabel: 'Grassland (farm/prairie)' },
  plains: { diceCount: 1, dieSides: 3, modifier: 0, formula: '1d3', jjRowLabel: 'Grassland (farm/prairie)' },
  scrubland: { diceCount: 1, dieSides: 2, modifier: 0, formula: '1d2', jjRowLabel: 'Scrubland (low, sparse)' },
  forest: { diceCount: 2, dieSides: 4, modifier: 0, formula: '2d4', jjRowLabel: 'Forest (any)' },
  dense_forest: { diceCount: 2, dieSides: 4, modifier: 0, formula: '2d4', jjRowLabel: 'Forest (any)' },
  jungle: { diceCount: 2, dieSides: 8, modifier: 0, formula: '2d8', jjRowLabel: 'Jungle' },
  hills: { diceCount: 1, dieSides: 4, modifier: 0, formula: '1d4', jjRowLabel: 'Hills (rocky)' },
  mountains: { diceCount: 1, dieSides: 4, modifier: 1, formula: '1d4+1', jjRowLabel: 'Mountains (rocky/snowy)' },
  marsh: { diceCount: 2, dieSides: 4, modifier: 1, formula: '2d4+1', jjRowLabel: 'Swamp (any)' },
  desert: { diceCount: 1, dieSides: 4, modifier: 0, formula: '1d4', jjRowLabel: 'Desert (sandy)' },
  tundra: { diceCount: 1, dieSides: 4, modifier: 0, formula: '1d4', jjRowLabel: 'Barrens (any)' },
  wasteland: { diceCount: 1, dieSides: 4, modifier: 0, formula: '1d4', jjRowLabel: 'Barrens (any)' },
  water: { diceCount: 0, dieSides: 0, modifier: 0, formula: '0 (exempt)', jjRowLabel: 'Water / Sea (exempt)' },
};

/**
 * Exact 1d12 Valuable Terrain Encounters table (JJ pp. 63–65; roll 12 = Double).
 */
export const VALUABLE_D12_IDS: readonly string[] = [
  'valuable:cache',             // 1
  'valuable:food',              // 2
  'valuable:fountain',          // 3
  'valuable:hidden_settlement', // 4
  'valuable:monster_carcass',   // 5
  'valuable:ore',               // 6
  'valuable:ruin',              // 7
  'valuable:safe_haven',        // 8
  'valuable:shortcut',          // 9
  'valuable:useful_herbs',      // 10
  'valuable:vista',             // 11
] as const;

/**
 * Exact 1d12 Dangerous Terrain Encounters table (JJ pp. 65–67; roll 12 = Double).
 */
export const DANGEROUS_D12_IDS: readonly string[] = [
  'dangerous:awful_despoiling',    // 1
  'dangerous:challenge',           // 2
  'dangerous:enshrouding_terrain', // 3
  'dangerous:foul_fountain',       // 4
  'dangerous:hazard',              // 5
  'dangerous:plague',              // 6
  'dangerous:poison',              // 7
  'dangerous:rough_going',         // 8
  'dangerous:spoilage',            // 9
  'dangerous:trap',                // 10
  'dangerous:wasteland',           // 11
] as const;

/**
 * Exact 1d12 Unique Terrain Encounters table (JJ pp. 67–68; roll 12 = Double).
 */
export const UNIQUE_D12_IDS: readonly string[] = [
  'unique:complex_map',      // 1
  'unique:curse',            // 2
  'unique:empowering_place', // 3
  'unique:lesser_terrain',   // 4
  'unique:magical_place',    // 5
  'unique:magical_resource', // 6
  'unique:monstrous_shadow', // 7
  'unique:place_of_power',   // 8
  'unique:portal',           // 9
  'unique:relic',            // 10
  'unique:truly_unique',     // 11
] as const;

/** Exact 1d20 Ruin structure types (JJ pp. 63–64). */
export const RUIN_D20_STRUCTURES: readonly string[] = [
  'Aqueduct',         // 1
  'Barrow Mound',     // 2
  'Bridge',           // 3
  'Castle',           // 4
  'Colossus',         // 5
  'Cottage',          // 6
  'Keep',             // 7
  'Manor',            // 8
  'Mausoleum',        // 9
  'Monastery',        // 10
  'Monument',         // 11
  'Mine',             // 12
  'Observatory',      // 13
  'Prison',           // 14
  'Outpost',          // 15
  'Shrine / Temple',  // 16
  'Tomb',             // 17
  'Tower',            // 18
  'Villa',            // 19
  "Wizard's Dungeon", // 20
] as const;

/** Exact 1d6 Complex Map treasure tiers (JJ p. 67). */
const COMPLEX_MAP_D6: readonly string[] = [
  'Type K (~5,000 gp)',
  'Type L, J (~10,000 gp)',
  'Type P (~17,000 gp)',
  'Type Q (~22,000 gp)',
  'Type O ×2 (~24,000 gp)',
  'Type Q, N (~31,000 gp)',
] as const;

export type MonsterRarityTier = 'Common' | 'Uncommon' | 'Rare' | 'Very Rare';

export interface RolledOreDetail {
  roll: number;
  oreName: string;
  tag: string;
  jjLvSummary: string;
}

/** Exact 1d100 Ore sub-table (JJ p. 63; integrates with Stage 10 economy.ts inferOreGradeFromFeatures). */
export function resolveOreRoll(roll100: number): RolledOreDetail {
  const safeRoll = Number.isFinite(roll100) ? roll100 : 1;
  const r = Math.min(100, Math.max(1, Math.round(safeRoll)));
  if (r <= 35) {
    return { roll: r, oreName: 'Stone', tag: 'ore:stone', jjLvSummary: '+1 LV (min 5) in JJ Ore mode' };
  }
  if (r <= 75) {
    return { roll: r, oreName: 'Iron', tag: 'ore:iron', jjLvSummary: '+1 LV (min 5) in JJ Ore mode' };
  }
  if (r <= 95) {
    return { roll: r, oreName: 'Copper', tag: 'ore:copper', jjLvSummary: '+1 LV (min 5) in JJ Ore mode' };
  }
  if (r <= 97) {
    return { roll: r, oreName: 'Silver-Lead', tag: 'ore:silver-lead', jjLvSummary: '+1 LV (min 5) in JJ Ore mode' };
  }
  if (r <= 99) {
    return { roll: r, oreName: 'Gemstone', tag: 'ore:gemstone', jjLvSummary: '+2 LV (min 7) in JJ Ore mode (precious)' };
  }
  return { roll: r, oreName: 'Gold', tag: 'ore:gold', jjLvSummary: '+2 LV (min 7) in JJ Ore mode (precious)' };
}

/** Exact 1d20 Monster Rarity by Territory Classification (JJ p. 44, 471). */
export function resolveMonsterRarity(
  roll20: number,
  territoryClass: StockingTerritoryClass,
): MonsterRarityTier {
  const safeRoll = Number.isFinite(roll20) ? roll20 : 1;
  const r = Math.min(20, Math.max(1, Math.round(safeRoll)));
  switch (territoryClass) {
    case 'civilized':
      if (r <= 14) return 'Common';
      if (r <= 19) return 'Uncommon';
      return 'Rare';
    case 'borderlands':
      if (r <= 12) return 'Common';
      if (r <= 18) return 'Uncommon';
      return 'Rare';
    case 'outlands':
      if (r <= 10) return 'Common';
      if (r <= 15) return 'Uncommon';
      if (r <= 19) return 'Rare';
      return 'Very Rare';
    case 'unsettled':
    default:
      if (r <= 8) return 'Common';
      if (r <= 14) return 'Uncommon';
      if (r <= 18) return 'Rare';
      return 'Very Rare';
  }
}

export interface GeneratedFeatureDraft {
  category: Exclude<FeatureCategory, 'custom'>;
  subtypeId: string;
  subtypeLabel: string;
  name: string;
  tags: string[];
  notes: string;
}

function buildFeatureDraftFromSubtype(
  category: Exclude<FeatureCategory, 'custom'>,
  subtypeId: string,
  rng: () => number,
  auditPrefix: string,
  territoryClass: StockingTerritoryClass,
): GeneratedFeatureDraft {
  const preset = FEATURE_PRESET_BY_ID[subtypeId];
  const subtypeLabel = preset?.label ?? subtypeId;
  const tags: string[] = ['generated', `cat:${category}`];
  let name = subtypeLabel;
  const noteLines: string[] = [auditPrefix];

  if (subtypeId === 'valuable:ore') {
    const ore = resolveOreRoll(rollDie(100, rng));
    name = `Ore Vein (${ore.oreName})`;
    tags.push('ore', ore.tag);
    noteLines.push(`Ore sub-roll 1d100=${ore.roll}: ${ore.oreName} (${ore.jjLvSummary}; JJ p. 63).`);
  } else if (subtypeId === 'valuable:ruin') {
    const r20 = rollDie(20, rng);
    const structure = RUIN_D20_STRUCTURES[r20 - 1] ?? 'Ruin';
    name = `Ruin (${structure})`;
    tags.push('ruin');
    noteLines.push(`Ruin structure 1d20=${r20}: ${structure} (JJ pp. 63–64).`);
  } else if (subtypeId === 'dangerous:awful_despoiling') {
    const subRoll = rollDie(11, rng);
    const underId = VALUABLE_D12_IDS[subRoll - 1] ?? VALUABLE_D12_IDS[0]!;
    const underLabel = FEATURE_PRESET_BY_ID[underId]?.label ?? 'Valuable Site';
    name = `Awful Despoiling (${underLabel})`;
    noteLines.push(
      `Despoiled Valuable site (1d11=${subRoll}: ${underLabel}); requires Hireling Obedience roll to enter (JJ p. 65).`,
    );
  } else if (subtypeId === 'dangerous:wasteland') {
    tags.push('wasteland');
    noteLines.push(
      'Reduces hex Land Value by 1 (min 3; stacks) and imposes -2 foraging penalty (JJ p. 66).',
    );
  } else if (subtypeId === 'unique:lesser_terrain') {
    const coin = rollDie(2, rng);
    const subRoll = rollDie(11, rng);
    const underId =
      (coin === 1 ? VALUABLE_D12_IDS[subRoll - 1] : DANGEROUS_D12_IDS[subRoll - 1]) ??
      VALUABLE_D12_IDS[0]!;
    const underLabel = FEATURE_PRESET_BY_ID[underId]?.label ?? 'Terrain Site';
    const underCat = coin === 1 ? 'Valuable' : 'Dangerous';
    name = `Lesser Terrain (${underLabel})`;
    noteLines.push(
      `Fantastic ${underCat} variant (${underCat} 1d11=${subRoll}: ${underLabel}; JJ p. 67).`,
    );
  } else if (subtypeId === 'unique:magical_resource') {
    const d1 = rollDie(6, rng);
    const d2 = rollDie(6, rng);
    const d3 = rollDie(6, rng);
    const gp = (d1 + d2 + d3) * 1000;
    name = `Magical Resource (${gp.toLocaleString()} gp)`;
    noteLines.push(
      `Value 3d6=${d1}+${d2}+${d3} => ${gp.toLocaleString()} gp (1 st / 10 gp, regrows ~33 mo; JJ p. 68).`,
    );
  } else if (subtypeId === 'unique:place_of_power') {
    const typeRoll = rollDie(10, rng);
    const locusType =
      typeRoll <= 4
        ? 'Sinkhole of Evil'
        : typeRoll <= 6
          ? 'Pinnacle of Good'
          : typeRoll === 7
            ? 'Elemental Air'
            : typeRoll === 8
              ? 'Elemental Earth'
              : typeRoll === 9
                ? 'Elemental Fire'
                : 'Elemental Water';
    const powerRoll = rollDie(12, rng);
    let tier = 'Minor';
    let powerAudit = `1d12=${powerRoll}`;
    if (powerRoll === 12) {
      const majorRoll = rollDie(12, rng);
      tier = majorRoll === 12 ? 'Supreme' : 'Major';
      powerAudit = `1d12=12 -> 1d12=${majorRoll}`;
    }
    name = `${tier} Place of Power (${locusType})`;
    tags.push('place-of-power', `tier:${tier.toLowerCase()}`);
    noteLines.push(`Locus 1d10=${typeRoll} (${locusType}), Power ${powerAudit} (${tier}; JJ p. 68).`);
  } else if (subtypeId === 'unique:complex_map') {
    const r6 = rollDie(6, rng);
    const tierDesc = COMPLEX_MAP_D6[r6 - 1] ?? COMPLEX_MAP_D6[0];
    noteLines.push(`Complex Map 1d6=${r6}: ${tierDesc} (JJ p. 67).`);
  } else if (category === 'lair') {
    const rarityRoll = rollDie(20, rng);
    const rarity = resolveMonsterRarity(rarityRoll, territoryClass);
    const lairSubtypeId =
      rarity === 'Very Rare'
        ? 'lair:apex_lair'
        : subtypeId;
    const finalPreset = FEATURE_PRESET_BY_ID[lairSubtypeId];
    const finalLabel = finalPreset?.label ?? subtypeLabel;
    tags.push(`rarity:${rarity.toLowerCase().replace(/\s+/g, '-')}`);
    return {
      category: 'lair',
      subtypeId: lairSubtypeId,
      subtypeLabel: finalLabel,
      name: `${rarity} ${finalLabel}`,
      tags: normalizeTags(tags),
      notes: `${auditPrefix}\nMonster Rarity 1d20=${rarityRoll} (${territoryClass}): ${rarity} (JJ pp. 44, 69).`,
    };
  } else if (preset) {
    noteLines.push(`${preset.summary} (${preset.sourceRef}).`);
  }

  return {
    category,
    subtypeId,
    subtypeLabel,
    name,
    tags: normalizeTags(tags),
    notes: noteLines.join('\n'),
  };
}

/**
 * Resolves a single `1d12` Unique Terrain Encounter roll with exact JJ p. 68 Double rule
 * (rolling 12 yields exactly 2 Unique features; further 12s are ignored & rerolled).
 */
export function rollUniqueTerrainEncounter(
  rng: () => number,
  territoryClass: StockingTerritoryClass,
  originNote = 'JJ p. 67 Unique 1d12',
): GeneratedFeatureDraft[] {
  const r = rollDie(12, rng);
  if (r <= 11) {
    return [
      buildFeatureDraftFromSubtype(
        'unique',
        UNIQUE_D12_IDS[r - 1] ?? UNIQUE_D12_IDS[0]!,
        rng,
        `${originNote}=${r}`,
        territoryClass,
      ),
    ];
  }
  // JJ p. 68: Double -> roll twice on Unique, ignoring further 12s (max 2 Unique effects)
  const rollNonDouble = (): number => {
    for (let guard = 0; guard < 32; guard++) {
      const v = rollDie(12, rng);
      if (v <= 11) return v;
    }
    return 11;
  };
  const a = rollNonDouble();
  const b = rollNonDouble();
  return [
    buildFeatureDraftFromSubtype(
      'unique',
      UNIQUE_D12_IDS[a - 1] ?? UNIQUE_D12_IDS[0]!,
      rng,
      `${originNote}=12 (Double) -> Unique #1 1d12=${a}`,
      territoryClass,
    ),
    buildFeatureDraftFromSubtype(
      'unique',
      UNIQUE_D12_IDS[b - 1] ?? UNIQUE_D12_IDS[0]!,
      rng,
      `${originNote}=12 (Double) -> Unique #2 1d12=${b}`,
      territoryClass,
    ),
  ];
}

/**
 * Resolves a single `1d12` Valuable or Dangerous Terrain Encounter roll with exact
 * JJ pp. 64 & 66 Double escalation rule:
 * - Roll 1..11 -> emit that entry.
 * - Roll 12 (Double) -> roll two 1d12s on the same table:
 *   - If NEITHER is 12 -> emit BOTH entries.
 *   - If EITHER or BOTH is 12 -> discard BOTH and roll ONCE on Unique Terrain instead!
 */
export function rollValuableOrDangerousEncounter(
  category: 'valuable' | 'dangerous',
  rng: () => number,
  territoryClass: StockingTerritoryClass,
  originNote?: string,
): GeneratedFeatureDraft[] {
  const table = category === 'valuable' ? VALUABLE_D12_IDS : DANGEROUS_D12_IDS;
  const ref = category === 'valuable' ? 'JJ p. 63 Valuable 1d12' : 'JJ p. 65 Dangerous 1d12';
  const prefix = originNote ? `${originNote} -> ${ref}` : ref;

  const r = rollDie(12, rng);
  if (r <= 11) {
    return [
      buildFeatureDraftFromSubtype(
        category,
        table[r - 1] ?? table[0]!,
        rng,
        `${prefix}=${r}`,
        territoryClass,
      ),
    ];
  }

  // Exact JJ pp. 64, 66 Double rule
  const r1 = rollDie(12, rng);
  const r2 = rollDie(12, rng);
  if (r1 === 12 || r2 === 12) {
    return rollUniqueTerrainEncounter(
      rng,
      territoryClass,
      `${prefix}=12 (Double rerolls ${r1},${r2} -> escalate to Unique 1d12)`,
    );
  }
  return [
    buildFeatureDraftFromSubtype(
      category,
      table[r1 - 1] ?? table[0]!,
      rng,
      `${prefix}=12 (Double #1=${r1})`,
      territoryClass,
    ),
    buildFeatureDraftFromSubtype(
      category,
      table[r2 - 1] ?? table[0]!,
      rng,
      `${prefix}=12 (Double #2=${r2})`,
      territoryClass,
    ),
  ];
}

function rollLairPresetId(rng: () => number): string {
  // Deterministic selection across the 4 non-apex Lair UI presets (Very Rare promotes to apex_lair)
  const r = rollDie(10, rng);
  if (r <= 4) return 'lair:monster_lair';
  if (r <= 7) return 'lair:humanoid_camp';
  if (r <= 9) return 'lair:undead_crypt';
  return 'lair:bandit_hideout';
}

/**
 * Resolves one JJ p. 69 hex-stocking slot:
 * - With `includeLairs = true`: 1d10 (1–5 Lair 50%, 6–7 Valuable 20%, 8–9 Dangerous 20%, 10 Unique 10%).
 * - With `includeLairs = false`: preserves the exact 2:2:1 terrain encounter ratio (1d5: 1–2 Valuable, 3–4 Dangerous, 5 Unique).
 */
export function rollFeatureSlot(params: {
  rng: () => number;
  territoryClass: StockingTerritoryClass;
  includeLairs: boolean;
  forcedCategory?: 'auto' | Exclude<FeatureCategory, 'custom'>;
  slotIndex?: number;
}): GeneratedFeatureDraft[] {
  const { rng, territoryClass, includeLairs, forcedCategory = 'auto', slotIndex } = params;
  const slotPrefix = slotIndex !== undefined ? `Slot #${slotIndex + 1}: ` : '';

  if (forcedCategory === 'lair') {
    return [
      buildFeatureDraftFromSubtype(
        'lair',
        rollLairPresetId(rng),
        rng,
        `${slotPrefix}Lair roll (JJ pp. 44, 69)`,
        territoryClass,
      ),
    ];
  }
  if (forcedCategory === 'valuable' || forcedCategory === 'dangerous') {
    return rollValuableOrDangerousEncounter(
      forcedCategory,
      rng,
      territoryClass,
      `${slotPrefix}Forced ${forcedCategory}`,
    );
  }
  if (forcedCategory === 'unique') {
    return rollUniqueTerrainEncounter(
      rng,
      territoryClass,
      `${slotPrefix}Forced Unique 1d12`,
    );
  }

  if (includeLairs) {
    const d10 = rollDie(10, rng);
    if (d10 <= 5) {
      return [
        buildFeatureDraftFromSubtype(
          'lair',
          rollLairPresetId(rng),
          rng,
          `${slotPrefix}JJ p. 69 1d10=${d10} (Lair)`,
          territoryClass,
        ),
      ];
    }
    if (d10 <= 7) {
      return rollValuableOrDangerousEncounter(
        'valuable',
        rng,
        territoryClass,
        `${slotPrefix}JJ p. 69 1d10=${d10} (Valuable)`,
      );
    }
    if (d10 <= 9) {
      return rollValuableOrDangerousEncounter(
        'dangerous',
        rng,
        territoryClass,
        `${slotPrefix}JJ p. 69 1d10=${d10} (Dangerous)`,
      );
    }
    return rollUniqueTerrainEncounter(
      rng,
      territoryClass,
      `${slotPrefix}JJ p. 69 1d10=10 (Unique 1d12)`,
    );
  }

  // Terrain encounters only (exact 2:2:1 ratio matching JJ p. 69 6–7 / 8–9 / 10)
  const d5 = rollDie(5, rng);
  if (d5 <= 2) {
    return rollValuableOrDangerousEncounter(
      'valuable',
      rng,
      territoryClass,
      `${slotPrefix}Terrain-only 1d5=${d5} (Valuable)`,
    );
  }
  if (d5 <= 4) {
    return rollValuableOrDangerousEncounter(
      'dangerous',
      rng,
      territoryClass,
      `${slotPrefix}Terrain-only 1d5=${d5} (Dangerous)`,
    );
  }
  return rollUniqueTerrainEncounter(
    rng,
    territoryClass,
    `${slotPrefix}Terrain-only 1d5=5 (Unique 1d12)`,
  );
}

/**
 * Rolls the base JJ p. 69 "Lairs per Hex" count for a terrain type, scaled by
 * territory classification policy.
 */
export function rollHexSlotCount(params: {
  terrain: TerrainType;
  territoryClass: StockingTerritoryClass;
  claimedPolicy: ClaimedOutlandPolicy;
  rng: () => number;
  allowCivilizedStocking?: boolean;
}): { rawSlots: number; finalSlots: number; formulaNote: string } {
  const { terrain, territoryClass, claimedPolicy, rng, allowCivilizedStocking = false } = params;
  const spec = TERRAIN_LAIR_DICE_TABLE[terrain] ?? TERRAIN_LAIR_DICE_TABLE.plains;
  if (spec.diceCount <= 0 || spec.dieSides <= 0) {
    return { rawSlots: 0, finalSlots: 0, formulaNote: `${spec.jjRowLabel}: 0 slots` };
  }

  let sum = spec.modifier;
  const rolls: number[] = [];
  for (let i = 0; i < spec.diceCount; i++) {
    const r = rollDie(spec.dieSides, rng);
    rolls.push(r);
    sum += r;
  }
  const rawSlots = Math.max(0, sum);

  let multiplier = 1;
  if (territoryClass === 'civilized') {
    multiplier = !allowCivilizedStocking
      ? 0
      : claimedPolicy === 'jj_unclaimed_only'
        ? 0
        : claimedPolicy === 'jj_settled_max'
          ? 1 / 3
          : 1;
  } else if (territoryClass === 'borderlands') {
    multiplier =
      claimedPolicy === 'jj_unclaimed_only'
        ? 0
        : claimedPolicy === 'jj_settled_max'
          ? 0.5
          : 1;
  } else if (territoryClass === 'outlands') {
    multiplier =
      claimedPolicy === 'jj_unclaimed_only'
        ? 0
        : claimedPolicy === 'jj_settled_max'
          ? 2 / 3
          : 1;
  }

  const finalSlots = multiplier === 1 ? rawSlots : Math.round(rawSlots * multiplier);
  const multStr =
    multiplier === 1 ? '' : ` × ${Math.round(multiplier * 100)}% (${territoryClass})`;
  return {
    rawSlots,
    finalSlots,
    formulaNote: `${spec.jjRowLabel} ${spec.formula}=[${rolls.join('+')}]${spec.modifier !== 0 ? (spec.modifier > 0 ? `+${spec.modifier}` : `${spec.modifier}`) : ''} => ${rawSlots}${multStr} = ${finalSlots} slot(s)`,
  };
}

function resolveHexStockingClass(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexRecord: HexRecord,
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): StockingTerritoryClass {
  const cfg = gridConfigForResolution(baseConfig, resolution);
  const center = hexToImagePoint(coord, cfg, calibration);
  const hit = findDirectDomainAtPoint(center, territories, baseConfig, calibration);
  if (hit) {
    const dom = domains.find((d) => d.id === hit.domainId);
    if (dom) return dom.classification;
  }
  return hexRecord.civilized ? 'civilized' : 'unsettled';
}

// Save files store marker positions to a tenth of a pixel. Test the final
// rounded point so a reload cannot move a marker into the neighboring hex.
function markerPoint(point: Point, size?: Size): Point {
  const x = Math.round(point.x * 10) / 10;
  const y = Math.round(point.y * 10) / 10;
  if (!size) return { x, y };
  return {
    x: Math.max(0, Math.min(x, size.width)),
    y: Math.max(0, Math.min(y, size.height)),
  };
}

function materializeDraftsOnHex(params: {
  imageSize?: Size;
  drafts: readonly GeneratedFeatureDraft[];
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  existingCountInHex: number;
  seedPrefix: string;
  rng: () => number;
}): GeoFeatureRecord[] {
  const {
    drafts,
    coord,
    resolution,
    baseConfig,
    calibration,
    existingCountInHex,
    seedPrefix,
    rng,
  } = params;
  if (drafts.length === 0) return [];

  const cfg = gridConfigForResolution(baseConfig, resolution);
  const center = hexToImagePoint(coord, cfg, calibration);
  const { imageSize } = params;
  let anchor = center;
  const inTarget = (p: Point) => {
    const cell = imagePointToHex(p, cfg, calibration);
    return cell.q === coord.q && cell.r === coord.r;
  };
  if (imageSize && (center.x < 0 || center.x > imageSize.width ||
      center.y < 0 || center.y > imageSize.height)) {
    // Selected and edited cells may have only a corner on the map. The
    // vertex average of a convex intersection is an interior fallback.
    const { width, height } = imageSize;
    const clipped = clipConvexPolygon(getHexVertices(coord, cfg, calibration), [
      { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height },
    ]);
    if (!clipped.length) return [];
    anchor = markerPoint({
      x: clipped.reduce((sum, p) => sum + p.x, 0) / clipped.length,
      y: clipped.reduce((sum, p) => sum + p.y, 0) / clipped.length,
    }, imageSize);
    if (!inTarget(anchor)) return [];
  }
  const { radiusPx } = computeHexMetrics(cfg.hexMiles, calibration.pixelsPerMile);
  const safeMaxRadius = Math.max(0, Math.min(34, radiusPx * 0.42));
  const baseAngle = rng() * Math.PI * 2;
  const totalCount = existingCountInHex + drafts.length;

  return drafts.map((draft, idx) => {
    const slotNum = existingCountInHex + idx;
    const angle =
      totalCount <= 1
        ? baseAngle
        : baseAngle + (slotNum / Math.max(totalCount, 1)) * Math.PI * 2;
    const ringFactor = totalCount <= 1 ? 0.22 : 0.45 + (slotNum % 2) * 0.35;
    const rPx = Math.min(safeMaxRadius, safeMaxRadius * ringFactor);
    const point = markerPoint({
      x: anchor.x + Math.cos(angle) * rPx,
      y: anchor.y + Math.sin(angle) * rPx,
    }, imageSize);
    // For on-map centers the bounded ring is already inside the inscribed
    // circle and clamping to the map can only bring the point closer.
    const { x, y } = anchor === center || inTarget(point) ? point : anchor;
    return {
      id: `ftr-gen-${seedPrefix}-${resolution}-${coord.q}_${coord.r}-${idx + 1}`,
      name: draft.name,
      category: draft.category,
      subtypeId: draft.subtypeId,
      subtypeLabel: draft.subtypeLabel,
      x,
      y,
      customColor: null,
      tags: draft.tags,
      notes: draft.notes,
    };
  });
}

// ---------------------------------------------------------------------------
// 1. Single-Hex Seeded Random Feature Generation
// ---------------------------------------------------------------------------

export interface SingleHexFeatureGenRequest {
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  seed: string;
  mode: SingleHexGenerationMode;
  includeLairs: boolean;
  forcedCategory?: 'auto' | Exclude<FeatureCategory, 'custom'>;
  claimedPolicy: ClaimedOutlandPolicy;
}

export interface SingleHexFeatureGenPlan {
  seed: string;
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  terrain: TerrainType;
  territoryClass: StockingTerritoryClass;
  slotFormulaNote: string;
  features: GeoFeatureRecord[];
}

export function planSingleHexFeatureGeneration(params: {
  request: SingleHexFeatureGenRequest;
  imageSize?: Size;
  hexLayers: MultiscaleHexLayers;
  existingFeatures: readonly GeoFeatureRecord[];
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): SingleHexFeatureGenPlan {
  const {
    request,
    hexLayers,
    existingFeatures,
    domains,
    territories,
    baseConfig,
    calibration,
  } = params;

  const { coord, resolution, seed, mode, includeLairs, forcedCategory = 'auto', claimedPolicy } =
    request;
  const resolved = resolveHexAtResolution(
    coord,
    resolution,
    hexLayers,
    baseConfig,
    calibration,
  );
  const terrain: TerrainType = resolved.record.terrain ?? 'plains';
  const territoryClass = resolveHexStockingClass(
    coord,
    resolution,
    resolved.record,
    domains,
    territories,
    baseConfig,
    calibration,
  );

  const targetKey = hexKey(coord);
  const existingCount = existingFeatures.filter(
    (f) => hexKey(getEntityHexCoord(f, baseConfig, resolution, calibration)) === targetKey,
  ).length;

  const cleanSeed = seed.trim() || 'c1028-features';
  const hexSeed = `${cleanSeed}:${resolution}:${coord.q},${coord.r}:${mode}:${includeLairs ? 'l' : 't'}:${forcedCategory}`;
  const rng = createSeededRng(hexSeed);

  let drafts: GeneratedFeatureDraft[] = [];
  let slotFormulaNote: string;

  if (mode === 'single_feature') {
    slotFormulaNote = `Single roll (${forcedCategory === 'auto' ? (includeLairs ? 'JJ p. 69 1d10' : 'Terrain-only 1d5') : forcedCategory})`;
    drafts = rollFeatureSlot({
      rng,
      territoryClass,
      includeLairs,
      forcedCategory,
    });
  } else {
    const slotRes = rollHexSlotCount({
      terrain,
      territoryClass,
      claimedPolicy,
      rng,
      allowCivilizedStocking: true,
    });
    slotFormulaNote = slotRes.formulaNote;
    for (let i = 0; i < slotRes.finalSlots; i++) {
      drafts.push(
        ...rollFeatureSlot({
          rng,
          territoryClass,
          includeLairs,
          forcedCategory,
          slotIndex: i,
        }),
      );
    }
  }

  // Ensure generated IDs never collide with existing features (e.g. if GM rolls same hex twice with a new seed)
  const existingIds = new Set(existingFeatures.map((f) => f.id));
  const seedTag = shortSeedHash(`${hexSeed}:${existingCount}`);
  const features = materializeDraftsOnHex({
    imageSize: params.imageSize,
    drafts,
    coord,
    resolution,
    baseConfig,
    calibration,
    existingCountInHex: existingCount,
    seedPrefix: seedTag,
    rng,
  }).map((f, idx) => {
    let candidateId = f.id;
    let suffix = existingCount + idx + 1;
    while (existingIds.has(candidateId)) {
      candidateId = `${f.id}-${suffix}`;
      suffix += 1;
    }
    existingIds.add(candidateId);
    return candidateId === f.id ? f : { ...f, id: candidateId };
  });

  return {
    seed: cleanSeed,
    coord,
    resolution,
    terrain,
    territoryClass,
    slotFormulaNote,
    features,
  };
}

// ---------------------------------------------------------------------------
// 2. Bulk Outlands (Non-Civilized) Non-Destructive Seeded Feature Generation
// ---------------------------------------------------------------------------

/** Budget for synchronous whole-map previews. Selected and edited scopes are sparse. */
export const MAX_MAP_PREVIEW_HEXES = 25_000;

/** Constant-time upper bound. Each staggered row/column can contain at most
 * floor(span / spacing) + 1 centers, including centers on the two edges. */
export function estimateMapHexCount(
  imageSize: Size,
  resolution: HexResolutionMiles,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): number {
  const { width, height } = imageSize;
  if (width <= 0 || height <= 0) return 0;
  const cfg = gridConfigForResolution(baseConfig, resolution);
  const { radiusPx, flatToFlatPx } = computeHexMetrics(cfg.hexMiles, calibration.pixelsPerMile);
  // An imported origin can be finite yet too large for q++ or r++ to advance.
  const extent = Math.max(Math.abs(cfg.originX) + width, Math.abs(cfg.originY) + height);
  if (!(extent / radiusPx < Number.MAX_SAFE_INTEGER / 2)) return Infinity;
  const flat = cfg.orientation === 'flat-top';
  const columns = Math.floor(width / (flat ? 1.5 * radiusPx : flatToFlatPx)) + 1;
  const rows = Math.floor(height / (flat ? flatToFlatPx : 1.5 * radiusPx)) + 1;
  const bound = columns * rows;
  return Number.isSafeInteger(bound) && bound > 0 ? bound : Infinity;
}

/**
 * Enumerates all hex coordinates at `resolution` whose centers lie inside the map
 * image bounds `[0, imageSize.width] × [0, imageSize.height]`, deterministically sorted.
 */
export function enumerateMapHexesInBounds(
  imageSize: Size,
  resolution: HexResolutionMiles,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): AxialCoord[] {
  const bound = estimateMapHexCount(imageSize, resolution, baseConfig, calibration);
  if (!bound) return [];
  if (bound > MAX_MAP_PREVIEW_HEXES) {
    throw new RangeError('Map exceeds the preview limit. Select a smaller region or use edited hexes.');
  }
  const cfg = gridConfigForResolution(baseConfig, resolution);
  const { radiusPx, flatToFlatPx } = computeHexMetrics(cfg.hexMiles, calibration.pixelsPerMile);
  if (radiusPx <= 0 || flatToFlatPx <= 0) return [];

  const results: AxialCoord[] = [];
  if (cfg.orientation === 'flat-top') {
    const colStep = 1.5 * radiusPx;
    const minQ = Math.floor((0 - cfg.originX) / colStep) - 1;
    const maxQ = Math.ceil((imageSize.width - cfg.originX) / colStep) + 1;
    for (let q = minQ; q <= maxQ; q++) {
      const minR = Math.floor((0 - cfg.originY) / flatToFlatPx - 0.5 * q) - 1;
      const maxR = Math.ceil((imageSize.height - cfg.originY) / flatToFlatPx - 0.5 * q) + 1;
      for (let r = minR; r <= maxR; r++) {
        const pt = hexToImagePoint({ q, r }, cfg, calibration);
        if (pt.x >= 0 && pt.x <= imageSize.width && pt.y >= 0 && pt.y <= imageSize.height) {
          results.push({ q, r });
        }
      }
    }
  } else {
    const rowStep = 1.5 * radiusPx;
    const minR = Math.floor((0 - cfg.originY) / rowStep) - 1;
    const maxR = Math.ceil((imageSize.height - cfg.originY) / rowStep) + 1;
    for (let r = minR; r <= maxR; r++) {
      const minQ = Math.floor((0 - cfg.originX) / flatToFlatPx - 0.5 * r) - 1;
      const maxQ = Math.ceil((imageSize.width - cfg.originX) / flatToFlatPx - 0.5 * r) + 1;
      for (let q = minQ; q <= maxQ; q++) {
        const pt = hexToImagePoint({ q, r }, cfg, calibration);
        if (pt.x >= 0 && pt.x <= imageSize.width && pt.y >= 0 && pt.y <= imageSize.height) {
          results.push({ q, r });
        }
      }
    }
  }

  results.sort((a, b) => (a.q !== b.q ? a.q - b.q : a.r - b.r));
  return results;
}

export interface BulkOutlandsGenRequest {
  seed: string;
  scope: BulkOutlandsScope;
  includeLairs: boolean;
  claimedPolicy: ClaimedOutlandPolicy;
  skipWaterHexes: boolean;
  /** Selected 6-mi coords (or active-res coords converted to 6-mi) used when scope === 'selected_outlands'. */
  selectedCoords?: readonly AxialCoord[];
  selectedResolution?: HexResolutionMiles;
}

export interface BulkOutlandsGenPlan {
  seed: string;
  scope: BulkOutlandsScope;
  candidateHexCount: number;
  eligibleOutlandHexCount: number;
  stockedHexCount: number;
  skippedCivilizedCount: number;
  skippedWaterCount: number;
  skippedExistingCount: number;
  skippedClaimedCount: number;
  countsByCategory: Record<Exclude<FeatureCategory, 'custom'>, number>;
  featuresToCreate: GeoFeatureRecord[];
}

/**
 * Plans deterministic, non-destructive bulk feature generation across outland
 * (non-civilized) 6-mile hexes per ACKS II Judges Journal p. 69.
 *
 * Guarantees:
 * - Never touches civilized hexes (`civilized === true`).
 * - Never overwrites, deletes, or adds to any 6-mile hex that already holds >= 1 feature.
 * - Skips `water` hexes when `skipWaterHexes` is true (default per JJ pp. 69, 71–78).
 * - Seeds each hex independently by `${seed}:6:${q},${r}` so results are stable across edits.
 */
export function planBulkOutlandsFeatureGeneration(params: {
  request: BulkOutlandsGenRequest;
  imageSize: Size;
  hexLayers: MultiscaleHexLayers;
  existingFeatures: readonly GeoFeatureRecord[];
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): BulkOutlandsGenPlan {
  const {
    request,
    imageSize,
    hexLayers,
    existingFeatures,
    domains,
    territories,
    baseConfig,
    calibration,
  } = params;

  const cleanSeed = request.seed.trim() || 'c1028-outlands';

  // Gather candidate 6-mile hexes according to requested scope
  let candidateCoords: AxialCoord[] = [];
  if (request.scope === 'edited_outlands') {
    candidateCoords = Object.values(hexLayers.hexes6mi)
      .map((rec) => ({ q: rec.q, r: rec.r }))
      .sort((a, b) => (a.q !== b.q ? a.q - b.q : a.r - b.r));
  } else if (request.scope === 'selected_outlands') {
    const selRes = request.selectedResolution ?? 6;
    const selCfg = gridConfigForResolution(baseConfig, selRes);
    const seen = new Set<string>();
    for (const sc of request.selectedCoords ?? []) {
      const c6 =
        selRes === 6
          ? { q: sc.q, r: sc.r }
          : imagePointToHex(hexToImagePoint(sc, selCfg, calibration), baseConfig, calibration);
      const k = hexKey(c6);
      if (seen.has(k)) continue;
      seen.add(k);
      candidateCoords.push(c6);
    }
    candidateCoords.sort((a, b) => (a.q !== b.q ? a.q - b.q : a.r - b.r));
  } else {
    candidateCoords = enumerateMapHexesInBounds(imageSize, 6, baseConfig, calibration);
  }

  // Index existing features by their containing 6-mile hex so bulk generation is strictly non-destructive
  const hexesWithExistingFeatures = new Set<string>();
  const existingIds = new Set<string>();
  for (const f of existingFeatures) {
    existingIds.add(f.id);
    const c6 = getEntityHexCoord(f, baseConfig, 6, calibration);
    hexesWithExistingFeatures.add(hexKey(c6));
  }

  let eligibleOutlandHexCount = 0;
  let stockedHexCount = 0;
  let skippedCivilizedCount = 0;
  let skippedWaterCount = 0;
  let skippedExistingCount = 0;
  let skippedClaimedCount = 0;
  const countsByCategory: Record<Exclude<FeatureCategory, 'custom'>, number> = {
    lair: 0,
    valuable: 0,
    dangerous: 0,
    unique: 0,
  };
  const featuresToCreate: GeoFeatureRecord[] = [];
  const seedTag = shortSeedHash(cleanSeed);

  for (const coord of candidateCoords) {
    const key = hexKey(coord);
    const rec = hexLayers.hexes6mi[key];

    if (rec?.civilized === true) {
      skippedCivilizedCount += 1;
      continue;
    }
    const terrain: TerrainType = rec?.terrain ?? 'plains';
    if (request.skipWaterHexes && terrain === 'water') {
      skippedWaterCount += 1;
      continue;
    }
    if (hexesWithExistingFeatures.has(key)) {
      skippedExistingCount += 1;
      continue;
    }

    const territoryClass = resolveHexStockingClass(
      coord,
      6,
      rec ?? {
        ...createDefaultHexRecord(coord),
        terrain,
      },
      domains,
      territories,
      baseConfig,
      calibration,
    );

    // Also skip hexes belonging to a Civilized domain even if HexRecord.civilized wasn't explicitly set
    if (territoryClass === 'civilized') {
      skippedCivilizedCount += 1;
      continue;
    }

    if (
      request.claimedPolicy === 'jj_unclaimed_only' &&
      territoryClass !== 'unsettled'
    ) {
      skippedClaimedCount += 1;
      continue;
    }

    eligibleOutlandHexCount += 1;

    const hexSeed = `${cleanSeed}:6:${coord.q},${coord.r}:${request.includeLairs ? 'l' : 't'}`;
    const rng = createSeededRng(hexSeed);
    const slotRes = rollHexSlotCount({
      terrain,
      territoryClass,
      claimedPolicy: request.claimedPolicy,
      rng,
      allowCivilizedStocking: false,
    });

    const drafts: GeneratedFeatureDraft[] = [];
    for (let i = 0; i < slotRes.finalSlots; i++) {
      drafts.push(
        ...rollFeatureSlot({
          rng,
          territoryClass,
          includeLairs: request.includeLairs,
          slotIndex: i,
        }),
      );
    }

    if (drafts.length === 0) continue;

    const created = materializeDraftsOnHex({
      imageSize,
      drafts,
      coord,
      resolution: 6,
      baseConfig,
      calibration,
      existingCountInHex: 0,
      seedPrefix: seedTag,
      rng,
    });

    if (!created.length) continue;
    stockedHexCount += 1;
    for (const ftr of created) {
      let candidateId = ftr.id;
      let suffix = featuresToCreate.length + 1;
      while (existingIds.has(candidateId)) {
        candidateId = `${ftr.id}-b${suffix}`;
        suffix += 1;
      }
      const finalFtr = candidateId === ftr.id ? ftr : { ...ftr, id: candidateId };
      existingIds.add(finalFtr.id);
      if (finalFtr.category !== 'custom') {
        countsByCategory[finalFtr.category] += 1;
      }
      featuresToCreate.push(finalFtr);
    }
  }

  return {
    seed: cleanSeed,
    scope: request.scope,
    candidateHexCount: candidateCoords.length,
    eligibleOutlandHexCount,
    stockedHexCount,
    skippedCivilizedCount,
    skippedWaterCount,
    skippedExistingCount,
    skippedClaimedCount,
    countsByCategory,
    featuresToCreate,
  };
}
