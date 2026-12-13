import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { Point } from '../map/viewport';
import type { DomainTerritoryPiece } from '../politics/domains';
import type { MineRecord } from '../simulation/miningTypes';
import { appendCampaignEvent, type CampaignClockState, type CampaignEventRecord } from './campaignClock';
import {
  commitGestureHistoryState,
  hexKey,
  type HexResolutionMiles,
  type UndoRedoState,
} from './hexData';
import {
  createStableId,
  getEntityHexCoord,
  type CampaignWorldState,
  type GeoFeatureRecord,
  type SettlementRecord,
} from './worldEntities';

type AutoEvent = Pick<CampaignEventRecord,
  'category' | 'title' | 'domainId' | 'rulerId' | 'settlementId' | 'mineId' | 'featureId' |
  'hexKey' | 'coalesceKey'
> & { details?: string };

export function withCampaignAutoEvent(
  clock: CampaignClockState,
  input: AutoEvent,
  eventId?: string,
): CampaignClockState {
  if (clock.workspaceMode !== 'campaign' || !clock.autoLogEditsInCampaignMode) return clock;
  return {
    ...clock,
    events: appendCampaignEvent(clock.events, {
      id: eventId ?? createStableId('evt'),
      date: { ...clock.currentDate },
      calendarMode: clock.calendarMode,
      source: 'auto',
      ...input,
      details: input.details ?? '',
    }),
  };
}

export function hexSelectionKey(resolution: HexResolutionMiles, coords: readonly AxialCoord[]): string {
  const keys = coords.map(hexKey).sort();
  return `${keys.length === 1 ? 'hex' : 'hexes'}:${resolution}:${keys.join('|')}`;
}

export type EntityPlacement =
  | { kind: 'settlement'; record: SettlementRecord }
  | { kind: 'mine'; record: MineRecord }
  | { kind: 'feature'; record: GeoFeatureRecord };

function entityLink(kind: EntityPlacement['kind'], id: string) {
  switch (kind) {
    case 'settlement': return { category: 'settlement', settlementId: id } as const;
    case 'mine': return { category: 'mining', mineId: id } as const;
    case 'feature': return { category: 'territory', featureId: id } as const;
  }
}

/** Map and inspector placements differ only in how they choose the point and defaults. */
export function placeWorldEntity(
  world: CampaignWorldState,
  placement: EntityPlacement,
  resolution: HexResolutionMiles,
  coord: AxialCoord,
): CampaignWorldState {
  const { kind, record } = placement;
  const key = hexKey(coord);
  const title = {
    settlement: 'Settlement founded',
    mine: 'Mine / quarry opened',
    feature: 'Geographical feature added',
  }[kind];
  const families = placement.kind === 'settlement'
    ? `${placement.record.urbanFamilies.toLocaleString()} urban fam at ` : '';
  const campaignClock = withCampaignAutoEvent(world.campaignClock, {
    ...entityLink(kind, record.id),
    title: `${title}: ${record.name}`,
    details: `${families}${resolution}-mi hex (${key})`,
    hexKey: key,
  });
  switch (kind) {
    case 'settlement': return { ...world, campaignClock, settlements: [...world.settlements, record] };
    case 'mine': return { ...world, campaignClock, mines: [...world.mines, record] };
    case 'feature': return { ...world, campaignClock, features: [...world.features, record] };
  }
}

/** Called on drop, never on a pointer preview. Missing and stationary markers are no-ops. */
export function moveWorldEntity(
  world: CampaignWorldState,
  entity: { kind: EntityPlacement['kind']; id: string },
  to: Point,
  resolution: HexResolutionMiles,
  grid: HexGridConfig,
  calibration: ScaleCalibration,
): CampaignWorldState {
  const { kind, id } = entity;
  const collection = kind === 'settlement' ? 'settlements' : kind === 'mine' ? 'mines' : 'features';
  const from = world[collection].find((item) => item.id === id);
  if (!from || (from.x === to.x && from.y === to.y)) return world;

  const keyAt = (p: Point) => hexKey(getEntityHexCoord(p, grid, resolution, calibration));
  const destination = keyAt(to);
  const campaignClock = withCampaignAutoEvent(world.campaignClock, {
    ...entityLink(kind, id),
    title: `Moved ${kind}: ${from.name}`,
    details: `${resolution}-mi hex (${keyAt(from)}) → (${destination}) · (${from.x}, ${from.y}) → (${to.x}, ${to.y}) px`,
    hexKey: destination,
  });
  return {
    ...world,
    campaignClock,
    [collection]: world[collection].map((item) => item.id === id ? { ...item, x: to.x, y: to.y } : item),
  };
}

export interface TerritoryStroke {
  baseline: CampaignWorldState;
  eventId: string;
}

/** Count net changes by cell. Replacing a full hex with two halves changes one cell. */
function countChangedCells(before: DomainTerritoryPiece[], after: DomainTerritoryPiece[]) {
  const previous = new Map(before.map((piece) => [piece.id, piece]));
  const changed = new Set<string>();
  const mark = (p: DomainTerritoryPiece) => changed.add(`${p.resolution}:${hexKey(p)}`);
  for (const piece of after) {
    if (previous.get(piece.id)?.domainId !== piece.domainId) mark(piece);
    previous.delete(piece.id);
  }
  for (const removed of previous.values()) mark(removed);
  return changed.size;
}

export function commitTerritoryEdit(
  history: UndoRedoState<CampaignWorldState>,
  next: CampaignWorldState,
  action: 'assign' | 'unassign',
  domainId: string | undefined,
  stroke: TerritoryStroke | null,
): UndoRedoState<CampaignWorldState> {
  const { campaignClock } = history.present;
  const baseline = stroke?.baseline ?? history.present;
  if (campaignClock.workspaceMode === 'campaign' && campaignClock.autoLogEditsInCampaignMode) {
    const count = countChangedCells(baseline.domainTerritories, next.domainTerritories);
    const domain = next.domains.find((d) => d.id === domainId);
    const title = action === 'assign'
      ? `Territory updated for ${domain?.name ?? 'domain'}`
      : domain ? `Territory unassigned from ${domain.name}` : 'Territory unassigned';
    next = {
      ...next,
      campaignClock: withCampaignAutoEvent(campaignClock, {
        category: 'territory',
        title,
        domainId,
        details: `Changed ${count} hex${count === 1 ? '' : 'es'}`,
        // Separate strokes on the same day are separate edits, even for the same domain.
        coalesceKey: stroke ? `territory:${stroke.eventId}` : undefined,
      }, stroke?.eventId),
    };
  }
  return commitGestureHistoryState(history, next, stroke?.baseline ?? null);
}
