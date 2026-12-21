import { memo, useMemo, useState } from 'react';
import { DEFAULT_CAMPAIGN_DATE, type CampaignDate } from '../campaign/campaignClock';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  CRAFT_SPECIALIZATION_CATALOG,
  DEFAULT_MARKET_RULES,
  JJ_BIOMES,
  JJ_ELEVATIONS,
  JJ_WATER_SOURCES,
  SETTLEMENT_AGE_BANDS,
  isSettlementMarketDataEmpty,
  isSettlementMarketShockStateEmpty,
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
  type SettlementMarketShockState,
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
import { TradeCalculatorModal } from './TradeCalculatorModal';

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

          <hr className="drawer-divider" />

          <label className="toggle-row" htmlFor="market-seasonal-shocks-toggle">
            <span>
              <strong>Enable Sub-Module D Seasonal Shocks &amp; Siege Carryover</strong> (annual 2d6
              harvest carryover, blockade stock drawdown &amp; morale disruption)
            </span>
            <input
              id="market-seasonal-shocks-toggle"
              type="checkbox"
              checked={marketRules.enableSeasonalShocks}
              onChange={(e) =>
                onChangeMarketRules({
                  ...marketRules,
                  enableSeasonalShocks: e.target.checked,
                })
              }
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="market-grain-carryover-months">
                Default Grain Carryover (months)
              </label>
              <DraftNumberInput
                id="market-grain-carryover-months"
                min={0}
                max={12}
                step={0.5}
                className="num-input"
                value={marketRules.grainCarryoverMonths}
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    grainCarryoverMonths: Math.max(0, Math.min(12, val)),
                  })
                }
              />
            </div>

            <div className="field-block">
              <label htmlFor="market-dm-max-shock">Acute Shock DM Max</label>
              <DraftNumberInput
                id="market-dm-max-shock"
                min={marketRules.dmMaxStructural}
                max={10}
                step={1}
                integer
                className="num-input"
                value={marketRules.dmMaxShock}
                onCommit={(val) =>
                  onChangeMarketRules({
                    ...marketRules,
                    dmMaxShock: Math.max(marketRules.dmMaxStructural, Math.min(10, val)),
                  })
                }
              />
            </div>
          </div>

          <label className="toggle-row" htmlFor="market-exhaustion-arbitrage-toggle">
            <span>
              Enable Optional RR p. 375 <strong>Exhaustion of Arbitrage</strong> (20%/day
              cumulative shift risk on multi-day trades)
            </span>
            <input
              id="market-exhaustion-arbitrage-toggle"
              type="checkbox"
              checked={marketRules.enableExhaustionOfArbitrage}
              onChange={(e) =>
                onChangeMarketRules({
                  ...marketRules,
                  enableExhaustionOfArbitrage: e.target.checked,
                })
              }
            />
          </label>

          <label className="toggle-row" htmlFor="market-price-reset-toggle">
            <span>
              Enable Optional RR p. 375 <strong>Price Reset</strong> (per-settlement 4d4−10 reroll
              button in Market Inspector)
            </span>
            <input
              id="market-price-reset-toggle"
              type="checkbox"
              checked={marketRules.enablePriceReset}
              onChange={(e) =>
                onChangeMarketRules({
                  ...marketRules,
                  enablePriceReset: e.target.checked,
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
type CommodityPriceViewMode = 'expected' | 'monthly_roll';

interface SettlementMarketSectionProps {
  settlement: SettlementRecord;
  evaluation: SettlementMarketEvaluation | null;
  onUpdate: (id: string, patch: Partial<SettlementRecord>) => void;
  priceResetEnabled?: boolean;
  onResetSettlementPrices?: (settlementId: string) => void;
}

export function SettlementMarketSection({
  settlement,
  evaluation,
  onUpdate,
  priceResetEnabled = false,
  onResetSettlementPrices,
}: SettlementMarketSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<CommodityFilterMode>('notable');
  const [priceView, setPriceView] = useState<CommodityPriceViewMode>('expected');
  const [shocksOpen, setShocksOpen] = useState(false);

  const updateMarketData = (patch: Partial<SettlementMarketData>) => {
    const next: SettlementMarketData = {
      ...(settlement.market ?? {}),
      ...patch,
    };
    onUpdate(settlement.id, {
      market: isSettlementMarketDataEmpty(next) ? undefined : next,
    });
  };

  const updateShockState = (patch: Partial<SettlementMarketShockState>) => {
    const nextShock: SettlementMarketShockState = {
      ...(settlement.market?.shockState ?? {}),
      ...patch,
    };
    updateMarketData({
      shockState: isSettlementMarketShockStateEmpty(nextShock) ? undefined : nextShock,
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

          {/* Stage 13c Shocks & War Vagaries (Siege/Blockade, JJ pp. 111-115 Vagaries) */}
          <div className="demo-subbox" style={{ marginTop: 6 }}>
            <div className="field-label-row">
              <span className="field-label">
                Shocks &amp; War Vagaries
                {evaluation.isBlockaded ? ` · SIEGE Mo ${evaluation.blockadeMonths}` : ''}
                {evaluation.effectiveMarketClass !== evaluation.baseMarketClass
                  ? ` · Cl.${evaluation.baseMarketClass}→${evaluation.effectiveMarketClass}`
                  : ''}
                {evaluation.vagarySteps !== 0
                  ? ` · ${formatDm(evaluation.vagarySteps)} step${Math.abs(evaluation.vagarySteps) === 1 ? '' : 's'}`
                  : ''}
              </span>
              <button
                id={`stl-mkt-shocks-toggle-${settlement.id}`}
                type="button"
                className={`btn btn-xs${shocksOpen ? ' btn-toggled' : ''}`}
                aria-expanded={shocksOpen}
                onClick={() => setShocksOpen((prev) => !prev)}
              >
                {shocksOpen ? 'Hide' : 'Edit…'}
              </button>
            </div>
            {shocksOpen && (
              <div style={{ marginTop: 6 }}>
                <label className="toggle-row" htmlFor={`stl-mkt-blockade-${settlement.id}`}>
                  <span>
                    <strong>Active Blockade / Siege</strong> (cuts Sub-Module B inflows &amp; draws
                    down carryover stock when Sub-Module D is on)
                  </span>
                  <input
                    id={`stl-mkt-blockade-${settlement.id}`}
                    type="checkbox"
                    checked={Boolean(mData?.shockState?.isBlockaded)}
                    onChange={(e) =>
                      updateShockState({
                        isBlockaded: e.target.checked ? true : undefined,
                        blockadeMonths: e.target.checked
                          ? Math.max(1, mData?.shockState?.blockadeMonths ?? 1)
                          : undefined,
                      })
                    }
                  />
                </label>

                <div className="three-col-inputs">
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-blk-mo-${settlement.id}`}>Blockade Mo</label>
                    <DraftNumberInput
                      id={`stl-mkt-blk-mo-${settlement.id}`}
                      min={0}
                      max={24}
                      step={1}
                      integer
                      disabled={!mData?.shockState?.isBlockaded}
                      className="num-input"
                      value={mData?.shockState?.blockadeMonths ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          blockadeMonths: v > 0 ? Math.min(24, v) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-smuggle-${settlement.id}`}>Smuggler Lvl</label>
                    <DraftNumberInput
                      id={`stl-mkt-smuggle-${settlement.id}`}
                      min={0}
                      max={14}
                      step={1}
                      integer
                      className="num-input"
                      value={mData?.shockState?.smugglingHeroLevel ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          smugglingHeroLevel: v > 0 ? Math.min(14, v) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-profiteer-${settlement.id}`}>War Profiteers</label>
                    <DraftNumberInput
                      id={`stl-mkt-profiteer-${settlement.id}`}
                      min={0}
                      max={6}
                      step={1}
                      integer
                      className="num-input"
                      value={mData?.shockState?.warProfiteersSteps ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          warProfiteersSteps: v > 0 ? Math.min(6, v) : undefined,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="three-col-inputs">
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-disrupt-${settlement.id}`}>Disrupted (mo)</label>
                    <DraftNumberInput
                      id={`stl-mkt-disrupt-${settlement.id}`}
                      min={0}
                      max={24}
                      step={1}
                      integer
                      className="num-input"
                      value={mData?.shockState?.commerceDisruptedMonths ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          commerceDisruptedMonths: v > 0 ? Math.min(24, v) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-improve-${settlement.id}`}>Improved (mo)</label>
                    <DraftNumberInput
                      id={`stl-mkt-improve-${settlement.id}`}
                      min={0}
                      max={24}
                      step={1}
                      integer
                      className="num-input"
                      value={mData?.shockState?.commerceImprovedMonths ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          commerceImprovedMonths: v > 0 ? Math.min(24, v) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor={`stl-mkt-vagary-${settlement.id}`}>Custom Steps</label>
                    <DraftNumberInput
                      id={`stl-mkt-vagary-${settlement.id}`}
                      min={-6}
                      max={6}
                      step={1}
                      integer
                      className="num-input"
                      value={mData?.shockState?.customVagarySteps ?? 0}
                      onCommit={(v) =>
                        updateShockState({
                          customVagarySteps: v !== 0 ? Math.max(-6, Math.min(6, v)) : undefined,
                        })
                      }
                    />
                  </div>
                </div>
                {!isSettlementMarketShockStateEmpty(mData?.shockState) && (
                  <button
                    type="button"
                    className="btn btn-xs"
                    style={{ marginTop: 4 }}
                    onClick={() => updateMarketData({ shockState: undefined })}
                  >
                    Clear Shocks &amp; Vagaries
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Filter & Price Basis Bar */}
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
            <button
              id={`stl-mkt-price-view-${settlement.id}`}
              type="button"
              className={`btn btn-xs${priceView === 'monthly_roll' ? ' btn-toggled' : ''}`}
              title="Toggle between expected baseline price (4d4−10 = 0) and current month seeded 4d4−10 rolled price (RR pp. 375–376)"
              onClick={() =>
                setPriceView((prev) => (prev === 'expected' ? 'monthly_roll' : 'expected'))
              }
            >
              {priceView === 'monthly_roll' ? 'Prices: Monthly 4d4−10' : 'Prices: Expected'}
            </button>
            {priceResetEnabled && onResetSettlementPrices && (
              <button
                id={`stl-mkt-price-reset-${settlement.id}`}
                type="button"
                className="btn btn-xs"
                title="Reroll this settlement's monthly 4d4−10 market prices (RR p. 375 optional Price Reset)"
                onClick={() => {
                  setPriceView('monthly_roll');
                  onResetSettlementPrices(settlement.id);
                }}
              >
                Reset Prices
              </button>
            )}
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
                  <th>{priceView === 'monthly_roll' ? 'Month gp/st' : 'Price/st'}</th>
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
                    const shownPrice =
                      priceView === 'monthly_roll' ? row.monthlyPrice.price : row.expectedPrice;
                    const rollInfo = row.monthlyPrice.roll;
                    return (
                      <tr
                        key={meta.id}
                        title={`${row.formulaSummary}\nExpected: ${row.expectedPrice.formulaSummary}\nMonthly Roll [4d4=${rollInfo.dice.join('+')}−10=${formatDm(rollInfo.roll4d4Minus10)}]: ${row.monthlyPrice.price.formulaSummary}\nContainer: ${meta.container}`}
                      >
                        <td>
                          <span className="market-good-name">{meta.shortName}</span>
                          {row.source === 'override' && (
                            <span className="market-ovr-dot" title="GM DM override active">
                              *
                            </span>
                          )}
                          {row.shockDmDelta !== 0 && (
                            <span
                              className="market-ovr-dot"
                              title={`Sub-Module D shock ${formatDm(row.shockDmDelta)}`}
                            >
                              !
                            </span>
                          )}
                        </td>
                        <td className="num-cell">
                          {formatPriceGp(shownPrice.finalPriceGp)}
                          {shownPrice.clampedByFloor ? '↓' : ''}
                          {shownPrice.clampedByCeiling ? '↑' : ''}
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
  marketRules?: MarketRulesConfig;
  campaignDate?: CampaignDate;
}

export const MarketOverlayBar = memo(function MarketOverlayBar({
  metric,
  onChangeMetric,
  dynamicMarketsEnabled,
  onToggleDynamicMarkets,
  evaluation,
  settlements,
  onInitializeMarkets,
  marketRules = DEFAULT_MARKET_RULES,
  campaignDate = DEFAULT_CAMPAIGN_DATE,
}: MarketOverlayBarProps) {
  const [setupOpen, setSetupOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const canInitialize = Array.from(evaluation.bySettlementId.values()).some(
    (m) => m.hasActiveMarket,
  );
  const canCalculate = settlements.length >= 2;

  return (
    <div id="market-overlay-bar" className="territory-class-bar">
      {setupOpen && (
        <MarketInitializationWizard
          evaluation={evaluation}
          settlements={settlements}
          onCancel={() => setSetupOpen(false)}
          onApply={(profiles) => {
            onInitializeMarkets(profiles);
            setSetupOpen(false);
          }}
        />
      )}
      {calcOpen && (
        <TradeCalculatorModal
          evaluation={evaluation}
          settlements={settlements}
          marketRules={marketRules}
          campaignDate={campaignDate}
          onClose={() => setCalcOpen(false)}
        />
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

        <button
          id="market-init-open-btn"
          type="button"
          className={`btn btn-xs${setupOpen ? ' btn-toggled' : ''}`}
          disabled={!canInitialize}
          aria-expanded={setupOpen}
          onClick={() => {
            setCalcOpen(false);
            setSetupOpen((prev) => !prev);
          }}
        >
          {setupOpen ? 'Close setup' : 'Initialize markets…'}
        </button>

        <button
          id="market-trade-calc-open-btn"
          type="button"
          className={`btn btn-xs${calcOpen ? ' btn-toggled' : ''}`}
          disabled={!canCalculate}
          aria-expanded={calcOpen}
          title="Open ACKS II Merchant Cargo & Trade Profit Calculator (RR pp. 375–380)"
          onClick={() => {
            setSetupOpen(false);
            setCalcOpen((prev) => !prev);
          }}
        >
          {calcOpen ? 'Close calculator' : 'Trade Calculator…'}
        </button>

        {evaluation.activeHarvest && (
          <span
            className="market-warn-pill"
            title={`Active Harvest (${evaluation.activeHarvest.year}): ${evaluation.activeHarvest.label} (${evaluation.activeHarvest.multiplier}×), carryover ${evaluation.activeHarvest.carryoverAfterMonths} mo, Grain DM ${formatDm(evaluation.activeHarvest.grainShockDm)}`}
          >
            Harvest {evaluation.activeHarvest.year}: {evaluation.activeHarvest.label} (
            {formatDm(evaluation.activeHarvest.grainShockDm)} Grain)
          </span>
        )}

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
