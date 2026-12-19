import { useState } from 'react';
import {
  TITLE_CULTURE_SETS,
  type PoliticsRulesConfig,
  type TitleCultureSet,
  type TributeMode,
} from '../politics/politicsTypes';
import type { DemographicRulesConfig } from '../simulation/demographicTypes';
import type { MarketRulesConfig } from '../simulation/marketTypes';
import type { MiningRulesConfig } from '../simulation/miningTypes';
import { DemographicRulesSection } from './DemographicControls';
import { DraftNumberInput } from './DraftNumberInput';
import { MarketRulesSection } from './MarketControls';
import { MiningRulesSection } from './MiningControls';

interface PoliticsProps {
  politicsRules: PoliticsRulesConfig;
  onChangePoliticsRules: (next: PoliticsRulesConfig) => void;
  formulaVassalCount?: number;
  onLockAllVassalTributes?: () => void;
}

function PoliticsRulesSection({
  politicsRules,
  onChangePoliticsRules,
  formulaVassalCount = 0,
  onLockAllVassalTributes,
}: PoliticsProps) {
  const [rulesExpanded, setRulesExpanded] = useState(false);
  return (
    <section className="drawer-section">
      <div className="field-label-row">
        <h3 className="section-heading">Feudal &amp; Allegiance Rules</h3>
        <button
          type="button"
          className="btn btn-xs"
          aria-expanded={rulesExpanded}
          onClick={() => setRulesExpanded((prev) => !prev)}
        >
          {rulesExpanded ? 'Hide' : 'Show'}
        </button>
      </div>
      {rulesExpanded && (
        <div className="fiscal-settings-box">
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="politics-non-henchman-loyalty">
                Non-Henchman Vassal Base Loyalty
              </label>
              <select
                id="politics-non-henchman-loyalty"
                className="select-input"
                value={politicsRules.nonHenchmanBaseLoyalty}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  onChangePoliticsRules({
                    ...politicsRules,
                    nonHenchmanBaseLoyalty: Number.isFinite(n)
                      ? Math.max(-4, Math.min(0, n))
                      : -1,
                  });
                }}
              >
                <option value={0}>0 (No penalty)</option>
                <option value={-1}>−1 (C1028 default)</option>
                <option value={-2}>−2 (ACKS II RAW · RR p. 347)</option>
                <option value={-3}>−3</option>
                <option value={-4}>−4</option>
              </select>
            </div>

            <div className="field-block">
              <label
                htmlFor="politics-distant-vassal-penalty"
                title="Extra loyalty penalty when a non-henchman vassal is outside trade range of the liege's largest urban settlement (RR p. 347)"
              >
                Distant Vassal Penalty (extra)
              </label>
              <select
                id="politics-distant-vassal-penalty"
                className="select-input"
                value={politicsRules.distantVassalLoyaltyPenalty}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  onChangePoliticsRules({
                    ...politicsRules,
                    distantVassalLoyaltyPenalty: Number.isFinite(n)
                      ? Math.max(-4, Math.min(0, n))
                      : -2,
                  });
                }}
              >
                <option value={0}>0 (No distance penalty)</option>
                <option value={-1}>−1</option>
                <option value={-2}>−2 (ACKS II RAW default)</option>
                <option value={-3}>−3</option>
                <option value={-4}>−4</option>
              </select>
            </div>
          </div>

          <label className="toggle-row" htmlFor="politics-elven-human-penalty-toggle">
            <span>
              Optional: Elven vassal loyalty penalty under Human overlord (off by default)
            </span>
            <input
              id="politics-elven-human-penalty-toggle"
              type="checkbox"
              checked={politicsRules.enableElvenUnderHumanLoyaltyPenalty}
              onChange={(e) =>
                onChangePoliticsRules({
                  ...politicsRules,
                  enableElvenUnderHumanLoyaltyPenalty: e.target.checked,
                })
              }
            />
          </label>

          {politicsRules.enableElvenUnderHumanLoyaltyPenalty && (
            <div className="field-block">
              <label htmlFor="politics-elven-penalty-val">
                Elven-under-Human loyalty modifier (−6 to 0)
              </label>
              <DraftNumberInput
                id="politics-elven-penalty-val"
                min={-6}
                max={0}
                step={1}
                integer
                className="num-input"
                value={politicsRules.elvenUnderHumanLoyaltyPenalty}
                onCommit={(val) =>
                  onChangePoliticsRules({
                    ...politicsRules,
                    elvenUnderHumanLoyaltyPenalty: val,
                  })
                }
              />
            </div>
          )}

          <label className="toggle-row" htmlFor="politics-clanhold-morale-toggle">
            <span>Barbarian Clanhold overlord −2 morale on ordinary vassals (RR p. 354)</span>
            <input
              id="politics-clanhold-morale-toggle"
              type="checkbox"
              checked={politicsRules.enableClanholdOverOrdinaryMoralePenalty}
              onChange={(e) =>
                onChangePoliticsRules({
                  ...politicsRules,
                  enableClanholdOverOrdinaryMoralePenalty: e.target.checked,
                })
              }
            />
          </label>

          <label className="toggle-row" htmlFor="politics-tribute-ineff-toggle">
            <span>Tribute Inefficiency when &gt; 8 direct vassals (RR p. 347)</span>
            <input
              id="politics-tribute-ineff-toggle"
              type="checkbox"
              checked={politicsRules.enableTributeInefficiency}
              onChange={(e) =>
                onChangePoliticsRules({
                  ...politicsRules,
                  enableTributeInefficiency: e.target.checked,
                })
              }
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="politics-tribute-rounding">Tribute Reference Formula (RR p. 344)</label>
              <select
                id="politics-tribute-rounding"
                className="select-input"
                value={politicsRules.tributeRoundingMode}
                onChange={(e) =>
                  onChangePoliticsRules({
                    ...politicsRules,
                    tributeRoundingMode: e.target.value === 'exact' ? 'exact' : 'nearest_5',
                  })
                }
              >
                <option value="nearest_5">Nearest 5 gp (RR table)</option>
                <option value="exact">Exact 18 × F^0.6</option>
              </select>
            </div>

            <div className="field-block">
              <label
                htmlFor="politics-default-tribute-mode"
                title="Mode applied automatically when a domain swears fealty or resets tribute on liege change"
              >
                Default New Vassal Tribute
              </label>
              <select
                id="politics-default-tribute-mode"
                className="select-input"
                value={politicsRules.defaultVassalTributeMode}
                onChange={(e) =>
                  onChangePoliticsRules({
                    ...politicsRules,
                    defaultVassalTributeMode: e.target.value as TributeMode,
                  })
                }
              >
                <option value="rr_formula">RR Formula Estimate (default)</option>
                <option value="custom_gp">Lock at current RR estimate</option>
                <option value="exempt">Exempt (0 gp/mo)</option>
              </select>
            </div>
          </div>

          <label className="toggle-row" htmlFor="politics-tribute-deviation-loyalty-toggle">
            <span>
              Optional: Tribute deviation loyalty modifier (±1 at 1×, ±2 at 2× threshold vs. RR estimate)
            </span>
            <input
              id="politics-tribute-deviation-loyalty-toggle"
              type="checkbox"
              checked={politicsRules.enableTributeDeviationLoyaltyMod}
              onChange={(e) =>
                onChangePoliticsRules({
                  ...politicsRules,
                  enableTributeDeviationLoyaltyMod: e.target.checked,
                })
              }
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label
                htmlFor="politics-tribute-deviation-threshold"
                title="Deviation from the RR p. 344 estimate that surfaces a GM warning (and optional loyalty step if enabled)"
              >
                Tribute Deviation Threshold (%)
              </label>
              <DraftNumberInput
                id="politics-tribute-deviation-threshold"
                min={5}
                max={100}
                step={5}
                integer
                className="num-input"
                value={politicsRules.tributeDeviationThresholdPct}
                onCommit={(val) =>
                  onChangePoliticsRules({
                    ...politicsRules,
                    tributeDeviationThresholdPct: val,
                  })
                }
              />
            </div>

            <div className="field-block">
              <label htmlFor="politics-title-culture">Title Naming Culture</label>
              <select
                id="politics-title-culture"
                className="select-input"
                value={politicsRules.titleCultureSet}
                onChange={(e) =>
                  onChangePoliticsRules({
                    ...politicsRules,
                    titleCultureSet: e.target.value as TitleCultureSet,
                  })
                }
              >
                {TITLE_CULTURE_SETS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {onLockAllVassalTributes && (
            <div className="action-row" style={{ alignItems: 'center' }}>
              <button
                id="lock-all-campaign-tributes-btn"
                type="button"
                className="btn btn-xs"
                disabled={formulaVassalCount === 0}
                title="Snapshot the current RR p. 344 estimate into fixed negotiated tribute for every formula-driven vassal in the campaign (already-fixed and exempt vassals are untouched)"
                onClick={onLockAllVassalTributes}
              >
                {formulaVassalCount > 0
                  ? `Lock all ${formulaVassalCount} RR vassal tribute${formulaVassalCount === 1 ? '' : 's'} at current estimates`
                  : 'All vassal tributes already locked or exempt'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

interface CampaignSettingsProps extends PoliticsProps {
  demographicRules: DemographicRulesConfig;
  miningRules: MiningRulesConfig;
  marketRules: MarketRulesConfig;
  onChangeDemographicRules: (next: DemographicRulesConfig) => void;
  onChangeMiningRules: (next: MiningRulesConfig) => void;
  onChangeMarketRules: (next: MarketRulesConfig) => void;
  onClose: () => void;
}

export function CampaignSettingsPanel({
  demographicRules,
  miningRules,
  marketRules,
  politicsRules,
  formulaVassalCount,
  onLockAllVassalTributes,
  onChangeDemographicRules,
  onChangeMiningRules,
  onChangeMarketRules,
  onChangePoliticsRules,
  onClose,
}: CampaignSettingsProps) {
  return (
    <aside id="campaign-settings-panel" className="controls-drawer controls-drawer--wide" aria-label="Campaign settings">
      <div className="drawer-header">
        <h2 className="drawer-title">Campaign rules</h2>
        <button type="button" className="btn-dismiss" aria-label="Close settings" onClick={onClose}>×</button>
      </div>
      <div className="drawer-body">
        <p className="field-hint">Changes apply across the campaign. For maps and backups, open File.</p>
        <DemographicRulesSection rules={demographicRules} onChangeRules={onChangeDemographicRules} />
        <MiningRulesSection rules={miningRules} onChange={onChangeMiningRules} />
        <MarketRulesSection marketRules={marketRules} onChangeMarketRules={onChangeMarketRules} />
        <PoliticsRulesSection
          politicsRules={politicsRules}
          onChangePoliticsRules={onChangePoliticsRules}
          formulaVassalCount={formulaVassalCount}
          onLockAllVassalTributes={onLockAllVassalTributes}
        />
      </div>
    </aside>
  );
}
