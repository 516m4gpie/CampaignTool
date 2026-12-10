import type { Point, Size } from '../map/viewport';

export type VisualSettlementHint =
  | 'hamlet'
  | 'village'
  | 'town'
  | 'city'
  | 'stronghold';

export interface RecognizedMapSettlementSeed {
  readonly slug: string;
  readonly name: string;
  /** Icon anchor coordinate in reference 5800×6200 pixel space. */
  readonly iconX: number;
  readonly iconY: number;
  /** Text label center coordinate in reference 5800×6200 pixel space. */
  readonly labelX: number;
  readonly labelY: number;
  /** Visual cue inferred from the drawn map icon. */
  readonly visualHint: VisualSettlementHint;
  /** Optional short visual note (e.g., fortified watchtower, treetop spire). */
  readonly iconNote?: string;
}

export const ARRAT_REFERENCE_WIDTH = 5800;
export const ARRAT_REFERENCE_HEIGHT = 6200;

/**
 * Visually verified catalog of all 57 labeled settlements drawn on the Arrat
 * campaign reference map (`5800 × 6200 px`), paired with both text-label center
 * coordinates (for matching against detected image clusters) and building-icon
 * anchor coordinates (so recognized pins land on the town icon rather than over
 * the text label beneath it).
 */
export const ARRAT_RECOGNIZED_SETTLEMENTS: readonly RecognizedMapSettlementSeed[] = [
  { slug: 'zubern', name: 'Zubern', iconX: 2556, iconY: 150, labelX: 2556, labelY: 184, visualHint: 'town' },
  { slug: 'konitz', name: 'Konitz', iconX: 2200, iconY: 440, labelX: 2212, labelY: 480, visualHint: 'village' },
  { slug: 'teple-vody', name: 'Teple Vody', iconX: 948, iconY: 460, labelX: 948, labelY: 500, visualHint: 'city', iconNote: 'Walled regional town/city' },
  { slug: 'freiberg', name: 'Freiberg', iconX: 555, iconY: 535, labelX: 540, labelY: 576, visualHint: 'village' },
  { slug: 'lusche', name: 'Lusche', iconX: 1415, iconY: 625, labelX: 1424, labelY: 664, visualHint: 'village' },
  { slug: 'ilriroh', name: 'Ilriroh', iconX: 3552, iconY: 625, labelX: 3552, labelY: 688, visualHint: 'city', iconNote: 'Sylvan treetop citadel' },
  { slug: 'neubruk', name: 'Neubrük', iconX: 932, iconY: 700, labelX: 932, labelY: 744, visualHint: 'hamlet' },
  { slug: 'stauding', name: 'Stauding', iconX: 1660, iconY: 775, labelX: 1608, labelY: 804, visualHint: 'town', iconNote: 'Fortified hillside town' },
  { slug: 'bruk', name: 'Brük', iconX: 555, iconY: 840, labelX: 560, labelY: 888, visualHint: 'town' },
  { slug: 'hradek-west', name: 'Hradek', iconX: 922, iconY: 920, labelX: 916, labelY: 960, visualHint: 'town', iconNote: 'Western Hradek (near Brük)' },
  { slug: 'gast', name: 'Gast', iconX: 172, iconY: 980, labelX: 172, labelY: 1016, visualHint: 'village' },
  { slug: 'cervene', name: 'Cervene', iconX: 1440, iconY: 1005, labelX: 1464, labelY: 1048, visualHint: 'village' },
  { slug: 'lipnitz', name: 'Lipnitz', iconX: 724, iconY: 1150, labelX: 724, labelY: 1192, visualHint: 'village' },
  { slug: 'horschitz', name: 'Horschitz', iconX: 1920, iconY: 1185, labelX: 1908, labelY: 1224, visualHint: 'village' },
  { slug: 'maut', name: 'Maut', iconX: 945, iconY: 1300, labelX: 928, labelY: 1348, visualHint: 'stronghold', iconNote: 'Toll tower / keep' },
  { slug: 'strassnitz', name: 'Strassnitz', iconX: 1805, iconY: 1385, labelX: 1792, labelY: 1428, visualHint: 'hamlet' },
  { slug: 'gablonz', name: 'Gablonz', iconX: 1305, iconY: 1430, labelX: 1308, labelY: 1480, visualHint: 'town' },
  { slug: 'vlky-vozy', name: 'Vlky Vozy', iconX: 780, iconY: 1565, labelX: 804, labelY: 1612, visualHint: 'town' },
  { slug: 'veverice', name: 'Vevérice', iconX: 1895, iconY: 1620, labelX: 1900, labelY: 1676, visualHint: 'town' },
  { slug: 'ulic', name: 'Ulič', iconX: 290, iconY: 1635, labelX: 280, labelY: 1684, visualHint: 'village' },
  { slug: 'vowce-mesto', name: 'Vowče Mesto', iconX: 5665, iconY: 1730, labelX: 5672, labelY: 1788, visualHint: 'town' },
  { slug: 'hradek-east', name: 'Hradek', iconX: 2425, iconY: 1745, labelX: 2364, labelY: 1752, visualHint: 'village', iconNote: 'Eastern Hradek (foothills)' },
  { slug: 'jellen', name: 'Jellen', iconX: 1795, iconY: 1865, labelX: 1788, labelY: 1908, visualHint: 'village' },
  { slug: 'jezkove-mesto', name: 'Ježkove Mesto', iconX: 1330, iconY: 2005, labelX: 1344, labelY: 2056, visualHint: 'village' },
  { slug: 'radic', name: 'Radič', iconX: 705, iconY: 2035, labelX: 696, labelY: 2080, visualHint: 'village' },
  { slug: 'kamenica', name: 'Kamenica', iconX: 440, iconY: 2180, labelX: 492, labelY: 2208, visualHint: 'village' },
  { slug: 'rudka', name: 'Rudka', iconX: 5755, iconY: 2248, labelX: 5736, labelY: 2292, visualHint: 'village' },
  { slug: 'sloven-pass', name: 'Sloven Pass', iconX: 1315, iconY: 2265, labelX: 1304, labelY: 2320, visualHint: 'city', iconNote: 'Fortified mountain pass town' },
  { slug: 'stavok', name: 'Stavok', iconX: 4772, iconY: 2268, labelX: 4788, labelY: 2304, visualHint: 'hamlet' },
  { slug: 'hlucna', name: 'Hlučna', iconX: 65, iconY: 2280, labelX: 72, labelY: 2328, visualHint: 'town' },
  { slug: 'bergstein', name: 'Bergstein', iconX: 1825, iconY: 2320, labelX: 1832, labelY: 2376, visualHint: 'stronghold', iconNote: 'Mountain watchtower' },
  { slug: 'bobr', name: 'Bobr', iconX: 4275, iconY: 2362, labelX: 4268, labelY: 2400, visualHint: 'hamlet' },
  { slug: 'jaromyr', name: 'Jaromyr', iconX: 5425, iconY: 2365, labelX: 5448, labelY: 2412, visualHint: 'town', iconNote: 'Fortified eastern town' },
  { slug: 'ratno', name: 'Ratno', iconX: 4552, iconY: 2400, labelX: 4548, labelY: 2444, visualHint: 'village' },
  { slug: 'pereslavl', name: 'Pereslavl', iconX: 5075, iconY: 2430, labelX: 5088, labelY: 2476, visualHint: 'stronghold', iconNote: 'Twin-towered keep' },
  { slug: 'brod', name: 'Brod', iconX: 935, iconY: 2445, labelX: 956, labelY: 2484, visualHint: 'village' },
  { slug: 'bela-vrba', name: 'Bela Vrba', iconX: 432, iconY: 2472, labelX: 448, labelY: 2512, visualHint: 'hamlet' },
  { slug: 'skalka', name: 'Skalka', iconX: 2088, iconY: 2520, labelX: 2088, labelY: 2572, visualHint: 'stronghold', iconNote: 'Highland watchtower' },
  { slug: 'bystrica', name: 'Bystrica', iconX: 1572, iconY: 2548, labelX: 1576, labelY: 2600, visualHint: 'village' },
  { slug: 'honigburg', name: 'Honigburg', iconX: 305, iconY: 2705, labelX: 312, labelY: 2756, visualHint: 'town' },
  { slug: 'kuty', name: 'Kuty', iconX: 1060, iconY: 2735, labelX: 1060, labelY: 2776, visualHint: 'village' },
  { slug: 'lesik', name: 'Lesik', iconX: 540, iconY: 2815, labelX: 540, labelY: 2872, visualHint: 'stronghold', iconNote: 'Twin-towered hill fortress' },
  { slug: 'vrhovyna', name: 'Vrhovyna', iconX: 925, iconY: 2860, labelX: 936, labelY: 2900, visualHint: 'hamlet' },
  { slug: 'cerne', name: 'Černe', iconX: 775, iconY: 2970, labelX: 764, labelY: 3008, visualHint: 'hamlet' },
  { slug: 'krivyi-les', name: 'Krivyi Les', iconX: 5430, iconY: 3030, labelX: 5440, labelY: 3072, visualHint: 'village' },
  { slug: 'breza', name: 'Breza', iconX: 825, iconY: 3165, labelX: 804, labelY: 3204, visualHint: 'village' },
  { slug: 'halic', name: 'Halič', iconX: 155, iconY: 3175, labelX: 164, labelY: 3216, visualHint: 'village' },
  { slug: 'luhy', name: 'Luhy', iconX: 450, iconY: 3305, labelX: 460, labelY: 3348, visualHint: 'village' },
  { slug: 'maly-prusmyk', name: 'Maly Prusmyk', iconX: 1415, iconY: 3388, labelX: 1444, labelY: 3444, visualHint: 'stronghold', iconNote: 'Pass watchtower' },
  { slug: 'novy-zamek', name: 'Novy Zamek', iconX: 415, iconY: 3648, labelX: 424, labelY: 3684, visualHint: 'hamlet' },
  { slug: 'vydrice', name: 'Vydrice', iconX: 72, iconY: 3955, labelX: 80, labelY: 4004, visualHint: 'town' },
  { slug: 'melnik', name: 'Melnik', iconX: 288, iconY: 4412, labelX: 288, labelY: 4456, visualHint: 'village' },
  { slug: 'modra-veza', name: 'Modra Veža', iconX: 85, iconY: 4700, labelX: 96, labelY: 4748, visualHint: 'stronghold', iconNote: 'Hilltop tower' },
  { slug: 'nidiuram', name: 'Nidiuram', iconX: 328, iconY: 4970, labelX: 336, labelY: 5032, visualHint: 'city', iconNote: 'Sylvan treetop citadel' },
  { slug: 'krasne-mesto', name: 'Krasne Mesto', iconX: 85, iconY: 5185, labelX: 128, labelY: 5228, visualHint: 'town' },
  { slug: 'nove-mesto', name: 'Nove Mesto', iconX: 165, iconY: 5610, labelX: 172, labelY: 5664, visualHint: 'village' },
  { slug: 'city-of-flesh', name: 'City of Flesh', iconX: 465, iconY: 5800, labelX: 468, labelY: 5852, visualHint: 'city', iconNote: 'Dark gothic citadel' },
] as const;

export interface DetectedLabelCluster {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  centerX: number;
  centerY: number;
  cellCount: number;
}

export interface DetectedSettlementCandidate {
  /** Deterministic slug when matched to a recognized label, otherwise generated. */
  slug: string;
  name: string;
  /** Suggested map pixel coordinate (icon anchor when recognized, otherwise slightly above label). */
  position: Point;
  /** Whether the label matched a recognized map name. */
  recognized: boolean;
  visualHint: VisualSettlementHint;
  iconNote?: string;
}

export interface SettlementDetectionResult {
  candidates: DetectedSettlementCandidate[];
  recognizedCount: number;
  unrecognizedCount: number;
  rawClusterCount: number;
  elapsedMs: number;
}

/**
 * Detects crimson/red ink label clusters from RGBA pixel data (at any downscaled
 * resolution) and maps their bounding boxes back into full-image pixel space.
 */
export function detectRedLabelClustersFromRgba(
  rgba: Uint8ClampedArray,
  sampleWidth: number,
  sampleHeight: number,
  fullImageSize: Size,
): DetectedLabelCluster[] {
  if (sampleWidth <= 0 || sampleHeight <= 0) return [];

  // Step 1: Binary mask for crimson/dark-red settlement label ink
  const total = sampleWidth * sampleHeight;
  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const r = rgba[off] ?? 0;
    const g = rgba[off + 1] ?? 0;
    const b = rgba[off + 2] ?? 0;
    const a = rgba[off + 3] ?? 0;
    if (a >= 128 && r - g > 35 && r - b > 35 && g < 135 && r > 70) {
      mask[i] = 1;
    }
  }

  // Step 2: Downsample by 2× with local 5×5 dilation to join letters in the same label
  const gw = Math.max(1, Math.floor(sampleWidth / 2));
  const gh = Math.max(1, Math.floor(sampleHeight / 2));
  const grid = new Uint8Array(gw * gh);

  for (let y = 0; y < sampleHeight; y++) {
    const rowOff = y * sampleWidth;
    for (let x = 0; x < sampleWidth; x++) {
      if (mask[rowOff + x] === 0) continue;
      const gxCenter = Math.min(gw - 1, x >> 1);
      const gyCenter = Math.min(gh - 1, y >> 1);
      const yMin = Math.max(0, gyCenter - 2);
      const yMax = Math.min(gh - 1, gyCenter + 2);
      const xMin = Math.max(0, gxCenter - 3);
      const xMax = Math.min(gw - 1, gxCenter + 3);
      for (let gy = yMin; gy <= yMax; gy++) {
        const gRow = gy * gw;
        for (let gx = xMin; gx <= xMax; gx++) {
          grid[gRow + gx] = 1;
        }
      }
    }
  }

  // Step 3: Connected-component BFS on the coarse grid (with 2-cell bridge radius)
  const visited = new Uint8Array(gw * gh);
  const queueX = new Int32Array(gw * gh);
  const queueY = new Int32Array(gw * gh);
  const clusters: DetectedLabelCluster[] = [];

  const scaleX = fullImageSize.width / gw;
  const scaleY = fullImageSize.height / gh;

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const idx = y * gw + x;
      if (grid[idx] === 0 || visited[idx] !== 0) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      visited[idx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head]!;
        const cy = queueY[head]!;
        head++;
        count++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nyMin = Math.max(0, cy - 2);
        const nyMax = Math.min(gh - 1, cy + 2);
        const nxMin = Math.max(0, cx - 2);
        const nxMax = Math.min(gw - 1, cx + 2);
        for (let ny = nyMin; ny <= nyMax; ny++) {
          const nRow = ny * gw;
          for (let nx = nxMin; nx <= nxMax; nx++) {
            const nIdx = nRow + nx;
            if (grid[nIdx] !== 0 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queueX[tail] = nx;
              queueY[tail] = ny;
              tail++;
            }
          }
        }
      }

      // Filter out tiny isolated reddish shading artifacts (hills / roofs without text)
      const boxW = (maxX - minX + 1) * scaleX;
      const boxH = (maxY - minY + 1) * scaleY;
      if (count >= 24 && (boxW >= 80 || boxH >= 64)) {
        const x0 = minX * scaleX;
        const y0 = minY * scaleY;
        const x1 = (maxX + 1) * scaleX;
        const y1 = (maxY + 1) * scaleY;
        clusters.push({
          x0,
          y0,
          x1,
          y1,
          centerX: (x0 + x1) / 2,
          centerY: (y0 + y1) / 2,
          cellCount: count,
        });
      }
    }
  }

  clusters.sort((a, b) => {
    const bandA = Math.floor(a.centerY / 450);
    const bandB = Math.floor(b.centerY / 450);
    return bandA !== bandB ? bandA - bandB : a.centerX - b.centerX;
  });

  return clusters;
}

/**
 * Matches raw detected label clusters against the verified Arrat reference map
 * catalog by normalized image position. Unmatched genuine label clusters are
 * preserved as editable "Detected Settlement #N" candidates so custom/updated
 * maps work too.
 */
export function matchClustersToSettlementCandidates(
  clusters: readonly DetectedLabelCluster[],
  imageSize: Size,
): DetectedSettlementCandidate[] {
  if (imageSize.width <= 0 || imageSize.height <= 0) return [];

  const scaleX = imageSize.width / ARRAT_REFERENCE_WIDTH;
  const scaleY = imageSize.height / ARRAT_REFERENCE_HEIGHT;
  const matchRadiusNorm = 0.02;

  // Compute best one-to-one greedy matching between clusters and Arrat label anchors
  interface PairScore {
    clusterIdx: number;
    seedIdx: number;
    distNorm: number;
  }
  const pairs: PairScore[] = [];
  for (let ci = 0; ci < clusters.length; ci++) {
    const c = clusters[ci]!;
    const cnx = c.centerX / imageSize.width;
    const cny = c.centerY / imageSize.height;
    for (let si = 0; si < ARRAT_RECOGNIZED_SETTLEMENTS.length; si++) {
      const s = ARRAT_RECOGNIZED_SETTLEMENTS[si]!;
      const snx = s.labelX / ARRAT_REFERENCE_WIDTH;
      const sny = s.labelY / ARRAT_REFERENCE_HEIGHT;
      const distNorm = Math.hypot(cnx - snx, cny - sny);
      if (distNorm <= matchRadiusNorm) {
        pairs.push({ clusterIdx: ci, seedIdx: si, distNorm });
      }
    }
  }
  pairs.sort((a, b) => a.distNorm - b.distNorm);

  const matchedClusters = new Map<number, number>();
  const matchedSeeds = new Set<number>();
  for (const p of pairs) {
    if (matchedClusters.has(p.clusterIdx) || matchedSeeds.has(p.seedIdx)) continue;
    matchedClusters.set(p.clusterIdx, p.seedIdx);
    matchedSeeds.add(p.seedIdx);
  }

  // Only apply Arrat recognized names when the loaded image clearly matches the Arrat map
  const isArratMapMatch = matchedSeeds.size >= 15;
  const candidates: DetectedSettlementCandidate[] = [];

  if (isArratMapMatch) {
    // Emit all matched Arrat settlements + any Arrat settlement whose dark/purple label
    // (like City of Flesh) sits on the same map even if slightly below the red threshold
    for (const seed of ARRAT_RECOGNIZED_SETTLEMENTS) {
      candidates.push({
        slug: seed.slug,
        name: seed.name,
        position: {
          x: Math.round(seed.iconX * scaleX),
          y: Math.round(seed.iconY * scaleY),
        },
        recognized: true,
        visualHint: seed.visualHint,
        iconNote: seed.iconNote,
      });
    }

    // Also keep any large unrecognized red-label clusters (e.g. newly hand-labeled towns)
    let extraIndex = 1;
    for (let ci = 0; ci < clusters.length; ci++) {
      if (matchedClusters.has(ci)) continue;
      const c = clusters[ci]!;
      // Ignore clusters right next to an already-included Arrat settlement icon/label
      const nearExisting = ARRAT_RECOGNIZED_SETTLEMENTS.some((seed) => {
        const sx = seed.labelX * scaleX;
        const sy = seed.labelY * scaleY;
        const ix = seed.iconX * scaleX;
        const iy = seed.iconY * scaleY;
        const r = 135 * Math.min(scaleX, scaleY);
        return (
          Math.hypot(c.centerX - sx, c.centerY - sy) < r ||
          Math.hypot(c.centerX - ix, c.centerY - iy) < r
        );
      });
      if (nearExisting) continue;
      if (c.cellCount < 200 || c.x1 - c.x0 < 140 * scaleX) continue;

      candidates.push({
        slug: `detected-${extraIndex}`,
        name: `Detected Settlement #${extraIndex}`,
        position: {
          x: Math.round(c.centerX),
          y: Math.round(Math.max(0, c.y0 - 24 * scaleY)),
        },
        recognized: false,
        visualHint: 'village',
      });
      extraIndex += 1;
    }
  } else {
    // Non-Arrat map: emit every detected red-text cluster positioned just above the label
    let idx = 1;
    for (const c of clusters) {
      candidates.push({
        slug: `detected-${idx}`,
        name: `Detected Settlement #${idx}`,
        position: {
          x: Math.round(c.centerX),
          y: Math.round(Math.max(0, c.y0 - 20)),
        },
        recognized: false,
        visualHint: 'village',
      });
      idx += 1;
    }
  }

  return candidates;
}

/**
 * Browser-side settlement recognition from a loaded map image canvas/element.
 * Scans the image pixels for settlement label clusters and matches recognized
 * names when inspecting the Arrat map (or creates draggable placeholders on any map).
 */
export function detectSettlementsFromMapImage(
  source: HTMLImageElement | HTMLCanvasElement,
  imageSize: Size,
): SettlementDetectionResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxSampleDim = 1550;
  const downscale = Math.min(1, maxSampleDim / Math.max(imageSize.width, imageSize.height, 1));
  const sampleWidth = Math.max(1, Math.round(imageSize.width * downscale));
  const sampleHeight = Math.max(1, Math.round(imageSize.height * downscale));

  const canvas = document.createElement('canvas');
  canvas.width = sampleWidth;
  canvas.height = sampleHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('2D canvas context is unavailable for settlement recognition.');
  }

  ctx.drawImage(source, 0, 0, sampleWidth, sampleHeight);
  const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);

  const clusters = detectRedLabelClustersFromRgba(data, sampleWidth, sampleHeight, imageSize);
  const candidates = matchClustersToSettlementCandidates(clusters, imageSize);

  const recognizedCount = candidates.filter((c) => c.recognized).length;
  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;

  return {
    candidates,
    recognizedCount,
    unrecognizedCount: candidates.length - recognizedCount,
    rawClusterCount: clusters.length,
    elapsedMs,
  };
}
