import { useEffect, useMemo, useState } from 'react';
import {
  parseTagInput,
  type HexResolutionMiles,
} from '../campaign/hexData';
import {
  getEffectiveMarketClass,
  type SettlementRecord,
} from '../campaign/worldEntities';
import type { HexOverlayMode, WorldEntityRef } from '../map/canvasRenderer';
import {
  DOMAIN_CLASSIFICATION_CATALOG,
  DOMAIN_COLOR_PALETTE,
  DOMAIN_KIND_CATALOG,
  HEX_SPLIT_AXES,
  getDomainKindDisplayLabel,
  pickNextDomainColor,
  type DomainBrushShape,
  type DomainClassification,
  type DomainKind,
  type DomainRecord,
  type DomainSummary,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  SERFDOM_CATALOG,
  type DemographicRulesConfig,
  type DomainDemographicSummary,
} from '../simulation/demographicTypes';
import { formatRaceMixShort } from '../simulation/demographics';
import type { DomainFiscalLedger } from '../simulation/economyTypes';
import { DEFAULT_MINING_RULES, type MiningRulesConfig } from '../simulation/miningTypes';
import { DemographicRulesSection } from './DemographicControls';
import { DomainFiscalLedgerSection } from './EconomyControls';
import type { MapInteractionMode } from './MapViewport';
import { MiningRulesSection } from './MiningControls';

interface DomainsPanelProps {
  activeResolution: HexResolutionMiles;
  overlayMode: HexOverlayMode;
  showDomainBorders: boolean;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  domainSummaries: ReadonlyMap<string, DomainSummary>;
  domainDemographics: ReadonlyMap<string, DomainDemographicSummary>;
  domainEconomies: ReadonlyMap<string, DomainFiscalLedger>;
  demographicRules: DemographicRulesConfig;
  miningRules?: MiningRulesConfig;
  settlements: readonly SettlementRecord[];
  activeDomainId: string | null;
  domainBrushShape: DomainBrushShape;
  autoEnableUncivilizedDomains: boolean;
  interactionMode: MapInteractionMode;
  selectedHexCount: number;
  canUndo: boolean;
  canRedo: boolean;
  onSelectDomain: (id: string | null) => void;
  onCreateDomain: (input: {
    name: string;
    kind: DomainKind;
    classification: DomainClassification;
    color: string;
  }) => void;
  onUpdateDomain: (id: string, patch: Partial<DomainRecord>) => void;
  onDeleteDomain: (id: string) => void;
  onFocusDomain: (id: string) => void;
  onSelectDomainHexes: (id: string) => void;
  onAssignSelectedHexesToDomain: (id: string) => void;
  onChangeDomainBrushShape: (shape: DomainBrushShape) => void;
  onToggleAutoEnableUncivilized: (enabled: boolean) => void;
  onToggleShowDomainBorders: (show: boolean) => void;
  onChangeOverlayMode: (mode: HexOverlayMode) => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onChangeDemographicRules: (next: DemographicRulesConfig) => void;
  onChangeMiningRules?: (next: MiningRulesConfig) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
}

export function DomainsPanel({
  activeResolution,
  overlayMode,
  showDomainBorders,
  domains,
  territories,
  domainSummaries,
  domainDemographics,
  domainEconomies,
  demographicRules,
  miningRules = DEFAULT_MINING_RULES,
  settlements,
  activeDomainId,
  domainBrushShape,
  autoEnableUncivilizedDomains,
  interactionMode,
  selectedHexCount,
  canUndo,
  canRedo,
  onSelectDomain,
  onCreateDomain,
  onUpdateDomain,
  onDeleteDomain,
  onFocusDomain,
  onSelectDomainHexes,
  onAssignSelectedHexesToDomain,
  onChangeDomainBrushShape,
  onToggleAutoEnableUncivilized,
  onToggleShowDomainBorders,
  onChangeOverlayMode,
  onChangeInteractionMode,
  onChangeDemographicRules,
  onChangeMiningRules,
  onFocusEntity,
  onUndo,
  onRedo,
  onClose,
}: DomainsPanelProps) {
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<DomainKind>('barony');
  const [newClassification, setNewClassification] =
    useState<DomainClassification>('civilized');
  const [newColor, setNewColor] = useState<string>(() => pickNextDomainColor(domains));
  const [searchQuery, setSearchQuery] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setNewColor(pickNextDomainColor(domains));
  }, [domains.length]);

  useEffect(() => {
    setConfirmDeleteId(null);
    setTagDraft('');
  }, [activeDomainId]);

  const activeDomain = useMemo(
    () => domains.find((d) => d.id === activeDomainId) ?? null,
    [domains, activeDomainId],
  );

  const activeSummary = activeDomain ? domainSummaries.get(activeDomain.id) ?? null : null;
  const activeDemo = activeDomain ? domainDemographics.get(activeDomain.id) ?? null : null;
  const activeEconomy = activeDomain ? domainEconomies.get(activeDomain.id) ?? null : null;

  const settlementById = useMemo(
    () => new Map(settlements.map((s) => [s.id, s])),
    [settlements],
  );

  const filteredDomains = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        getDomainKindDisplayLabel(d).toLowerCase().includes(q) ||
        d.classification.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [domains, searchQuery]);

  const totalPieces = territories.length;
  const totalHalfPieces = useMemo(
    () => territories.filter((t) => t.part.kind === 'half').length,
    [territories],
  );

  const handleCreateSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = newName.trim();
    if (!cleaned) return;
    onCreateDomain({
      name: cleaned,
      kind: newKind,
      classification: newClassification,
      color: newColor,
    });
    setNewName('');
  };

  const isPainting = interactionMode === 'paint-domain';
  const isErasing = interactionMode === 'erase-domain';

  return (
    <aside
      id="domains-panel"
      className="controls-drawer inspector-drawer"
      aria-label="Domains & Direct Political Ownership"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">Domains</h2>
          <p className="drawer-subtitle">
            {domains.length} domain{domains.length === 1 ? '' : 's'} · {totalPieces} territory
            piece{totalPieces === 1 ? '' : 's'}
            {totalHalfPieces > 0 ? ` (${totalHalfPieces} half-hex)` : ''}
          </p>
        </div>
        <div className="drawer-header-actions">
          <button
            type="button"
            className="btn btn-xs"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="btn btn-xs"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            Redo
          </button>
          <button
            id="close-domains-panel-btn"
            type="button"
            className="btn-dismiss"
            aria-label="Close domains panel"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </div>

      <div className="drawer-body">
        {/* Map Display Controls */}
        <section className="control-section">
          <div className="section-title-row">
            <h3 className="section-heading">Political Display</h3>
            <button
              id="switch-political-overlay-btn"
              type="button"
              className={`btn btn-xs${overlayMode === 'political' ? ' btn-toggled' : ''}`}
              onClick={() =>
                onChangeOverlayMode(overlayMode === 'political' ? 'terrain' : 'political')
              }
            >
              {overlayMode === 'political' ? 'Political Fill: On' : 'Use Political Fill'}
            </button>
          </div>
          <label className="checkbox-row">
            <input
              id="toggle-domain-borders-checkbox"
              type="checkbox"
              checked={showDomainBorders}
              onChange={(e) => onToggleShowDomainBorders(e.target.checked)}
            />
            <span>Show domain borders &amp; labels on all map overlays</span>
          </label>
        </section>

        {/* Create Domain Form */}
        <section className="control-section">
          <h3 className="section-heading">Create Domain</h3>
          <form className="domain-create-form" onSubmit={handleCreateSubmit}>
            <div className="input-inline">
              <input
                id="new-domain-name-input"
                type="text"
                className="text-input"
                placeholder="e.g. Barony of Arrat, Free City of Sloven Pass"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <input
                id="new-domain-color-input"
                type="color"
                className="color-input"
                aria-label="New domain color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
              />
            </div>

            <div className="grid-two-col">
              <label className="field-stack">
                <span className="field-label">Polity Type</span>
                <select
                  id="new-domain-kind-select"
                  className="select-input"
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as DomainKind)}
                >
                  {DOMAIN_KIND_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-stack">
                <span className="field-label">Classification</span>
                <select
                  id="new-domain-class-select"
                  className="select-input"
                  value={newClassification}
                  onChange={(e) =>
                    setNewClassification(e.target.value as DomainClassification)
                  }
                >
                  {DOMAIN_CLASSIFICATION_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              id="create-domain-btn"
              type="submit"
              className="btn btn-sm btn-primary"
              disabled={newName.trim().length === 0}
            >
              + Create Domain
            </button>
          </form>
        </section>

        {/* Domain Directory */}
        <section className="control-section">
          <div className="section-title-row">
            <h3 className="section-heading">Domains ({domains.length})</h3>
          </div>

          {domains.length >= 4 && (
            <input
              id="domain-search-input"
              type="search"
              className="text-input"
              placeholder="Filter domains by name, type, or tag…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          )}

          {filteredDomains.length === 0 ? (
            <p className="hint-text">
              {domains.length === 0
                ? 'No domains yet. Create a domain above, then paint full hexes or half-hexes onto the map.'
                : 'No domains match the current filter.'}
            </p>
          ) : (
            <div className="domain-list" role="list">
              {filteredDomains.map((domain) => {
                const summary = domainSummaries.get(domain.id);
                const demo = domainDemographics.get(domain.id);
                const isSelected = domain.id === activeDomainId;
                return (
                  <div
                    key={domain.id}
                    role="listitem"
                    className={`domain-list-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => onSelectDomain(domain.id)}
                  >
                    <span
                      className="domain-swatch"
                      style={{ backgroundColor: domain.color }}
                      aria-hidden="true"
                    />
                    <div className="domain-list-main">
                      <div className="domain-list-name">{domain.name}</div>
                      <div className="domain-list-meta">
                        <span>{getDomainKindDisplayLabel(domain)}</span>
                        <span>·</span>
                        <span>
                          {summary
                            ? `${summary.effectiveSixMileHexes.toFixed(2)} × 6-mi`
                            : '0 hexes'}
                        </span>
                        {demo && demo.totalFamilies > 0 && (
                          <>
                            <span>·</span>
                            <span>
                              {Math.round(demo.totalFamilies).toLocaleString()} fam
                              {demo.freedomMorale.moraleModifier !== null
                                ? ` (+${demo.freedomMorale.moraleModifier})`
                                : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs"
                      title="Focus map on this domain"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDomain(domain.id);
                        onFocusDomain(domain.id);
                      }}
                      disabled={!summary?.focusPoint}
                    >
                      Go
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Domain Editor & Territory Painting */}
        {activeDomain && activeSummary && (
          <>
            <section className="control-section domain-paint-section">
              <div className="section-title-row">
                <h3 className="section-heading">
                  Territory Assignment ({activeResolution}-mi Grid)
                </h3>
              </div>

              <div className="button-row">
                <button
                  id="paint-domain-territory-btn"
                  type="button"
                  className={`btn btn-sm${isPainting ? ' btn-toggled' : ' btn-primary'}`}
                  onClick={() =>
                    onChangeInteractionMode(isPainting ? 'select' : 'paint-domain')
                  }
                >
                  {isPainting ? 'Painting Territory…' : 'Paint Territory'}
                </button>
                <button
                  id="erase-domain-territory-btn"
                  type="button"
                  className={`btn btn-sm${isErasing ? ' btn-toggled' : ''}`}
                  onClick={() =>
                    onChangeInteractionMode(isErasing ? 'select' : 'erase-domain')
                  }
                >
                  {isErasing ? 'Erasing…' : 'Erase Territory'}
                </button>
              </div>

              <div className="field-stack">
                <span className="field-label">Brush Shape (Full or Half-Hex)</span>
                <div
                  className="brush-shape-group"
                  role="group"
                  aria-label="Territory brush shape"
                >
                  <button
                    id="domain-brush-full"
                    type="button"
                    className={`btn btn-xs${domainBrushShape === 'full' ? ' btn-toggled' : ''}`}
                    onClick={() => onChangeDomainBrushShape('full')}
                  >
                    Full Hex
                  </button>
                  {HEX_SPLIT_AXES.map((item) => (
                    <button
                      key={item.axis}
                      id={`domain-brush-${item.axis}`}
                      type="button"
                      className={`btn btn-xs${domainBrushShape === item.axis ? ' btn-toggled' : ''}`}
                      title={`Half-hex split: ${item.label}`}
                      onClick={() => onChangeDomainBrushShape(item.axis)}
                    >
                      {item.shortLabel}
                    </button>
                  ))}
                </div>
                <p className="hint-text">
                  {domainBrushShape === 'full'
                    ? 'Click or drag to assign full hexes. Painting onto a neighboring domain transfers ownership cleanly.'
                    : 'Hover either side of a hex to preview and assign an exact 50% half-hex. Painting onto another domain’s full hex splits it automatically; owning both halves merges back into a full hex.'}
                </p>
              </div>

              <label className="checkbox-row">
                <input
                  id="auto-enable-uncivilized-domains-checkbox"
                  type="checkbox"
                  checked={autoEnableUncivilizedDomains}
                  onChange={(e) => onToggleAutoEnableUncivilized(e.target.checked)}
                />
                <span>
                  Auto-enable domains on non-civilized hexes (for wilderness / orc realms)
                </span>
              </label>

              <div className="button-row">
                <button
                  id="assign-selected-hexes-domain-btn"
                  type="button"
                  className="btn btn-xs"
                  disabled={selectedHexCount === 0}
                  onClick={() => onAssignSelectedHexesToDomain(activeDomain.id)}
                >
                  Assign Selected ({selectedHexCount})
                </button>
                <button
                  id="select-domain-hexes-btn"
                  type="button"
                  className="btn btn-xs"
                  disabled={activeSummary.countsByResolution[activeResolution] === 0}
                  onClick={() => onSelectDomainHexes(activeDomain.id)}
                >
                  Select {activeResolution}-mi Hexes (
                  {activeSummary.countsByResolution[activeResolution]})
                </button>
              </div>
            </section>

            {/* Derived Summary */}
            <section className="control-section">
              <h3 className="section-heading">Direct Holdings Summary</h3>
              <dl className="summary-dl">
                <div className="summary-dl-row">
                  <dt>Effective Territory</dt>
                  <dd id="domain-summary-area">
                    {activeSummary.effectiveSixMileHexes.toFixed(2)} × 6-mi hexes (
                    {activeSummary.effectiveAreaSqMi.toFixed(1)} sq mi)
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Territory Pieces</dt>
                  <dd id="domain-summary-pieces">
                    {activeSummary.fullPieceCount} full · {activeSummary.halfPieceCount} half
                    <span className="muted-inline">
                      {' '}
                      (6m: {activeSummary.countsByResolution[6]}, 3m:{' '}
                      {activeSummary.countsByResolution[3]}, 1m:{' '}
                      {activeSummary.countsByResolution[1]})
                    </span>
                  </dd>
                </div>
                {activeSummary.carvedOutSixMileHexes > 1e-4 && (
                  <div className="summary-dl-row">
                    <dt>Finer Enclaves Carved</dt>
                    <dd>
                      −{activeSummary.carvedOutSixMileHexes.toFixed(3)} × 6-mi hexes
                    </dd>
                  </div>
                )}
                <div className="summary-dl-row">
                  <dt>Direct Settlements</dt>
                  <dd id="domain-summary-settlements">
                    {activeSummary.directSettlementIds.length} (
                    {activeSummary.directUrbanFamilies.toLocaleString()} urban fam)
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Direct Features</dt>
                  <dd>{activeSummary.directFeatureCount}</dd>
                </div>
              </dl>

              {activeSummary.directSettlementIds.length > 0 && (
                <div className="mini-entity-list">
                  {activeSummary.directSettlementIds.map((stlId) => {
                    const stl = settlementById.get(stlId);
                    if (!stl) return null;
                    return (
                      <button
                        key={stl.id}
                        type="button"
                        className="mini-entity-pill"
                        onClick={() => onFocusEntity({ kind: 'settlement', id: stl.id })}
                        title="Focus settlement on map"
                      >
                        <span>
                          {stl.name} [{getEffectiveMarketClass(stl)}]
                        </span>
                        <span className="muted-inline">
                          {stl.urbanFamilies.toLocaleString()} fam
                          {stl.domainIdOverride === activeDomain.id ? ' · override' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Stage 8: Aggregated Demographics, Serfdom, Church & Races */}
            {activeDemo && (
              <section id="domain-demographics-section" className="control-section">
                <div className="section-title-row">
                  <h3 className="section-heading">Demographics &amp; Freedom</h3>
                  <span
                    id="domain-freedom-badge"
                    className={`domain-pill ${
                      activeDemo.freedomMorale.moraleModifier === 2
                        ? 'domain-pill--enabled'
                        : activeDemo.freedomMorale.moraleModifier === 1
                          ? 'domain-pill--mixed'
                          : 'domain-pill--disabled'
                    }`}
                  >
                    {activeDemo.freedomMorale.moraleModifier === null
                      ? 'Morale: N/A'
                      : `Freedom +${activeDemo.freedomMorale.moraleModifier}`}
                  </span>
                </div>

                {activeDemo.warnings.length > 0 && (
                  <div className="demo-warning-box" role="alert">
                    {activeDemo.warnings.slice(0, 4).map((w, i) => (
                      <div key={i}>⚠ {w}</div>
                    ))}
                  </div>
                )}

                <dl className="summary-dl">
                  <div className="summary-dl-row">
                    <dt>Rural Families</dt>
                    <dd id="domain-demo-rural">
                      {Math.round(activeDemo.ruralFamilies * 10) / 10}
                    </dd>
                  </div>
                  {activeDemo.minerFamilies > 0 && (
                    <div className="summary-dl-row">
                      <dt>Miner Families</dt>
                      <dd id="domain-demo-miners">
                        {(Math.round(activeDemo.minerFamilies * 10) / 10).toLocaleString()}
                      </dd>
                    </div>
                  )}
                  <div className="summary-dl-row">
                    <dt>Urban Families</dt>
                    <dd id="domain-demo-urban">
                      {Math.round(activeDemo.urbanFamilies).toLocaleString()}
                    </dd>
                  </div>
                  <div className="summary-dl-row">
                    <dt>Total Families</dt>
                    <dd id="domain-demo-total">
                      <strong>
                        {(Math.round(activeDemo.totalFamilies * 10) / 10).toLocaleString()}
                      </strong>
                    </dd>
                  </div>
                  <div className="summary-dl-row">
                    <dt>Estimated Persons (×{demographicRules.personsPerFamily})</dt>
                    <dd id="domain-demo-persons">
                      ~{Math.round(activeDemo.estimatedTotalPersons).toLocaleString()}
                    </dd>
                  </div>
                  <div className="summary-dl-row">
                    <dt>Rural Cap Utilization</dt>
                    <dd id="domain-demo-cap">
                      {activeDemo.capUtilizationPct !== null
                        ? `${Math.round(activeDemo.capUtilizationPct)}% (${Math.round(
                            activeDemo.ruralCarryingCapacity,
                          ).toLocaleString()} cap)`
                        : `${Math.round(activeDemo.ruralCarryingCapacity).toLocaleString()} cap`}
                    </dd>
                  </div>
                  <div className="summary-dl-row">
                    <dt>Church Land Share</dt>
                    <dd id="domain-demo-church">
                      {(Math.round(activeDemo.churchFamilies * 10) / 10).toLocaleString()} fam (
                      {activeDemo.churchSharePct.toFixed(1)}%)
                    </dd>
                  </div>
                  <div className="summary-dl-row">
                    <dt>Racial Mix (Total)</dt>
                    <dd id="domain-demo-races">
                      {formatRaceMixShort(activeDemo.totalRaceComposition)}
                    </dd>
                  </div>
                </dl>

                {/* Pooled Serfdom Bar */}
                {activeDemo.ruralFamilies > 0 && (
                  <div className="stacked-bar" aria-label="Pooled serfdom distribution">
                    {SERFDOM_CATALOG.map((cat) => {
                      const pct =
                        (activeDemo.pooledSerfdom[cat.id] / activeDemo.ruralFamilies) * 100;
                      if (pct <= 0) return null;
                      return (
                        <span
                          key={cat.id}
                          className="stacked-bar-seg"
                          style={{ width: `${pct}%`, backgroundColor: cat.color }}
                          title={`${cat.label}: ${Math.round(activeDemo.pooledSerfdom[cat.id])} (${pct.toFixed(1)}%)`}
                        />
                      );
                    })}
                  </div>
                )}

                <div className="revenue-summary-box">
                  <div className="revenue-summary-row">
                    <span>Morale &amp; LV basis (pooled)</span>
                    <strong className="mono-value">
                      {activeDemo.freedomMorale.moraleModifier === null
                        ? 'Undefined (0 rural fam)'
                        : `+${activeDemo.freedomMorale.moraleModifier} (${(
                            (activeDemo.freedomMorale.averageFreedom ?? 0) * 100
                          ).toFixed(1)}%)`}
                    </strong>
                  </div>
                  <div className="revenue-formula">
                    {activeDemo.freedomMorale.formulaSummary}
                  </div>
                  {activeDemo.churchFamilies > 0 && (
                    <div className="revenue-formula">
                      Secular rev view: {Math.round(activeDemo.secularFamilies)} secular +{' '}
                      {Math.round(activeDemo.churchFamilies)} church as functional freeholders
                      (effective freeholders:{' '}
                      {Math.round(activeDemo.secularRevenueFreeholderEquiv.freeholder)}).
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Stage 10: Monthly Fiscal Ledger, Settings & Ecclesiastical Side-Readout */}
            <DomainFiscalLedgerSection
              domain={activeDomain}
              ledger={activeEconomy}
              onUpdateFiscal={(nextFiscal) =>
                onUpdateDomain(activeDomain.id, { fiscal: nextFiscal })
              }
            />

            {/* Domain Details Editor */}
            <section className="control-section">
              <div className="section-title-row">
                <h3 className="section-heading">Domain Details</h3>
                <span className="mono-badge">{activeDomain.id}</span>
              </div>

              <label className="field-stack">
                <span className="field-label">Name</span>
                <input
                  id="edit-domain-name-input"
                  type="text"
                  className="text-input"
                  value={activeDomain.name}
                  onChange={(e) =>
                    onUpdateDomain(activeDomain.id, { name: e.target.value })
                  }
                />
              </label>

              <div className="grid-two-col">
                <label className="field-stack">
                  <span className="field-label">Polity Type</span>
                  <select
                    id="edit-domain-kind-select"
                    className="select-input"
                    value={activeDomain.kind}
                    onChange={(e) =>
                      onUpdateDomain(activeDomain.id, {
                        kind: e.target.value as DomainKind,
                      })
                    }
                  >
                    {DOMAIN_KIND_CATALOG.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-stack">
                  <span className="field-label">Classification</span>
                  <select
                    id="edit-domain-class-select"
                    className="select-input"
                    value={activeDomain.classification}
                    onChange={(e) =>
                      onUpdateDomain(activeDomain.id, {
                        classification: e.target.value as DomainClassification,
                      })
                    }
                  >
                    {DOMAIN_CLASSIFICATION_CATALOG.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field-stack">
                <span className="field-label">Custom Title / Label (Optional)</span>
                <input
                  id="edit-domain-custom-kind-input"
                  type="text"
                  className="text-input"
                  placeholder="e.g. Margraviate, Prince-Bishopric, Imperial Free City"
                  value={activeDomain.customKindLabel}
                  onChange={(e) =>
                    onUpdateDomain(activeDomain.id, { customKindLabel: e.target.value })
                  }
                />
              </label>

              <div className="field-stack">
                <span className="field-label">Political Color</span>
                <div className="palette-row">
                  {DOMAIN_COLOR_PALETTE.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      className={`palette-swatch${
                        activeDomain.color.toLowerCase() === swatch.toLowerCase()
                          ? ' is-active'
                          : ''
                      }`}
                      style={{ backgroundColor: swatch }}
                      aria-label={`Set color ${swatch}`}
                      onClick={() => onUpdateDomain(activeDomain.id, { color: swatch })}
                    />
                  ))}
                  <input
                    id="edit-domain-color-input"
                    type="color"
                    className="color-input"
                    aria-label="Custom domain color"
                    value={activeDomain.color}
                    onChange={(e) =>
                      onUpdateDomain(activeDomain.id, { color: e.target.value })
                    }
                  />
                </div>
              </div>

              <label className="field-stack">
                <span className="field-label">Capital / Seat Settlement</span>
                <select
                  id="edit-domain-seat-select"
                  className="select-input"
                  value={activeDomain.seatSettlementId ?? ''}
                  onChange={(e) =>
                    onUpdateDomain(activeDomain.id, {
                      seatSettlementId: e.target.value || null,
                    })
                  }
                >
                  <option value="">None / Unassigned</option>
                  {settlements.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.urbanFamilies.toLocaleString()} fam)
                    </option>
                  ))}
                </select>
              </label>

              {/* Independent Domain-Level Dwarven Flag (distinct from per-mine Dwarven checkbox!) */}
              <label className="toggle-row" htmlFor="edit-domain-dwarven-checkbox">
                <span>
                  Dwarven Domain (BtA vault mining default · dedicated dwarven domain rules planned)
                </span>
                <input
                  id="edit-domain-dwarven-checkbox"
                  type="checkbox"
                  checked={Boolean(activeDomain.isDwarvenDomain)}
                  onChange={(e) =>
                    onUpdateDomain(activeDomain.id, {
                      isDwarvenDomain: e.target.checked,
                    })
                  }
                />
              </label>

              <div className="field-stack">
                <span className="field-label">Tags</span>
                {activeDomain.tags.length > 0 && (
                  <div className="tag-list">
                    {activeDomain.tags.map((tag) => (
                      <span key={tag} className="tag-chip">
                        {tag}
                        <button
                          type="button"
                          className="tag-remove"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() =>
                            onUpdateDomain(activeDomain.id, {
                              tags: activeDomain.tags.filter((t) => t !== tag),
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="input-inline">
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Add tags (comma-separated)"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && tagDraft.trim()) {
                        e.preventDefault();
                        onUpdateDomain(activeDomain.id, {
                          tags: [...activeDomain.tags, ...parseTagInput(tagDraft)],
                        });
                        setTagDraft('');
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={!tagDraft.trim()}
                    onClick={() => {
                      onUpdateDomain(activeDomain.id, {
                        tags: [...activeDomain.tags, ...parseTagInput(tagDraft)],
                      });
                      setTagDraft('');
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>

              <label className="field-stack">
                <span className="field-label">GM Notes</span>
                <textarea
                  id="edit-domain-notes-input"
                  className="notes-input"
                  rows={3}
                  placeholder="Direct holdings notes, charters, border treaties, special rights…"
                  value={activeDomain.notes}
                  onChange={(e) =>
                    onUpdateDomain(activeDomain.id, { notes: e.target.value })
                  }
                />
              </label>

              <div className="danger-row">
                {confirmDeleteId === activeDomain.id ? (
                  <div className="button-row">
                    <button
                      id="confirm-delete-domain-btn"
                      type="button"
                      className="btn btn-xs btn-danger"
                      onClick={() => {
                        onDeleteDomain(activeDomain.id);
                        setConfirmDeleteId(null);
                      }}
                    >
                      Confirm Delete Domain
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    id="delete-domain-btn"
                    type="button"
                    className="btn btn-xs btn-danger"
                    onClick={() => setConfirmDeleteId(activeDomain.id)}
                  >
                    Delete Domain
                  </button>
                )}
              </div>
            </section>
          </>
        )}

        <DemographicRulesSection
          rules={demographicRules}
          onChangeRules={onChangeDemographicRules}
        />

        {onChangeMiningRules && (
          <MiningRulesSection
            rules={miningRules}
            onChange={onChangeMiningRules}
          />
        )}
      </div>
    </aside>
  );
}
