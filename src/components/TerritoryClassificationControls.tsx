import { memo, useState } from 'react';
import {
  TERRITORY_CLASSIFICATION_BY_ID,
  TERRITORY_CLASSIFICATION_CATALOG,
  type TerritoryClassificationAuditReport,
} from '../politics/territoryClassification';

interface TerritoryClassificationOverlayBarProps {
  auditVisible: boolean;
  allowAdvancement: boolean;
  auditReport: TerritoryClassificationAuditReport | null;
  onToggleAllowAdvancement: (allow: boolean) => void;
  onVerify: () => void;
  onFix: () => void;
  onDismissAudit: () => void;
  onFocusDomain: (domainId: string) => void;
}

export const TerritoryClassificationOverlayBar = memo(
  function TerritoryClassificationOverlayBar({
    auditVisible,
    allowAdvancement,
    auditReport,
    onToggleAllowAdvancement,
    onVerify,
    onFix,
    onDismissAudit,
    onFocusDomain,
  }: TerritoryClassificationOverlayBarProps) {
    const [showValidEntries, setShowValidEntries] = useState(false);

    const mismatchCount = auditReport?.mismatchCount ?? 0;
    const fixDisabled = mismatchCount === 0;

    return (
      <div id="territory-classification-bar" className="territory-class-bar">
        {auditVisible && auditReport && (
          <div
            id="territory-audit-results"
            className="territory-audit-popover"
            role="region"
            aria-label="Territory classification verification results"
          >
            <div className="territory-audit-header">
              <div>
                <strong role="status">
                  {auditReport.totalDomains === 0
                    ? 'No domains to verify'
                    : auditReport.checkedDomains === 0
                      ? 'No domains with territory to check'
                      : mismatchCount === 0
                        ? `All ${auditReport.checkedDomains} checked domain${auditReport.checkedDomains === 1 ? '' : 's'} match ACKS II rules`
                        : `${mismatchCount} of ${auditReport.checkedDomains} checked domain${auditReport.checkedDomains === 1 ? '' : 's'} mismatched`}
                </strong>
                <div className="territory-audit-sub">
                  {auditReport.qualifyingHubCount} Large Town/City hub
                  {auditReport.qualifyingHubCount === 1 ? '' : 's'} (≥625 fam)
                  {auditReport.unverifiableCount > 0
                    ? ` · ${auditReport.unverifiableCount} landless`
                    : ''}
                  {auditReport.includePopulationAdvancement
                    ? ' · RR p. 340 advancement includes roads and trails'
                    : ' · Strict RR pp. 338, 353–354 distance & domain-type rules'}
                </div>
              </div>
              <button
                id="dismiss-territory-audit-btn"
                type="button"
                className="btn btn-xs"
                onClick={onDismissAudit}
              >
                Hide
              </button>
            </div>

            {auditReport.entries.length > 0 && (
              <div className="territory-audit-list">
                {auditReport.entries
                  .filter((entry) => showValidEntries || entry.status !== 'ok')
                  .map((entry) => {
                    const curMeta = TERRITORY_CLASSIFICATION_BY_ID[entry.currentClassification];
                    const expMeta = TERRITORY_CLASSIFICATION_BY_ID[entry.expectedClassification];
                    return (
                      <div
                        key={entry.domainId}
                        className={`territory-audit-row territory-audit-row--${entry.status}`}
                      >
                        <div className="territory-audit-row-main">
                          <div className="territory-audit-row-title">
                            <strong>{entry.domainName}</strong>
                            {entry.status === 'mismatch' ? (
                              <span className="territory-audit-diff">
                                <span
                                  className="territory-pill"
                                  style={{ borderColor: curMeta.swatchColor }}
                                >
                                  {curMeta.label}
                                </span>
                                <span aria-hidden="true">→</span>
                                <span
                                  className="territory-pill territory-pill--expected"
                                  style={{ borderColor: expMeta.swatchColor }}
                                >
                                  {expMeta.label}
                                </span>
                              </span>
                            ) : entry.status === 'unverifiable_no_territory' ? (
                              <span className="territory-pill">No land</span>
                            ) : (
                              <span
                                className="territory-pill"
                                style={{ borderColor: curMeta.swatchColor }}
                              >
                                {curMeta.label} ✓
                              </span>
                            )}
                          </div>
                          <div className="territory-audit-reason">{entry.reason}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={entry.pieceCount === 0}
                          title={
                            entry.pieceCount === 0
                              ? 'Domain has no painted territory to focus'
                              : `Focus ${entry.domainName} on map`
                          }
                          onClick={() => onFocusDomain(entry.domainId)}
                        >
                          Focus
                        </button>
                      </div>
                    );
                  })}

                {auditReport.validCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-xs territory-audit-toggle-valid"
                    onClick={() => setShowValidEntries((v) => !v)}
                  >
                    {showValidEntries
                      ? `Hide ${auditReport.validCount} matching domain${auditReport.validCount === 1 ? '' : 's'}`
                      : `Show ${auditReport.validCount} matching domain${auditReport.validCount === 1 ? '' : 's'}`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div id="demographic-overlay-legend" className="overlay-legend-pill territory-class-pill">
          <strong>Territory Class:</strong>
          {TERRITORY_CLASSIFICATION_CATALOG.map((item) => (
            <span key={item.id} className="legend-item">
              <span className="legend-swatch" style={{ background: item.swatchColor }} />
              {item.label}
            </span>
          ))}
          <span className="legend-item territory-class-note" title="Sea hexes derive from shoreland distance (JJ p. 71: <=6 mi same, 6-24 mi -1 step, >=24 mi Unsettled)">
            ~ Coastal sea (JJ p. 71)
          </span>

          <span className="territory-bar-sep" aria-hidden="true" />

          <label
            className="territory-advancement-toggle"
            title="Check population and area, friendly hubs, or up to 24 mi by open road or trail from the domain boundary to a town of 500+ families. Road advancement requires morale +1 and 185 families for Borderlands or 375 for Civilized."
          >
            <input
              id="territory-audit-advancement-checkbox"
              type="checkbox"
              checked={allowAdvancement}
              onChange={(e) => onToggleAllowAdvancement(e.target.checked)}
            />
            <span>RR p. 340 advancement (incl. roads)</span>
          </label>

          <button
            id="verify-territory-tags-btn"
            type="button"
            className={`btn btn-xs${auditVisible ? ' btn-toggled' : ''}`}
            onClick={onVerify}
          >
            Verify tags
          </button>

          <button
            id="fix-territory-tags-btn"
            type="button"
            className="btn btn-xs btn-primary"
            title="Apply all suggested changes, including downgrades. Use Verify tags to review them first."
            disabled={fixDisabled}
            onClick={onFix}
          >
            {mismatchCount > 0
              ? `Fix ${mismatchCount} tag${mismatchCount === 1 ? '' : 's'}`
              : 'Fix tags'}
          </button>
        </div>
      </div>
    );
  },
);
