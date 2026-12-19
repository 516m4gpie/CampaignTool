import { expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, getLayerForResolution } from '../src/campaign/hexData';
import { previewLandTransfer } from '../src/campaign/landTransfer';
import {
  assignTerritoryPieces, computeEffectivePieceAreas,
  type DomainTerritoryPiece, type TerritoryTarget,
} from '../src/politics/domains';
import { arratGrid, cell, eastHalf, makeHex, westHalf } from './fixtures';

function preview(territories: DomainTerritoryPiece[], target: TerritoryTarget) {
  const { coord, resolution, part } = target;
  const layers = createEmptyMultiscaleLayers();
  getLayerForResolution(layers, resolution)[`${coord.q},${coord.r}`] =
    makeHex(coord.q, coord.r, { civilized: true });
  return previewLandTransfer({
    coords: [coord], resolution, part, sourceId: 'parent', territories, layers,
    grid: arratGrid[0], calibration: arratGrid[1],
  });
}

function area(territories: DomainTerritoryPiece[], owner?: string) {
  const effective = computeEffectivePieceAreas(territories, ...arratGrid);
  return territories.reduce((sum, p) =>
    owner && owner !== p.domainId ? sum : sum + effective.get(p.id)!.effectiveSixMileHexes, 0);
}

it('transfers only the requested half of an enclave and preserves its neighbors at every scale', () => {
  const outside = assignTerritoryPieces([], 'outside', [cell(6)]);
  const parent = assignTerritoryPieces(outside, 'parent', [cell(3)]);
  const west = cell(1, 0, 0, westHalf);
  const east = cell(1, 0, 0, eastHalf);
  const split = assignTerritoryPieces(parent, 'sibling', [east]);
  const { eligible } = preview(split, west);
  expect(eligible).toEqual([west]);
  expect(preview(split, cell(1)).skipped[0]?.otherOwners).toEqual(['sibling']);
  const north = cell(1, 0, 0, { ...westHalf, axis: 'horizontal' });
  expect(preview(split, north).skipped[0]?.reasons).toContain('Different split axis');

  const moved = assignTerritoryPieces(split, 'child', eligible);
  expect(area(moved)).toBeCloseTo(1);
  expect(area(moved, 'outside')).toBeCloseTo(0.75);
  expect(area(moved, 'parent')).toBeCloseTo(0.25 - 1 / 36);
  expect(area(moved, 'child')).toBeCloseTo(1 / 72);
  expect(area(moved, 'sibling')).toBeCloseTo(1 / 72);
  expect(preview(moved, cell(3)).skipped[0]?.reasons).toEqual(['Finer claim', 'Other owner']);
});
