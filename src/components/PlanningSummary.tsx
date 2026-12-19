import type { DomainRecord } from '../politics/domains';
import type { DomainBaseMoraleBreakdown, FeudalRealmNetwork, RulerSummary } from '../politics/rulers';
import type { DomainDemographicSummary, RegionalDemographicsSummary } from '../simulation/demographicTypes';
import type { DomainFiscalLedger } from '../simulation/economyTypes';
import { clampMoraleScore, getMoraleLevelMeta } from '../simulation/moraleSimulation';
import { formatGp, formatSigned } from '../utils/formatters';
import { HoldingsTable } from './DomainOverview';
import type { Editor, EditorSection } from './workspaceNavigation';

interface PlanningSummaryProps {
  review: boolean;
  campaign: boolean;
  domains: readonly DomainRecord[];
  domain: DomainRecord | null;
  network: FeudalRealmNetwork;
  demographics: ReadonlyMap<string, DomainDemographicSummary>;
  region: RegionalDemographicsSummary;
  ledger?: DomainFiscalLedger;
  morale: DomainBaseMoraleBreakdown | null;
  ruler?: RulerSummary;
  rulerName?: string;
  seatName?: string;
  unclaimed: number;
  selectedCount: number;
  onSelect: (id: string) => void;
  onOpen: (editor: Editor, section?: EditorSection) => void;
  onRoster: (id: string | null) => void;
  onRulerLimits: () => void;
}

const count = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });

function Metric({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

export function PlanningSummary({
  review, campaign, domains, domain, network, demographics, region, ledger, morale, ruler, rulerName, seatName,
  unclaimed, selectedCount, onSelect, onOpen, onRoster, onRulerLimits,
}: PlanningSummaryProps) {
  const node = domain && network.byDomainId.get(domain.id);
  const root = node && network.byDomainId.get(node.sovereignDomainId);
  const direct = domain && demographics.get(domain.id);
  const score = morale && clampMoraleScore(domain?.currentMoraleScore ?? morale.totalBaseMorale);
  const link = (label: string, editor: Editor, section?: EditorSection) => (
    <button className="btn btn-xs" type="button" onClick={() => onOpen(editor, section)}>{label}</button>
  );

  return (
    <section id="planning-summary" className="planning-summary" aria-label={review ? 'Campaign review' : 'Population planning'}>
      <section className="drawer-section domain-overview">
        <label className="field-block">
          <span className="field-label">Selected domain</span>
          <select className="select-input" value={domain?.id ?? ''} disabled={!domains.length}
            onChange={(e) => onSelect(e.target.value)}>
            {!domain && <option value="" disabled>{domains.length ? 'Choose a domain' : 'No domains yet'}</option>}
            {domains.map((d) => <option value={d.id} key={d.id}>{d.name}</option>)}
          </select>
        </label>
        {domain && node ? (
          <>
            <HoldingsTable node={node} demographics={demographics} label={`Holdings of ${domain.name}`} />
            {root && root !== node && (
              <p className="field-hint">
                Sovereign realm · {domains.find((d) => d.id === root.domainId)?.name}
                {' · '}{count(root.realmTotalFamilies)} families
              </p>
            )}
            {!node.directSixMileHexes && <p className="field-hint">No direct land.</p>}
            {review ? (
              <>
                <h3 className="section-heading">Domain ledger · gp/month</h3>
                {ledger ? (
                  <dl className="planning-metrics">
                    <Metric label="Net income" value={formatGp(ledger.netMonthlyIncomeGp)} />
                    <Metric label="Tribute in" value={formatGp(ledger.tributeReceivedGp)} />
                    <Metric
                      label="Tribute out"
                      value={
                        ledger.hasLiege && ledger.tributeNeedsRenegotiation
                          ? `${formatGp(ledger.tributePaidGp)} (renegotiate)`
                          : ledger.hasLiege && ledger.tributeMode === 'exempt'
                            ? `${formatGp(ledger.tributePaidGp)} (exempt)`
                            : ledger.hasLiege && ledger.tributeMode === 'custom_gp'
                              ? `${formatGp(ledger.tributePaidGp)} (fixed)`
                              : formatGp(ledger.tributePaidGp)
                      }
                    />
                  </dl>
                ) : <p className="field-hint">Ledger unavailable</p>}
                <div className="action-row">
                  {link('Open ledger', 'domains', 'domain-fiscal-ledger-section')}
                  {link('Allegiance', 'domains', 'domain-allegiance-section')}
                </div>
                <h3 className="section-heading">Domain status</h3>
                <dl className="planning-metrics">
                  {score !== null && <Metric label={domain.currentMoraleScore == null ? 'Morale · base' : 'Morale'}
                    value={`${formatSigned(score)} · ${getMoraleLevelMeta(score).label}`} />}
                  {ledger && (
                    <Metric
                      label="Stronghold value"
                      value={
                        ledger.assumeMinimumStrongholdBuilt &&
                        ledger.totalStrongholdValueGp < ledger.minimumStrongholdValueGp
                          ? `${formatGp(ledger.totalStrongholdValueGp)} gp (min assumed)`
                          : `${formatGp(ledger.totalStrongholdValueGp)} gp`
                      }
                    />
                  )}
                  {ledger && <Metric label="Benchmark" value={`${formatGp(ledger.minimumStrongholdValueGp)} gp`} />}
                  {ledger && ledger.strongholdBenchmarkDeltaGp < 0 && (
                    <Metric label="Shortfall" value={`${formatGp(-ledger.strongholdBenchmarkDeltaGp)} gp`} />
                  )}
                  <Metric label="Seat" value={seatName ?? 'Unassigned'} />
                  <Metric label="Ruler" value={rulerName ?? 'Unassigned'} />
                  {ruler && <Metric label="Henchman vassals" value={`${ruler.directHenchmanVassalCount} / ${ruler.maxHenchmanVassals}`} />}
                </dl>
                <div className="action-row">
                  {link('Morale', 'domains', 'domain-morale-section')}
                  {link('Seat', 'domains', 'edit-domain-seat-select')}
                  <button type="button" className="btn btn-xs" onClick={() => onRoster(domain.id)}>Strongholds</button>
                  {ruler ? <button type="button" className="btn btn-xs" onClick={onRulerLimits}>Authority</button>
                    : link('Assign ruler', 'domains', 'domain-ruler-section')}
                </div>
              </>
            ) : direct && (
              <>
                <h3 className="section-heading">Direct families</h3>
                <dl className="planning-metrics">
                  <Metric label="Rural" value={count(direct.ruralFamilies)} />
                  <Metric label="Miners" value={count(direct.minerFamilies)} />
                  <Metric label="Urban" value={count(direct.urbanFamilies)} />
                  <Metric label="Church share" value={`${count(direct.churchSharePct)}%`} />
                </dl>
                {direct.warnings.length > 0 && <p className="warning-inline">{direct.warnings[0]}</p>}
                <p className="field-hint">Big Brush edits this domain’s direct holdings. Select each vassal to plan its share.</p>
                <div className="action-row">
                  {link('Big Brush', 'domains', 'domain-big-brush-panel')}
                  {link('Serfdom & races', 'domains', 'big-brush-composition')}
                  <button type="button" className="btn btn-xs" onClick={() => onRoster(domain.id)}>Urban families</button>
                </div>
              </>
            )}
          </>
        ) : link('Create domain', 'domains', 'domain-create-section')}
      </section>
      <section className="drawer-section">
        <h3 className="section-heading">Region · all families</h3>
        <dl className="planning-metrics">
          <Metric label="Total" value={count(region.totalFamilies)} />
          <Metric label="Rural capacity" value={count(region.ruralCarryingCapacity)} />
          <Metric label="Est. people" value={count(region.estimatedTotalPersons)} />
        </dl>
        <details>
          <summary>Regional breakdown</summary>
          <dl className="planning-metrics">
            <Metric label="Rural" value={count(region.ruralFamilies)} />
            <Metric label="Miners" value={count(region.minerFamilies)} />
            <Metric label="Urban" value={count(region.urbanFamilies)} />
            <Metric label="Church share" value={`${count(region.churchSharePct)}%`} />
          </dl>
        </details>
        <button type="button" className="btn btn-xs" onClick={() => onRoster(null)}>
          Unclaimed settlements ({unclaimed})
        </button>
        <div className="action-row">
          {selectedCount === 0 && link('Region details', 'inspector', 'regional-demographics-section')}
          {selectedCount > 0 && link('Land value', 'inspector', 'hex-land-value-section')}
          {selectedCount <= 1 && link(selectedCount ? 'Local mines' : 'All mines', 'inspector',
            selectedCount ? 'hex-mines-section' : 'mines-overview-section')}
          {link('Features', 'inspector', selectedCount ? 'hex-features-section' : 'features-overview-section')}
        </div>
      </section>
      {review && (
        <section className="drawer-section">
          <h3 className="section-heading">{campaign ? 'Campaign' : 'Generative mode'}</h3>
          <div className="action-row">
            {link('Timeline', 'clock', 'clock-section')}
            {link('Chronicle', 'clock', 'chronicle-section')}
            {campaign && link('Monthly turn', 'monthly_turn', 'turn-rules-section')}
          </div>
        </section>
      )}
    </section>
  );
}
