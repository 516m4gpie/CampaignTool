import { memo, useMemo, useState } from 'react';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  CRAFT_SPECIALIZATION_CATALOG,
  JJ_BIOMES,
  JJ_ELEVATIONS,
  JJ_WATER_SOURCES,
  SETTLEMENT_AGE_BANDS,
  isSettlementMarketDataEmpty,
  setDynamicProduction,
  usesDynamicProduction,
  type CatchmentMode,
  type CommodityId,
  type CraftSpecializationTag,
  type FreightWeightMode,
  type JjBiome,
  type JjElevation,
  type JjWaterSource,
  type MarketRulesConfig,
  type MarketStartingProfile,
  type SettlementAgeBand,
  type SettlementMarketData,
  type TransportCostPreset,
} from '../simulation/marketTypes';
import {
  getDmOverlayColor,
  getMarketClassOverlayColor,
  type SettlementMarketEvaluation,
  type CampaignMarketsEvaluation,
} from '../simulation/markets';
import { DraftNumberInput } from './DraftNumberInput';
import { MarketInitializationWizard } from './MarketInitializationWizard';

function formatDm(dm: number): string {
  return dm > 0 ? `+${dm}` : `${dm}`;
}

function formatPriceGp(gp: number): string {
  // Percentage floors can resolve to fractions of a copper piece.
  return `${gp.toLocaleString(undefined, {
    minimumFractionDigits: gp < 100 && !Number.isInteger(gp) ? 2 : 0,
    maximumFractionDigits: 4,
  })} gp`;
}

function formatSt(st: number): string {
  if (st >= 1000) return `${Math.round(st).toLocaleString()} st`;
  if (st >= 10) return `${st.toFixed(0)} st`;
  if (st >= 1) return `${st.toFixed(1)} st`;
  return `${st.toFixed(2)} st`;
}

// ---------------------------------------------------------------------------
// 1. Campaign Settings: MarketRulesSection
// ---------------------------------------------------------------------------

interface MarketRulesSectionProps {
  marketRules: MarketRulesConfig;
  onChangeMarketRules: (next: MarketRulesConfig) => void;
}

export function MarketRulesSection({
  marketRules,
  onChangeMarketRules,
}: MarketRulesSectionProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="drawer-section">
      <div className="field-label-row">
        <h3 className="section-heading">Markets &amp; Trade Rules (Stage 13)</h3>
        <button
          id="market-rules-toggle-btn"
          type="button"
          className="btn btn-xs"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Hide' : 'Show'}
        </button>
      </div>
      {expanded && (
        <div className="fiscal-settings-box">
          <p className="field-hint">
            Pure ACKS II RAW is active by default (JJ pp. 201–203 &amp; RR pp. 370–380). Optional
            C1028 dynamic production, trade flows, and historical transport presets can be toggled
            below at any time.
          </p>

          <label className="toggle-row" htmlFor="market-dynamic-toggle">
            <span>
              <strong>Enable C1028 Dynamic Production-to-Market Layer</strong> (feeds rural hexes,
              Stage 9 mines &amp; urban artisans into commodity DMs)
            </span>
            <input
              id="market-dynamic-toggle"
              type="checkbox"
              checked={usesDynamicProduction(marketRules)}
              onChange={(e) =>
                onChangeMarketRules(setDynamicProduction(marketRules, e.target.checked))
              }
            />
          </label>

          <label className="toggle-row" htmlFor="market-dynamic-trade-flows-toggle">
            <span>
              <strong>Enable Sub-Module B Dynamic Trade Flows</strong> (transport-cost-bounded
              arbitrage along mapped Trade Roads when Dynamic mode is on; off = RAW JJ p. 203
              equalization)
            </span>
            <input
              id="market-dynamic-trade-flows-toggle"
              type="checkbox"
              checked={marketRules.enableDynamicTradeFlows}
              onChange={(e) =>
                onChangeMarketRules({
                  ...marketRules,
                  enableDynamicTradeFlows: e.target.checked,
                })
              }
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="market-catchment-mode">
                Dynamic Hinterland Catchment (unused in Pure RAW)
              </label>
              <select
                id="market-catchment-mode"
                className="select-input"
                value={marketRules.catchmentMode}
                onChange={(e) =>
                  onChangeMarketRules({
                    ...marketRules,
                    catchmentMode: e.target.value as CatchmentMode,
                  })
                }
              >
                <option value="voronoi">Nearest Market (Voronoi · 100% conserved)</option>
                <option value="gravity">Gravity Split (Urban / d² · normalized)</option>
              </select>
            </div>

            <div className="field-block">
              <label htmlFor="market-transport-preset">Transport Cost Preset</label>
              <select
                id="market-transport-preset"
                className="select-input"
                value={marketRules.transportCostPreset}
                onChange={(e) =>
                  onChangeMarketRules({
                    ...marketRules,
                    transportCostPreset: e.target.value as TransportCostPreset,
                  })
                }
              >
                <option value="rr_20_5_1">ACKS II RAW 20:5:1 (RR p. 380 · Default)</option>
                <option value="masschaele_road_anchor_8_4_1">
                  Masschaele Medieval 8:4:1 (Road anchor)
                </option>
                <option value="masschaele_river_anchor_8_4_1">
                  Masschaele Medieval 8:4:1 (River anchor)
                </option>
                <option value="custom">Custom</option>
              </select>
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="market-freight-weight-mode">Mining Freight Weight Mode</label>
              <select
                id="market-freight-weight-mode"
                className="select-input"
                value={marketRules.freightWeightMode}
                onChange={(e) =>
                  onChangeMarketRules({
                    ...marketRules,
                    freightWeightMode: e.target.value as FreightWeightMode,
                  })
                }
              >
                <option value="value_equiv">
                  ACKS II Value-Equivalent Trade Stones (RR p. 374 · Default)
                </option>
                <option value="physical_bulk">
                  Optional Legacy BtA Physical Bulk Stones (BtA p. 213)
                </option>
              </select>
            </div>

            <div className="field-block">
              <label htmlFor="market-seed-input">RAW Market Roll Seed (JJ pp. 201–202)</label>
              <input
                id="market-seed-input"
                type="text"
                maxLength={80}
                className="text-input"
                value={marketRules.marketSeed}
                onChange={(e) =>
                  onChangeMarketRules({
                    ...marketRules,
                    marketSeed: e.target.value,
                  })
                }
              />
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="market-price-floor-pct">
                Price Floor (% of Base; 0 = Pure RAW unclamped)
              </label>
              <DraftNumberInput
                id="market-price-floor-pct"
                min={0}
                max={90}
                step={5}
                integer
                commitOnValidLive={false}
                className="num-input"
                value={
                  marketRules.priceFloorPct !== null
                    ? Math.round(marketRules.priceFloorPct * 100)
                    : 0
                }
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    priceFloorPct: val <= 0 ? null : Math.max(0.01, Math.min(0.9, val / 100)),
                  })
                }
              />
            </div>

            <div className="field-block">
              <label htmlFor="market-price-ceiling-steps">
                Price Ceiling (steps above base; 0 = Pure RAW unlimited)
              </label>
              <DraftNumberInput
                id="market-price-ceiling-steps"
                min={0}
                max={30}
                step={1}
                integer
                commitOnValidLive={false}
                className="num-input"
                value={marketRules.priceCeilingSteps ?? 0}
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    priceCeilingSteps: val <= 0 ? null : Math.max(1, Math.min(30, val)),
                  })
                }
              />
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="market-dm-min">Structural DM Min</label>
              <DraftNumberInput
                id="market-dm-min"
                min={-8}
                max={-1}
                step={1}
                integer
                className="num-input"
                value={marketRules.dmMinStructural}
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    dmMinStructural: Math.max(-8, Math.min(-1, val)),
                  })
                }
              />
            </div>
            <div className="field-block">
              <label htmlFor="market-dm-max">Structural DM Max</label>
              <DraftNumberInput
                id="market-dm-max"
                min={1}
                max={8}
                step={1}
                integer
                className="num-input"
                value={marketRules.dmMaxStructural}
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    dmMaxStructural: Math.max(1, Math.min(8, val)),
                  })
                }
              />
            </div>
          </div>

          <label className="toggle-row" htmlFor="market-building-stone-toggle">
            <span>Track local quarry output in dedicated Building Stone readout</span>
            <input
              id="market-building-stone-toggle"
              type="checkbox"
              checked={marketRules.enableBuildingStonePseudoGood}
              onChange={(e) =>
                onChangeMarketRules({
                  ...marketRules,
                  enableBuildingStonePseudoGood: e.target.checked,
                })
              }
            />
          </label>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Per-Settlement Market & Commodities Inspector Section
// ---------------------------------------------------------------------------

type CommodityFilterMode = 'notable' | 'all' | 'common' | 'precious';

interface SettlementMarketSectionProps {
  settlement: SettlementRecord;
  evaluation: SettlementMarketEvaluation | null;
  onUpdate: (id: string, patch: Partial<SettlementRecord>) => void;
}

export function SettlementMarketSection({
  settlement,
  evaluation,
  onUpdate,
}: SettlementMarketSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<CommodityFilterMode>('notable');

  const updateMarketData = (patch: Partial<SettlementMarketData>) => {
    const next: SettlementMarketData = {
      ...(settlement.market ?? {}),
      ...patch,
    };
    onUpdate(settlement.id, {
      market: isSettlementMarketDataEmpty(next) ? undefined : next,
    });
  };

  const setCommodityOverride = (commodityId: CommodityId, rawValue: string) => {
    const nextOverrides: Partial<Record<CommodityId, number>> = {
      ...(settlement.market?.dmOverrides ?? {}),
    };
    if (rawValue === 'auto') {
      delete nextOverrides[commodityId];
    } else {
      const parsed = Number.parseInt(rawValue, 10);
      if (Number.isFinite(parsed)) {
        nextOverrides[commodityId] = Math.max(-8, Math.min(8, parsed));
      }
    }
    updateMarketData({
      dmOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
    });
  };

  const filteredCommodities = useMemo(() => {
    if (!evaluation) return [];
    return COMMODITY_CATALOG.filter((meta) => {
      if (filter === 'common') return meta.tier === 'common';
      if (filter === 'precious') return meta.tier === 'precious';
      if (filter === 'notable') {
        const ev = evaluation.commodities[meta.id];
        return ev.effectiveDm !== 0 || ev.overrideDm !== null;
      }
      return true;
    });
  }, [evaluation, filter]);

  if (!evaluation) return null;

  const details = evaluation.marketClassDetails;
  const isDynamic = evaluation.activeMode === 'dynamic_production';
  const mData = settlement.market;

  return (
    <div className="demo-subbox settlement-market-box">
      <div className="field-label-row">
        <span className="field-label">
          Market &amp; Commodities · Class {evaluation.effectiveMarketClass}
          {!evaluation.hasActiveMarket ? ' (No active market)' : ''}
          {' · '}
          {isDynamic ? 'Dynamic' : 'RAW'}
          {evaluation.overrideCount > 0 ? ` · ${evaluation.overrideCount} ovr` : ''}
        </span>
        <button
          id={`stl-market-toggle-${settlement.id}`}
          type="button"
          className={`btn btn-xs${expanded ? ' btn-toggled' : ''}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Hide Market' : 'Market…'}
        </button>
      </div>

      {!expanded && (evaluation.topExports.length > 0 || evaluation.topShortages.length > 0) && (
        <div className="market-summary-pills">
          {evaluation.topExports.slice(0, 3).map((x) => (
            <span
              key={x.commodityId}
              className="market-dm-pill market-dm-pill--export"
              title={evaluation.commodities[x.commodityId].formulaSummary}
            >
              {COMMODITY_BY_ID[x.commodityId].shortName} {formatDm(x.dm)}
            </span>
          ))}
          {evaluation.topShortages.slice(0, 3).map((x) => (
            <span
              key={x.commodityId}
              className="market-dm-pill market-dm-pill--shortage"
              title={evaluation.commodities[x.commodityId].formulaSummary}
            >
              {COMMODITY_BY_ID[x.commodityId].shortName} {formatDm(x.dm)}
            </span>
          ))}
        </div>
      )}

      {expanded && (
        <div className="settlement-market-body">
          {/* ACKS II Market Class Reference (RR pp. 124, 370-379; JJ pp. 203, 218-219) */}
          <div className="market-ref-grid">
            <div>
              <strong>Equip Avail (RR p. 124):</strong> ≤1gp {details.equipmentAvailability.upTo1Gp}
              {' · '}2–10 {details.equipmentAvailability.from2To10Gp}
              {' · '}11–100 {details.equipmentAvailability.from11To100Gp}
              {' · '}101–1k {details.equipmentAvailability.from101To1000Gp}
              {' · '}1k–10k {details.equipmentAvailability.from1001To10000Gp}
              {' · '}10k+ {details.equipmentAvailability.over10000Gp}
            </div>
            <div>
              <strong>Trade Range (JJ p. 203):</strong> Road {details.roadRangeMiles} mi (
              {details.roadRangeHexes6Mi} hx) · Water {details.waterRangeMiles} mi (
              {details.waterRangeHexes6Mi} hx)
            </div>
            <div>
              <strong>Cargo / Fees:</strong> Base {details.baselineCargoSt.toLocaleString()} st ·
              Consign {details.consignmentStPerDay.toLocaleString()} st/d · Toll{' '}
              {details.tollCpPerSt > 0 ? `${details.tollCpPerSt} cp/st` : 'None'} · Tariff{' '}
              {details.commonTariffPct}%/{details.preciousTariffPct}% (0% Grain)
            </div>
            <div>
              <strong>Guild / Docks (JJ pp. 218–219):</strong> Moorage{' '}
              {details.dockMoorageSt.toLocaleString()} st · Deposits{' '}
              {details.guildhouseDepositsGp.toLocaleString()} gp · Max Inv{' '}
              {details.maxMonthlyInvestmentGp.toLocaleString()} gp/mo
              {details.scalesPer20kFamilies ? ' (per 20k fam)' : ''}
            </div>
          </div>

          {/* Hinterland Catchment & Local Quarry Readout */}
          <div className="market-catchment-bar">
            <span>
              <strong>Catchment ({evaluation.catchment.mode}):</strong>{' '}
              {evaluation.catchment.assignedHexCount} hex
              {evaluation.catchment.assignedHexCount === 1 ? '' : 'es'} ·{' '}
              {evaluation.catchment.assignedRuralFamilies.toLocaleString()} rural fam
              {evaluation.catchment.assignedMineCount > 0
                ? ` · ${evaluation.catchment.assignedMineCount} mine${evaluation.catchment.assignedMineCount === 1 ? '' : 's'}`
                : ''}
              {evaluation.connectedRouteIds.length > 0
                ? ` · ${evaluation.connectedRouteIds.length} trade route${evaluation.connectedRouteIds.length === 1 ? '' : 's'}`
                : ''}
            </span>
            {evaluation.catchment.excessSmelterFtEquiv > 0 && (
              <span className="market-warn-pill">
                Charcoal strain: +{Math.round(evaluation.catchment.excessSmelterFtEquiv)} excess
                smelter FT
              </span>
            )}
            {evaluation.catchment.buildingStoneSupplySt > 0 && (
              <span className="market-stone-pill">
                Local Building Stone: {formatSt(evaluation.catchment.buildingStoneSupplySt)}/mo (
                {Math.round(evaluation.catchment.buildingStoneValueGp).toLocaleString()} gp)
              </span>
            )}
          </div>

          {mData?.startingProfile && (
            <div className="demo-subbox">
              <strong>JJ Step 7 starting profile committed</strong>
              <p className="field-hint">
                {SETTLEMENT_AGE_BANDS.find(a => a.id === mData.startingProfile?.ageBand)?.label}
                {' · '}{mData.startingProfile.waterSources.join(', ').replaceAll('_', ' ') || 'Inland'}
                {' · '}{mData.startingProfile.biomes.join(', ')} · {mData.startingProfile.elevation}
                {' · '}{mData.startingProfile.landRevenue} gp land revenue
              </p>
              <p className="field-hint">Edit via Markets → Initialize markets. Returning to automatic inputs keeps final GM overrides.</p>
              <button type="button" className="btn btn-xs" onClick={() => updateMarketData({ startingProfile: undefined })}>Return to automatic inputs</button>
            </div>
          )}
          {/* Per-Settlement Environment & Craft Specialization Controls */}
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor={`stl-mkt-age-${settlement.id}`}>Settlement Age (JJ p. 202)</label>
              <select
                id={`stl-mkt-age-${settlement.id}`}
                disabled={Boolean(mData?.startingProfile)}
                className="select-input"
                value={mData?.startingProfile?.ageBand ?? mData?.ageBand ?? 'age_101_1000'}
                onChange={(e) =>
                  updateMarketData({
                    ageBand:
                      e.target.value === 'age_101_1000'
                        ? undefined
                        : (e.target.value as SettlementAgeBand),
                  })
                }
              >
                {SETTLEMENT_AGE_BANDS.map((band) => (
                  <option key={band.id} value={band.id}>
                    {band.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-block">
              <label htmlFor={`stl-mkt-craft-${settlement.id}`}>Craft Specialization (Dynamic)</label>
              <select
                id={`stl-mkt-craft-${settlement.id}`}
                className="select-input"
                value={mData?.craftSpecialization ?? 'none'}
                onChange={(e) =>
                  updateMarketData({
                    craftSpecialization:
                      e.target.value === 'none'
                        ? undefined
                        : (e.target.value as CraftSpecializationTag),
                  })
                }
              >
                {CRAFT_SPECIALIZATION_CATALOG.map((c) => (
                  <option key={c.id} value={c.id} title={c.summary}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="three-col-inputs">
            <div className="field-block">
              <label htmlFor={`stl-mkt-water-${settlement.id}`}>Water (JJ)</label>
              <select
                id={`stl-mkt-water-${settlement.id}`}
                disabled={Boolean(mData?.startingProfile)}
                className="select-input"
                value={mData?.startingProfile ? evaluation.rawEnv.waterSource : mData?.envWaterOverride ?? ''}
                onChange={(e) =>
                  updateMarketData({
                    envWaterOverride: e.target.value ? (e.target.value as JjWaterSource) : null,
                  })
                }
              >
                <option value="">Auto ({evaluation.rawEnv.waterSource.replace('_', ' ')})</option>
                {JJ_WATER_SOURCES.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-block">
              <label htmlFor={`stl-mkt-biome-${settlement.id}`}>Biome (JJ)</label>
              <select
                id={`stl-mkt-biome-${settlement.id}`}
                disabled={Boolean(mData?.startingProfile)}
                className="select-input"
                value={mData?.startingProfile ? evaluation.rawEnv.biome : mData?.envBiomeOverride ?? ''}
                onChange={(e) =>
                  updateMarketData({
                    envBiomeOverride: e.target.value ? (e.target.value as JjBiome) : null,
                  })
                }
              >
                <option value="">Auto ({evaluation.rawEnv.biome})</option>
                {JJ_BIOMES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-block">
              <label htmlFor={`stl-mkt-elev-${settlement.id}`}>Elevation (JJ)</label>
              <select
                id={`stl-mkt-elev-${settlement.id}`}
                disabled={Boolean(mData?.startingProfile)}
                className="select-input"
                value={mData?.startingProfile ? evaluation.rawEnv.elevation : mData?.envElevationOverride ?? ''}
                onChange={(e) =>
                  updateMarketData({
                    envElevationOverride: e.target.value ? (e.target.value as JjElevation) : null,
                  })
                }
              >
                <option value="">Auto ({evaluation.rawEnv.elevation})</option>
                {JJ_ELEVATIONS.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="action-row market-filter-row">
            {(
              [
                ['notable', 'Notable'],
                ['all', 'All (29)'],
                ['common', 'Common (19)'],
                ['precious', 'Precious (10)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`btn btn-xs${filter === key ? ' btn-toggled' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
            {evaluation.overrideCount > 0 && (
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => updateMarketData({ dmOverrides: undefined })}
              >
                Clear overrides ({evaluation.overrideCount})
              </button>
            )}
          </div>

          {/* 29-Commodity Table */}
          <div className="market-table-wrap">
            <table className="market-table">
              <thead>
                <tr>
                  <th>Commodity</th>
                  <th>Price/st</th>
                  <th>Base/d</th>
                  {isDynamic && <th>S/D</th>}
                  <th>DM</th>
                </tr>
              </thead>
              <tbody>
                {filteredCommodities.length === 0 ? (
                  <tr>
                    <td colSpan={isDynamic ? 5 : 4} className="field-hint">
                      All 29 commodities are currently balanced (DM 0). Switch to &ldquo;All
                      (29)&rdquo; to inspect or override.
                    </td>
                  </tr>
                ) : (
                  filteredCommodities.map((meta) => {
                    const row = evaluation.commodities[meta.id];
                    const dmColor = getDmOverlayColor(row.effectiveDm);
                    return (
                      <tr
                        key={meta.id}
                        title={`${row.formulaSummary}\nPrice: ${row.expectedPrice.formulaSummary}\nContainer: ${meta.container}`}
                      >
                        <td>
                          <span className="market-good-name">{meta.shortName}</span>
                          {row.source === 'override' && (
                            <span className="market-ovr-dot" title="GM DM override active">
                              *
                            </span>
                          )}
                        </td>
                        <td className="num-cell">
                          {formatPriceGp(row.expectedPrice.finalPriceGp)}
                          {row.expectedPrice.clampedByFloor ? '↓' : ''}
                          {row.expectedPrice.clampedByCeiling ? '↑' : ''}
                        </td>
                        <td className="num-cell">
                          {row.gemsDmGatedUnavailable ? '—' : row.dailyBaseSt}
                        </td>
                        {isDynamic && (
                          <td className="num-cell">
                            {row.supplyDemandRatio !== null
                              ? `${row.supplyDemandRatio.toFixed(2)}×`
                              : '—'}
                          </td>
                        )}
                        <td className="dm-cell">
                          <select
                            aria-label={`${meta.name} DM override`}
                            className="market-dm-select"
                            style={{ borderColor: dmColor }}
                            value={row.overrideDm !== null ? String(row.overrideDm) : 'auto'}
                            onChange={(e) => setCommodityOverride(meta.id, e.target.value)}
                          >
                            <option value="auto">
                              {formatDm(isDynamic && row.dynamicDm !== null ? row.dynamicDm : row.rawDm)}
                              {' (Auto)'}
                            </option>
                            {[-8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((val) => (
                              <option key={val} value={String(val)}>
                                {formatDm(val)} (GM)
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Floating Map Overlay Bar for 'market_dm' Mode
// ---------------------------------------------------------------------------

export type MarketOverlayMetric = 'market_class' | CommodityId;

interface MarketOverlayBarProps {
  metric: MarketOverlayMetric;
  onChangeMetric: (next: MarketOverlayMetric) => void;
  dynamicMarketsEnabled: boolean;
  onToggleDynamicMarkets: (enabled: boolean) => void;
  evaluation: CampaignMarketsEvaluation;
  settlements: readonly SettlementRecord[];
  onInitializeMarkets: (profiles: ReadonlyMap<string, MarketStartingProfile>) => void;
}

export const MarketOverlayBar = memo(function MarketOverlayBar({
  metric,
  onChangeMetric,
  dynamicMarketsEnabled,
  onToggleDynamicMarkets,
  evaluation,
  settlements,
  onInitializeMarkets,
}: MarketOverlayBarProps) {
  const [setupOpen, setSetupOpen] = useState(false);
  const canInitialize = Array.from(evaluation.bySettlementId.values()).some(m => m.hasActiveMarket);
  return (
    <div id="market-overlay-bar" className="territory-class-bar">
      {setupOpen && (
        <MarketInitializationWizard evaluation={evaluation} settlements={settlements}
          onCancel={() => setSetupOpen(false)} onApply={profiles => {
            onInitializeMarkets(profiles);
            setSetupOpen(false);
          }} />
      )}
      <div id="demographic-overlay-legend" className="overlay-legend-pill territory-class-pill">
        <strong>Markets:</strong>
        <select
          id="market-overlay-commodity-select"
          aria-label="Market map overlay metric"
          className="select-input market-overlay-select"
          value={metric}
          onChange={(e) => onChangeMetric(e.target.value as MarketOverlayMetric)}
        >
          <option value="market_class">Market Class (Overview)</option>
          <optgroup label="Common Merchandise (RR p. 374)">
            {COMMODITY_CATALOG.filter((c) => c.tier === 'common').map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.basePriceGp} gp)
              </option>
            ))}
          </optgroup>
          <optgroup label="Precious Merchandise (RR p. 374)">
            {COMMODITY_CATALOG.filter((c) => c.tier === 'precious').map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.basePriceGp.toLocaleString()} gp)
              </option>
            ))}
          </optgroup>
        </select>

        <button
          id="market-overlay-mode-toggle"
          type="button"
          className={`btn btn-xs${dynamicMarketsEnabled ? ' btn-toggled' : ''}`}
          title="Toggle between Pure ACKS II RAW DMs and C1028 Dynamic Production-to-Market DMs"
          onClick={() => onToggleDynamicMarkets(!dynamicMarketsEnabled)}
        >
          {dynamicMarketsEnabled ? 'Mode: Dynamic Production' : 'Mode: ACKS II RAW'}
        </button>

        <button id="market-init-open-btn" type="button" className="btn btn-xs" disabled={!canInitialize}
          aria-expanded={setupOpen} onClick={() => setSetupOpen(prev => !prev)}>
          {setupOpen ? 'Close setup' : 'Initialize markets…'}
        </button>

        {metric === 'market_class' ? (
          <>
            {(['I', 'II', 'III', 'IV', 'V', 'VI'] as const).map((cls) => (
              <span key={cls} className="legend-item">
                <span
                  className="legend-swatch"
                  style={{ background: getMarketClassOverlayColor(cls) }}
                />
                Cl.{cls}
              </span>
            ))}
          </>
        ) : (
          <>
            {[
              { dm: -4, label: '−4 Surplus' },
              { dm: -2, label: '−2' },
              { dm: 0, label: '0' },
              { dm: 2, label: '+2' },
              { dm: 4, label: '+4 Shortage' },
            ].map((item) => (
              <span key={item.dm} className="legend-item">
                <span
                  className="legend-swatch"
                  style={{ background: getDmOverlayColor(item.dm) }}
                />
                {item.label}
              </span>
            ))}
          </>
        )}
      </div>
    </div>
  );
});
