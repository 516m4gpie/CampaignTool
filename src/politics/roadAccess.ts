import { SETTLEMENT_TYPE_BY_ID, type SettlementRecord } from '../campaign/worldEntities';
import { buildRoadNetwork, shortestRoadPaths, type RoadNetworkInput, type RoadJunction } from '../simulation/roadNetwork';
import type { DomainTerritoryPiece } from './domains';

export const ADVANCEMENT_ROAD_MAX_MILES = 24;

interface RoadAccess {
  town: SettlementRecord;
  miles: number;
}

/** RR p. 340 measures access to land, independently of JJ market eligibility or cargo flows. */
export function findDomainRoadAccess(
  params: RoadNetworkInput & { territories: readonly DomainTerritoryPiece[] },
): Map<string, RoadAccess> {
  const result = new Map<string, RoadAccess>();
  if (!params.territories.length) return result;
  const towns = params.settlements.filter(s => s.urbanFamilies >= SETTLEMENT_TYPE_BY_ID.small_town.minFamilies);
  if (!towns.length) return result;

  const network = buildRoadNetwork(params, params.territories);
  const sources = new Map<string, RoadJunction>();
  const byId = new Map(towns.map(town => [town.id, town]));
  for (const town of towns.sort((a, b) => a.id.localeCompare(b.id))) {
    const source = network.get(town.id);
    if (source) sources.set(town.id, source);
  }

  // Record entry distance before traversing the part inside a domain.
  for (const [junction, path] of shortestRoadPaths(sources, ADVANCEMENT_ROAD_MAX_MILES)) {
    for (const { domainId } of junction.links) {
      if (domainId && path.miles < (result.get(domainId)?.miles ?? Infinity)) {
        result.set(domainId, { town: byId.get(path.sourceId)!, miles: path.miles });
      }
    }
  }
  return result;
}
