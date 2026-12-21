import { SectionNav } from './SectionNav';
import type { SectionRequest } from './workspaceNavigation';
import { memo, useEffect, useMemo, useState } from 'react';
import { formatSigned } from '../utils/formatters';
import { DraftNumberInput } from './DraftNumberInput';
import {
  MAX_CAMPAIGN_YEAR,
  formatCampaignDate,
  type CampaignClockState,
  type WorkspaceMode,
} from '../campaign/campaignClock';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  findDirectDomainAtPoint,
  getEffectiveDomainType,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import type { PoliticsRulesConfig, RulerCharacterRecord } from '../politics/politicsTypes';
import type { FeudalRealmNetwork } from '../politics/rulers';
import type { HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { DomainDemographicSummary } from '../simulation/demographicTypes';
import type { DomainFiscalLedger } from '../simulation/economyTypes';
import {
  MAX_AGRICULTURAL_INVESTMENT_GP,
  MORALE_LEVEL_CATALOG,
  clampMoraleScore,
  createDefaultDomainMonthlyTurnInputs,
  getMoraleLevelMeta,
  proposeCityMonthlyTurn,
  proposeDomainMonthlyTurn,
  type CityMonthlyMoraleProposal,
  type DomainMonthlyTurnInputs,
  type DomainMonthlyTurnProposal,
  type NewReligionMode,
  type SimulationRulesConfig,
} from '../simulation/moraleSimulation';

import {
  ANNUAL_HARVEST_TABLE,
  getCampaignSeasonInfo,
  rollAnnualHarvest,
} from '../simulation/marketMonthly';
import {
  COMMODITY_BY_ID,
  COMMODITY_IDS,
  DEFAULT_MARKET_RULES,
  createDefaultCampaignMarketState,
  type CampaignHarvestRecord,
  type CampaignMarketState,
  type MarketRulesConfig,
} from '../simulation/marketTypes';
import type { CampaignMarketsEvaluation } from '../simulation/markets';

export interface ApprovedMonthlyTurnPayload {
  seed: string;
  advanceMonthOnApply: boolean;
  domainResults: Array<{
    domainId: string;
    domainName: string;
    startingMorale: number;
    finalMorale: number;
    proposedMorale: number;
    finalRuralDelta: number;
    proposedRuralDelta: number;
    moraleNote: string;
    growthSummary: string;
  }>;
  cityResults: Array<{
    settlementId: string;
    settlementName: string;
    startingMorale: number;
    finalMorale: number;
    proposedMorale: number;
    moraleNote: string;
  }>;
  marketTurnUpdate?: {
    harvestRoll?: CampaignHarvestRecord | null;
    advanceSettlementShocks: boolean;
    summaryNote?: string;
  };
}

interface MonthlyTurnPanelProps {
  sectionRequest?: SectionRequest;
  campaignName: string;
  clock: CampaignClockState;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  rulers: readonly RulerCharacterRecord[];
  settlements: readonly SettlementRecord[];
  realmNetwork: FeudalRealmNetwork;
  domainDemographics: ReadonlyMap<string, DomainDemographicSummary>;
  domainEconomies: ReadonlyMap<string, DomainFiscalLedger>;
  politicsRules: PoliticsRulesConfig;
  simulationRules: SimulationRulesConfig;
  marketRules?: MarketRulesConfig;
  marketState?: CampaignMarketState;
  campaignMarkets?: CampaignMarketsEvaluation | null;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  onChangeSimulationRules: (next: SimulationRulesConfig) => void;
  onSwitchWorkspaceMode?: (mode: WorkspaceMode) => void;
  onApplyMonthlyTurn: (payload: ApprovedMonthlyTurnPayload) => void;
  onOpenDomain: (domainId: string) => void;
  onClose: () => void;
}

export const MonthlyTurnPanel = memo(function MonthlyTurnPanel({
  sectionRequest,
  campaignName,
  clock,
  domains,
  territories,
  rulers,
  settlements,
  realmNetwork,
  domainDemographics,
  domainEconomies,
  politicsRules,
  simulationRules,
  marketRules = DEFAULT_MARKET_RULES,
  marketState = createDefaultCampaignMarketState(),
  campaignMarkets = null,
  hexGridConfig,
  calibration,
  onChangeSimulationRules,
  onSwitchWorkspaceMode,
  onApplyMonthlyTurn,
  onOpenDomain,
  onClose,
}: MonthlyTurnPanelProps) {
  const isCampaignMode = clock.workspaceMode === 'campaign';
  const dateStr = formatCampaignDate(clock.currentDate);
  const seasonInfo = getCampaignSeasonInfo(clock.currentDate.month);
  const [rollNonce, setRollNonce] = useState(1);
  const [customSeed, setCustomSeed] = useState('');
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [advanceRequested, setAdvanceMonthOnApply] = useState(isCampaignMode);
  const lastMonth = clock.currentDate.year === MAX_CAMPAIGN_YEAR && clock.currentDate.month === 12;
  const advanceMonthOnApply = isCampaignMode && !lastMonth && advanceRequested;
  useEffect(() => {
    setAdvanceMonthOnApply(isCampaignMode);
  }, [isCampaignMode]);
  const [expandedInputDomainIds, setExpandedInputDomainIds] = useState<Set<string>>(
    () => new Set(),
  );

  // Stage 13c optional annual harvest roll proposal
  const harvestDueBySeason =
    marketRules.enableSeasonalShocks &&
    seasonInfo.isHarvestSeason &&
    marketState.activeHarvest?.year !== clock.currentDate.year;
  const [includeHarvestRoll, setIncludeHarvestRoll] = useState<boolean | null>(null);
  const effectiveIncludeHarvest =
    marketRules.enableSeasonalShocks && (includeHarvestRoll ?? harvestDueBySeason);
  const [harvestTotalOverride, setHarvestTotalOverride] = useState<number | null>(null);

  // Per-domain monthly situational inputs & GM proposal overrides
  const [inputsByDomainId, setInputsByDomainId] = useState<
    Record<string, DomainMonthlyTurnInputs>
  >({});
  const [moraleOverrides, setMoraleOverrides] = useState<Record<string, number>>({});
  const [ruralDeltaOverrides, setRuralDeltaOverrides] = useState<Record<string, number>>({});
  const [cityMoraleOverrides, setCityMoraleOverrides] = useState<Record<string, number>>({});

  const effectiveSeed = customSeed.trim() || `${campaignName}|${dateStr}|turn-${rollNonce}`;

  const proposedHarvest = useMemo<CampaignHarvestRecord | null>(() => {
    if (!marketRules.enableSeasonalShocks) return null;
    const prevCarryover =
      marketState.activeHarvest?.carryoverAfterMonths ?? marketRules.grainCarryoverMonths;
    return rollAnnualHarvest({
      seed: effectiveSeed,
      year: clock.currentDate.year,
      carryoverBeforeMonths: prevCarryover,
      rules: marketRules,
      overrideRollTotal: harvestTotalOverride,
    });
  }, [
    marketRules,
    marketState.activeHarvest,
    effectiveSeed,
    clock.currentDate.year,
    harvestTotalOverride,
  ]);

  const activeMarketCount = useMemo(() => {
    if (!campaignMarkets) return 0;
    let count = 0;
    for (const m of campaignMarkets.bySettlementId.values()) {
      if (m.hasActiveMarket) count += 1;
    }
    return count;
  }, [campaignMarkets]);

  const notableMonthlyRolls = useMemo(() => {
    if (!campaignMarkets) return [];
    const items: Array<{
      settlementName: string;
      commodityName: string;
      roll: number;
      priceGp: number;
    }> = [];
    for (const m of campaignMarkets.bySettlementId.values()) {
      if (!m.hasActiveMarket) continue;
      for (const cId of COMMODITY_IDS) {
        const c = m.commodities[cId];
        if (Math.abs(c.monthlyPrice.roll.roll4d4Minus10) >= 3) {
          items.push({
            settlementName: m.settlementName,
            commodityName: COMMODITY_BY_ID[cId].shortName,
            roll: c.monthlyPrice.roll.roll4d4Minus10,
            priceGp: c.monthlyPrice.price.finalPriceGp,
          });
        }
      }
    }
    return items
      .sort((a, b) => Math.abs(b.roll) - Math.abs(a.roll) || a.settlementName.localeCompare(b.settlementName))
      .slice(0, 6);
  }, [campaignMarkets]);

  const activeShockedSettlements = useMemo(() => {
    return settlements.filter((s) => {
      const sh = s.market?.shockState;
      return Boolean(
        sh &&
          (sh.isBlockaded ||
            (sh.commerceDisruptedMonths ?? 0) > 0 ||
            (sh.commerceImprovedMonths ?? 0) > 0),
      );
    });
  }, [settlements]);

  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);
  const rulerById = useMemo(() => new Map(rulers.map((r) => [r.id, r])), [rulers]);

  const getDomainInputs = (domainId: string): DomainMonthlyTurnInputs =>
    inputsByDomainId[domainId] ?? createDefaultDomainMonthlyTurnInputs(simulationRules);

  const patchDomainInputs = (
    domainId: string,
    patch: Partial<DomainMonthlyTurnInputs>,
  ) => {
    setInputsByDomainId((prev) => ({
      ...prev,
      [domainId]: {
        ...(prev[domainId] ?? createDefaultDomainMonthlyTurnInputs(simulationRules)),
        ...patch,
      },
    }));
  };

  const ownedTerritoryCountByDomainId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of territories) {
      counts.set(p.domainId, (counts.get(p.domainId) ?? 0) + 1);
    }
    return counts;
  }, [territories]);

  // Compute deterministic seeded proposals for every domain
  const domainProposals = useMemo<DomainMonthlyTurnProposal[]>(() => {
    return domains.map((domain) => {
      const ruler = domain.rulerId ? rulerById.get(domain.rulerId) ?? null : null;
      const liegeDomain = domain.liegeDomainId
        ? domainById.get(domain.liegeDomainId) ?? null
        : null;
      const realmNode = realmNetwork.byDomainId.get(domain.id) ?? null;
      const demo = domainDemographics.get(domain.id) ?? null;
      const ledger = domainEconomies.get(domain.id) ?? null;
      const inputs =
        inputsByDomainId[domain.id] ?? createDefaultDomainMonthlyTurnInputs(simulationRules);
      const moraleOverride =
        typeof moraleOverrides[domain.id] === 'number' && Number.isFinite(moraleOverrides[domain.id])
          ? moraleOverrides[domain.id]
          : null;
      return proposeDomainMonthlyTurn({
        domain,
        ruler,
        liegeDomain,
        realmNode,
        demo,
        ledger,
        politicsRules,
        simulationRules,
        inputs,
        seed: effectiveSeed,
        moraleOverride,
      });
    });
  }, [
    domains,
    rulerById,
    domainById,
    realmNetwork,
    domainDemographics,
    domainEconomies,
    politicsRules,
    simulationRules,
    inputsByDomainId,
    moraleOverrides,
    effectiveSeed,
  ]);

  const proposalByDomainId = useMemo(
    () => new Map(domainProposals.map((p) => [p.domainId, p])),
    [domainProposals],
  );

  // Compute C1028 Independent City Morale proposals for qualifying large cities
  const cityProposals = useMemo<CityMonthlyMoraleProposal[]>(() => {
    if (!simulationRules.enableIndependentCityMorale) return [];
    const qualifying = settlements.filter(
      (s) => s.urbanFamilies >= simulationRules.independentCityMoraleMinFamilies,
    );
    return qualifying.map((stl) => {
      let owningDomainId = stl.domainIdOverride ?? null;
      if (!owningDomainId) {
        const hit = findDirectDomainAtPoint(
          { x: stl.x, y: stl.y },
          territories,
          hexGridConfig,
          calibration,
        );
        owningDomainId = hit?.domainId ?? null;
      }
      const owningDomain = owningDomainId ? domainById.get(owningDomainId) ?? null : null;
      const owningProposal = owningDomainId ? proposalByDomainId.get(owningDomainId) ?? null : null;
      const owningLedger = owningDomainId ? domainEconomies.get(owningDomainId) ?? null : null;
      const domainInputs = owningDomainId
        ? inputsByDomainId[owningDomainId] ?? createDefaultDomainMonthlyTurnInputs(simulationRules)
        : createDefaultDomainMonthlyTurnInputs(simulationRules);

      return proposeCityMonthlyTurn({
        settlement: stl,
        owningDomain,
        owningDomainBaseMorale: owningProposal?.baseMoraleBreakdown.totalBaseMorale ?? 0,
        owningDomainLedger: owningLedger,
        domainInputs,
        seed: effectiveSeed,
      });
    });
  }, [
    simulationRules,
    settlements,
    territories,
    hexGridConfig,
    calibration,
    domainById,
    proposalByDomainId,
    domainEconomies,
    inputsByDomainId,
    effectiveSeed,
  ]);

  const handleReroll = () => {
    setCustomSeed('');
    setRollNonce((n) => n + 1);
    setMoraleOverrides({});
    setRuralDeltaOverrides({});
    setCityMoraleOverrides({});
    setHarvestTotalOverride(null);
  };

  const hasMarketTurnAction = Boolean(
    (effectiveIncludeHarvest && proposedHarvest) ||
      (advanceMonthOnApply && activeShockedSettlements.length > 0),
  );

  const handleApply = () => {
    const marketSummaryParts: string[] = [];
    const committedHarvest = effectiveIncludeHarvest && proposedHarvest ? proposedHarvest : null;
    if (committedHarvest) {
      marketSummaryParts.push(
        `Harvest ${committedHarvest.year}: ${committedHarvest.label} (${committedHarvest.multiplier}×, carryover ${committedHarvest.carryoverAfterMonths} mo, Grain DM ${formatSigned(committedHarvest.grainShockDm)})`,
      );
    }
    if (advanceMonthOnApply && activeShockedSettlements.length > 0) {
      marketSummaryParts.push(
        `${activeShockedSettlements.length} market shock${activeShockedSettlements.length === 1 ? '' : 's'} ticked`,
      );
    }

    const payload: ApprovedMonthlyTurnPayload = {
      seed: effectiveSeed,
      advanceMonthOnApply,
      domainResults: domainProposals.map((p) => {
        const moraleOvr = moraleOverrides[p.domainId];
        const finalMorale =
          typeof moraleOvr === 'number'
            ? clampMoraleScore(moraleOvr)
            : p.moraleRoll.proposedMorale;
        const ruralOvr = ruralDeltaOverrides[p.domainId];
        const finalRuralDelta =
          typeof ruralOvr === 'number' && Number.isFinite(ruralOvr)
            ? Math.round(ruralOvr)
            : p.populationGrowth.proposedDelta;
        return {
          domainId: p.domainId,
          domainName: p.domainName,
          startingMorale: p.moraleRoll.startingMorale,
          finalMorale,
          proposedMorale: p.moraleRoll.proposedMorale,
          finalRuralDelta,
          proposedRuralDelta: p.populationGrowth.proposedDelta,
          moraleNote: p.moraleRoll.outcomeNote,
          growthSummary: p.populationGrowth.formulaSummary,
        };
      }),
      cityResults: cityProposals.map((c) => {
        const cityOvr = cityMoraleOverrides[c.settlementId];
        const finalMorale =
          typeof cityOvr === 'number'
            ? clampMoraleScore(cityOvr)
            : c.moraleRoll.proposedMorale;
        return {
          settlementId: c.settlementId,
          settlementName: c.settlementName,
          startingMorale: c.moraleRoll.startingMorale,
          finalMorale,
          proposedMorale: c.moraleRoll.proposedMorale,
          moraleNote: c.moraleRoll.outcomeNote,
        };
      }),
      marketTurnUpdate: hasMarketTurnAction
        ? {
            harvestRoll: committedHarvest,
            advanceSettlementShocks: advanceMonthOnApply && activeShockedSettlements.length > 0,
            summaryNote: marketSummaryParts.join(' · '),
          }
        : undefined,
    };
    onApplyMonthlyTurn(payload);
    setRollNonce((n) => n + 1);
    setMoraleOverrides({});
    setRuralDeltaOverrides({});
    setCityMoraleOverrides({});
    setIncludeHarvestRoll(null);
    setHarvestTotalOverride(null);
    setInputsByDomainId((prev) => {
      const next: Record<string, DomainMonthlyTurnInputs> = {};
      const defaults = createDefaultDomainMonthlyTurnInputs(simulationRules);
      for (const [domId, cur] of Object.entries(prev)) {
        const cleaned: DomainMonthlyTurnInputs = {
          ...cur,
          pillagedThisMonth: false,
          agriculturalInvestmentGp: 0,
          calamityPenalty: defaults.calamityPenalty,
          customMoraleRollMod: 0,
          rulerAdventuredThisMonth: false,
          newReligionMode:
            cur.newReligionMode === 'first_month' ? 'ongoing' : cur.newReligionMode,
        };
        const differsFromDefault =
          cleaned.rulerAdministersDomain !== defaults.rulerAdministersDomain ||
          cleaned.repressingTroopsGpPerFam !== defaults.repressingTroopsGpPerFam ||
          cleaned.occupationMonths !== defaults.occupationMonths ||
          cleaned.newReligionMode !== defaults.newReligionMode;
        if (differsFromDefault) {
          next[domId] = cleaned;
        }
      }
      return next;
    });
  };

  const toggleDomainInputs = (domainId: string) => {
    setExpandedInputDomainIds((prev) => {
      const next = new Set(prev);
      if (next.has(domainId)) next.delete(domainId);
      else next.add(domainId);
      return next;
    });
  };

  return (
    <aside
      id="monthly-turn-panel"
      className="controls-drawer controls-drawer--wide"
      aria-label="Stage 11 Monthly Morale and Population Growth Turn Simulator"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">Monthly Morale &amp; Growth Turn</h2>
          <p className="drawer-subtitle">
            ACKS II RR pp. 339–340, 348–353, 375–376 · Date {dateStr} · GM-adjudicated
          </p>
        </div>
        <button
          id="close-monthly-turn-panel-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Monthly Turn panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <SectionNav label="Turn sections" request={sectionRequest} items={[
        ['turn-rules-section', 'Rules'],
        ['turn-domains-section', 'Domains'],
        simulationRules.enableIndependentCityMorale && ['turn-cities-section', 'Cities'],
        ['turn-markets-section', 'Markets'],
        ['turn-apply-section', 'Finish'],
      ]} />
      <div className="drawer-body">
        {/* 1. Seed & Simulation Rules */}
        <section className="drawer-section" id="turn-rules-section">
          <div className="field-label-row">
            <h3 className="section-heading">Turn Seed &amp; Rules</h3>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => setRulesExpanded((v) => !v)}
            >
              {rulesExpanded ? 'Hide Rules' : 'Simulation Rules'}
            </button>
          </div>

          <div className="inline-input-row">
            <input
              id="turn-seed-input"
              type="text"
              className="text-input mono-value"
              placeholder={effectiveSeed}
              aria-label="Deterministic roll seed"
              value={customSeed}
              onChange={(e) => setCustomSeed(e.target.value)}
            />
            <button
              id="reroll-monthly-turn-btn"
              type="button"
              className="btn btn-xs"
              onClick={handleReroll}
            >
              Re-Roll Seed
            </button>
          </div>

          <label className="toggle-row" htmlFor="turn-advance-month-toggle">
            <span>
              {lastMonth
                ? 'Clock at the last supported month'
                : clock.autoSnapshotOnMonthAdvance
                  ? 'Advance clock +1 month and save a checkpoint'
                  : 'Advance clock +1 month (automatic checkpoints off)'}
            </span>
            <input
              id="turn-advance-month-toggle"
              type="checkbox"
              disabled={!isCampaignMode || lastMonth}
              checked={advanceMonthOnApply}
              onChange={(e) => setAdvanceMonthOnApply(e.target.checked)}
            />
          </label>

          {rulesExpanded && (
            <div className="fiscal-settings-box">
              <label className="toggle-row" htmlFor="sim-independent-city-toggle">
                <span>C1028 Independent City Morale (RULES.md §3.6)</span>
                <input
                  id="sim-independent-city-toggle"
                  type="checkbox"
                  checked={simulationRules.enableIndependentCityMorale}
                  onChange={(e) =>
                    onChangeSimulationRules({
                      ...simulationRules,
                      enableIndependentCityMorale: e.target.checked,
                    })
                  }
                />
              </label>

              {simulationRules.enableIndependentCityMorale && (
                <div className="field-block">
                  <label htmlFor="sim-city-threshold-input">
                    Minimum Urban Families for Independent City Morale
                  </label>
                  <DraftNumberInput
                    id="sim-city-threshold-input"
                    min={75}
                    max={100000}
                    step={250}
                    integer
                    className="num-input"
                    value={simulationRules.independentCityMoraleMinFamilies}
                    onCommit={(val) =>
                      onChangeSimulationRules({
                        ...simulationRules,
                        independentCityMoraleMinFamilies: val,
                      })
                    }
                  />
                </div>
              )}

              <label className="toggle-row" htmlFor="sim-stagnant-toggle">
                <span>Stagnant Domains rule (morale 0 skips paired 1d10!, RR p. 340)</span>
                <input
                  id="sim-stagnant-toggle"
                  type="checkbox"
                  checked={simulationRules.useStagnantDomainsRule}
                  onChange={(e) =>
                    onChangeSimulationRules({
                      ...simulationRules,
                      useStagnantDomainsRule: e.target.checked,
                    })
                  }
                />
              </label>

              <div className="field-block">
                <label htmlFor="sim-default-calamity-select">
                  Default Monthly Calamity Modifier (RR p. 349)
                </label>
                <select
                  id="sim-default-calamity-select"
                  className="select-input"
                  value={simulationRules.defaultCalamityPenalty}
                  onChange={(e) =>
                    onChangeSimulationRules({
                      ...simulationRules,
                      defaultCalamityPenalty: Number.parseInt(e.target.value, 10) || 0,
                    })
                  }
                >
                  <option value={0}>0 (None — roll/adjudicate manually)</option>
                  <option value={-1}>−1 (Optional RR p. 349 default for NPC realms)</option>
                  <option value={-2}>−2 (Major regional calamity)</option>
                  <option value={-3}>−3 (Severe calamity)</option>
                  <option value={-4}>−4 (Cataclysm)</option>
                </select>
              </div>
            </div>
          )}
        </section>

        {/* 2. Domain Monthly Proposals */}
        <section className="drawer-section" id="turn-domains-section">
          <div className="field-label-row">
            <h3 className="section-heading">Domains ({domainProposals.length})</h3>
            <span className="muted-inline">Inspect &amp; override before applying</span>
          </div>

          {domainProposals.length === 0 ? (
            <p className="field-hint">
              No domains exist yet. Create domains and assign populated hexes before running a
              monthly turn.
            </p>
          ) : (
            <div id="monthly-turn-domain-list" className="chronicle-list" style={{ maxHeight: 460 }}>
              {domainProposals.map((prop) => {
                const inputs = getDomainInputs(prop.domainId);
                const isExpanded = expandedInputDomainIds.has(prop.domainId);
                const moraleOvr = moraleOverrides[prop.domainId];
                const finalMorale =
                  typeof moraleOvr === 'number'
                    ? clampMoraleScore(moraleOvr)
                    : prop.moraleRoll.proposedMorale;
                const ruralOvr = ruralDeltaOverrides[prop.domainId];
                const finalRuralDelta =
                  typeof ruralOvr === 'number'
                    ? ruralOvr
                    : prop.populationGrowth.proposedDelta;
                const finalMeta = getMoraleLevelMeta(finalMorale);
                const mr = prop.moraleRoll;
                const pg = prop.populationGrowth;

                return (
                  <div key={prop.domainId} className="chronicle-item">
                    <div className="chronicle-item-header">
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => onOpenDomain(prop.domainId)}
                      >
                        <strong>{prop.domainName}</strong>
                      </button>
                      <span className="inline-check">
                        <span
                          className={`domain-pill ${
                            finalMorale >= 1
                              ? 'domain-pill--enabled'
                              : finalMorale === 0
                                ? 'domain-pill--mixed'
                                : 'domain-pill--disabled'
                          }`}
                        >
                          {formatSigned(finalMorale)} {finalMeta.label}
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => toggleDomainInputs(prop.domainId)}
                        >
                          {isExpanded ? 'Hide Events' : 'Month Events'}
                        </button>
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="fiscal-settings-box" style={{ marginTop: 4 }}>
                        <label className="toggle-row">
                          <span>Ruler / magistrate administered domain (+1 morale roll)</span>
                          <input
                            type="checkbox"
                            checked={inputs.rulerAdministersDomain}
                            onChange={(e) =>
                              patchDomainInputs(prop.domainId, {
                                rulerAdministersDomain: e.target.checked,
                              })
                            }
                          />
                        </label>
                        <label className="toggle-row">
                          <span>Ruler actively adventured / raided (+prestige growth)</span>
                          <input
                            type="checkbox"
                            checked={inputs.rulerAdventuredThisMonth}
                            onChange={(e) =>
                              patchDomainInputs(prop.domainId, {
                                rulerAdventuredThisMonth: e.target.checked,
                              })
                            }
                          />
                        </label>
                        <label className="toggle-row">
                          <span>Pillaged by enemy army this month (−4 morale roll)</span>
                          <input
                            type="checkbox"
                            checked={inputs.pillagedThisMonth}
                            onChange={(e) =>
                              patchDomainInputs(prop.domainId, {
                                pillagedThisMonth: e.target.checked,
                              })
                            }
                          />
                        </label>

                        <div className="two-col-inputs">
                          <div className="field-block">
                            <label htmlFor={`turn-repress-${prop.domainId}`}>
                              Repressing gp/fam (caps morale 0)
                            </label>
                            <DraftNumberInput
                              id={`turn-repress-${prop.domainId}`}
                              min={0}
                              max={6}
                              step={1}
                              integer
                              className="num-input"
                              value={inputs.repressingTroopsGpPerFam}
                              onCommit={(val) =>
                                patchDomainInputs(prop.domainId, {
                                  repressingTroopsGpPerFam: val,
                                })
                              }
                            />
                          </div>
                          <div className="field-block">
                            {(() => {
                              const domRec = domainById.get(prop.domainId);
                              const isTransitional =
                                domRec != null && getEffectiveDomainType(domRec) === 'transitional';
                              return (
                                <>
                                  <label htmlFor={`turn-ag-invest-${prop.domainId}`}>
                                    Ag Investment (gp · {isTransitional ? '+1d10/2k' : '+1d10/1k'})
                                  </label>
                                  <DraftNumberInput
                                    id={`turn-ag-invest-${prop.domainId}`}
                                    min={0}
                                    max={MAX_AGRICULTURAL_INVESTMENT_GP}
                                    step={isTransitional ? 2000 : 1000}
                                    integer
                                    className="num-input"
                                    value={inputs.agriculturalInvestmentGp}
                                    onCommit={(val) =>
                                      patchDomainInputs(prop.domainId, {
                                        agriculturalInvestmentGp: val,
                                      })
                                    }
                                  />
                                </>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="two-col-inputs">
                          <div className="field-block">
                            <label htmlFor={`turn-occupy-${prop.domainId}`}>
                              Occupation Months
                            </label>
                            <DraftNumberInput
                              id={`turn-occupy-${prop.domainId}`}
                              min={0}
                              max={12}
                              step={1}
                              integer
                              className="num-input"
                              value={inputs.occupationMonths}
                              onCommit={(val) =>
                                patchDomainInputs(prop.domainId, {
                                  occupationMonths: val,
                                })
                              }
                            />
                          </div>
                          <div className="field-block">
                            <label htmlFor={`turn-religion-${prop.domainId}`}>New Religion</label>
                            <select
                              id={`turn-religion-${prop.domainId}`}
                              className="select-input"
                              value={inputs.newReligionMode}
                              onChange={(e) =>
                                patchDomainInputs(prop.domainId, {
                                  newReligionMode: e.target.value as NewReligionMode,
                                })
                              }
                            >
                              <option value="none">None</option>
                              <option value="first_month">1st Month (−4)</option>
                              <option value="ongoing">Ongoing (−2)</option>
                            </select>
                          </div>
                        </div>

                        <div className="two-col-inputs">
                          <div className="field-block">
                            <label htmlFor={`turn-calamity-${prop.domainId}`}>
                              Calamity (−4..0)
                            </label>
                            <DraftNumberInput
                              id={`turn-calamity-${prop.domainId}`}
                              min={-4}
                              max={0}
                              step={1}
                              integer
                              className="num-input"
                              value={inputs.calamityPenalty}
                              onCommit={(val) =>
                                patchDomainInputs(prop.domainId, {
                                  calamityPenalty: val,
                                })
                              }
                            />
                          </div>
                          <div className="field-block">
                            <label htmlFor={`turn-custom-mod-${prop.domainId}`}>
                              Custom Roll Mod
                            </label>
                            <DraftNumberInput
                              id={`turn-custom-mod-${prop.domainId}`}
                              min={-10}
                              max={10}
                              step={1}
                              integer
                              className="num-input"
                              value={inputs.customMoraleRollMod}
                              onCommit={(val) =>
                                patchDomainInputs(prop.domainId, {
                                  customMoraleRollMod: val,
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Inspectable Morale & Growth Formulas */}
                    <div className="chronicle-item-meta">
                      <div>
                        <strong>Morale Roll:</strong> 2d6 [{mr.die1}+{mr.die2}={mr.naturalTotal}]
                        {mr.modifierBreakdown.length > 0
                          ? ` ${mr.modifierBreakdown
                              .map((m) => `${m.value >= 0 ? '+' : ''}${m.value} (${m.label})`)
                              .join(' ')}`
                          : ' (+0)'}{' '}
                        → <strong>{mr.adjustedTotal}</strong> · {mr.outcomeNote}
                      </div>
                      <div>
                        <strong>Growth:</strong> {pg.formulaSummary}
                        {finalMorale !== mr.proposedMorale && (
                          <span className="muted-inline"> (using GM morale override)</span>
                        )}
                      </div>
                      {(ownedTerritoryCountByDomainId.get(prop.domainId) ?? 0) === 0 &&
                        finalRuralDelta !== 0 && (
                          <div className="warning-inline">
                            No owned territory hexes — rural delta ({formatSigned(finalRuralDelta)}{' '}
                            fam) cannot be allocated until territory is assigned.
                          </div>
                        )}
                      <div className="muted-inline">{finalMeta.summary}</div>
                    </div>

                    {/* Explicit GM Overrides before Apply */}
                    <div className="two-col-inputs" style={{ marginTop: 4 }}>
                      <div className="field-block">
                        <label htmlFor={`turn-final-morale-${prop.domainId}`}>
                          Final Morale (GM override)
                        </label>
                        <select
                          id={`turn-final-morale-${prop.domainId}`}
                          className="select-input"
                          aria-label={`Final morale for ${prop.domainName}`}
                          value={finalMorale}
                          onChange={(e) =>
                            setMoraleOverrides((prev) => ({
                              ...prev,
                              [prop.domainId]: Number.parseInt(e.target.value, 10),
                            }))
                          }
                        >
                          {MORALE_LEVEL_CATALOG.map((m) => (
                            <option key={m.score} value={m.score}>
                              {formatSigned(m.score)} {m.label}
                              {m.score === mr.proposedMorale ? ' (rolled)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field-block">
                        <label htmlFor={`turn-final-delta-${prop.domainId}`}>
                          Final Rural Δ (fam)
                        </label>
                        <DraftNumberInput
                          id={`turn-final-delta-${prop.domainId}`}
                          step={1}
                          integer
                          className="num-input"
                          aria-label={`Final rural family delta for ${prop.domainName}`}
                          value={finalRuralDelta}
                          onCommit={(n) =>
                            setRuralDeltaOverrides((prev) => ({
                              ...prev,
                              [prop.domainId]: n,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. C1028 Independent Large Cities Morale */}
        {simulationRules.enableIndependentCityMorale && (
          <section className="drawer-section" id="turn-cities-section">
            <div className="field-label-row">
              <h3 className="section-heading">
                Independent Cities ({cityProposals.length})
              </h3>
              <span className="muted-inline">
                ≥ {simulationRules.independentCityMoraleMinFamilies.toLocaleString()} urban fam
              </span>
            </div>

            {cityProposals.length === 0 ? (
              <p className="field-hint">
                No settlements currently meet the{' '}
                {simulationRules.independentCityMoraleMinFamilies.toLocaleString()}-family
                threshold for independent city morale.
              </p>
            ) : (
              <div id="monthly-turn-city-list" className="chronicle-list">
                {cityProposals.map((cp) => {
                  const cityOvr = cityMoraleOverrides[cp.settlementId];
                  const finalMorale =
                    typeof cityOvr === 'number'
                      ? clampMoraleScore(cityOvr)
                      : cp.moraleRoll.proposedMorale;
                  const meta = getMoraleLevelMeta(finalMorale);
                  return (
                    <div key={cp.settlementId} className="chronicle-item">
                      <div className="chronicle-item-header">
                        <span>
                          <strong>{cp.settlementName}</strong>{' '}
                          <span className="muted-inline">
                            ({cp.urbanFamilies.toLocaleString()} fam · {cp.domainName})
                          </span>
                        </span>
                        <span
                          className={`domain-pill ${
                            finalMorale >= 1
                              ? 'domain-pill--enabled'
                              : finalMorale === 0
                                ? 'domain-pill--mixed'
                                : 'domain-pill--disabled'
                          }`}
                        >
                          {formatSigned(finalMorale)} {meta.label}
                        </span>
                      </div>
                      <div className="chronicle-item-meta">
                        2d6 [{cp.moraleRoll.die1}+{cp.moraleRoll.die2}={cp.moraleRoll.naturalTotal}]
                        {cp.moraleRoll.totalModifier !== 0
                          ? ` ${formatSigned(cp.moraleRoll.totalModifier)}`
                          : ''}{' '}
                        → <strong>{cp.moraleRoll.adjustedTotal}</strong> · {cp.moraleRoll.outcomeNote}
                      </div>
                      <div className="field-block" style={{ marginTop: 4 }}>
                        <select
                          className="select-input"
                          aria-label={`Final independent morale for ${cp.settlementName}`}
                          value={finalMorale}
                          onChange={(e) =>
                            setCityMoraleOverrides((prev) => ({
                              ...prev,
                              [cp.settlementId]: Number.parseInt(e.target.value, 10),
                            }))
                          }
                        >
                          {MORALE_LEVEL_CATALOG.map((m) => (
                            <option key={m.score} value={m.score}>
                              {formatSigned(m.score)} {m.label}
                              {m.score === cp.moraleRoll.proposedMorale ? ' (rolled)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* 4. Stage 13c Monthly Markets & Seasonal Shocks */}
        <section className="drawer-section" id="turn-markets-section">
          <div className="field-label-row">
            <h3 className="section-heading">
              Markets &amp; Seasonal Shocks ({activeMarketCount})
            </h3>
            <span className="muted-inline">
              {seasonInfo.label}
              {seasonInfo.grainSeasonStep !== 0
                ? ` (${formatSigned(seasonInfo.grainSeasonStep)} Grain)`
                : ''}
            </span>
          </div>

          {activeMarketCount === 0 ? (
            <p className="field-hint">
              No active markets (≥ 75 urban families or fortified strongholds) on the map yet.
            </p>
          ) : (
            <>
              {notableMonthlyRolls.length > 0 && (
                <div className="demo-subbox" style={{ marginBottom: 8 }}>
                  <div className="field-label">Notable 4d4 − 10 Price Swings This Month</div>
                  <div className="market-summary-pills" style={{ marginTop: 4 }}>
                    {notableMonthlyRolls.map((item, idx) => (
                      <span
                        key={`${item.settlementName}-${item.commodityName}-${idx}`}
                        className={`market-dm-pill ${
                          item.roll > 0 ? 'market-dm-pill--shortage' : 'market-dm-pill--export'
                        }`}
                      >
                        {item.settlementName} {item.commodityName} {formatSigned(item.roll)} (
                        {item.priceGp} gp)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {!marketRules.enableSeasonalShocks ? (
                <p className="field-hint">
                  Monthly 4d4 − 10 price rolls and seasonal Grain adjustments (RR p. 375) are
                  active in Settlement Market Inspectors &amp; the Trade Calculator. Enable{' '}
                  <strong>Sub-Module D Seasonal Shocks</strong> in Settings → Markets &amp; Trade
                  Rules to run annual 2d6 harvest carryover rolls and siege stock drawdowns.
                </p>
              ) : (
                <div className="demo-subbox">
                  <label className="toggle-row" htmlFor="turn-harvest-roll-toggle">
                    <span>
                      <strong>Record Annual Harvest Roll (2d6)</strong> for Year{' '}
                      {clock.currentDate.year}
                      {harvestDueBySeason ? ' (Autumn harvest due)' : ''}
                    </span>
                    <input
                      id="turn-harvest-roll-toggle"
                      type="checkbox"
                      checked={effectiveIncludeHarvest}
                      onChange={(e) => setIncludeHarvestRoll(e.target.checked)}
                    />
                  </label>

                  {marketState.activeHarvest && (
                    <p className="field-hint" style={{ marginTop: 4 }}>
                      Current recorded harvest ({marketState.activeHarvest.year}):{' '}
                      <strong>{marketState.activeHarvest.label}</strong> (
                      {marketState.activeHarvest.multiplier}×, carryover{' '}
                      {marketState.activeHarvest.carryoverAfterMonths} mo, Grain DM{' '}
                      {formatSigned(marketState.activeHarvest.grainShockDm)}).
                    </p>
                  )}

                  {effectiveIncludeHarvest && proposedHarvest && (
                    <div style={{ marginTop: 6 }}>
                      <div className="chronicle-item-meta">
                        2d6 [{proposedHarvest.roll2d6[0]}+{proposedHarvest.roll2d6[1]}=
                        {proposedHarvest.total}] → <strong>{proposedHarvest.label}</strong> (
                        {proposedHarvest.multiplier}×) · Carryover{' '}
                        {proposedHarvest.carryoverBeforeMonths} →{' '}
                        <strong>{proposedHarvest.carryoverAfterMonths} mo</strong> · Grain DM{' '}
                        <strong>{formatSigned(proposedHarvest.grainShockDm)}</strong>
                      </div>
                      <div className="field-block" style={{ marginTop: 4 }}>
                        <label htmlFor="turn-harvest-override-select">
                          GM Harvest Override (2d6)
                        </label>
                        <select
                          id="turn-harvest-override-select"
                          className="select-input"
                          value={harvestTotalOverride !== null ? String(harvestTotalOverride) : 'auto'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setHarvestTotalOverride(val === 'auto' ? null : Number(val));
                          }}
                        >
                          <option value="auto">
                            Seeded Roll ({proposedHarvest.total} · {proposedHarvest.label})
                          </option>
                          {ANNUAL_HARVEST_TABLE.map((entry) => (
                            <option key={entry.minRoll} value={String(entry.minRoll)}>
                              {entry.minRoll === entry.maxRoll
                                ? `${entry.minRoll}`
                                : `${entry.minRoll}–${entry.maxRoll}`}{' '}
                              · {entry.label} ({entry.multiplier}×)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {activeShockedSettlements.length > 0 && (
                    <p className="field-hint" style={{ marginTop: 6 }}>
                      Active market shocks ({activeShockedSettlements.length}):{' '}
                      {activeShockedSettlements
                        .map((s) => {
                          const sh = s.market?.shockState;
                          const tags: string[] = [];
                          if (sh?.isBlockaded) tags.push(`Siege Mo ${sh.blockadeMonths ?? 1}`);
                          if ((sh?.commerceDisruptedMonths ?? 0) > 0) {
                            tags.push(`Disrupted ${sh?.commerceDisruptedMonths}m`);
                          }
                          if ((sh?.commerceImprovedMonths ?? 0) > 0) {
                            tags.push(`Improved ${sh?.commerceImprovedMonths}m`);
                          }
                          return `${s.name} (${tags.join(', ')})`;
                        })
                        .join('; ')}
                      {advanceMonthOnApply ? ' — counters will tick +1 month on Apply.' : ''}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* 5. Apply Button */}
        <section className="drawer-section" id="turn-apply-section">
          {!isCampaignMode && (
            <div className="lv-summary-box" id="monthly-turn-generative-guard" style={{ marginBottom: 8 }}>
              <p className="field-hint" style={{ margin: 0 }}>
                <strong>Generative Mode is active.</strong> Monthly Turns are a Campaign Mode action
                and cannot log in-game chronicle entries or checkpoints while worldbuilding.
              </p>
              {onSwitchWorkspaceMode && (
                <button
                  id="switch-to-campaign-from-turn-btn"
                  type="button"
                  className="btn btn-xs btn-primary"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    onSwitchWorkspaceMode('campaign');
                    setAdvanceMonthOnApply(true);
                  }}
                >
                  Switch to Campaign Mode
                </button>
              )}
            </div>
          )}
          <button
            id="apply-monthly-turn-btn"
            type="button"
            className="btn btn-sm btn-primary"
            disabled={
              !isCampaignMode ||
              (domainProposals.length === 0 && cityProposals.length === 0 && !hasMarketTurnAction)
            }
            onClick={handleApply}
          >
            Apply Approved Monthly Turn
            {advanceMonthOnApply ? ' & Advance +1 Month' : ''}
          </button>
          <p className="field-hint">
            Applies approved morale scores to domains &amp; qualifying large cities, distributes
            approved rural family deltas proportionally across each domain’s owned hexes (preserving
            serfdom &amp; church ratios across split and multiscale hexes), commits any approved
            seasonal harvest or blockade updates, and records a dated chronicle summary.
          </p>
        </section>
      </div>
    </aside>
  );
});
