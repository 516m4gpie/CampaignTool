import {
  TERRAIN_BY_ID,
  getLayerForResolution,
  hasAnyKeys,
  hexKey,
  isHexDomainsEnabled,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  SETTLEMENT_TYPE_BY_ID,
  getEffectiveMarketClass,
  getFeatureDisplayColor,
  type CustomFeatureTemplate,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  computeHexMetrics,
  formatHexCoord,
  getHexVertices,
  getVisibleHexes,
  hexToImagePoint,
  segmentDistancePx,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  gridConfigForResolution,
  resolveOverlayRecordFast,
} from '../geometry/multiscale';
import {
  boxesOverlap,
  getHexPartPolygon,
  polygonCentroid,
  type BoundingBox,
  type HexPartSelector,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import {
  formatHexPartShortLabel,
  type DomainRenderGeometry,
} from '../politics/domains';
import { isPoliticalOverlayMode } from '../politics/rulers';
import {
  TERRITORY_CLASSIFICATION_BY_ID,
  type HexOverlayTerritoryClassificationResult,
  type TerritoryClassificationCellSample,
} from '../politics/territoryClassification';
import type { HexOverlayDemographicSample } from '../simulation/demographicTypes';
import type {
  HexOverlayEconomyResult,
  HexOverlayEconomySample,
} from '../simulation/economyTypes';
import { MINE_DEPOSIT_BY_ID, type MineRecord } from '../simulation/miningTypes';
import {
  TRADE_ROUTE_MODE_BY_ID,
  type TradeRouteMode,
} from '../simulation/marketTypes';
import {
  computeVisibleImageRect,
  imageToScreen,
  type Point,
  type Size,
  type ViewportState,
} from './viewport';

export type RenderableMapSource = HTMLImageElement | HTMLCanvasElement;

export type HexOverlayMode =
  | 'none'
  | 'terrain'
  | 'civilization'
  | 'territory_classification'
  | 'political'
  | 'political_realms'
  | 'political_rulers'
  | 'political_domain_types'
  | 'pop_density'
  | 'freedom'
  | 'church_share'
  | 'land_value'
  | 'rural_revenue'
  | 'mines'
  | 'market_dm'
  | 'trade_routes';

export interface TradeRouteRenderItem {
  id: string;
  mode: TradeRouteMode;
  polyline: readonly Point[];
  status: 'valid' | 'closed' | 'out_of_range' | 'inactive_market';
  selected: boolean;
  dimmed?: boolean;
  flowDirection?: 'from_to' | 'to_from' | null;
  label: string;
}

export interface TradeRoutesRenderState {
  routes: readonly TradeRouteRenderItem[];
  draft: {
    mode: TradeRouteMode;
    points: readonly Point[];
    cursorPoint?: Point | null;
  } | null;
}

export interface HexOverlayMarketSample {
  fill: string;
}

export interface HexOverlayDemographicResult {
  whole: HexOverlayDemographicSample;
  halfSplit?: {
    axis: HexSplitAxis;
    negative: HexOverlayDemographicSample;
    positive: HexOverlayDemographicSample;
  };
}

export type WorldEntityRef =
  | { kind: 'settlement'; id: string }
  | { kind: 'feature'; id: string }
  | { kind: 'mine'; id: string };

export interface DraggingEntityPreview {
  kind: 'settlement' | 'feature' | 'mine';
  id: string;
  origin: Point;
  current: Point;
  targetHexCoord: AxialCoord;
}

export interface WorldEntitiesRenderState {
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  mines?: readonly MineRecord[];
  customFeatureTemplates: readonly CustomFeatureTemplate[];
  showSettlements: boolean;
  showFeatures: boolean;
  showMines?: boolean;
  selectedEntity?: WorldEntityRef | null;
  hoveredEntity?: WorldEntityRef | null;
  draggingEntity?: DraggingEntityPreview | null;
  settlementMarketBadges?: ReadonlyMap<string, { label: string; color: string }>;
}

export interface DomainBrushPreview {
  coord: AxialCoord;
  part: HexPartSelector;
  color: string;
  isErase: boolean;
}

export interface DomainsRenderState {
  geometries: readonly DomainRenderGeometry[];
  showBorders: boolean;
  activeDomainId?: string | null;
  brushPreview?: DomainBrushPreview | null;
}

export interface HexGridRenderState {
  config: HexGridConfig;
  activeResolution: HexResolutionMiles;
  calibration: ScaleCalibration;
  hoveredHex?: AxialCoord | null;
  highlightOrigin?: boolean;
  overlayMode?: HexOverlayMode;
  hexLayers?: MultiscaleHexLayers;
  selectedHexKeys?: ReadonlySet<string>;
  coarseHexesWithOverrides?: ReadonlySet<string>;
  hexesWithMines?: ReadonlyMap<string, { count: number; totalFamilies: number; color: string }>;
  sampleOverlayDemographics?: (coord: AxialCoord) => HexOverlayDemographicResult | null;
  sampleOverlayEconomy?: (coord: AxialCoord) => HexOverlayEconomyResult | null;
  sampleOverlayTerritoryClassification?: (
    coord: AxialCoord,
  ) => HexOverlayTerritoryClassificationResult | null;
  sampleOverlayMarket?: (coord: AxialCoord) => HexOverlayMarketSample | null;
}

export interface CalibrationMeasureOverlay {
  pointA: Point | null;
  pointB: Point | null;
  previewPoint?: Point | null;
  pixelsPerMile: number;
}

export interface MapRenderParams {
  ctx: CanvasRenderingContext2D;
  viewportSize: Size;
  devicePixelRatio: number;
  image: RenderableMapSource;
  imageSize: Size;
  viewport: ViewportState;
  hexGrid?: HexGridRenderState;
  domains?: DomainsRenderState;
  tradeRoutes?: TradeRoutesRenderState | null;
  worldEntities?: WorldEntitiesRenderState;
  calibrationOverlay?: CalibrationMeasureOverlay | null;
}

const BACKDROP_COLOR = '#14171b';
const FRAME_BORDER_COLOR = 'rgba(206, 178, 124, 0.32)';
const SHADOW_COLOR = 'rgba(0, 0, 0, 0.52)';
const PIXEL_CRISP_SCALE_THRESHOLD = 3;
export const MIN_SCREEN_HEX_PX_FOR_GRID = 7;
const MIN_SCREEN_HEX_PX_FOR_LABELS = 44;
const MIN_SCREEN_HEX_PX_FOR_CLASS_BADGE = 34;

const CIVILIZED_FILL = 'rgba(216, 176, 88, 0.30)';
const UNCIVILIZED_DOMAIN_FILL = 'rgba(196, 78, 66, 0.34)';
const UNCIVILIZED_DOMAIN_STROKE = 'rgba(235, 118, 104, 0.85)';
const SELECTED_FILL = 'rgba(226, 190, 120, 0.24)';
const SELECTED_STROKE = '#f0cf85';
const FINE_OVERRIDE_ACCENT = '#e8c47a';

function traceHexPath(
  ctx: CanvasRenderingContext2D,
  coord: AxialCoord,
  config: HexGridConfig,
  calibration: ScaleCalibration,
  viewport: ViewportState,
): void {
  const verts = getHexVertices(coord, config, calibration);
  const first = verts[0];
  if (!first) return;
  const v0 = imageToScreen(first, viewport);
  ctx.moveTo(v0.x, v0.y);
  for (let i = 1; i < verts.length; i++) {
    const vi = imageToScreen(verts[i]!, viewport);
    ctx.lineTo(vi.x, vi.y);
  }
  ctx.closePath();
}

function layersHaveAnyData(layers: MultiscaleHexLayers | undefined): boolean {
  if (!layers) return false;
  return (
    hasAnyKeys(layers.hexes6mi) ||
    hasAnyKeys(layers.hexes3mi) ||
    hasAnyKeys(layers.hexes1mi)
  );
}

function getDemographicOverlayFill(
  mode: 'pop_density' | 'freedom' | 'church_share',
  sample: HexOverlayDemographicSample,
): { fill: string; overCap?: boolean } | null {
  if (sample.ruralFamilies <= 0) return null;

  if (mode === 'pop_density') {
    const pct = sample.capUtilizationPct;
    if (pct === null) {
      return { fill: 'rgba(208, 66, 58, 0.50)', overCap: true };
    }
    if (pct > 100 + 1e-6) {
      return { fill: 'rgba(208, 66, 58, 0.56)', overCap: true };
    }
    const t = Math.min(1, Math.max(0, pct / 100));
    if (t < 0.5) {
      const k = t * 2;
      const r = Math.round(142 + (224 - 142) * k);
      const g = Math.round(188 + (176 - 188) * k);
      const b = Math.round(112 + (74 - 112) * k);
      return { fill: `rgba(${r}, ${g}, ${b}, ${(0.26 + 0.16 * k).toFixed(2)})` };
    }
    const k = (t - 0.5) * 2;
    const r = Math.round(224 + (212 - 224) * k);
    const g = Math.round(176 + (98 - 176) * k);
    const b = Math.round(74 + (50 - 74) * k);
    return { fill: `rgba(${r}, ${g}, ${b}, ${(0.42 + 0.12 * k).toFixed(2)})` };
  }

  if (mode === 'freedom') {
    if (sample.moraleModifier === null) return null;
    if (sample.moraleModifier === 0) {
      return { fill: 'rgba(176, 78, 70, 0.46)' };
    }
    if (sample.moraleModifier === 1) {
      return { fill: 'rgba(218, 178, 74, 0.46)' };
    }
    return { fill: 'rgba(74, 168, 114, 0.46)' };
  }

  // church_share
  if (sample.churchSharePct <= 0) return null;
  const alpha = 0.22 + 0.42 * Math.min(1, sample.churchSharePct / 100);
  return { fill: `rgba(148, 102, 206, ${alpha.toFixed(2)})` };
}

export function getEconomyOverlayFill(
  mode: 'land_value' | 'rural_revenue',
  sample: HexOverlayEconomySample,
  activeResolution: HexResolutionMiles = 6,
  halfFactor = 1,
): { fill: string; label?: string } | null {
  if (mode === 'land_value') {
    if (sample.effectiveLV <= 0) return null;
    const lv = sample.effectiveLV;
    let fill: string;
    if (lv <= 3) {
      fill = 'rgba(176, 98, 72, 0.42)';
    } else if (lv <= 5) {
      fill = 'rgba(208, 152, 74, 0.44)';
    } else if (lv <= 7) {
      fill = 'rgba(218, 192, 74, 0.46)';
    } else {
      fill = 'rgba(78, 174, 114, 0.48)';
    }
    const label = `LV ${Math.abs(lv - Math.round(lv)) < 1e-6 ? Math.round(lv) : lv.toFixed(1)}${sample.isOverridden ? '*' : ''}`;
    return { fill, label };
  }

  // rural_revenue (monthly gp from rural families on this hex/half)
  if (sample.ruralRevenueGp <= 0) return null;
  // Scale reference ceiling by area ratio `(activeResolution / 6)^2 * halfFactor` so 3-mi, 1-mi,
  // and split half-hex cells retain full contrast (M-13).
  const areaRatio = (activeResolution / 6) ** 2 * halfFactor;
  const maxRefGp = Math.max(100, 12000 * areaRatio);
  const t = Math.min(1, Math.sqrt(sample.ruralRevenueGp / maxRefGp));
  const r = Math.round(112 + (226 - 112) * t);
  const g = Math.round(152 + (182 - 152) * t);
  const b = Math.round(118 + (64 - 118) * t);
  const alpha = (0.24 + 0.34 * t).toFixed(2);
  const roundedGp = Math.round(sample.ruralRevenueGp);
  const label =
    roundedGp >= 1000 ? `${(roundedGp / 1000).toFixed(1)}k` : `${roundedGp}g`;
  return { fill: `rgba(${r}, ${g}, ${b}, ${alpha})`, label };
}

function getTerritoryClassOverlayStyle(cell: TerritoryClassificationCellSample): {
  fill: string;
  label: string | null;
  isCoastalSea: boolean;
  isMismatched: boolean;
} {
  const meta = TERRITORY_CLASSIFICATION_BY_ID[cell.classification];
  const isCoastalSea = cell.source === 'sea_coastal';
  const label =
    isCoastalSea ? `${meta.shortLabel}~`
      : cell.classification === 'unsettled' ? null : meta.shortLabel;
  return {
    fill: cell.isWater ? meta.seaOverlayFill : meta.overlayFill,
    label,
    isCoastalSea,
    isMismatched: cell.isMismatched === true,
  };
}

/** Draw the dashes inside the cell so the later border stroke cannot hide them. */
function strokeTerritoryMismatch(ctx: CanvasRenderingContext2D, screenFlatPx: number) {
  ctx.save();
  ctx.clip();
  ctx.setLineDash([5, 3]);
  ctx.strokeStyle = 'rgba(255, 214, 102, 0.94)';
  ctx.lineWidth = Math.min(8, screenFlatPx * 0.4);
  ctx.stroke();
  ctx.restore();
}

function drawHexGridLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  viewportSize: Size,
  imageSize: Size,
  mapBounds: { x: number; y: number; w: number; h: number },
  hexGrid: HexGridRenderState,
): void {
  const {
    config: baseConfig,
    activeResolution,
    calibration,
    hoveredHex,
    highlightOrigin,
    overlayMode = 'none',
    hexLayers,
    selectedHexKeys,
    coarseHexesWithOverrides,
    hexesWithMines,
    sampleOverlayDemographics,
    sampleOverlayEconomy,
    sampleOverlayTerritoryClassification,
    sampleOverlayMarket,
  } = hexGrid;

  const activeConfig = gridConfigForResolution(baseConfig, activeResolution);
  const hasSelection = Boolean(selectedHexKeys && selectedHexKeys.size > 0);
  const isDemographicOverlay =
    overlayMode === 'pop_density' ||
    overlayMode === 'freedom' ||
    overlayMode === 'church_share';
  const isEconomyOverlay =
    overlayMode === 'land_value' || overlayMode === 'rural_revenue';
  const isMinesOverlay = overlayMode === 'mines';
  const isTerritoryClassOverlay = overlayMode === 'territory_classification';
  const isMarketOverlay = overlayMode === 'market_dm';
  const hasOverlay =
    ((overlayMode === 'terrain' || overlayMode === 'civilization') &&
      layersHaveAnyData(hexLayers)) ||
    (isTerritoryClassOverlay && Boolean(sampleOverlayTerritoryClassification)) ||
    (isMarketOverlay && Boolean(sampleOverlayMarket)) ||
    (isDemographicOverlay && Boolean(sampleOverlayDemographics) && layersHaveAnyData(hexLayers)) ||
    (isEconomyOverlay && Boolean(sampleOverlayEconomy) && layersHaveAnyData(hexLayers)) ||
    (isMinesOverlay && Boolean(hexesWithMines && hexesWithMines.size > 0));
  const shouldDrawGridLines = activeConfig.visible && activeConfig.opacity > 0;
  const hasOverridePips = Boolean(
    coarseHexesWithOverrides && coarseHexesWithOverrides.size > 0,
  );

  if (
    !shouldDrawGridLines &&
    !hasSelection &&
    !hasOverlay &&
    !highlightOrigin &&
    !hasOverridePips
  ) {
    return;
  }

  const metrics = computeHexMetrics(activeConfig.hexMiles, calibration.pixelsPerMile);
  const screenFlatPx = metrics.flatToFlatPx * viewport.scale;

  // Prevent rendering tens of thousands of sub-7px hexes when zoomed far out at 1-mile resolution (M-12)
  const gridTooDense = screenFlatPx < MIN_SCREEN_HEX_PX_FOR_GRID;
  if (gridTooDense && !highlightOrigin) {
    return;
  }

  const visibleHexes = gridTooDense
    ? []
    : getVisibleHexes(viewport, viewportSize, imageSize, activeConfig, calibration);
  if (!gridTooDense && visibleHexes.length === 0) {
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();

  // 1. Optional thematic fill overlay (Terrain, Settled/Unsettled, Territory Class, Demographics, Land Value, Rural Revenue, Mines, Markets)
  const activeDirectLayer =
    hexLayers && activeResolution < 6
      ? getLayerForResolution(hexLayers, activeResolution)
      : null;

  if (hasOverlay && !gridTooDense) {
    ctx.globalAlpha = 1;
    for (const coord of visibleHexes) {
      const coordKey = hexKey(coord);
      let drewOverlayCell = false;

      if (isMarketOverlay && sampleOverlayMarket) {
        const sampled = sampleOverlayMarket(coord);
        if (sampled) {
          drewOverlayCell = true;
          ctx.beginPath();
          traceHexPath(ctx, coord, activeConfig, calibration, viewport);
          ctx.fillStyle = hexColorToRgba(sampled.fill, 0.32);
          ctx.fill();
        }
      } else if (isTerritoryClassOverlay && sampleOverlayTerritoryClassification) {
        const sampled = sampleOverlayTerritoryClassification(coord);
        if (sampled) {
          const drawClassBadge = (
            label: string | null,
            pt: Point,
            fontSize: number,
          ) => {
            if (!label || (activeConfig.visible && activeConfig.showCoordinates &&
                screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS)) return;
            ctx.save();
            ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 2.6;
            ctx.strokeStyle = 'rgba(14, 17, 22, 0.85)';
            ctx.fillStyle = '#f8f0dc';
            ctx.strokeText(label, pt.x, pt.y);
            ctx.fillText(label, pt.x, pt.y);
            ctx.restore();
          };

          if (sampled.halfSplit) {
            const fullVerts = getHexVertices(coord, activeConfig, calibration);
            const center = hexToImagePoint(coord, activeConfig, calibration);
            for (const side of ['negative', 'positive'] as const) {
              const halfSample = sampled.halfSplit[side];
              const style = getTerritoryClassOverlayStyle(halfSample);
              const poly = getHexPartPolygon(fullVerts, center, {
                kind: 'half',
                axis: sampled.halfSplit.axis,
                side,
              });
              if (poly.length < 3) continue;
              drewOverlayCell = true;
              ctx.beginPath();
              traceImagePolygon(ctx, poly, viewport);
              ctx.fillStyle = style.fill;
              ctx.fill();
              if (style.isMismatched) {
                strokeTerritoryMismatch(ctx, screenFlatPx);
              }
              if (style.label && screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS) {
                const labelCenter = imageToScreen(polygonCentroid(poly), viewport);
                drawClassBadge(style.label, labelCenter, 9);
              }
            }
          } else {
            const style = getTerritoryClassOverlayStyle(sampled.whole);
            drewOverlayCell = true;
            ctx.beginPath();
            traceHexPath(ctx, coord, activeConfig, calibration, viewport);
            ctx.fillStyle = style.fill;
            ctx.fill();
            if (style.isMismatched) {
              strokeTerritoryMismatch(ctx, screenFlatPx);
            } else if (style.isCoastalSea) {
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = 'rgba(130, 212, 232, 0.55)';
              ctx.lineWidth = 1.1;
              ctx.stroke();
              ctx.restore();
            }
            if (style.label && screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_CLASS_BADGE) {
              const center = imageToScreen(
                hexToImagePoint(coord, activeConfig, calibration),
                viewport,
              );
              drawClassBadge(style.label, center, 10);
            }
          }
        }
      } else if (isMinesOverlay && hexesWithMines) {
        const info = hexesWithMines.get(coordKey);
        if (info) {
          drewOverlayCell = true;
          ctx.beginPath();
          traceHexPath(ctx, coord, activeConfig, calibration, viewport);
          ctx.fillStyle = hexColorToRgba(info.color, 0.44);
          ctx.fill();
          if (screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS) {
            const center = imageToScreen(
              hexToImagePoint(coord, activeConfig, calibration),
              viewport,
            );
            const lbl = info.totalFamilies > 0 ? `${info.totalFamilies}m` : `${info.count}×`;
            ctx.save();
            ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = 'rgba(18, 20, 24, 0.85)';
            ctx.fillText(lbl, center.x + 1, center.y + 1);
            ctx.fillStyle = '#fdf4df';
            ctx.fillText(lbl, center.x, center.y);
            ctx.restore();
          }
        }
      } else if (hexLayers && isEconomyOverlay && sampleOverlayEconomy) {
        const sampled = sampleOverlayEconomy(coord);
        if (sampled) {
          if (overlayMode === 'rural_revenue' && sampled.halfSplit) {
            const fullVerts = getHexVertices(coord, activeConfig, calibration);
            const center = hexToImagePoint(coord, activeConfig, calibration);
            for (const side of ['negative', 'positive'] as const) {
              const halfSample = sampled.halfSplit[side];
              const style = getEconomyOverlayFill(overlayMode, halfSample, activeResolution, 0.5);
              if (!style) continue;
              const poly = getHexPartPolygon(fullVerts, center, {
                kind: 'half',
                axis: sampled.halfSplit.axis,
                side,
              });
              if (poly.length < 3) continue;
              drewOverlayCell = true;
              ctx.beginPath();
              traceImagePolygon(ctx, poly, viewport);
              ctx.fillStyle = style.fill;
              ctx.fill();
              if (style.label && screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS) {
                let cx = 0;
                let cy = 0;
                for (const pt of poly) {
                  cx += pt.x;
                  cy += pt.y;
                }
                const labelCenter = imageToScreen(
                  { x: cx / poly.length, y: cy / poly.length },
                  viewport,
                );
                ctx.save();
                ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(18, 20, 24, 0.78)';
                ctx.fillText(style.label, labelCenter.x + 1, labelCenter.y + 1);
                ctx.fillStyle = '#f8efd6';
                ctx.fillText(style.label, labelCenter.x, labelCenter.y);
                ctx.restore();
              }
            }
          } else {
            const style = getEconomyOverlayFill(overlayMode, sampled.whole, activeResolution, 1);
            if (style) {
              drewOverlayCell = true;
              ctx.beginPath();
              traceHexPath(ctx, coord, activeConfig, calibration, viewport);
              ctx.fillStyle = style.fill;
              ctx.fill();
              if (style.label && screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS) {
                const center = imageToScreen(
                  hexToImagePoint(coord, activeConfig, calibration),
                  viewport,
                );
                ctx.save();
                ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(18, 20, 24, 0.78)';
                ctx.fillText(style.label, center.x + 1, center.y + 1);
                ctx.fillStyle = '#f8efd6';
                ctx.fillText(style.label, center.x, center.y);
                ctx.restore();
              }
            }
          }
        }
      } else if (hexLayers && isDemographicOverlay && sampleOverlayDemographics) {
        const sampled = sampleOverlayDemographics(coord);
        if (sampled) {
          if (sampled.halfSplit) {
            const fullVerts = getHexVertices(coord, activeConfig, calibration);
            const center = hexToImagePoint(coord, activeConfig, calibration);
            for (const side of ['negative', 'positive'] as const) {
              const halfSample = sampled.halfSplit[side];
              const style = getDemographicOverlayFill(overlayMode, halfSample);
              if (!style) continue;
              const poly = getHexPartPolygon(fullVerts, center, {
                kind: 'half',
                axis: sampled.halfSplit.axis,
                side,
              });
              if (poly.length < 3) continue;
              drewOverlayCell = true;
              ctx.beginPath();
              traceImagePolygon(ctx, poly, viewport);
              ctx.fillStyle = style.fill;
              ctx.fill();
              if (style.overCap) {
                ctx.save();
                ctx.setLineDash([4, 3]);
                ctx.strokeStyle = 'rgba(255, 168, 158, 0.9)';
                ctx.lineWidth = 1.4;
                ctx.stroke();
                ctx.restore();
              }
            }
          } else {
            const style = getDemographicOverlayFill(overlayMode, sampled.whole);
            if (style) {
              drewOverlayCell = true;
              ctx.beginPath();
              traceHexPath(ctx, coord, activeConfig, calibration, viewport);
              ctx.fillStyle = style.fill;
              ctx.fill();
              if (style.overCap) {
                ctx.save();
                ctx.setLineDash([5, 4]);
                ctx.strokeStyle = 'rgba(255, 168, 158, 0.9)';
                ctx.lineWidth = 1.6;
                ctx.stroke();
                ctx.restore();
              }
            }
          }
        }
      } else if (hexLayers) {
        const resolved = resolveOverlayRecordFast(
          coord,
          activeResolution,
          hexLayers,
          baseConfig,
          calibration,
        );
        if (resolved) {
          const { record } = resolved;
          if (overlayMode === 'terrain') {
            if (record.terrain) {
              drewOverlayCell = true;
              const meta = TERRAIN_BY_ID[record.terrain];
              ctx.beginPath();
              traceHexPath(ctx, coord, activeConfig, calibration, viewport);
              ctx.fillStyle = meta.overlayFill;
              ctx.fill();
            }
          } else if (overlayMode === 'civilization') {
            if (record.civilized) {
              drewOverlayCell = true;
              ctx.beginPath();
              traceHexPath(ctx, coord, activeConfig, calibration, viewport);
              ctx.fillStyle = CIVILIZED_FILL;
              ctx.fill();
            } else if (isHexDomainsEnabled(record)) {
              drewOverlayCell = true;
              ctx.beginPath();
              traceHexPath(ctx, coord, activeConfig, calibration, viewport);
              ctx.fillStyle = UNCIVILIZED_DOMAIN_FILL;
              ctx.fill();
              ctx.save();
              ctx.setLineDash([5, 4]);
              ctx.strokeStyle = UNCIVILIZED_DOMAIN_STROKE;
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // Visually distinguish direct fine-resolution overrides across ALL thematic overlays (M-13)
      if (
        drewOverlayCell &&
        activeDirectLayer &&
        screenFlatPx >= 16 &&
        activeDirectLayer[coordKey] != null
      ) {
        ctx.save();
        ctx.beginPath();
        traceHexPath(ctx, coord, activeConfig, calibration, viewport);
        ctx.strokeStyle = FINE_OVERRIDE_ACCENT;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 2. Base hex grid lines at active resolution (single batched stroke for uniform alpha)
  if (shouldDrawGridLines && !gridTooDense) {
    ctx.beginPath();
    for (const coord of visibleHexes) {
      traceHexPath(ctx, coord, activeConfig, calibration, viewport);
    }
    ctx.globalAlpha = Math.min(1, Math.max(0, activeConfig.opacity));
    ctx.strokeStyle = activeConfig.color;
    ctx.lineWidth = Math.max(0.5, activeConfig.lineWidth);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // 3. Subtle diamond marker on coarser hexes that contain finer-resolution overrides
  if (hasOverridePips && coarseHexesWithOverrides && screenFlatPx >= 18) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = FINE_OVERRIDE_ACCENT;
    ctx.strokeStyle = '#1b1f25';
    ctx.lineWidth = 1.25;
    const pipSize = Math.min(5, Math.max(3, screenFlatPx * 0.05));
    for (const coord of visibleHexes) {
      if (!coarseHexesWithOverrides.has(hexKey(coord))) continue;
      const center = imageToScreen(
        hexToImagePoint(coord, activeConfig, calibration),
        viewport,
      );
      const yOffset = screenFlatPx * 0.28;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y - yOffset - pipSize);
      ctx.lineTo(center.x + pipSize, center.y - yOffset);
      ctx.lineTo(center.x, center.y - yOffset + pipSize);
      ctx.lineTo(center.x - pipSize, center.y - yOffset);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Selected hexes highlight (single or multi-hex brush selection)
  if (hasSelection && selectedHexKeys && !gridTooDense) {
    ctx.beginPath();
    let drawnSelected = 0;
    for (const coord of visibleHexes) {
      if (!selectedHexKeys.has(hexKey(coord))) continue;
      traceHexPath(ctx, coord, activeConfig, calibration, viewport);
      drawnSelected += 1;
    }
    if (drawnSelected > 0) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = SELECTED_FILL;
      ctx.fill();
      ctx.strokeStyle = SELECTED_STROKE;
      ctx.lineWidth = Math.max(2, activeConfig.lineWidth + 0.9);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  // 5. Subtle hovered hex highlight
  if (hoveredHex && !gridTooDense) {
    ctx.beginPath();
    traceHexPath(ctx, hoveredHex, activeConfig, calibration, viewport);
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#c9a66b';
    ctx.fill();
    ctx.globalAlpha = Math.min(1, Math.max(0.6, activeConfig.opacity + 0.25));
    ctx.strokeStyle = '#f5dea6';
    ctx.lineWidth = Math.max(1.5, activeConfig.lineWidth + 0.5);
    ctx.stroke();
  }

  // 6. Optional axial coordinate labels when zoomed in enough to read comfortably
  if (
    activeConfig.visible &&
    activeConfig.showCoordinates &&
    screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS
  ) {
    const fontSize = Math.min(13, Math.max(9, Math.round(screenFlatPx * 0.16)));
    ctx.globalAlpha = Math.min(0.92, Math.max(0.45, activeConfig.opacity + 0.2));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20, 23, 27, 0.72)';
    ctx.fillStyle = '#f3ebd8';

    for (const coord of visibleHexes) {
      const center = imageToScreen(
        hexToImagePoint(coord, activeConfig, calibration),
        viewport,
      );
      if (
        center.x < mapBounds.x ||
        center.x > mapBounds.x + mapBounds.w ||
        center.y < mapBounds.y ||
        center.y > mapBounds.y + mapBounds.h
      ) {
        continue;
      }
      const label = formatHexCoord(coord);
      ctx.strokeText(label, center.x, center.y);
      ctx.fillText(label, center.x, center.y);
    }
  }

  // 7. Origin hex (0, 0) center marker when actively aligning/picking origin
  if (highlightOrigin) {
    const originScreen = imageToScreen(
      { x: activeConfig.originX, y: activeConfig.originY },
      viewport,
    );
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = '#e2be78';
    ctx.fillStyle = '#1b1f25';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(originScreen.x, originScreen.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(originScreen.x - 13, originScreen.y);
    ctx.lineTo(originScreen.x + 13, originScreen.y);
    ctx.moveTo(originScreen.x, originScreen.y - 13);
    ctx.lineTo(originScreen.x, originScreen.y + 13);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCalibrationMarker(ctx: CanvasRenderingContext2D, pt: Point, label: string): void {
  ctx.save();
  ctx.fillStyle = '#1b1f25';
  ctx.strokeStyle = '#e2be78';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(pt.x - 11, pt.y);
  ctx.lineTo(pt.x + 11, pt.y);
  ctx.moveTo(pt.x, pt.y - 11);
  ctx.lineTo(pt.x, pt.y + 11);
  ctx.stroke();

  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#1b1f25';
  ctx.fillRect(pt.x + 9, pt.y - 22, 22, 16);
  ctx.strokeStyle = 'rgba(226, 190, 120, 0.7)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pt.x + 9, pt.y - 22, 22, 16);
  ctx.fillStyle = '#f3ebd8';
  ctx.fillText(label, pt.x + 16, pt.y - 9);
  ctx.restore();
}

function drawCalibrationOverlay(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  overlay: CalibrationMeasureOverlay,
): void {
  const { pointA, pointB, previewPoint, pixelsPerMile } = overlay;
  if (!pointA) return;

  const screenA = imageToScreen(pointA, viewport);
  const endImage = pointB ?? previewPoint ?? null;

  ctx.save();
  if (endImage) {
    const screenB = imageToScreen(endImage, viewport);

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(12, 14, 18, 0.75)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(screenA.x, screenA.y);
    ctx.lineTo(screenB.x, screenB.y);
    ctx.stroke();

    ctx.strokeStyle = '#e2be78';
    ctx.lineWidth = 2;
    if (!pointB) {
      ctx.setLineDash([7, 5]);
    }
    ctx.beginPath();
    ctx.moveTo(screenA.x, screenA.y);
    ctx.lineTo(screenB.x, screenB.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const pxDist = segmentDistancePx(pointA, endImage);
    const milesDist = pixelsPerMile > 0 ? pxDist / pixelsPerMile : 0;
    const label = `${pxDist.toFixed(1)} px (${milesDist.toFixed(2)} mi)`;
    const midX = (screenA.x + screenB.x) / 2;
    const midY = (screenA.y + screenB.y) / 2;

    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const textW = ctx.measureText(label).width;
    const padX = 8;
    const boxW = textW + padX * 2;
    const boxH = 24;
    ctx.fillStyle = 'rgba(24, 28, 34, 0.92)';
    ctx.strokeStyle = 'rgba(226, 190, 120, 0.65)';
    ctx.lineWidth = 1;
    ctx.fillRect(midX - boxW / 2, midY - boxH - 8, boxW, boxH);
    ctx.strokeRect(midX - boxW / 2, midY - boxH - 8, boxW, boxH);
    ctx.fillStyle = '#f3ebd8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, midX, midY - boxH / 2 - 8);

    if (pointB) {
      drawCalibrationMarker(ctx, screenB, 'B');
    }
  }

  drawCalibrationMarker(ctx, screenA, 'A');
  ctx.restore();
}

const ENTITY_HIT_RADIUS_PX = 14;

/**
 * Hit-tests settlement and geographical feature markers in screen space.
 * Checks settlements first (higher interaction priority) then features.
 */
export function hitTestWorldEntity(
  screenPoint: Point,
  viewport: ViewportState,
  settlements: readonly SettlementRecord[],
  features: readonly GeoFeatureRecord[],
  options: {
    showSettlements: boolean;
    showFeatures: boolean;
    mines?: readonly MineRecord[];
    showMines?: boolean;
  },
): WorldEntityRef | null {
  let best: WorldEntityRef | null = null;
  let bestDist = ENTITY_HIT_RADIUS_PX;

  if (options.showSettlements) {
    for (const s of settlements) {
      const sp = imageToScreen({ x: s.x, y: s.y }, viewport);
      const d = Math.hypot(screenPoint.x - sp.x, screenPoint.y - sp.y);
      if (d <= bestDist) {
        bestDist = d;
        best = { kind: 'settlement', id: s.id };
      }
    }
    if (best) return best;
  }

  if ((options.showMines ?? true) && options.mines && options.mines.length > 0) {
    for (const m of options.mines) {
      const sp = imageToScreen({ x: m.x, y: m.y }, viewport);
      const d = Math.hypot(screenPoint.x - sp.x, screenPoint.y - sp.y);
      if (d <= bestDist) {
        bestDist = d;
        best = { kind: 'mine', id: m.id };
      }
    }
    if (best) return best;
  }

  if (options.showFeatures) {
    for (const f of features) {
      const sp = imageToScreen({ x: f.x, y: f.y }, viewport);
      const d = Math.hypot(screenPoint.x - sp.x, screenPoint.y - sp.y);
      if (d <= bestDist) {
        bestDist = d;
        best = { kind: 'feature', id: f.id };
      }
    }
  }

  return best;
}

function drawPolygonMarker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  sides: number,
  radius: number,
  rotationRad: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotationRad + (i * Math.PI * 2) / sides;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawStarMarker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawWorldEntitiesLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  viewportSize: Size,
  mapBounds: { x: number; y: number; w: number; h: number },
  world: WorldEntitiesRenderState,
): void {
  const {
    settlements,
    features,
    mines = [],
    customFeatureTemplates,
    showSettlements,
    showFeatures,
    showMines = true,
    selectedEntity,
    hoveredEntity,
    draggingEntity,
  } = world;

  if (!showSettlements && !showFeatures && !showMines) return;

  const pad = 48;
  const minScreenX = Math.max(mapBounds.x - pad, -pad);
  const maxScreenX = Math.min(mapBounds.x + mapBounds.w + pad, viewportSize.width + pad);
  const minScreenY = Math.max(mapBounds.y - pad, -pad);
  const maxScreenY = Math.min(mapBounds.y + mapBounds.h + pad, viewportSize.height + pad);

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();

  // Dragging tether line & live target-hex badge
  if (draggingEntity) {
    const fromScreen = imageToScreen(draggingEntity.origin, viewport);
    const toScreen = imageToScreen(draggingEntity.current, viewport);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(240, 207, 133, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(fromScreen.x, fromScreen.y);
    ctx.lineTo(toScreen.x, toScreen.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(24, 28, 34, 0.92)';
    ctx.strokeStyle = 'rgba(240, 207, 133, 0.75)';
    ctx.lineWidth = 1;
    const hexText = `Move → Hex ${formatHexCoord(draggingEntity.targetHexCoord)}`;
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const tw = ctx.measureText(hexText).width;
    const bw = tw + 14;
    const bh = 20;
    ctx.fillRect(toScreen.x - bw / 2, toScreen.y - 34, bw, bh);
    ctx.strokeRect(toScreen.x - bw / 2, toScreen.y - 34, bw, bh);
    ctx.fillStyle = '#f4e3be';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hexText, toScreen.x, toScreen.y - 24);
    ctx.restore();
  }

  // 1. Geographical Features (Valuable, Unique, Dangerous, Lair, Custom)
  if (showFeatures && features.length > 0) {
    const baseR = Math.min(9.5, Math.max(5.5, 6 + viewport.scale * 3.5));

    for (const f of features) {
      const isDragging =
        draggingEntity?.kind === 'feature' && draggingEntity.id === f.id;
      const imgPt = isDragging ? draggingEntity.current : { x: f.x, y: f.y };
      const sp = imageToScreen(imgPt, viewport);
      if (
        sp.x < minScreenX ||
        sp.x > maxScreenX ||
        sp.y < minScreenY ||
        sp.y > maxScreenY
      ) {
        continue;
      }

      const isSelected =
        selectedEntity?.kind === 'feature' && selectedEntity.id === f.id;
      const isHovered =
        hoveredEntity?.kind === 'feature' && hoveredEntity.id === f.id;
      const color = getFeatureDisplayColor(f, customFeatureTemplates);
      const r = isSelected || isHovered || isDragging ? baseR + 1.5 : baseR;

      if (isSelected || isHovered || isDragging) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(240, 207, 133, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#f5dea6';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.fillStyle = color;
      ctx.strokeStyle = '#14171b';
      ctx.lineWidth = 1.8;

      switch (f.category) {
        case 'valuable':
          drawPolygonMarker(ctx, sp.x, sp.y, 4, r + 0.8, 0);
          break;
        case 'unique':
          drawStarMarker(ctx, sp.x, sp.y, 4, r + 1.8, r * 0.48);
          break;
        case 'dangerous':
          drawPolygonMarker(ctx, sp.x, sp.y, 3, r + 1.2, -Math.PI / 2);
          break;
        case 'lair':
          drawPolygonMarker(ctx, sp.x, sp.y, 5, r + 0.8, -Math.PI / 2);
          break;
        case 'custom':
          drawPolygonMarker(ctx, sp.x, sp.y, 6, r + 0.5, Math.PI / 6);
          break;
      }
      ctx.fill();
      ctx.stroke();

      // Label features when zoomed in, hovered, or selected
      if (viewport.scale >= 0.48 || isSelected || isHovered || isDragging) {
        const fontSize = Math.min(12, Math.max(9.5, Math.round(9.5 + viewport.scale * 2.5)));
        ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(14, 17, 21, 0.88)';
        ctx.fillStyle = '#f3ebd8';
        ctx.strokeText(f.name, sp.x, sp.y + r + 3);
        ctx.fillText(f.name, sp.x, sp.y + r + 3);
      }
    }
  }

  // 1b. Stage 9 Mines & Quarries (framed mineral badge w/ crossed-pick glyph)
  if (showMines && mines.length > 0) {
    const baseR = Math.min(10.5, Math.max(6, 6.4 + viewport.scale * 3.2));

    for (const m of mines) {
      const isDragging =
        draggingEntity?.kind === 'mine' && draggingEntity.id === m.id;
      const imgPt = isDragging ? draggingEntity.current : { x: m.x, y: m.y };
      const sp = imageToScreen(imgPt, viewport);
      if (
        sp.x < minScreenX ||
        sp.x > maxScreenX ||
        sp.y < minScreenY ||
        sp.y > maxScreenY
      ) {
        continue;
      }

      const isSelected =
        selectedEntity?.kind === 'mine' && selectedEntity.id === m.id;
      const isHovered =
        hoveredEntity?.kind === 'mine' && hoveredEntity.id === m.id;
      const depositMeta = MINE_DEPOSIT_BY_ID[m.depositType];
      const r = isSelected || isHovered || isDragging ? baseR + 1.5 : baseR;

      if (isSelected || isHovered || isDragging) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 5.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(240, 207, 133, 0.24)';
        ctx.fill();
        ctx.strokeStyle = '#f5dea6';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Outer ring for Dwarven BtA vaults (bronze) or Tier 3/4 Bergfreiheit charters (gold)
      if (m.laborRegime === 'dwarf_bta') {
        drawPolygonMarker(ctx, sp.x, sp.y, 6, r + 2.4, Math.PI / 6);
        ctx.strokeStyle = '#14171b';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.strokeStyle = '#d98a4a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (m.charterTier >= 3) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 2.3, 0, Math.PI * 2);
        ctx.strokeStyle = '#14171b';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.strokeStyle = '#e6c26e';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Core shape: rotated square for Quarries, hexagon for Mines
      if (depositMeta.isQuarry) {
        ctx.beginPath();
        ctx.rect(sp.x - r * 0.85, sp.y - r * 0.85, r * 1.7, r * 1.7);
      } else {
        drawPolygonMarker(ctx, sp.x, sp.y, 6, r, Math.PI / 6);
      }
      ctx.fillStyle = depositMeta.color;
      ctx.fill();
      ctx.strokeStyle = '#14171b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Crisp crossed-pick / chisel X glyph inside marker
      const g = r * 0.48;
      ctx.beginPath();
      ctx.moveTo(sp.x - g, sp.y - g);
      ctx.lineTo(sp.x + g, sp.y + g);
      ctx.moveTo(sp.x + g, sp.y - g);
      ctx.lineTo(sp.x - g, sp.y + g);
      ctx.strokeStyle = '#181b20';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      // Label when zoomed >= 0.36, selected, hovered, or dragging
      if (viewport.scale >= 0.36 || isSelected || isHovered || isDragging) {
        const fontSize = Math.min(12.5, Math.max(9.5, Math.round(9.5 + viewport.scale * 2.4)));
        const badge =
          m.laborRegime === 'dwarf_bta'
            ? 'Dwarf'
            : m.laborRegime === 'work_gang'
              ? 'Gang'
              : `T${m.charterTier}`;
        const label =
          viewport.scale >= 0.55 || isSelected || isHovered
            ? `${m.name} [${badge}]`
            : m.name;
        ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(14, 17, 21, 0.90)';
        ctx.fillStyle = isSelected || isHovered ? '#ffe8b6' : '#f3ebd8';
        ctx.strokeText(label, sp.x, sp.y + r + 3.5);
        ctx.fillText(label, sp.x, sp.y + r + 3.5);
      }
    }
  }

  // 2. Settlements (tiered ACKS II brass/ivory cartographic markers)
  if (showSettlements && settlements.length > 0) {
    for (const s of settlements) {
      const isDragging =
        draggingEntity?.kind === 'settlement' && draggingEntity.id === s.id;
      const imgPt = isDragging ? draggingEntity.current : { x: s.x, y: s.y };
      const sp = imageToScreen(imgPt, viewport);
      if (
        sp.x < minScreenX ||
        sp.x > maxScreenX ||
        sp.y < minScreenY ||
        sp.y > maxScreenY
      ) {
        continue;
      }

      const typeMeta = SETTLEMENT_TYPE_BY_ID[s.settlementType];
      const tier = typeMeta.markerTier;
      const isSelected =
        selectedEntity?.kind === 'settlement' && selectedEntity.id === s.id;
      const isHovered =
        hoveredEntity?.kind === 'settlement' && hoveredEntity.id === s.id;

      const baseR = Math.min(11, Math.max(4.5, 4.2 + tier * 1.45 + viewport.scale * 2.5));
      const r = isSelected || isHovered || isDragging ? baseR + 1.5 : baseR;

      if (isSelected || isHovered || isDragging) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 5.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(240, 207, 133, 0.24)';
        ctx.fill();
        ctx.strokeStyle = '#f5dea6';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Outer fortification ring for walled towns / strongholds
      if (s.isFortified) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 2.4, 0, Math.PI * 2);
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.strokeStyle = '#d8b674';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      if (tier >= 4) {
        // City / Large City / Metropolis: double-ring brass citadel star
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#c9a66b';
        ctx.fill();
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 2;
        ctx.stroke();

        drawStarMarker(ctx, sp.x, sp.y, 5, r * 0.72, r * 0.34);
        ctx.fillStyle = '#fdf4df';
        ctx.fill();
      } else if (tier === 3) {
        // Large Town / Small City: fortified octagon
        drawPolygonMarker(ctx, sp.x, sp.y, 8, r, Math.PI / 8);
        ctx.fillStyle = '#e4c787';
        ctx.fill();
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = '#181b20';
        ctx.fill();
      } else if (tier === 2) {
        // Large Village / Small Town: crisp bastion square
        ctx.beginPath();
        ctx.rect(sp.x - r * 0.85, sp.y - r * 0.85, r * 1.7, r * 1.7);
        ctx.fillStyle = '#ebd39f';
        ctx.fill();
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else {
        // Hamlet / Small Village / Village: clean ivory/brass dot
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#f4e7ca';
        ctx.fill();
        ctx.strokeStyle = '#181b20';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Settlement labels: always show for Tier 3+, selected, hovered, or zoomed >= 0.30
      const showLabel =
        tier >= 3 || isSelected || isHovered || isDragging || viewport.scale >= 0.30;
      if (showLabel) {
        const fontSize = Math.min(
          13.5,
          Math.max(10, Math.round(9.5 + tier * 0.7 + viewport.scale * 2.2)),
        );
        const marketClass = getEffectiveMarketClass(s);
        const showMarketBadge = viewport.scale >= 0.55 || isSelected || isHovered;
        const label = showMarketBadge ? `${s.name} [${marketClass}]` : s.name;

        ctx.font = `${tier >= 3 ? '700' : '600'} ${fontSize}px Georgia, 'Palatino Linotype', serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(14, 17, 21, 0.90)';
        ctx.fillStyle = isSelected || isHovered ? '#ffe8b6' : '#f7eedb';
        ctx.strokeText(label, sp.x, sp.y + r + 3.5);
        ctx.fillText(label, sp.x, sp.y + r + 3.5);
      }

      const marketBadge = world.settlementMarketBadges?.get(s.id);
      if (marketBadge) {
        ctx.save();
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        const textW = ctx.measureText(marketBadge.label).width;
        const padX = 5;
        const boxW = textW + padX * 2;
        const boxH = 16;
        const bx = sp.x - boxW / 2;
        const by = sp.y - r - boxH - 4;
        ctx.fillStyle = 'rgba(18, 22, 27, 0.92)';
        ctx.strokeStyle = marketBadge.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.rect(bx, by, boxW, boxH);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = marketBadge.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(marketBadge.label, sp.x, by + boxH / 2 + 0.5);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

export function hexColorToRgba(color: string, alpha: number): string {
  const trimmed = color.trim();
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(
    trimmed,
  );
  if (rgbMatch && rgbMatch[1] && rgbMatch[2] && rgbMatch[3]) {
    const r = Math.min(255, Number.parseInt(rgbMatch[1], 10));
    const g = Math.min(255, Number.parseInt(rgbMatch[2], 10));
    const b = Math.min(255, Number.parseInt(rgbMatch[3], 10));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  let cleaned = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (cleaned.length === 3) {
    cleaned = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (cleaned.length !== 6) {
    return `rgba(201, 166, 107, ${alpha})`;
  }
  const r = Number.parseInt(cleaned.slice(0, 2), 16);
  const g = Number.parseInt(cleaned.slice(2, 4), 16);
  const b = Number.parseInt(cleaned.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(201, 166, 107, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function traceImagePolygon(
  ctx: CanvasRenderingContext2D,
  vertices: readonly Point[],
  viewport: ViewportState,
): void {
  const first = vertices[0];
  if (!first || vertices.length < 3) return;
  const p0 = imageToScreen(first, viewport);
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < vertices.length; i++) {
    const pi = imageToScreen(vertices[i]!, viewport);
    ctx.lineTo(pi.x, pi.y);
  }
  ctx.closePath();
}

function drawDomainsLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  viewportSize: Size,
  mapBounds: { x: number; y: number; w: number; h: number },
  domainsState: DomainsRenderState,
  hexGrid: HexGridRenderState | undefined,
): void {
  const { geometries, showBorders, activeDomainId, brushPreview } = domainsState;
  const isPoliticalMode = isPoliticalOverlayMode(hexGrid?.overlayMode);
  const isClassMode = hexGrid?.overlayMode === 'territory_classification';
  const shouldDrawDomains =
    geometries.length > 0 && (isPoliticalMode || showBorders || Boolean(brushPreview));

  if (!shouldDrawDomains && !brushPreview) {
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();

  if (shouldDrawDomains) {
    // Viewport image-space bounding box for O(1) domain/polygon/edge culling (P-04)
    const invScale = 1 / Math.max(0.01, viewport.scale);
    const padImg = 12 * invScale;
    const viewBox: BoundingBox = {
      minX: -viewport.offsetX * invScale - padImg,
      minY: -viewport.offsetY * invScale - padImg,
      maxX: (viewportSize.width - viewport.offsetX) * invScale + padImg,
      maxY: (viewportSize.height - viewport.offsetY) * invScale + padImg,
    };

    const visibleGeoms = geometries.filter(
      (geom) => geom.bounds == null || boxesOverlap(geom.bounds, viewBox),
    );

    // Pass 1: Political territory fills grouped by resolution (6-mi -> 3-mi -> 1-mi)
    // so finer enclaves render cleanly over coarser domains without visual bleeding.
    const fillResolutions = isClassMode ? [] : [6, 3, 1];
    for (const res of fillResolutions) {
      for (const geom of visibleGeoms) {
        const isActive = geom.domain.id === activeDomainId;
        const fillAlpha = isPoliticalMode
          ? isActive
            ? 0.44
            : 0.32
          : isActive
            ? 0.14
            : 0.06;
        if (fillAlpha <= 0) continue;

        let hasAnyForRes = false;
        ctx.beginPath();
        for (const poly of geom.polygons) {
          if (poly.piece.resolution !== res) continue;
          if (poly.bounds && !boxesOverlap(poly.bounds, viewBox)) continue;
          hasAnyForRes = true;
          traceImagePolygon(ctx, poly.vertices, viewport);
        }
        if (hasAnyForRes) {
          ctx.fillStyle = hexColorToRgba(geom.domain.color, fillAlpha);
          ctx.fill();
        }
      }
    }

    // Pass 2: Contiguous outer borders (dark ink casing + crisp heraldic border stroke)
    for (const geom of visibleGeoms) {
      if (geom.outerEdges.length === 0) continue;
      const isActive = geom.domain.id === activeDomainId;

      let hasVisibleEdge = false;
      ctx.beginPath();
      for (const [a, b] of geom.outerEdges) {
        if (
          Math.max(a.x, b.x) < viewBox.minX ||
          Math.min(a.x, b.x) > viewBox.maxX ||
          Math.max(a.y, b.y) < viewBox.minY ||
          Math.min(a.y, b.y) > viewBox.maxY
        ) {
          continue;
        }
        hasVisibleEdge = true;
        const sa = imageToScreen(a, viewport);
        const sb = imageToScreen(b, viewport);
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
      }
      if (!hasVisibleEdge) continue;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(12, 15, 20, 0.78)';
      ctx.lineWidth = isActive ? 4.4 : 3.2;
      ctx.stroke();

      ctx.strokeStyle = geom.domain.color;
      ctx.lineWidth = isActive ? 2.6 : 1.9;
      ctx.stroke();
    }

    // Pass 3: Domain name labels at area-weighted centroids
    if (isPoliticalMode || showBorders) {
      const classHexPx = isClassMode
        ? hexGrid.activeResolution * hexGrid.calibration.pixelsPerMile * viewport.scale
        : 0;
      const hasClassBadges = classHexPx >= MIN_SCREEN_HEX_PX_FOR_CLASS_BADGE;
      for (const geom of geometries) {
        if (!geom.labelPoint || geom.polygons.length === 0) continue;
        const sp = imageToScreen(geom.labelPoint, viewport);
        if (hasClassBadges) {
          if (classHexPx < 64) continue;
          sp.y += 20;
        }
        if (
          sp.x < -120 ||
          sp.x > viewportSize.width + 120 ||
          sp.y < -40 ||
          sp.y > viewportSize.height + 40
        ) {
          continue;
        }
        const isActive = geom.domain.id === activeDomainId;
        const fontSize = Math.min(18, Math.max(11, Math.round(11.5 + viewport.scale * 5.5)));
        ctx.font = `700 ${fontSize}px Georgia, 'Palatino Linotype', serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.8;
        ctx.strokeStyle = 'rgba(12, 15, 20, 0.90)';
        ctx.fillStyle = isActive ? '#fff2cf' : '#f0e4cc';
        ctx.strokeText(geom.domain.name.toUpperCase(), sp.x, sp.y);
        ctx.fillText(geom.domain.name.toUpperCase(), sp.x, sp.y);
      }
    }
  }

  // Pass 4: Live full-hex or half-hex territory paint/erase cursor preview
  if (brushPreview && hexGrid) {
    const activeCfg = gridConfigForResolution(hexGrid.config, hexGrid.activeResolution);
    const fullVerts = getHexVertices(brushPreview.coord, activeCfg, hexGrid.calibration);
    const center = hexToImagePoint(brushPreview.coord, activeCfg, hexGrid.calibration);
    const previewPoly = getHexPartPolygon(fullVerts, center, brushPreview.part);

    if (previewPoly.length >= 3) {
      ctx.beginPath();
      traceImagePolygon(ctx, previewPoly, viewport);
      ctx.fillStyle = brushPreview.isErase
        ? 'rgba(218, 92, 82, 0.34)'
        : hexColorToRgba(brushPreview.color, 0.42);
      ctx.fill();

      ctx.strokeStyle = brushPreview.isErase ? '#f29a91' : '#fff0c8';
      ctx.lineWidth = 2.2;
      ctx.setLineDash(brushPreview.isErase ? [5, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw full hex outline subtly when in half-hex mode so split geometry is crystal clear
      if (brushPreview.part.kind === 'half') {
        ctx.beginPath();
        traceImagePolygon(ctx, fullVerts, viewport);
        ctx.strokeStyle = 'rgba(244, 232, 206, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw short side badge at polygon centroid
        let cx = 0;
        let cy = 0;
        for (const pt of previewPoly) {
          cx += pt.x;
          cy += pt.y;
        }
        const badgePt = imageToScreen(
          { x: cx / previewPoly.length, y: cy / previewPoly.length },
          viewport,
        );
        const tag = brushPreview.isErase
          ? `−${formatHexPartShortLabel(brushPreview.part)}`
          : formatHexPartShortLabel(brushPreview.part);
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(14, 17, 22, 0.92)';
        ctx.fillStyle = brushPreview.isErase ? '#ffd4cf' : '#fff6dc';
        ctx.strokeText(tag, badgePt.x, badgePt.y);
        ctx.fillText(tag, badgePt.x, badgePt.y);
      }
    }
  }

  ctx.restore();
}

function drawTradeRoutesLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  mapBounds: { x: number; y: number; w: number; h: number },
  tradeRoutes: TradeRoutesRenderState,
): void {
  if (tradeRoutes.routes.length === 0 && !tradeRoutes.draft) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawArrowhead = (x: number, y: number, angle: number, color: string) => {
    const sz = 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(sz, 0);
    ctx.lineTo(-sz * 0.7, -sz * 0.65);
    ctx.lineTo(-sz * 0.7, sz * 0.65);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(14, 17, 22, 0.92)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  };

  for (const item of tradeRoutes.routes) {
    if (item.polyline.length < 2) continue;
    const screenPts = item.polyline.map((pt) => imageToScreen(pt, viewport));
    const meta = TRADE_ROUTE_MODE_BY_ID[item.mode];
    const strokeColor =
      item.status === 'closed'
        ? '#ef4444'
        : item.status === 'out_of_range'
          ? '#f59e0b'
          : item.status === 'inactive_market'
            ? '#94a3b8'
            : meta.color;
    const baseWidth = item.selected ? 4.0 : 2.8;

    ctx.save();
    ctx.globalAlpha = item.dimmed ? 0.25 : item.status === 'valid' ? 0.95 : 0.75;

    // Dark contrast halo for legibility on any raster map
    ctx.beginPath();
    ctx.moveTo(screenPts[0]!.x, screenPts[0]!.y);
    for (let i = 1; i < screenPts.length; i++) {
      ctx.lineTo(screenPts[i]!.x, screenPts[i]!.y);
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(14, 17, 22, 0.82)';
    ctx.lineWidth = baseWidth + 2.6;
    ctx.stroke();

    // Mode-styled trade route line
    const dash =
      item.status === 'closed'
        ? [5, 5]
        : item.status === 'out_of_range'
          ? [3, 5]
          : [...meta.dash];
    ctx.setLineDash(dash);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = baseWidth;
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw intermediate waypoint dots when selected
    if (item.selected && screenPts.length > 2) {
      for (let i = 1; i < screenPts.length - 1; i++) {
        const wp = screenPts[i]!;
        ctx.beginPath();
        ctx.arc(wp.x, wp.y, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = strokeColor;
        ctx.fill();
        ctx.strokeStyle = '#14171b';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Compute polyline midpoint for directional arrow & compact distance/flow label
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 1; i < screenPts.length; i++) {
      const len = Math.hypot(
        screenPts[i]!.x - screenPts[i - 1]!.x,
        screenPts[i]!.y - screenPts[i - 1]!.y,
      );
      segLens.push(len);
      totalLen += len;
    }

    if (totalLen >= 18) {
      let half = totalLen / 2;
      let midPt = screenPts[0]!;
      let segAngle = 0;
      for (let i = 0; i < segLens.length; i++) {
        const len = segLens[i]!;
        if (half <= len || i === segLens.length - 1) {
          const a = screenPts[i]!;
          const b = screenPts[i + 1]!;
          const t = len > 0 ? Math.max(0, Math.min(1, half / len)) : 0.5;
          midPt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          segAngle = Math.atan2(b.y - a.y, b.x - a.x);
          break;
        }
        half -= len;
      }

      if (item.flowDirection && item.status === 'valid') {
        const arrowAngle =
          item.flowDirection === 'to_from' ? segAngle + Math.PI : segAngle;
        drawArrowhead(midPt.x, midPt.y, arrowAngle, strokeColor);
      }

      if (item.label && (item.selected || totalLen >= 52 || Boolean(item.flowDirection))) {
        ctx.font = '600 10px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(item.label).width;
        const padX = 5;
        const boxW = tw + padX * 2;
        const boxH = 15;
        const ly = midPt.y - (item.flowDirection ? 14 : 0) - boxH / 2;
        ctx.fillStyle = 'rgba(16, 20, 26, 0.88)';
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.rect(midPt.x - boxW / 2, ly, boxW, boxH);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5eedc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.label, midPt.x, ly + boxH / 2 + 0.5);
      }
    }

    ctx.restore();
  }

  // Live dashed preview line while drawing a new route
  if (tradeRoutes.draft && tradeRoutes.draft.points.length >= 1) {
    const meta = TRADE_ROUTE_MODE_BY_ID[tradeRoutes.draft.mode];
    const pts = tradeRoutes.draft.points.map((pt) => imageToScreen(pt, viewport));
    if (tradeRoutes.draft.cursorPoint) {
      pts.push(imageToScreen(tradeRoutes.draft.cursorPoint, viewport));
    }
    if (pts.length >= 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i]!.x, pts[i]!.y);
      }
      ctx.strokeStyle = 'rgba(14, 17, 22, 0.8)';
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of tradeRoutes.draft.cursorPoint ? pts.slice(0, -1) : pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = meta.color;
        ctx.fill();
        ctx.strokeStyle = '#14171b';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

export function renderMapViewport({
  ctx,
  viewportSize,
  devicePixelRatio,
  image,
  imageSize,
  viewport,
  hexGrid,
  domains,
  tradeRoutes,
  worldEntities,
  calibrationOverlay,
}: MapRenderParams): void {
  const dpr = Math.max(1, devicePixelRatio || 1);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const visible = computeVisibleImageRect(viewport, viewportSize, imageSize);

  if (!visible || !visible.coversViewport) {
    ctx.fillStyle = BACKDROP_COLOR;
    ctx.fillRect(0, 0, viewportSize.width, viewportSize.height);
  }

  if (!visible) {
    ctx.restore();
    return;
  }

  const drawX = viewport.offsetX;
  const drawY = viewport.offsetY;
  const drawW = imageSize.width * viewport.scale;
  const drawH = imageSize.height * viewport.scale;

  if (!visible.coversViewport) {
    ctx.save();
    ctx.shadowColor = SHADOW_COLOR;
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#0d0f12';
    ctx.fillRect(drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  const smooth = viewport.scale < PIXEL_CRISP_SCALE_THRESHOLD;
  ctx.imageSmoothingEnabled = smooth;
  if (smooth) {
    ctx.imageSmoothingQuality = 'high';
  }

  ctx.drawImage(
    image,
    visible.sx,
    visible.sy,
    visible.sw,
    visible.sh,
    visible.dx,
    visible.dy,
    visible.dw,
    visible.dh,
  );

  const mapBounds = { x: drawX, y: drawY, w: drawW, h: drawH };

  if (hexGrid) {
    drawHexGridLayer(
      ctx,
      viewport,
      viewportSize,
      imageSize,
      mapBounds,
      hexGrid,
    );
  }

  if (domains) {
    drawDomainsLayer(
      ctx,
      viewport,
      viewportSize,
      mapBounds,
      domains,
      hexGrid,
    );
  }

  // Stage 13b: Trade roads are strictly invisible unless the user is in Trade Roads mode.
  if (hexGrid?.overlayMode === 'trade_routes' && tradeRoutes) {
    drawTradeRoutesLayer(ctx, viewport, mapBounds, tradeRoutes);
  }

  if (worldEntities) {
    drawWorldEntitiesLayer(
      ctx,
      viewport,
      viewportSize,
      mapBounds,
      worldEntities,
    );
  }

  if (calibrationOverlay) {
    drawCalibrationOverlay(ctx, viewport, calibrationOverlay);
  }

  if (!visible.coversViewport) {
    ctx.strokeStyle = FRAME_BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX - 0.5, drawY - 0.5, drawW + 1, drawH + 1);
  }

  ctx.restore();
}
