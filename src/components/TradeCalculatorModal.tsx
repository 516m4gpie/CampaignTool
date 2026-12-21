import { useMemo, useState } from 'react';
import { formatCampaignDate, type CampaignDate } from '../campaign/campaignClock';
import type { SettlementRecord } from '../campaign/worldEntities';
import { DraftNumberInput } from './DraftNumberInput';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  TRADE_ROUTE_MODE_CATALOG,
  type CommodityId,
  type MarketRulesConfig,
  type TradeRouteMode,
} from '../simulation/marketTypes';
import type { CampaignMarketsEvaluation, TradeRouteEvaluation } from '../simulation/markets';
import {
  MERCHANT_TRANSPORT_BY_ID,
  MERCHANT_TRANSPORT_PRESETS,
  evaluateMerchantTradeTrip,
  scanBestTradeOpportunities,
  type MerchantTransportPresetId,
  type TradePriceBasis,
} from '../simulation/tradeCalculator';
import { getMarketClassRank } from '../simulation/tradeRoutes';

function formatGpVal(gp: number): string {
  const abs = Math.abs(gp);
  const formatted = abs.toLocaleString(undefined, {
    minimumFractionDigits: abs < 100 && !Number.isInteger(abs) ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${gp < 0 ? '−' : ''}${formatted} gp`;
}

function formatSignedGpVal(gp: number): string {
  return `${gp > 0 ? '+' : ''}${formatGpVal(gp)}`;
}

function formatDm(dm: number): string {
  return dm > 0 ? `+${dm}` : `${dm}`;
}

interface TradeCalculatorModalProps {
  evaluation: CampaignMarketsEvaluation;
  settlements: readonly SettlementRecord[];
  marketRules: MarketRulesConfig;
  campaignDate: CampaignDate;
  onClose: () => void;
}

export function TradeCalculatorModal({
  evaluation,
  settlements,
  marketRules,
  campaignDate,
  onClose,
}: TradeCalculatorModalProps) {
  const orderedSettlements = useMemo(() => {
    return [...settlements]
      .filter((s) => evaluation.bySettlementId.has(s.id))
      .sort((a, b) => {
        const ea = evaluation.bySettlementId.get(a.id)!;
        const eb = evaluation.bySettlementId.get(b.id)!;
        if (ea.hasActiveMarket !== eb.hasActiveMarket) return ea.hasActiveMarket ? -1 : 1;
        const r =
          getMarketClassRank(ea.effectiveMarketClass) - getMarketClassRank(eb.effectiveMarketClass);
        if (r !== 0) return r;
        if (eb.urbanFamilies !== ea.urbanFamilies) return eb.urbanFamilies - ea.urbanFamilies;
        return a.name.localeCompare(b.name);
      });
  }, [settlements, evaluation]);

  const [originId, setOriginId] = useState<string>(() => orderedSettlements[0]?.id ?? '');
  const [destId, setDestId] = useState<string>(() => orderedSettlements[1]?.id ?? '');
  const [commodityId, setCommodityId] = useState<CommodityId>('grain_vegetables');
  const [priceBasis, setPriceBasis] = useState<TradePriceBasis>('monthly_roll');
  const [transportPresetId, setTransportPresetId] =
    useState<MerchantTransportPresetId>('hired_carriage');
  const [cargoSt, setCargoSt] = useState<number>(320);
  const [warehouseSt, setWarehouseSt] = useState<number>(0);
  const [manualMode, setManualMode] = useState<TradeRouteMode | null>(null);
  const [manualDistanceMi, setManualDistanceMi] = useState<number | null>(null);
  const [manualRiskPct, setManualRiskPct] = useState<number | null>(null);
  const [manualCustomsUnion, setManualCustomsUnion] = useState<boolean | null>(null);
  const [venturerLevel, setVenturerLevel] = useState<number>(0);
  const [hasRulersPrivilege, setHasRulersPrivilege] = useState<boolean>(false);
  const [hasMonopolyCharter, setHasMonopolyCharter] = useState<boolean>(false);
  const [isConsignedCargo, setIsConsignedCargo] = useState<boolean>(false);
  const [negBuyStep, setNegBuyStep] = useState<-1 | 0 | 1>(0);
  const [negSellStep, setNegSellStep] = useState<-1 | 0 | 1>(0);

  const effectiveOriginId = orderedSettlements.some((s) => s.id === originId)
    ? originId
    : (orderedSettlements[0]?.id ?? '');
  const effectiveDestId =
    orderedSettlements.some((s) => s.id === destId) && destId !== effectiveOriginId
      ? destId
      : (orderedSettlements.find((s) => s.id !== effectiveOriginId)?.id ?? '');

  const originEval = evaluation.bySettlementId.get(effectiveOriginId) ?? null;
  const destEval = evaluation.bySettlementId.get(effectiveDestId) ?? null;

  // Find shortest valid mapped/automatic route connecting Origin and Destination
  const matchedRoute = useMemo<TradeRouteEvaluation | null>(() => {
    if (!effectiveOriginId || !effectiveDestId) return null;
    let best: TradeRouteEvaluation | null = null;
    for (const r of evaluation.tradeRoutesById.values()) {
      const connects =
        (r.route.fromSettlementId === effectiveOriginId &&
          r.route.toSettlementId === effectiveDestId) ||
        (r.route.fromSettlementId === effectiveDestId &&
          r.route.toSettlementId === effectiveOriginId);
      if (!connects || r.validation.status !== 'valid') continue;
      if (!best || r.validation.distanceMiles < best.validation.distanceMiles) {
        best = r;
      }
    }
    return best;
  }, [evaluation, effectiveOriginId, effectiveDestId]);

  const presetMeta = MERCHANT_TRANSPORT_BY_ID[transportPresetId];
  const effectiveRouteMode: TradeRouteMode =
    manualMode ??
    (presetMeta.isHiredCarriage
      ? (matchedRoute?.route.mode ?? 'road')
      : presetMeta.routeMode);
  const effectiveDistanceMi =
    manualDistanceMi ??
    (matchedRoute ? Math.round(matchedRoute.validation.distanceMiles * 10) / 10 : 48);
  const effectiveRiskPct = manualRiskPct ?? (matchedRoute ? matchedRoute.route.riskPct : 0);
  const effectiveCustomsUnion =
    manualCustomsUnion ?? (matchedRoute ? matchedRoute.validation.isCustomsUnion : false);

  const tripResult = useMemo(() => {
    if (!originEval || !destEval) return null;
    return evaluateMerchantTradeTrip({
      origin: originEval,
      destination: destEval,
      commodityId,
      routeMode: effectiveRouteMode,
      distanceMiles: effectiveDistanceMi,
      transportPresetId,
      cargoSt,
      rentedWarehouseSt: warehouseSt,
      priceBasis,
      steadyRouteVenturerLevel: venturerLevel,
      hasRulersPrivilege,
      hasMonopolyCharter,
      isCustomsUnion: effectiveCustomsUnion,
      isConsignedCargo,
      negotiationBuyStep: negBuyStep,
      negotiationSellStep: negSellStep,
      riskPct: effectiveRiskPct,
      rules: marketRules,
    });
  }, [
    originEval,
    destEval,
    commodityId,
    effectiveRouteMode,
    effectiveDistanceMi,
    transportPresetId,
    cargoSt,
    warehouseSt,
    priceBasis,
    venturerLevel,
    hasRulersPrivilege,
    hasMonopolyCharter,
    effectiveCustomsUnion,
    isConsignedCargo,
    negBuyStep,
    negSellStep,
    effectiveRiskPct,
    marketRules,
  ]);

  const topOpportunities = useMemo(() => {
    if (!originEval || !destEval || isConsignedCargo) return [];
    return scanBestTradeOpportunities(
      {
        origin: originEval,
        destination: destEval,
        routeMode: effectiveRouteMode,
        distanceMiles: effectiveDistanceMi,
        transportPresetId,
        cargoSt,
        rentedWarehouseSt: warehouseSt,
        priceBasis,
        steadyRouteVenturerLevel: venturerLevel,
        hasRulersPrivilege,
        hasMonopolyCharter,
        isCustomsUnion: effectiveCustomsUnion,
        isConsignedCargo: false,
        negotiationBuyStep: negBuyStep,
        negotiationSellStep: negSellStep,
        riskPct: effectiveRiskPct,
        rules: marketRules,
      },
      5,
    );
  }, [
    originEval,
    destEval,
    effectiveRouteMode,
    effectiveDistanceMi,
    transportPresetId,
    cargoSt,
    warehouseSt,
    priceBasis,
    venturerLevel,
    hasRulersPrivilege,
    hasMonopolyCharter,
    effectiveCustomsUnion,
    isConsignedCargo,
    negBuyStep,
    negSellStep,
    effectiveRiskPct,
    marketRules,
  ]);

  const resetRouteOverrides = () => {
    setManualMode(null);
    setManualDistanceMi(null);
    setManualRiskPct(null);
    setManualCustomsUnion(null);
  };

  if (orderedSettlements.length < 2 || !originEval || !destEval || !tripResult) {
    return (
      <section
        id="trade-calculator-popover"
        className="territory-audit-popover market-init-popover"
        aria-label="ACKS II Merchant Trade Calculator"
      >
        <header className="territory-audit-header">
          <strong>Merchant Trade Calculator (RR pp. 375–380)</strong>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            Close
          </button>
        </header>
        <p className="field-hint">
          Place at least two settlements on the map to calculate inter-market cargo profits.
        </p>
      </section>
    );
  }

  return (
    <section
      id="trade-calculator-popover"
      className="territory-audit-popover market-init-popover trade-calc-popover"
      aria-label="ACKS II Merchant Trade Calculator"
    >
      <header className="territory-audit-header">
        <div>
          <strong>Merchant Trade Calculator · RR pp. 375–380</strong>
          <span className="muted-inline" style={{ marginLeft: 8 }}>
            {formatCampaignDate(campaignDate)} ({evaluation.season.label}
            {evaluation.season.grainSeasonStep !== 0
              ? ` ${evaluation.season.grainSeasonStep > 0 ? '+1' : '−1'} Grain`
              : ''}
            )
          </span>
        </div>
        <button id="trade-calc-close-btn" type="button" className="btn btn-xs" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="trade-calc-grid">
        <div className="field-block">
          <label htmlFor="trade-calc-origin">Origin Market (Buy)</label>
          <select
            id="trade-calc-origin"
            className="select-input"
            value={effectiveOriginId}
            onChange={(e) => {
              setOriginId(e.target.value);
              resetRouteOverrides();
            }}
          >
            {orderedSettlements.map((s) => {
              const ev = evaluation.bySettlementId.get(s.id)!;
              return (
                <option key={s.id} value={s.id}>
                  {s.name} (Cl.{ev.effectiveMarketClass})
                </option>
              );
            })}
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-dest">Destination Market (Sell)</label>
          <div style={{ display: 'flex', gap: 4 }}>
            <select
              id="trade-calc-dest"
              className="select-input"
              style={{ flex: 1 }}
              value={effectiveDestId}
              onChange={(e) => {
                setDestId(e.target.value);
                resetRouteOverrides();
              }}
            >
              {orderedSettlements
                .filter((s) => s.id !== effectiveOriginId)
                .map((s) => {
                  const ev = evaluation.bySettlementId.get(s.id)!;
                  return (
                    <option key={s.id} value={s.id}>
                      {s.name} (Cl.{ev.effectiveMarketClass})
                    </option>
                  );
                })}
            </select>
            <button
              id="trade-calc-swap-btn"
              type="button"
              className="btn btn-xs"
              title="Swap origin and destination"
              onClick={() => {
                setOriginId(effectiveDestId);
                setDestId(effectiveOriginId);
                resetRouteOverrides();
              }}
            >
              ⇄
            </button>
          </div>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-commodity">Commodity</label>
          <select
            id="trade-calc-commodity"
            className="select-input"
            value={commodityId}
            onChange={(e) => setCommodityId(e.target.value as CommodityId)}
          >
            <optgroup label="Common Merchandise (RR p. 374)">
              {COMMODITY_CATALOG.filter((c) => c.tier === 'common').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatDm(originEval.commodities[c.id].effectiveDm)} →{' '}
                  {formatDm(destEval.commodities[c.id].effectiveDm)})
                </option>
              ))}
            </optgroup>
            <optgroup label="Precious Merchandise (RR p. 374)">
              {COMMODITY_CATALOG.filter((c) => c.tier === 'precious').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatDm(originEval.commodities[c.id].effectiveDm)} →{' '}
                  {formatDm(destEval.commodities[c.id].effectiveDm)})
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-price-basis">Price Basis</label>
          <select
            id="trade-calc-price-basis"
            className="select-input"
            value={priceBasis}
            onChange={(e) => setPriceBasis(e.target.value as TradePriceBasis)}
          >
            <option value="monthly_roll">Current Month Roll (4d4 − 10 + Season + Vagaries)</option>
            <option value="expected">Expected Baseline Price (4d4 − 10 = 0)</option>
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-transport">Transport Vehicle / Mode</label>
          <select
            id="trade-calc-transport"
            className="select-input"
            value={transportPresetId}
            onChange={(e) => {
              const next = e.target.value as MerchantTransportPresetId;
              setTransportPresetId(next);
              const meta = MERCHANT_TRANSPORT_BY_ID[next];
              if (!meta.isHiredCarriage) setManualMode(meta.routeMode);
              else setManualMode(null);
            }}
          >
            {MERCHANT_TRANSPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id} title={p.citation}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-route-mode">
            Route Mode {matchedRoute ? '(matched route)' : '(custom)'}
          </label>
          <select
            id="trade-calc-route-mode"
            className="select-input"
            value={effectiveRouteMode}
            onChange={(e) => setManualMode(e.target.value as TradeRouteMode)}
          >
            {TRADE_ROUTE_MODE_CATALOG.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-cargo">Cargo Load (st)</label>
          <DraftNumberInput
            id="trade-calc-cargo"
            min={0.01}
            max={500000}
            step={10}
            className="num-input"
            value={cargoSt}
            onCommit={(v) => setCargoSt(Math.max(0.01, v))}
          />
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-distance">Distance (mi)</label>
          <DraftNumberInput
            id="trade-calc-distance"
            min={0}
            max={20000}
            step={6}
            className="num-input"
            value={effectiveDistanceMi}
            onCommit={(v) => setManualDistanceMi(Math.max(0, v))}
          />
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-risk">Piracy / Brigandage Risk (%)</label>
          <DraftNumberInput
            id="trade-calc-risk"
            min={0}
            max={90}
            step={5}
            integer
            className="num-input"
            value={Math.round(effectiveRiskPct * 100)}
            onCommit={(v) => setManualRiskPct(Math.max(0, Math.min(90, v)) / 100)}
          />
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-venturer">Venturer Steady Route Lvl</label>
          <DraftNumberInput
            id="trade-calc-venturer"
            min={0}
            max={14}
            step={1}
            integer
            className="num-input"
            value={venturerLevel}
            onCommit={(v) => setVenturerLevel(Math.max(0, Math.min(14, v)))}
          />
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-warehouse">Rented Warehouse (st)</label>
          <DraftNumberInput
            id="trade-calc-warehouse"
            min={0}
            max={200000}
            step={100}
            integer
            className="num-input"
            value={warehouseSt}
            onCommit={(v) => setWarehouseSt(Math.max(0, v))}
          />
        </div>

        <div className="field-block">
          <label htmlFor="trade-calc-neg-buy">Negotiation (Buy / Sell)</label>
          <div style={{ display: 'flex', gap: 4 }}>
            <select
              id="trade-calc-neg-buy"
              aria-label="Buy negotiation step"
              className="select-input"
              value={negBuyStep}
              onChange={(e) => setNegBuyStep(Number(e.target.value) as -1 | 0 | 1)}
            >
              <option value={-1}>Buy −1 step</option>
              <option value={0}>Buy 0</option>
              <option value={1}>Buy +1 step</option>
            </select>
            <select
              id="trade-calc-neg-sell"
              aria-label="Sell negotiation step"
              className="select-input"
              value={negSellStep}
              onChange={(e) => setNegSellStep(Number(e.target.value) as -1 | 0 | 1)}
            >
              <option value={-1}>Sell −1 step</option>
              <option value={0}>Sell 0</option>
              <option value={1}>Sell +1 step</option>
            </select>
          </div>
        </div>
      </div>

      <div className="trade-calc-flags">
        <label className="checkbox-inline">
          <input
            id="trade-calc-customs-union"
            type="checkbox"
            checked={effectiveCustomsUnion}
            onChange={(e) => setManualCustomsUnion(e.target.checked)}
          />
          Customs Union / Same Realm (0% tariff)
        </label>
        <label className="checkbox-inline">
          <input
            id="trade-calc-rulers-privilege"
            type="checkbox"
            checked={hasRulersPrivilege}
            onChange={(e) => setHasRulersPrivilege(e.target.checked)}
          />
          Ruler&rsquo;s Privilege (0 tolls/tariffs/moorage)
        </label>
        <label className="checkbox-inline">
          <input
            id="trade-calc-monopoly-charter"
            type="checkbox"
            checked={hasMonopolyCharter}
            onChange={(e) => setHasMonopolyCharter(e.target.checked)}
          />
          Monopoly Charter (2× vol, ±1 step)
        </label>
        <label className="checkbox-inline">
          <input
            id="trade-calc-consigned"
            type="checkbox"
            checked={isConsignedCargo}
            onChange={(e) => setIsConsignedCargo(e.target.checked)}
          />
          Consigned Cargo (carrier fee only)
        </label>
      </div>

      {/* KPI Summary Strip */}
      <div id="trade-calc-summary" className="trade-calc-kpis">
        <div className="trade-calc-kpi">
          <span className="muted-inline">Net Profit</span>
          <strong
            className={
              tripResult.netProfitGp >= 0 ? 'trade-profit-pos' : 'trade-profit-neg'
            }
          >
            {formatSignedGpVal(tripResult.netProfitGp)}
          </strong>
        </div>
        <div className="trade-calc-kpi">
          <span className="muted-inline">Margin / st</span>
          <strong>{formatSignedGpVal(tripResult.netMarginGpPerSt)}</strong>
        </div>
        <div className="trade-calc-kpi">
          <span className="muted-inline">ROI</span>
          <strong>{tripResult.roiPct.toFixed(1)}%</strong>
        </div>
        <div className="trade-calc-kpi">
          <span className="muted-inline">Profit / Day</span>
          <strong>{formatSignedGpVal(tripResult.profitPerDayGp)}/d</strong>
        </div>
        <div className="trade-calc-kpi">
          <span className="muted-inline">Trip Time</span>
          <strong>
            {tripResult.totalTripDays}d ({tripResult.buyDays}b+{tripResult.travelDays}t+
            {tripResult.sellDays}s)
          </strong>
        </div>
      </div>

      {/* Detailed Inspectable Breakdown */}
      <div className="market-ref-grid" style={{ marginTop: 6 }}>
        <div>
          <strong>Origin ({originEval.settlementName}):</strong> Impact{' '}
          {tripResult.originImpact.effectiveImpact} (Cl.
          {tripResult.originImpact.effectiveMarketClass}) · Buy cap{' '}
          {tripResult.dailyBuyCapSt.toLocaleString()} st/d · Price{' '}
          <strong>{formatGpVal(tripResult.buyPriceGpPerSt)}/st</strong>
          {priceBasis === 'monthly_roll'
            ? ` (4d4−10=${formatDm(originEval.commodities[commodityId].monthlyPrice.roll.roll4d4Minus10)})`
            : ''}
        </div>
        <div>
          <strong>Dest ({destEval.settlementName}):</strong> Impact{' '}
          {tripResult.destImpact.effectiveImpact} (Cl.
          {tripResult.destImpact.effectiveMarketClass}) · Sell cap{' '}
          {tripResult.dailySellCapSt.toLocaleString()} st/d · Price{' '}
          <strong>{formatGpVal(tripResult.sellPriceGpPerSt)}/st</strong>
          {priceBasis === 'monthly_roll'
            ? ` (4d4−10=${formatDm(destEval.commodities[commodityId].monthlyPrice.roll.roll4d4Minus10)})`
            : ''}
        </div>
        <div>
          <strong>Ledger:</strong>{' '}
          {isConsignedCargo ? (
            <>Carriage Earned {formatGpVal(tripResult.grossSaleRevenueGp)}</>
          ) : (
            <>
              Buy {formatGpVal(tripResult.purchaseOutlayGp)} → Sell{' '}
              {formatGpVal(tripResult.grossSaleRevenueGp)}
            </>
          )}
          {' · '}Tolls {formatGpVal(tripResult.originTollGp + tripResult.destTollGp)}
          {' · '}Tariff {formatGpVal(tripResult.destTariffGp)}
          {tripResult.freightCostGp > 0 ? ` · Carriage ${formatGpVal(tripResult.freightCostGp)}` : ''}
          {tripResult.parkingCostGp > 0
            ? ` · Stabling/Moorage ${formatGpVal(tripResult.parkingCostGp)} (${tripResult.unitsRequired} unit${tripResult.unitsRequired === 1 ? '' : 's'})`
            : ''}
          {tripResult.warehouseRentGp > 0
            ? ` · Warehouse ${formatGpVal(tripResult.warehouseRentGp)}`
            : ''}
          {tripResult.expectedRiskLossGp > 0
            ? ` · Risk ${formatGpVal(tripResult.expectedRiskLossGp)}`
            : ''}
        </div>
      </div>

      {tripResult.warnings.length > 0 && (
        <div className="trade-calc-warnings" role="alert">
          {tripResult.warnings.map((w, i) => (
            <div key={i} className="market-warn-pill">
              {w}
            </div>
          ))}
        </div>
      )}

      {/* Top Profitable Opportunities Scanner */}
      {!isConsignedCargo && topOpportunities.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div className="field-label">
            Top Arbitrage Opportunities ({originEval.settlementName} → {destEval.settlementName})
          </div>
          <div className="market-table-wrap" style={{ maxHeight: 140 }}>
            <table className="market-table">
              <thead>
                <tr>
                  <th>Commodity</th>
                  <th>DM</th>
                  <th>Net Profit</th>
                  <th>ROI</th>
                  <th>Days</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {topOpportunities.map((opp) => (
                  <tr key={opp.commodityId}>
                    <td>{COMMODITY_BY_ID[opp.commodityId].shortName}</td>
                    <td className="num-cell">
                      {formatDm(opp.originDm)}→{formatDm(opp.destDm)}
                    </td>
                    <td className="num-cell trade-profit-pos">
                      {formatSignedGpVal(opp.netProfitGp)}
                    </td>
                    <td className="num-cell">{opp.roiPct.toFixed(0)}%</td>
                    <td className="num-cell">{opp.totalTripDays}d</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => setCommodityId(opp.commodityId)}
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
