import { useMemo, useState } from 'react';
import { createStableId, type SettlementRecord } from '../campaign/worldEntities';
import {
  COMMODITY_CATALOG, JJ_BIOMES, JJ_ELEVATIONS, JJ_WATER_SOURCES, SETTLEMENT_AGE_BANDS,
  JJ_P202_ENVIRONMENTAL_DM,
  type CommodityId, type MarketStartingProfile,
} from '../simulation/marketTypes';
import { computeStartingMarketDms, rollMarketLandPicks, type CampaignMarketsEvaluation } from '../simulation/markets';
import { previewMarketInitialization, startingMarketOrder } from '../simulation/marketInitialization';

function signed(value: number) {
  return value > 0 ? '+' + value : String(value);
}

interface Props {
  evaluation: CampaignMarketsEvaluation;
  settlements: readonly SettlementRecord[];
  onCancel: () => void;
  onApply: (profiles: ReadonlyMap<string, MarketStartingProfile>) => void;
}

export function MarketInitializationWizard({ evaluation, settlements, onCancel, onApply }: Props) {
  const markets = useMemo(() => startingMarketOrder(evaluation), [evaluation]);
  const [originalSettlements] = useState(settlements);
  const [drafts, setDrafts] = useState(() => new Map(markets.map(m => [m.settlementId, m.rawEnv.startingProfile])));
  const [marketId, setMarketId] = useState(markets[0]?.settlementId ?? '');
  const [reviewed, setReviewed] = useState<Set<string>>(() => new Set());
  const [reviewTrade, setReviewTrade] = useState(false);
  const [routePage, setRoutePage] = useState(0);
  const [fullMatrix, setFullMatrix] = useState(false);
  const market = markets.find(m => m.settlementId === marketId) ?? markets[0];
  const changed = settlements !== originalSettlements;
  const preview = useMemo(() => reviewTrade ? previewMarketInitialization(evaluation, drafts) : null,
    [reviewTrade, evaluation, drafts]);

  if (!market || changed) return (
    <section className="territory-audit-popover market-init-popover" aria-label="Guided market initialization">
      <strong>{changed ? 'Settlement records changed during setup.' : 'No active markets to initialize.'}</strong>
      <p className="field-hint">Close and reopen the wizard to use the current campaign.</p>
      <button type="button" className="btn btn-xs" onClick={onCancel}>Close setup</button>
    </section>
  );

  const id = market.settlementId;
  const profile = drafts.get(id) ?? market.rawEnv.startingProfile;
  const raw = computeStartingMarketDms(profile);
  const index = markets.indexOf(market);
  const selectedColumns = [profile.ageBand, ...profile.waterSources, ...profile.biomes, profile.elevation];
  const columns = fullMatrix ? [
    ...SETTLEMENT_AGE_BANDS.map(a => a.id),
    ...JJ_WATER_SOURCES.flatMap(w => w.id === 'none' ? [] : [w.id]),
    ...JJ_BIOMES.map(b => b.id), ...JJ_ELEVATIONS.map(e => e.id),
  ] : selectedColumns;
  const allReady = markets.every(m => drafts.get(m.settlementId)?.seed.trim());
  const routeSteps = Array.from(preview?.appliedByRouteId.values() ?? []);
  const stepPage = Math.min(routePage, Math.max(0, Math.ceil(routeSteps.length / 25) - 1));
  const setProfile = (patch: Partial<MarketStartingProfile>) => {
    setDrafts(prev => new Map(prev).set(id, { ...profile, ...patch }));
    setReviewed(prev => { const next = new Set(prev); next.delete(id); return next; });
  };
  const setPick = (key: 'positivePicks' | 'negativePicks', at: number, picked: CommodityId) => {
    const picks = [...profile[key]];
    picks[at] = picked;
    setProfile({ [key]: picks });
  };
  function acceptNext() {
    setReviewed(prev => new Set(prev).add(id));
    const next = markets.slice(index + 1).find(m => !reviewed.has(m.settlementId))
      ?? markets.slice(0, index).find(m => !reviewed.has(m.settlementId));
    if (next) setMarketId(next.settlementId);
    else { setRoutePage(0); setReviewTrade(true); }
  }
  const routeRows = preview ? routeSteps.slice(stepPage * 25, stepPage * 25 + 25) : [];
  const after = preview?.postTradeRawDmBySettlement.get(id);
  const before = preview?.preTradeRawDms.get(id);
  return (
    <section className="territory-audit-popover market-init-popover" aria-label="Guided market initialization">
      <header className="territory-audit-header">
        <div>
          <strong>Starting Demand Modifiers · JJ pp. 201–203</strong>
          <div className="territory-audit-sub">
            {reviewTrade ? 'Step 7E · Review regional trade' : 'Steps 7A–D · Generate local demand'}
            {' · '}{reviewed.size}/{markets.length} individually reviewed
          </div>
        </div>
        <button type="button" className="btn btn-xs" onClick={onCancel}>Cancel setup</button>
      </header>
      <div className="market-init-navigation">
        <label htmlFor="market-init-settlement">Market {index + 1} of {markets.length} (largest first)</label>
        <select id="market-init-settlement" className="select-input" value={id} onChange={e => setMarketId(e.target.value)}>
          {markets.map(m => <option key={m.settlementId} value={m.settlementId}>
            {m.settlementName} · Class {m.effectiveMarketClass}{reviewed.has(m.settlementId) ? ' · Reviewed' : ''}
          </option>)}
        </select>
        <span className="field-hint">{market.urbanFamilies.toLocaleString()} families · {market.connectedRouteIds.length} valid routes</span>
      </div>
      {!reviewTrade ? (
        <>
          <div className="market-init-local">
            <section className="demo-subbox">
              <strong>7A · Base rolls</strong>
              <p className="field-hint">Roll 1d3 − 1d3 for each of the 29 goods. Base rerolls leave the land-revenue picks intact.</p>
              <label htmlFor="market-init-seed">Roll seed</label>
              <div className="action-row">
                <input id="market-init-seed" className="text-input" value={profile.seed}
                  onChange={e => setProfile({ seed: e.target.value })} />
                <button type="button" className="btn btn-xs" onClick={() => setProfile({ seed: createStableId('mkt') })}>Reroll base</button>
              </div>
              <strong>7B · Environment</strong>
              <p className="field-hint">Add all applicable columns to each base roll, then drop the fraction.</p>
              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="market-init-age">Age</label>
                  <select id="market-init-age" className="select-input" value={profile.ageBand}
                    onChange={e => setProfile({ ageBand: e.target.value as MarketStartingProfile['ageBand'] })}>
                    {SETTLEMENT_AGE_BANDS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </div>
                <div className="field-block">
                  <label htmlFor="market-init-elevation">Elevation</label>
                  <select id="market-init-elevation" className="select-input" value={profile.elevation}
                    onChange={e => setProfile({ elevation: e.target.value as MarketStartingProfile['elevation'] })}>
                    {JJ_ELEVATIONS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </div>
              </div>
              <fieldset className="market-init-checks">
                <legend>Water sources</legend>
                {JJ_WATER_SOURCES.filter((w): w is { id: MarketStartingProfile['waterSources'][number]; label: string } => w.id !== 'none').map(w =>
                  <label key={w.id}><input type="checkbox" checked={profile.waterSources.includes(w.id)}
                    onChange={e => setProfile({ waterSources: e.target.checked ? [...profile.waterSources, w.id] : profile.waterSources.filter(v => v !== w.id) })} />{w.label}</label>
                )}
              </fieldset>
              <fieldset className="market-init-checks">
                <legend>Biome / climate (select applicable)</legend>
                {JJ_BIOMES.map(b => <label key={b.id}><input type="checkbox" checked={profile.biomes.includes(b.id)}
                  disabled={profile.biomes.length === 1 && profile.biomes[0] === b.id}
                  onChange={e => setProfile({ biomes: e.target.checked ? [...profile.biomes, b.id] : profile.biomes.filter(v => v !== b.id) })} />{b.label}</label>)}
              </fieldset>
            </section>
            <section className="demo-subbox">
              <strong>7C · Land revenue</strong>
              <p className="field-hint">Start with the suggested local land value. Set the domain’s revenue and choose goods to reflect local history. Rolls use RR p. 380.</p>
              <div className="action-row">
                <label htmlFor="market-init-lv">Land revenue (gp)</label>
                <select id="market-init-lv" className="select-input" value={profile.landRevenue}
                  onChange={e => { const landRevenue = Number(e.target.value); setProfile({ landRevenue, ...rollMarketLandPicks(profile.seed, landRevenue) }); }}>
                  {[3, 4, 5, 6, 7, 8, 9].map(v => <option key={v}>{v}</option>)}
                </select>
                <button type="button" className="btn btn-xs" onClick={() => setProfile(rollMarketLandPicks(profile.seed, profile.landRevenue))}>Roll merchandise from seed</button>
              </div>
              {(['positivePicks', 'negativePicks'] as const).map(key =>
                <div key={key} className="market-init-picks">
                  <strong>{key === 'positivePicks' ? '+1 (demand)' : '−1 (surplus)'} × {profile[key].length}</strong>
                  {profile[key].map((pick, i) => <select key={i} aria-label={`Step 7C ${key === 'positivePicks' ? 'positive' : 'negative'} pick ${i + 1}`}
                    className="select-input" value={pick} onChange={e => setPick(key, i, e.target.value as CommodityId)}>
                    {COMMODITY_CATALOG.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>)}
                </div>
              )}
              <strong>7D · Racial adjustments</strong>
              <label htmlFor="market-init-race" className="field-hint">Suggested from population composition</label>
              <select id="market-init-race" className="select-input" value={profile.racialProfile}
                onChange={e => setProfile({ racialProfile: e.target.value as MarketStartingProfile['racialProfile'] })}>
                <option value="human_default">Default / human</option>
                <option value="dwarf">Dwarven market</option>
                <option value="elf">Elven market</option>
              </select>
            </section>
          </div>
          <div className="action-row">
            <strong>Local demand modifiers (29 goods)</strong>
            <label className="market-init-toggle"><input type="checkbox" checked={fullMatrix} onChange={e => setFullMatrix(e.target.checked)} />Show full environmental matrix</label>
          </div>
          <div className="market-table-wrap market-init-table">
            <table className="market-table">
              <thead><tr><th>Merchandise</th><th>7A Roll</th>{columns.map(col => <th key={col} className={selectedColumns.includes(col) ? 'market-init-applied' : ''}>
                {col.replace('age_', 'Age ').replaceAll('_', ' ')}</th>)}
                <th>7B Env sum</th><th>After 7B</th><th>7C Land</th><th>7D Race</th><th>Local DM</th></tr></thead>
              <tbody>{COMMODITY_CATALOG.map(c => {
                const b = raw.byCommodity[c.id], row = JJ_P202_ENVIRONMENTAL_DM[c.id];
                return <tr key={c.id}><td>{c.shortName}</td><td>{signed(b.baseRoll)}</td>
                  {columns.map(col => <td key={col} className={selectedColumns.includes(col) ? 'market-init-applied' : ''}>{signed(row[col])}</td>)}
                  <td>{signed(b.envRawSum)}</td><td>{signed(b.baseRoll + b.envMod)}</td>
                  <td>{signed(b.lvMod)}</td><td>{signed(b.racialMod)}</td><td><strong>{signed(b.total)}</strong></td></tr>;
              })}</tbody>
            </table>
          </div>
          <footer className="action-row market-init-footer">
            <button type="button" className="btn btn-xs" disabled={index === 0} onClick={() => setMarketId(markets[index - 1]!.settlementId)}>Previous market</button>
            <button type="button" className="btn btn-xs btn-primary" disabled={!profile.seed.trim()} onClick={acceptNext}>Accept &amp; next</button>
            <button type="button" className="btn btn-xs" disabled={!allReady} onClick={() => { setRoutePage(0); setReviewTrade(true); }}>Use all drafts &amp; review trade</button>
          </footer>
        </>
      ) : (
        <>
          <p className="field-hint">One equalization per valid market pair in the displayed order. The selected market’s complete result is below. Final GM overrides remain in force{evaluation.mode === 'dynamic_production' ? '. Dynamic production remains enabled; these starting DMs are for RAW mode' : ''}.</p>
          <div className="market-table-wrap market-init-route-table">
            <table className="market-table">
              <thead><tr><th>#</th><th>Trade pair</th><th>Distance</th><th>Adjustment</th><th>Goods shifted</th></tr></thead>
              <tbody>{routeRows.map((step, i) => {
                const ev = evaluation.tradeRoutesById.get(step.routeId)!;
                const fromLarger = step.largerSettlementId === ev.route.fromSettlementId;
                const label = step.equalSize ? `${ev.fromSettlementName} ↔ ${ev.toSettlementName}`
                  : fromLarger ? `${ev.fromSettlementName} → ${ev.toSettlementName}` : `${ev.toSettlementName} → ${ev.fromSettlementName}`;
                return <tr key={step.routeId}><td>{stepPage * 25 + i + 1}</td><td>{label}</td>
                  <td>{ev.validation.distanceMiles.toFixed(1)} mi</td><td>{step.equalSize ? 'Both ±1' : 'Partner ±2'}</td><td>{step.shiftedCommodities}</td></tr>;
              })}</tbody>
            </table>
            {!routeSteps.length && <p className="field-hint">No valid trade links. Local DMs remain unchanged.</p>}
          </div>
          {routeSteps.length > 25 && <div className="action-row">
            <button type="button" className="btn btn-xs" disabled={stepPage === 0} onClick={() => setRoutePage(stepPage - 1)}>Previous routes</button>
            <span>{stepPage * 25 + 1}–{Math.min(routeSteps.length, (stepPage + 1) * 25)} / {routeSteps.length}</span>
            <button type="button" className="btn btn-xs" disabled={(stepPage + 1) * 25 >= routeSteps.length} onClick={() => setRoutePage(stepPage + 1)}>Next routes</button>
          </div>}
          <div className="market-table-wrap market-init-table">
            <table className="market-table">
              <thead><tr><th>Merchandise</th><th>Local DM</th><th>Trade Δ</th><th>Starting RAW DM</th><th>Final GM override</th></tr></thead>
              <tbody>{COMMODITY_CATALOG.map(c => {
                const start = before?.[c.id] ?? 0, end = after?.[c.id] ?? start;
                const override = market.commodities[c.id].overrideDm;
                return <tr key={c.id}><td>{c.shortName}</td><td>{signed(start)}</td><td>{signed(end - start)}</td>
                  <td><strong>{signed(end)}</strong></td><td>{override === null ? '—' : signed(override)}</td></tr>;
              })}</tbody>
            </table>
          </div>
          <footer className="action-row market-init-footer">
            <button type="button" className="btn btn-xs" onClick={() => setReviewTrade(false)}>Back to local DMs</button>
            <span className="field-hint">Save reviewed A–D inputs for {markets.length} markets. Step 7E updates when routes change.</span>
            <button type="button" className="btn btn-xs btn-primary" disabled={!allReady} onClick={() => onApply(drafts)}>Commit starting DMs</button>
          </footer>
        </>
      )}
    </section>
  );
}
