import type { HexOrientation } from './hexGrid';

export type DetectionMethod = 'paired-diff' | 'single-image';
export type DetectionConfidence = 'high' | 'medium' | 'low';

export interface GridDetectionResult {
  method: DetectionMethod;
  orientation: HexOrientation;
  /** Detected flat-to-flat hex size in original image pixels. */
  flatToFlatPx: number;
  /** Implied pixelsPerMile for the requested hexMiles (default 6). */
  pixelsPerMile: number;
  /** Center of axial hex (0, 0) in original image pixel coordinates. */
  originX: number;
  originY: number;
  /** Number of periodic edge lines matched during linear regression. */
  matchedEdges: number;
  /** Mean sub-pixel residual across matched edge lines (pixels). */
  meanResidualPx: number;
  /** Relative periodicity strength score (higher = stronger regular grid signal). */
  score: number;
  confidence: DetectionConfidence;
}

export interface RgbaBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface DetectionOptions {
  /** Campaign miles per hex (flat-to-flat). Default: 6. */
  hexMiles?: number;
  /** Optional crop offset if the RGBA buffer is a 1:1 sub-region of a larger image. */
  cropOffsetX?: number;
  cropOffsetY?: number;
  /** Minimum candidate half-hex spacing in pixels (default 12 -> 24 px full hex). */
  minHalfSpacingPx?: number;
  /** Maximum candidate half-hex spacing in pixels (default 320 -> 640 px full hex). */
  maxHalfSpacingPx?: number;
}

const SQRT3 = Math.sqrt(3);
const MAX_ANALYSIS_DIM = 2200;

interface AxisPeriodEstimate {
  halfSpacingPx: number;
  edgePhasePx: number;
  matchedEdges: number;
  meanResidualPx: number;
  score: number;
}

function positiveMod(value: number, period: number): number {
  const m = value % period;
  return m < 0 ? m + period : m;
}

/**
 * Estimates dominant periodic spacing (half flat-to-flat hex size) and sub-pixel
 * phase along a 1D edge-energy profile using detrended autocorrelation, fundamental
 * harmonic disambiguation, phase sweep, and OLS peak regression.
 */
function estimateAxisPeriodicity(
  profile: Float64Array,
  minHalfPx: number,
  maxHalfPx: number,
): AxisPeriodEstimate | null {
  const n = profile.length;
  const maxLag = Math.min(maxHalfPx, Math.floor(n / 3));
  const minLag = Math.max(8, Math.floor(minHalfPx));
  if (maxLag <= minLag) {
    return null;
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += profile[i]!;
  mean /= n;

  const centered = new Float64Array(n);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const v = profile[i]! - mean;
    centered[i] = v;
    variance += v * v;
  }
  if (variance <= 1e-6) {
    return null;
  }

  const acf = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      sum += centered[i]! * centered[i + lag]!;
    }
    acf[lag] = sum / (variance * (count / n));
  }

  // Score candidate lags by combining fundamental + 2x + 3x harmonics
  let bestLag = minLag;
  let bestComb = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let comb = acf[lag]!;
    let weight = 1;
    if (lag * 2 <= maxLag) {
      comb += 0.65 * acf[lag * 2]!;
      weight += 0.65;
    }
    if (lag * 3 <= maxLag) {
      comb += 0.35 * acf[lag * 3]!;
      weight += 0.35;
    }
    const normalized = comb / weight;
    if (normalized > bestComb) {
      bestComb = normalized;
      bestLag = lag;
    }
  }

  // Iteratively reduce to the true fundamental half-hex period (smallest strong subharmonic)
  let reduced = true;
  while (reduced) {
    reduced = false;
    for (const divisor of [5, 4, 3, 2]) {
      const approx = Math.round(bestLag / divisor);
      if (approx < minLag) continue;
      let localBest = approx;
      for (let d = -2; d <= 2; d++) {
        const idx = approx + d;
        if (idx >= minLag && idx <= maxLag && acf[idx]! > acf[localBest]!) {
          localBest = idx;
        }
      }
      if (localBest < bestLag && acf[localBest]! >= acf[bestLag]! * 0.52) {
        bestLag = localBest;
        reduced = true;
        break;
      }
    }
  }

  // Sweep phase in [0, bestLag) at 0.5 px steps to find coarse edge alignment
  let bestPhase = 0;
  let bestPhaseEnergy = -Infinity;
  for (let phase = 0; phase < bestLag; phase += 0.5) {
    let energy = 0;
    let count = 0;
    for (let pos = phase; pos < n - 1; pos += bestLag) {
      const idx = Math.round(pos);
      if (idx >= 1 && idx < n - 1) {
        energy += profile[idx]! + 0.5 * (profile[idx - 1]! + profile[idx + 1]!);
        count += 1;
      }
    }
    if (count > 0 && energy / count > bestPhaseEnergy) {
      bestPhaseEnergy = energy / count;
      bestPhase = phase;
    }
  }

  // Measure contrast between on-edge energy and off-edge energy (halfway between edges)
  let offPhaseEnergy = 0;
  let offCount = 0;
  for (let pos = bestPhase + bestLag * 0.5; pos < n - 1; pos += bestLag) {
    const idx = Math.round(pos);
    if (idx >= 1 && idx < n - 1) {
      offPhaseEnergy += profile[idx]! + 0.5 * (profile[idx - 1]! + profile[idx + 1]!);
      offCount += 1;
    }
  }
  const avgOff = offCount > 0 ? offPhaseEnergy / offCount : 0;
  const contrastRatio = bestPhaseEnergy / Math.max(1e-3, avgOff + mean * 0.15);

  // Extract centroid peak positions around each predicted edge and fit linear regression
  const matched: Array<{ k: number; pos: number; strength: number }> = [];
  const searchRadius = Math.max(2, Math.min(5, Math.floor(bestLag * 0.12)));
  const minPeakThreshold = mean + (bestPhaseEnergy * 0.5 - mean) * 0.35;

  const numSteps = Math.floor((n - 2 - bestPhase) / bestLag);
  for (let k = 0; k <= numSteps; k++) {
    const expected = bestPhase + k * bestLag;
    const centerIdx = Math.round(expected);
    if (centerIdx - searchRadius < 1 || centerIdx + searchRadius >= n - 1) continue;

    let localMaxIdx = centerIdx;
    for (let i = centerIdx - searchRadius; i <= centerIdx + searchRadius; i++) {
      if (profile[i]! > profile[localMaxIdx]!) {
        localMaxIdx = i;
      }
    }
    if (profile[localMaxIdx]! < minPeakThreshold) continue;

    // Weighted centroid over [localMaxIdx - 2 .. localMaxIdx + 2]
    let wSum = 0;
    let pSum = 0;
    const baseline = Math.min(
      profile[Math.max(0, localMaxIdx - 3)]!,
      profile[Math.min(n - 1, localMaxIdx + 3)]!,
    );
    for (let d = -2; d <= 2; d++) {
      const idx = localMaxIdx + d;
      if (idx >= 0 && idx < n) {
        const w = Math.max(0, profile[idx]! - baseline);
        wSum += w;
        pSum += idx * w;
      }
    }
    const subpixelPos = wSum > 0 ? pSum / wSum : localMaxIdx;
    matched.push({ k, pos: subpixelPos, strength: profile[localMaxIdx]! });
  }

  if (matched.length < 3) {
    return null;
  }

  // Two-pass OLS regression (second pass rejects > 2.5 px outliers)
  const fitLine = (pts: typeof matched) => {
    const count = pts.length;
    let mk = 0;
    let mp = 0;
    for (const pt of pts) {
      mk += pt.k;
      mp += pt.pos;
    }
    mk /= count;
    mp /= count;
    let num = 0;
    let den = 0;
    for (const pt of pts) {
      num += (pt.k - mk) * (pt.pos - mp);
      den += (pt.k - mk) * (pt.k - mk);
    }
    if (den <= 1e-6) return null;
    const slope = num / den;
    const intercept = mp - slope * mk;
    return { slope, intercept };
  };

  const pass1 = fitLine(matched);
  if (!pass1) return null;
  const inliers = matched.filter(
    (pt) => Math.abs(pt.pos - (pass1.intercept + pt.k * pass1.slope)) <= 2.5,
  );
  const finalPts = inliers.length >= 3 ? inliers : matched;
  const pass2 = fitLine(finalPts);
  if (!pass2) return null;

  let residualSum = 0;
  for (const pt of finalPts) {
    residualSum += Math.abs(pt.pos - (pass2.intercept + pt.k * pass2.slope));
  }
  const meanResidualPx = residualSum / finalPts.length;
  const acfPeak = Math.max(0, acf[bestLag]!);
  const score = acfPeak * Math.min(8, Math.max(0.1, contrastRatio - 1));

  return {
    halfSpacingPx: pass2.slope,
    edgePhasePx: positiveMod(pass2.intercept, pass2.slope * 2),
    matchedEdges: finalPts.length,
    meanResidualPx,
    score,
  };
}

/**
 * Estimates the orthogonal phase (originX for flat-top, originY for pointy-top) by
 * correlating the alternating hex-edge segment template along the detected edge lines.
 */
function estimateOrthogonalPhase(
  edgeMap: Uint8Array,
  width: number,
  height: number,
  orientation: HexOrientation,
  halfSpacingPx: number,
  edgePhasePx: number,
): number {
  const flatToFlatPx = halfSpacingPx * 2;
  const radiusPx = flatToFlatPx / SQRT3;
  const orthoStep = 1.5 * radiusPx; // spacing between adjacent columns (or rows)
  const twoStepPeriod = 2 * orthoStep; // full repeating period on a single edge line
  const halfEdgeLen = radiusPx * 0.5; // exact horizontal edge span [-0.5*R, +0.5*R]
  const gapHalfLen = radiusPx * 0.5; // adjacent non-edge gap centered at +orthoStep

  const primaryLen = orientation === 'flat-top' ? height : width;
  const orthoLen = orientation === 'flat-top' ? width : height;

  // Pre-build average 1D edge signal for even-k and odd-k detected edge lines
  const evenSignal = new Float64Array(orthoLen);
  const oddSignal = new Float64Array(orthoLen);
  let evenLines = 0;
  let oddLines = 0;

  // Start from the first edge position >= 2
  const firstEdge = positiveMod(edgePhasePx, halfSpacingPx);
  const firstParity =
    Math.round((firstEdge - positiveMod(edgePhasePx, flatToFlatPx)) / halfSpacingPx) & 1;

  for (
    let idx = 0, pos = firstEdge;
    pos < primaryLen - 2;
    idx += 1, pos += halfSpacingPx
  ) {
    const pInt = Math.round(pos);
    if (pInt < 1 || pInt >= primaryLen - 1) continue;
    const isOdd = ((idx + firstParity) & 1) === 1;
    const target = isOdd ? oddSignal : evenSignal;

    if (orientation === 'flat-top') {
      const rowPrev = (pInt - 1) * width;
      const rowCurr = pInt * width;
      const rowNext = (pInt + 1) * width;
      for (let x = 0; x < width; x++) {
        const v = Math.max(
          edgeMap[rowPrev + x]!,
          edgeMap[rowCurr + x]!,
          edgeMap[rowNext + x]!,
        );
        target[x] = target[x]! + v;
      }
    } else {
      for (let y = 0; y < height; y++) {
        const base = y * width + pInt;
        const v = Math.max(edgeMap[base - 1]!, edgeMap[base]!, edgeMap[base + 1]!);
        target[y] = target[y]! + v;
      }
    }

    if (isOdd) oddLines += 1;
    else evenLines += 1;
  }

  if (evenLines > 0) {
    for (let i = 0; i < orthoLen; i++) evenSignal[i] = evenSignal[i]! / evenLines;
  }
  if (oddLines > 0) {
    for (let i = 0; i < orthoLen; i++) oddSignal[i] = oddSignal[i]! / oddLines;
  }

  // Prefix sums for O(1) segment integral evaluation
  const evenPrefix = new Float64Array(orthoLen + 1);
  const oddPrefix = new Float64Array(orthoLen + 1);
  for (let i = 0; i < orthoLen; i++) {
    evenPrefix[i + 1] = evenPrefix[i]! + evenSignal[i]!;
    oddPrefix[i + 1] = oddPrefix[i]! + oddSignal[i]!;
  }

  const rangeSum = (prefix: Float64Array, start: number, end: number): number => {
    const a = Math.max(0, Math.min(orthoLen, Math.round(start)));
    const b = Math.max(0, Math.min(orthoLen, Math.round(end)));
    return b > a ? prefix[b]! - prefix[a]! : 0;
  };

  // Matched filter: +1 on exact edge [-0.5R, +0.5R], -1 on immediate flanking shoulders [-0.85R,-0.5R] and [+0.5R,+0.85R]
  const shoulderOuter = radiusPx * 0.85;
  const scoreEdgeTemplate = (prefix: Float64Array, center: number): number => {
    const onEdge = rangeSum(prefix, center - halfEdgeLen, center + halfEdgeLen);
    const leftShoulder = rangeSum(prefix, center - shoulderOuter, center - halfEdgeLen);
    const rightShoulder = rangeSum(prefix, center + halfEdgeLen, center + shoulderOuter);
    const oppGap = rangeSum(
      prefix,
      center + orthoStep - gapHalfLen,
      center + orthoStep + gapHalfLen,
    );
    return onEdge - 1.1 * (leftShoulder + rightShoulder) - 0.5 * oppGap;
  };

  const scoreCandidate = (phase: number): number => {
    let score = 0;
    for (let c = phase - twoStepPeriod; c < orthoLen + twoStepPeriod; c += twoStepPeriod) {
      score += scoreEdgeTemplate(evenPrefix, c);
    }
    for (
      let c = phase + orthoStep - twoStepPeriod;
      c < orthoLen + twoStepPeriod;
      c += twoStepPeriod
    ) {
      score += scoreEdgeTemplate(oddPrefix, c);
    }
    return score;
  };

  // Coarse 1 px sweep over [0, twoStepPeriod)
  let bestPhase = 0;
  let bestScore = -Infinity;
  for (let p = 0; p < twoStepPeriod; p += 1) {
    const s = scoreCandidate(p);
    if (s > bestScore) {
      bestScore = s;
      bestPhase = p;
    }
  }

  // Fine 0.1 px refinement around bestPhase
  let refinedPhase = bestPhase;
  let refinedScore = bestScore;
  for (let d = -2; d <= 2; d += 0.1) {
    const p = positiveMod(bestPhase + d, twoStepPeriod);
    const s = scoreCandidate(p);
    if (s > refinedScore) {
      refinedScore = s;
      refinedPhase = p;
    }
  }

  return refinedPhase;
}

/**
 * Normalizes a valid hex center (cx, cy) into a canonical top-left origin
 * within [0, colStep) × [0, flatToFlatPx) for flat-top (or symmetric for pointy-top)
 * while preserving exact hex lattice parity!
 */
function normalizeOriginToTopLeft(
  cx: number,
  cy: number,
  orientation: HexOrientation,
  flatToFlatPx: number,
): { originX: number; originY: number } {
  const radiusPx = flatToFlatPx / SQRT3;
  const majorStep = 1.5 * radiusPx;

  if (orientation === 'flat-top') {
    const colShift = Math.floor(cx / majorStep);
    const originX = cx - colShift * majorStep;
    const shiftedY = cy - colShift * (flatToFlatPx * 0.5);
    const originY = positiveMod(shiftedY, flatToFlatPx);
    return {
      originX: Number(originX.toFixed(2)),
      originY: Number(originY.toFixed(2)),
    };
  }

  const rowShift = Math.floor(cy / majorStep);
  const originY = cy - rowShift * majorStep;
  const shiftedX = cx - rowShift * (flatToFlatPx * 0.5);
  const originX = positiveMod(shiftedX, flatToFlatPx);
  return {
    originX: Number(originX.toFixed(2)),
    originY: Number(originY.toFixed(2)),
  };
}

function classifyConfidence(
  score: number,
  meanResidualPx: number,
  matchedEdges: number,
): DetectionConfidence {
  if (matchedEdges >= 6 && meanResidualPx <= 0.75 && score >= 0.35) {
    return 'high';
  }
  if (matchedEdges >= 4 && meanResidualPx <= 1.5 && score >= 0.12) {
    return 'medium';
  }
  return 'low';
}

function finalizeFromEdgeMaps(
  method: DetectionMethod,
  horizProfile: Float64Array,
  vertProfile: Float64Array,
  edgeMapH: Uint8Array,
  edgeMapV: Uint8Array,
  width: number,
  height: number,
  options: DetectionOptions,
): GridDetectionResult {
  const hexMiles = options.hexMiles ?? 6;
  const cropOffsetX = options.cropOffsetX ?? 0;
  const cropOffsetY = options.cropOffsetY ?? 0;
  const minHalf = options.minHalfSpacingPx ?? 12;
  const maxHalf = options.maxHalfSpacingPx ?? 320;

  const flatCandidate = estimateAxisPeriodicity(horizProfile, minHalf, maxHalf);
  const pointyCandidate = estimateAxisPeriodicity(vertProfile, minHalf, maxHalf);

  if (!flatCandidate && !pointyCandidate) {
    throw new Error(
      'Could not detect a regular hexagonal grid. Try using a higher-contrast reference map or calibrate manually.',
    );
  }

  let orientation: HexOrientation;
  let chosen: AxisPeriodEstimate;
  if (flatCandidate && (!pointyCandidate || flatCandidate.score >= pointyCandidate.score)) {
    orientation = 'flat-top';
    chosen = flatCandidate;
  } else {
    orientation = 'pointy-top';
    chosen = pointyCandidate!;
  }

  const flatToFlatPx = chosen.halfSpacingPx * 2;
  const edgeMap = orientation === 'flat-top' ? edgeMapH : edgeMapV;
  const orthoPhase = estimateOrthogonalPhase(
    edgeMap,
    width,
    height,
    orientation,
    chosen.halfSpacingPx,
    chosen.edgePhasePx,
  );

  // An even-parity edge at edgePhasePx lies halfSpacingPx away from the even-column hex center
  const rawCenterX =
    orientation === 'flat-top'
      ? cropOffsetX + orthoPhase
      : cropOffsetX + chosen.edgePhasePx + chosen.halfSpacingPx;
  const rawCenterY =
    orientation === 'flat-top'
      ? cropOffsetY + chosen.edgePhasePx + chosen.halfSpacingPx
      : cropOffsetY + orthoPhase;

  const { originX, originY } = normalizeOriginToTopLeft(
    rawCenterX,
    rawCenterY,
    orientation,
    flatToFlatPx,
  );

  if (!Number.isFinite(hexMiles) || hexMiles <= 0) {
    throw new Error(`Invalid hexMiles (${hexMiles}): must be a finite positive number.`);
  }

  return {
    method,
    orientation,
    flatToFlatPx: Number(flatToFlatPx.toFixed(3)),
    pixelsPerMile: Number((flatToFlatPx / hexMiles).toFixed(4)),
    originX,
    originY,
    matchedEdges: chosen.matchedEdges,
    meanResidualPx: Number(chosen.meanResidualPx.toFixed(3)),
    score: Number(chosen.score.toFixed(3)),
    confidence: classifyConfidence(
      chosen.score,
      chosen.meanResidualPx,
      chosen.matchedEdges,
    ),
  };
}

function assertValidRgbaBuffer(buf: RgbaBuffer, label: string): void {
  if (!Number.isInteger(buf.width) || !Number.isInteger(buf.height) || buf.width <= 0 || buf.height <= 0) {
    throw new Error(`Invalid ${label} dimensions (${buf.width}×${buf.height}).`);
  }
  const requiredLength = buf.width * buf.height * 4;
  if (buf.data.length < requiredLength) {
    throw new Error(
      `Invalid ${label} RGBA buffer length (${buf.data.length}; expected at least ${requiredLength}).`,
    );
  }
}

/**
 * Mode (a): Detects a regular hexagonal grid from two aligned RGBA pixel buffers
 * (hexless map + map with drawn hex overlay).
 */
export function detectHexGridFromPairedBuffers(
  hexless: RgbaBuffer,
  hexmap: RgbaBuffer,
  options: DetectionOptions = {},
): GridDetectionResult {
  assertValidRgbaBuffer(hexless, 'hexless image');
  assertValidRgbaBuffer(hexmap, 'hexmap image');
  if (hexless.width !== hexmap.width || hexless.height !== hexmap.height) {
    throw new Error(
      `Paired images must share identical dimensions (${hexless.width}×${hexless.height} vs ${hexmap.width}×${hexmap.height}).`,
    );
  }

  const { width, height } = hexless;
  const a = hexless.data;
  const b = hexmap.data;

  const diffMap = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < diffMap.length; i += 4, p += 1) {
    const dr = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    const dg = Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0));
    const db = Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0));
    const m = dr > dg ? (dr > db ? dr : db) : dg > db ? dg : db;
    diffMap[p] = m >= 22 ? m : 0;
  }

  const horizProfile = new Float64Array(height);
  const vertProfile = new Float64Array(width);

  // Horizontal & vertical coherence filtering suppresses diagonal hex edges in each 1D profile
  for (let y = 2; y < height - 2; y++) {
    const rowOffset = y * width;
    let hSum = 0;
    for (let x = 2; x < width - 2; x++) {
      const idx = rowOffset + x;
      const v = diffMap[idx]!;
      if (v === 0) continue;
      if (diffMap[idx - 2]! > 0 && diffMap[idx + 2]! > 0) {
        hSum += 1;
      }
      if (diffMap[idx - 2 * width]! > 0 && diffMap[idx + 2 * width]! > 0) {
        vertProfile[x] = vertProfile[x]! + 1;
      }
    }
    horizProfile[y] = hSum;
  }

  return finalizeFromEdgeMaps(
    'paired-diff',
    horizProfile,
    vertProfile,
    diffMap,
    diffMap,
    width,
    height,
    options,
  );
}

/**
 * Mode (b): Estimates a regular hexagonal grid from a single map image containing drawn
 * hexes, using a coherent straight-line ridge filter to separate hex lines from artwork.
 */
export function detectHexGridFromSingleBuffer(
  hexmap: RgbaBuffer,
  options: DetectionOptions = {},
): GridDetectionResult {
  assertValidRgbaBuffer(hexmap, 'hexmap image');
  const { width, height, data } = hexmap;
  const lum = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < lum.length; i += 4, p += 1) {
    lum[p] = (77 * (data[i] ?? 0) + 150 * (data[i + 1] ?? 0) + 29 * (data[i + 2] ?? 0)) >> 8;
  }

  const edgeMapH = new Uint8Array(width * height);
  const edgeMapV = new Uint8Array(width * height);
  const horizProfile = new Float64Array(height);
  const vertProfile = new Float64Array(width);

  const RIDGE_MIN = 8;
  const COHERENCE_MAX_DIFF = 16;

  for (let y = 3; y < height - 3; y++) {
    const row = y * width;
    let hCount = 0;
    for (let x = 3; x < width - 3; x++) {
      const idx = row + x;
      const c = lum[idx]!;

      // Horizontal straight thin-line ridge (darker or lighter than both above & below)
      const up = lum[idx - 2 * width]!;
      const dn = lum[idx + 2 * width]!;
      const darkH = Math.min(up - c, dn - c);
      const lightH = Math.min(c - up, c - dn);
      const ridgeH = darkH > lightH ? darkH : lightH;
      if (
        ridgeH >= RIDGE_MIN &&
        Math.abs(c - lum[idx - 2]!) <= COHERENCE_MAX_DIFF &&
        Math.abs(c - lum[idx + 2]!) <= COHERENCE_MAX_DIFF
      ) {
        const val = Math.min(255, ridgeH * 3);
        edgeMapH[idx] = val;
        hCount += val;
      }

      // Vertical straight thin-line ridge (for pointy-top hex grids)
      const lt = lum[idx - 2]!;
      const rt = lum[idx + 2]!;
      const darkV = Math.min(lt - c, rt - c);
      const lightV = Math.min(c - lt, c - rt);
      const ridgeV = darkV > lightV ? darkV : lightV;
      if (
        ridgeV >= RIDGE_MIN &&
        Math.abs(c - lum[idx - 2 * width]!) <= COHERENCE_MAX_DIFF &&
        Math.abs(c - lum[idx + 2 * width]!) <= COHERENCE_MAX_DIFF
      ) {
        const val = Math.min(255, ridgeV * 3);
        edgeMapV[idx] = val;
        vertProfile[x] = vertProfile[x]! + val;
      }
    }
    horizProfile[y] = hCount;
  }

  return finalizeFromEdgeMaps(
    'single-image',
    horizProfile,
    vertProfile,
    edgeMapH,
    edgeMapV,
    width,
    height,
    options,
  );
}

/**
 * Extracts a 1:1 native-pixel centered analysis crop (up to 2200×2200 px) from a
 * browser image or canvas source so detection stays fast and low-memory even on 36MP+ maps.
 */
function extractAnalysisCrop(
  source: HTMLImageElement | HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
): { buffer: RgbaBuffer; cropOffsetX: number; cropOffsetY: number } {
  const cropW = Math.min(sourceWidth, MAX_ANALYSIS_DIM);
  const cropH = Math.min(sourceHeight, MAX_ANALYSIS_DIM);
  const cropOffsetX = Math.floor((sourceWidth - cropW) / 2);
  const cropOffsetY = Math.floor((sourceHeight - cropH) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = cropW;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for grid detection.');
  }

  ctx.drawImage(
    source,
    cropOffsetX,
    cropOffsetY,
    cropW,
    cropH,
    0,
    0,
    cropW,
    cropH,
  );
  const imageData = ctx.getImageData(0, 0, cropW, cropH);
  return {
    buffer: { data: imageData.data, width: cropW, height: cropH },
    cropOffsetX,
    cropOffsetY,
  };
}

/**
 * Browser helper for Mode (a): paired hexless map + hex-overlay map detection.
 */
export function detectHexGridFromPairedImages(
  hexlessSource: HTMLImageElement | HTMLCanvasElement,
  hexlessSize: { width: number; height: number },
  hexmapSource: HTMLImageElement | HTMLCanvasElement,
  hexmapSize: { width: number; height: number },
  hexMiles = 6,
): GridDetectionResult {
  if (hexlessSize.width !== hexmapSize.width || hexlessSize.height !== hexmapSize.height) {
    throw new Error(
      `Paired maps must have matching dimensions (${hexlessSize.width}×${hexlessSize.height} vs ${hexmapSize.width}×${hexmapSize.height}).`,
    );
  }
  const cropA = extractAnalysisCrop(hexlessSource, hexlessSize.width, hexlessSize.height);
  const cropB = extractAnalysisCrop(hexmapSource, hexmapSize.width, hexmapSize.height);
  return detectHexGridFromPairedBuffers(cropA.buffer, cropB.buffer, {
    hexMiles,
    cropOffsetX: cropA.cropOffsetX,
    cropOffsetY: cropA.cropOffsetY,
  });
}

/**
 * Browser helper for Mode (b): single hex-overlay map grid estimation.
 */
export function detectHexGridFromSingleImage(
  hexmapSource: HTMLImageElement | HTMLCanvasElement,
  hexmapSize: { width: number; height: number },
  hexMiles = 6,
): GridDetectionResult {
  const crop = extractAnalysisCrop(hexmapSource, hexmapSize.width, hexmapSize.height);
  return detectHexGridFromSingleBuffer(crop.buffer, {
    hexMiles,
    cropOffsetX: crop.cropOffsetX,
    cropOffsetY: crop.cropOffsetY,
  });
}
