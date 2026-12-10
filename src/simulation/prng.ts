/**
 * Shared deterministic seeded PRNG helpers (FNV-1a 32-bit + Mulberry32).
 *
 * Used across Land Value rolls (`economy.ts`), mining capacity/reserves rolls
 * (`mining.ts`), monthly morale & growth simulation (`moraleSimulation.ts`),
 * and Judges Journal feature generation (`featureGenerator.ts`).
 */

/** Computes unsigned 32-bit FNV-1a hash of a UTF-16 string. */
export function hashFnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic 32-bit Mulberry32 PRNG returning floats in `[0, 1)`. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hashes a string seed via FNV-1a 32-bit into a Mulberry32 PRNG returning `[0, 1)`. */
export function createSeededRng(seed: string): () => number {
  const hashed = hashFnv1a32(seed);
  return mulberry32(hashed || 0x9e3779b9);
}

/** Short deterministic base-36 seed hash (up to 6 chars) for stable generated entity IDs. */
export function shortSeedHash(seed: string): string {
  return hashFnv1a32(seed).toString(36).slice(0, 6);
}
