import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, getLayerForResolution } from '../src/campaign/hexData';
import { previewLandTransfer } from '../src/campaign/landTransfer';
import type { HexOrientation } from '../src/geometry/hexGrid';
import {
  assignTerritoryPieces, computeEffectivePieceAreas,
  type DomainTerritoryPiece, type TerritoryTarget,
} from '../src/politics/domains';
import { arratGrid, cell, eastHalf, makeHex, westHalf } from './fixtures';

function preview(territories: DomainTerritoryPiece[], target: TerritoryTarget, orientation: HexOrientation = 'flat-top') {
  const { coord, resolution, part } = target;
  const layers = createEmptyMultiscaleLayers();
  getLayerForResolution(layers, resolution)[`${coord.q},${coord.r}`] =
    makeHex(coord.q, coord.r, { civilized: true });
  return previewLandTransfer({
    coords: [coord], resolution, part, sourceId: 'parent', territories, layers,
    grid: { ...arratGrid[0], orientation }, calibration: arratGrid[1],
  });
}

function area(territories: DomainTerritoryPiece[], owner?: string) {
  const effective = computeEffectivePieceAreas(territories, ...arratGrid);
  return territories.reduce((sum, p) =>
    owner && owner !== p.domainId ? sum : sum + effective.get(p.id)!.effectiveSixMileHexes, 0);
}

describe('restricted subdivision', () => {
  const parent = assignTerritoryPieces([], 'parent', [cell(6)]);

  it.each(['flat-top', 'pointy-top'] as const)('checks both sides of a %s grid boundary', (orientation) => {
    const target = cell(3, 1);
    expect(preview(parent, target, orientation).skipped[0]?.reasons).toContain('Unclaimed land');
    const mixed = assignTerritoryPieces(parent, 'sibling', [cell(6, 1)]);
    expect(preview(mixed, target, orientation).skipped[0]?.otherOwners).toEqual(['sibling']);
    const joined = assignTerritoryPieces(parent, 'parent', [cell(6, 1)]);
    expect(preview(joined, target, orientation).eligible).toEqual([target]);
  });

  it('moves a legal half without touching its sibling or changing the split axis', () => {
    const east = cell(6, 0, 0, eastHalf);
    const west = cell(6, 0, 0, westHalf);
    const split = assignTerritoryPieces(parent, 'sibling', [east]);
    expect(preview(split, cell(6)).skipped[0]?.otherOwners).toEqual(['sibling']);
    const { eligible } = preview(split, west);
    expect(eligible).toEqual([west]);
    const moved = assignTerritoryPieces(split, 'child', eligible);
    expect(area(moved, 'sibling')).toBeCloseTo(0.5);
    expect(area(moved, 'child')).toBeCloseTo(0.5);
    // The west 3-mi claim and underlying 6-mi land have the same owner.
    // Switching axes would still erase a stored half outside the requested piece.
    const partial = assignTerritoryPieces(parent, 'parent', [cell(3, 0, 0, westHalf)]);
    const north = cell(3, 0, 0, { ...westHalf, axis: 'horizontal' });
    expect(preview(partial, north).skipped[0]?.reasons).toContain('Different split axis');
  });

  it('uses the effective owner and conserves area through all three resolutions', () => {
    const outside = assignTerritoryPieces([], 'outside', [cell(6)]);
    const middle = assignTerritoryPieces(outside, 'parent', [cell(3)]);
    const { eligible } = preview(middle, cell(1));
    expect(eligible).toEqual([cell(1)]);
    const moved = assignTerritoryPieces(middle, 'child', eligible);
    expect(area(moved)).toBeCloseTo(1);
    expect(area(moved, 'outside')).toBeCloseTo(0.75);
    expect(area(moved, 'parent')).toBeCloseTo(0.25 - 1 / 36);
    expect(area(moved, 'child')).toBeCloseTo(1 / 36);
    expect(preview(moved, cell(3)).skipped[0]).toMatchObject({
      reasons: ['Finer claim', 'Other owner'], otherOwners: ['child'],
    });
    const nested = assignTerritoryPieces(parent, 'parent', [cell(3), cell(1)]);
    expect(preview(nested, cell(6)).skipped[0]?.reasons).toEqual(['Finer claim']);
  });

  it('respects explicit eligibility overrides and only submits safe targets from a batch', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { domainsEnabledOverride: true });
    layers.hexes6mi['1,0'] = makeHex(1, 0, { civilized: true, domainsEnabledOverride: false });
    const targets = [cell(6), cell(6, 1)];
    const { eligible, skipped } = previewLandTransfer({
      coords: targets.map((t) => t.coord), resolution: 6, part: { kind: 'full' }, sourceId: 'parent',
      territories: assignTerritoryPieces([], 'parent', targets),
      layers, grid: arratGrid[0], calibration: arratGrid[1],
    });
    expect(eligible).toEqual([cell(6)]);
    expect(skipped).toEqual([{ coord: { q: 1, r: 0 }, reasons: ['Domains disabled'], otherOwners: [] }]);
  });
});
