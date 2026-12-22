import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceMode } from '../campaign/campaignClock';
import {
  normalizeTags,
  parseTagInput,
  type HexResolutionMiles,
} from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import type { SettlementScope } from './SettlementScope';
import { DomainSettlements } from './DomainSettlements';
import { useInspectorDraft } from './inspectorDrafts';
import type { HexOverlayMode, WorldEntityRef } from '../map/canvasRenderer';
import {
  DOMAIN_CLASSIFICATION_CATALOG,
  DOMAIN_COLOR_PALETTE,
  DOMAIN_KIND_CATALOG,
  HEX_SPLIT_AXES,
  getDomainMapCached,
  getDomainKindDisplayLabel,
  getEffectiveDomainClassification,
  getEffectiveDomainType,
  pickNextDomainColor,
  type DomainBrushShape,
  type DomainClassification,
  type DomainKind,
  type DomainRecord,
  type DomainSummary,
  type DomainTerritoryPiece,
  type TerritoryTarget,
} from '../politics/domains';
import {
  CHARACTER_ALIGNMENTS,
  DEFAULT_POLITICS_RULES,
  DOMAIN_TYPE_BY_ID,
  DOMAIN_TYPE_CATALOG,
  NOBLE_TITLE_TIER_CATALOG,
  VASSALAGE_RELATIONSHIPS,
  createDefaultDomainSenateConfig,
  createDefaultDwarvenVaultConfig,
  getVassalageRelationshipBaseLoyalty,
  sanitizeDwarvenVaultConfig,
  type CharacterAlignment,
  type DomainType,
  type DwarvenVaultConfig,
  type NobleTitleTier,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
  type TributeMode,
  type VassalageRelationship,
} from '../politics/politicsTypes';
import {
  type DomainBaseMoraleBreakdown,
  getNobleTitleLabel,
  wouldCreateVassalCycle,
  type FeudalRealmNetwork,
} from '../politics/rulers';
import {
  SERFDOM_CATALOG,
  type DemographicRulesConfig,
  type DomainDemographicSummary,
} from '../simulation/demographicTypes';
import { formatRaceMixShort } from '../simulation/demographics';
import type { DomainFiscalLedger } from '../simulation/economyTypes';
import type { DomainBigBrushRequest } from '../simulation/domainBigBrush';
import {
  DEFAULT_MINING_RULES,
  type MineRecord,
  type MiningRulesConfig,
} from '../simulation/miningTypes';
import {
  MORALE_LEVEL_CATALOG,
  clampMoraleScore,
  getMoraleLevelMeta,
} from '../simulation/moraleSimulation';
import type { MultiscaleHexLayers } from '../campaign/hexData';
import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import { DomainOverview } from './DomainOverview';
import { LandTransfer } from './LandTransfer';
import { DomainBigBrushControls } from './DomainBigBrushControls';
import { DraftNumberInput } from './DraftNumberInput';
import { DomainFiscalLedgerSection } from './EconomyControls';
import type { MapInteractionMode } from './MapViewport';
import type { SectionRequest } from './workspaceNavigation';
import { SectionNav } from './SectionNav';
import { DomainSenateSection } from './SenateControls';

interface DomainsPanelProps {
  sectionRequest?: SectionRequest;
  baseMoralePreview: DomainBaseMoraleBreakdown | null;
  activeResolution: HexResolutionMiles;
  overlayMode: HexOverlayMode;
  showDomainBorders: boolean;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  rulers?: readonly RulerCharacterRecord[];
  realmNetwork?: FeudalRealmNetwork;
  politicsRules?: PoliticsRulesConfig;
  currentCampaignYear?: number;
  workspaceMode?: WorkspaceMode;
  domainSummaries: ReadonlyMap<string, DomainSummary>;
  domainDemographics: ReadonlyMap<string, DomainDemographicSummary>;
  domainEconomies: ReadonlyMap<string, DomainFiscalLedger>;
  demographicRules: DemographicRulesConfig;
  miningRules?: MiningRulesConfig;
  settlements: readonly SettlementRecord[];
  hexLayers?: MultiscaleHexLayers;
  baseConfig?: HexGridConfig;
  calibration?: ScaleCalibration;
  mines?: readonly MineRecord[];
  activeDomainId: string | null;
  domainBrushShape: DomainBrushShape;
  autoEnableUncivilizedDomains: boolean;
  interactionMode: MapInteractionMode;
  selectedCoords: readonly AxialCoord[];
  canUndo: boolean;
  canRedo: boolean;
  onSelectDomain: (id: string | null) => void;
  onCreateDomain: (input: {
    name: string;
    kind: DomainKind;
    classification: DomainClassification;
    color: string;
    liegeDomainId?: string;
  }) => void;
  onUpdateDomain: (id: string, patch: Partial<DomainRecord>) => void;
  onLockRealmVassalTributes?: (overlordDomainId: string) => void;
  onDeleteDomain: (id: string) => void;
  onFocusDomain: (id: string) => void;
  onFocusRealm: (id: string) => void;
  onTransferLand: (id: string, targets: TerritoryTarget[]) => void;
  onSelectDomainHexes: (id: string) => void;
  onAssignSelectedHexesToDomain: (id: string) => void;
  onApplyDomainBigBrush?: (request: DomainBigBrushRequest) => void;
  onChangeDomainBrushShape: (shape: DomainBrushShape) => void;
  onToggleAutoEnableUncivilized: (enabled: boolean) => void;
  onToggleShowDomainBorders: (show: boolean) => void;
  onChangeOverlayMode: (mode: HexOverlayMode) => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onOpenRulersDrawer?: (rulerId?: string | null) => void;
  onOpenRoster: (scope: SettlementScope) => void;
  onInspect: (ref: WorldEntityRef) => void;
  onSetSeat: (domainId: string, seatId: string | null) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
}

export const DomainsPanel = memo(function DomainsPanel({
  sectionRequest,
  baseMoralePreview,
  activeResolution,
  overlayMode,
  showDomainBorders,
  domains,
  territories,
  rulers = [],
  realmNetwork,
  politicsRules = DEFAULT_POLITICS_RULES,
  currentCampaignYear,
  workspaceMode = 'generative',
  domainSummaries,
  domainDemographics,
  domainEconomies,
  demographicRules,
  miningRules = DEFAULT_MINING_RULES,
  settlements,
  hexLayers,
  baseConfig,
  calibration,
  mines = [],
  activeDomainId,
  domainBrushShape,
  autoEnableUncivilizedDomains,
  interactionMode,
  selectedCoords,
  canUndo,
  canRedo,
  onSelectDomain,
  onCreateDomain,
  onUpdateDomain,
  onLockRealmVassalTributes,
  onDeleteDomain,
  onFocusDomain,
  onFocusRealm,
  onTransferLand,
  onSelectDomainHexes,
  onAssignSelectedHexesToDomain,
  onApplyDomainBigBrush,
  onChangeDomainBrushShape,
  onToggleAutoEnableUncivilized,
  onToggleShowDomainBorders,
  onChangeOverlayMode,
  onChangeInteractionMode,
  onOpenRulersDrawer,
  onFocusEntity,
  onOpenRoster,
  onInspect,
  onSetSeat,
  onUndo,
  onRedo,
  onClose,
}: DomainsPanelProps) {
  const [newName, setNewName] = useInspectorDraft('domainName', '');
  const [newLiegeId, setNewLiegeId] = useInspectorDraft('domainLiege', '');
  const newNameRef = useRef<HTMLInputElement>(null);
  const [newKind, setNewKind] = useInspectorDraft('domainKind', 'barony');
  const [newClassification, setNewClassification] =
    useInspectorDraft('domainClassification', 'civilized');
  const [newColor, setNewColor] = useInspectorDraft('domainColor', () => pickNextDomainColor(domains));
  const [searchQuery, setSearchQuery] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [allowTypeOverride, setAllowTypeOverride] = useState(false);
  const [brushState, setBrushState] = useState<'unused' | 'open' | 'hidden'>('unused');
  const showBigBrush = brushState === 'open';

  const prevDomainCountRef = useRef(domains.length);
  useEffect(() => {
    if (prevDomainCountRef.current !== domains.length) {
      prevDomainCountRef.current = domains.length;
      setNewColor(pickNextDomainColor(domains));
    }
  }, [domains, setNewColor]);

  useEffect(() => {
    setConfirmDeleteId(null);
    setTagDraft('');
    setAllowTypeOverride(false);
  }, [activeDomainId]);

  const byId = getDomainMapCached(domains);
  const activeDomain = activeDomainId ? byId.get(activeDomainId) : undefined;
  const liegeId = activeDomain && realmNetwork?.byDomainId.get(activeDomain.id)?.liegeDomainId;
  const liege = liegeId ? byId.get(liegeId) : undefined;
  const missingLiege = !!newLiegeId && !byId.has(newLiegeId);
  const selectedHexCount = selectedCoords.length;

  const activeSummary = activeDomain ? domainSummaries.get(activeDomain.id) ?? null : null;
  const brushRequest = sectionRequest?.section === 'domain-big-brush-panel' ||
    sectionRequest?.section === 'big-brush-composition' ? sectionRequest : undefined;
  useLayoutEffect(() => {
    if (brushRequest) setBrushState('open');
  }, [brushRequest]);
  const activeDemo = activeDomain ? domainDemographics.get(activeDomain.id) ?? null : null;
  const activeEconomy = activeDomain ? domainEconomies.get(activeDomain.id) ?? null : null;

  const filteredDomains = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        getDomainKindDisplayLabel(d).toLowerCase().includes(q) ||
        getEffectiveDomainClassification(d).toLowerCase().includes(q) ||
        d.classification.toLowerCase().includes(q) ||
        DOMAIN_TYPE_BY_ID[getEffectiveDomainType(d)].label.toLowerCase().includes(q) ||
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
    if (!cleaned || missingLiege) return;
    onCreateDomain({
      name: cleaned,
      kind: newKind,
      classification: newClassification,
      color: newColor,
      liegeDomainId: newLiegeId || undefined,
    });
    setNewName('');
    setNewLiegeId('');
  };

  const isPainting = interactionMode === 'paint-domain';
  const isErasing = interactionMode === 'erase-domain';
  const assignSelected = activeDomain && (
    <button
      id="assign-selected-hexes-domain-btn"
      type="button"
      className="btn btn-xs"
      disabled={!selectedHexCount}
      onClick={() => onAssignSelectedHexesToDomain(activeDomain.id)}
    >
      Assign Selected ({selectedHexCount})
    </button>
  );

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

      <SectionNav label="Domain sections" request={brushRequest && !showBigBrush ? undefined : sectionRequest} items={[
        activeDomain && realmNetwork && ['domain-overview-section', 'Overview'],
        activeDomain && activeDemo && ['domain-demographics-section', 'Population'],
        activeDomain && activeEconomy && ['domain-fiscal-ledger-section', 'Economy'],
        activeDomain && ['domain-politics-section', 'Politics'],
        activeDomain && ['domain-morale-section', 'Morale'],
        activeDomain && ['domain-settlements-section', 'Seats'],
        liege && ['domain-transfer-section', 'Transfer'],
        activeDomain && ['domain-territory-section', 'Paint'],
        ['domain-create-section', 'Create'],
        ['domain-directory-section', 'Directory'],
        ['domain-display-section', 'Map'],
      ]} />
      <div className="drawer-body">
        {activeDomain && realmNetwork && (
          <DomainOverview
            domain={activeDomain}
            overlay={overlayMode}
            byId={byId}
            network={realmNetwork}
            demographics={domainDemographics}
            rulers={rulers}
            onOpenRuler={onOpenRulersDrawer}
            onSelect={onSelectDomain}
            onShowDirect={() => onChangeOverlayMode('political')}
            onShowRealm={() => {
              const root = realmNetwork.byDomainId.get(activeDomain.id)?.sovereignDomainId;
              if (root) onSelectDomain(root);
              onChangeOverlayMode('political_realms');
            }}
            onFocusRealm={onFocusRealm}
          />
        )}

        {activeDomain && !liege && selectedHexCount > 0 && (
          <section className="control-section">
            {assignSelected}
            <p className="field-hint">
              Assign full {activeResolution}-mile hexes directly to {activeDomain.name}.
              This can replace other owners, including vassals.
            </p>
          </section>
        )}

        {activeDomain && liege && hexLayers && baseConfig && calibration && (
          <LandTransfer
            key={JSON.stringify([activeDomain.id, liege.id, activeResolution])}
            vassal={activeDomain}
            liege={liege}
            domains={domains}
            territories={territories}
            layers={hexLayers}
            grid={baseConfig}
            calibration={calibration}
            coords={selectedCoords}
            resolution={activeResolution}
            onAssign={onTransferLand}
            onBrushSelection={() => onChangeInteractionMode('paint-select')}
          />
        )}

        {activeDomain && activeSummary && (
          <DomainSettlements
            key={activeDomain.id}
            domain={activeDomain}
            summary={activeSummary}
            settlements={settlements}
            onSetSeat={onSetSeat}
            onRoster={onOpenRoster}
            onInspect={onInspect}
            onFocus={onFocusEntity}
          />
        )}

        {/* Create Domain Form */}
        <section id="domain-create-section" className="control-section">
          <div className="section-title-row">
            <h3 className="section-heading">Create domain</h3>
            {activeDomain && (
              <button type="button" className="btn btn-sm" onClick={() => {
                setNewLiegeId(activeDomain.id);
                newNameRef.current?.focus();
              }}>
                New vassal
              </button>
            )}
          </div>
          <form className="domain-create-form" onSubmit={handleCreateSubmit}>
            <label className="field-stack">
              <span className="field-label">Liege for new domain</span>
              <select id="new-domain-liege" className="select-input"
                value={newLiegeId} onChange={(event) => setNewLiegeId(event.target.value)}>
                <option value="">Sovereign · no liege</option>
                {missingLiege && <option value={newLiegeId} disabled>Liege removed · choose another</option>}
                {domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <div className="input-inline">
              <input
                id="new-domain-name-input"
                ref={newNameRef}
                aria-label="New domain name"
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
              disabled={newName.trim().length === 0 || missingLiege}
            >
              {newLiegeId ? 'Create vassal' : 'Create sovereign domain'}
            </button>
          </form>
        </section>

        {/* Map Display Controls */}
        <section id="domain-display-section" className="control-section">
          <div className="section-title-row">
            <h3 className="section-heading">Political Map Modes</h3>
            {onOpenRulersDrawer && (
              <button
                id="domains-open-rulers-btn"
                type="button"
                className="btn btn-xs"
                onClick={() => onOpenRulersDrawer(activeDomain?.rulerId ?? null)}
              >
                Rulers ({rulers.length})
              </button>
            )}
          </div>
          <div className="action-row" style={{ marginBottom: 6 }}>
            {(
              [
                ['political', 'Direct'],
                ['political_realms', 'Realms'],
                ['political_rulers', 'Rulers'],
                ['political_domain_types', 'Types'],
                ['territory_classification', 'Class'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                id={mode === 'political' ? 'switch-political-overlay-btn' : `switch-${mode}-btn`}
                type="button"
                className={`btn btn-xs${overlayMode === mode ? ' btn-toggled' : ''}`}
                aria-pressed={overlayMode === mode}
                onClick={() =>
                  onChangeOverlayMode(overlayMode === mode ? 'terrain' : mode)
                }
              >
                {label}
              </button>
            ))}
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

        {/* Domain Directory */}
        <section id="domain-directory-section" className="control-section">
          <div className="section-title-row">
            <h3 className="section-heading">Domains ({domains.length})</h3>
          </div>

          {(domains.length >= 4 || searchQuery.length > 0) && (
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
                  >
                    <button
                      type="button"
                      className="domain-list-select-btn"
                      aria-pressed={isSelected}
                      onClick={() => onSelectDomain(domain.id)}
                    >
                      <span
                        className="domain-swatch"
                        style={{ backgroundColor: domain.color }}
                        aria-hidden="true"
                      />
                      <span className="domain-list-main">
                        <span className="domain-list-name">{domain.name}</span>
                        <span className="domain-list-meta">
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
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      title="Focus map on this domain"
                      onClick={() => {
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
        {activeDomain && activeSummary && baseMoralePreview && (
          <>
            <section id="domain-territory-section" className="control-section domain-paint-section">
              <div className="section-title-row">
                <h3 className="section-heading">
                  Unrestricted assignment ({activeResolution}-mi)
                </h3>
              </div>

              <p className="field-hint">
                These tools can replace other owners. Erase unclaims land, even for vassals.
              </p>
              <div className="button-row">
                <button
                  id="paint-domain-territory-btn"
                  type="button"
                  className={`btn btn-sm${isPainting ? ' btn-toggled' : ' btn-primary'}`}
                  aria-pressed={isPainting}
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
                  aria-pressed={isErasing}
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
                    aria-pressed={domainBrushShape === 'full'}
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
                      aria-pressed={domainBrushShape === item.axis}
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
                  Auto-enable domains when assigning disabled hexes
                </span>
              </label>

              <div className="button-row">
                {(liege || !selectedHexCount) && assignSelected}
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
            </section>

            {/* Stage 8: Aggregated Demographics, Serfdom, Church & Races */}
            {activeDemo && (
              <section id="domain-demographics-section" className="control-section">
                <div className="section-title-row">
                  <h3 className="section-heading">Direct population · {activeDomain.name}</h3>
                  <div className="section-header-badges">
                    {hexLayers && baseConfig && calibration && onApplyDomainBigBrush && (
                      <button
                        id="toggle-domain-big-brush-btn"
                        type="button"
                        className={`btn btn-xs${showBigBrush ? ' btn-toggled' : ''}`}
                        aria-expanded={showBigBrush}
                        onClick={() => setBrushState(showBigBrush ? 'hidden' : 'open')}
                        title="Plan changes to direct holdings and settlements"
                      >
                        {showBigBrush ? 'Hide Big Brush' : 'Open Big Brush'}
                      </button>
                    )}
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
                </div>

                <p className="field-hint">
                  These figures cover direct holdings. To plan a realm total, edit each vassal separately.
                </p>
                {brushState !== 'unused' && hexLayers && baseConfig && calibration && onApplyDomainBigBrush && (
                  <div hidden={!showBigBrush}>
                    <DomainBigBrushControls
                      key={activeDomain.id}
                      domain={activeDomain}
                      activeDemo={activeDemo}
                      domains={domains}
                      territories={territories}
                      settlements={settlements}
                      hexLayers={hexLayers}
                      baseConfig={baseConfig}
                      calibration={calibration}
                      demographicRules={demographicRules}
                      mines={mines}
                      miningRules={miningRules}
                      onApplyBigBrush={onApplyDomainBigBrush}
                      onFocusEntity={onFocusEntity}
                    />
                  </div>
                )}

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
                      {(Math.round(activeDemo.ruralFamilies * 10) / 10).toLocaleString()}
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
                  {(activeDemo.piltgarinFamilies ?? 0) > 0 && (
                    <div className="summary-dl-row">
                      <dt>Piltgarin Families (BtA)</dt>
                      <dd id="domain-demo-piltgarin">
                        {Math.round(activeDemo.piltgarinFamilies ?? 0).toLocaleString()}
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
            <section id="domain-politics-section" className="control-section">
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

                {(() => {
                  const isBarbarian = getEffectiveDomainType(activeDomain) === 'barbarian';
                  const effectiveClass = getEffectiveDomainClassification(activeDomain);
                  return (
                    <label className="field-stack">
                      <span className="field-label">Classification</span>
                      <select
                        id="edit-domain-class-select"
                        className="select-input"
                        value={effectiveClass}
                        disabled={isBarbarian}
                        onChange={(e) => {
                          if (isBarbarian) return;
                          onUpdateDomain(activeDomain.id, {
                            classification: e.target.value as DomainClassification,
                          });
                        }}
                      >
                        {DOMAIN_CLASSIFICATION_CATALOG.map((item) => (
                          <option
                            key={item.id}
                            value={item.id}
                            disabled={isBarbarian && item.id !== 'outlands'}
                          >
                            {item.label}
                          </option>
                        ))}
                      </select>
                      {isBarbarian && (
                        <span className="field-hint" id="edit-domain-class-barbarian-hint">
                          Barbarian Clanholds are always Outlands (RR p. 353).
                          {activeDomain.classification !== 'outlands'
                            ? ` Stored tag "${activeDomain.classification}" can be cleaned via Territory Class → Fix tags.`
                            : ''}
                        </span>
                      )}
                    </label>
                  );
                })()}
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

              {/* Stage 7: ACKS II Domain Type (RR pp. 353–355) & Synced Dwarven Flag */}
              {(() => {
                const effDomainType = getEffectiveDomainType(activeDomain);
                const dtMeta = DOMAIN_TYPE_BY_ID[effDomainType];
                const activeRealmNode = realmNetwork?.byDomainId.get(activeDomain.id) ?? null;
                const activeRulerObj = activeDomain.rulerId
                  ? rulers.find((r) => r.id === activeDomain.rulerId) ?? null
                  : null;
                const activeLiegeObj = activeDomain.liegeDomainId
                  ? domains.find((d) => d.id === activeDomain.liegeDomainId) ?? null
                  : null;
                const validLiegeCandidates = domains.filter(
                  (d) =>
                    d.id !== activeDomain.id &&
                    !wouldCreateVassalCycle(domains, activeDomain.id, d.id),
                );
                const isCampaignMode = workspaceMode === 'campaign';
                const transitionalYearsElapsed =
                  effDomainType === 'transitional' &&
                  typeof activeDomain.transitionalStartedYear === 'number' &&
                  typeof currentCampaignYear === 'number'
                    ? currentCampaignYear - activeDomain.transitionalStartedYear
                    : null;
                const canConvertTransitionalToRegular =
                  transitionalYearsElapsed !== null && transitionalYearsElapsed >= 20;
                const enforceTransitionalRules =
                  isCampaignMode && effDomainType === 'transitional' && !allowTypeOverride;

                return (
                  <>
                    <label className="field-stack">
                      <span className="field-label">ACKS II Domain Type (RR pp. 353–355)</span>
                      <select
                        id="edit-domain-type-select"
                        className="select-input"
                        value={effDomainType}
                        onChange={(e) => {
                          const nextType = e.target.value as DomainType;
                          if (enforceTransitionalRules) {
                            if (nextType === 'barbarian') return;
                            if (nextType === 'regular' && !canConvertTransitionalToRegular) return;
                          }
                          onUpdateDomain(activeDomain.id, {
                            domainType: nextType,
                            isDwarvenDomain: nextType === 'dwarven' ? true : undefined,
                            ...(nextType === 'barbarian' ? { classification: 'outlands' } : {}),
                            ...(nextType === 'transitional'
                              ? activeDomain.transitionalStartedYear == null &&
                                typeof currentCampaignYear === 'number'
                                ? { transitionalStartedYear: currentCampaignYear }
                                : {}
                              : { transitionalStartedYear: null }),
                          });
                        }}
                      >
                        {DOMAIN_TYPE_CATALOG.map((dt) => {
                          const optionDisabled =
                            enforceTransitionalRules &&
                            (dt.id === 'barbarian' ||
                              (dt.id === 'regular' && !canConvertTransitionalToRegular));
                          return (
                            <option key={dt.id} value={dt.id} disabled={optionDisabled}>
                              {dt.label} ({dt.sourceRef})
                              {optionDisabled
                                ? dt.id === 'barbarian'
                                  ? ' — irrevocable decree'
                                  : ' — requires 20 yrs'
                                : ''}
                            </option>
                          );
                        })}
                      </select>
                      <span className="field-hint">{dtMeta.summary}</span>
                    </label>

                    {effDomainType === 'transitional' && (
                      <div className="lv-summary-box" id="domain-transitional-box">
                        <div className="revenue-summary-row">
                          <strong>Transitional Period Tracker (RR p. 354)</strong>
                          {transitionalYearsElapsed !== null && (
                            <span
                              className={`domain-pill ${
                                canConvertTransitionalToRegular
                                  ? 'domain-pill--enabled'
                                  : 'domain-pill--mixed'
                              }`}
                            >
                              {Math.max(0, transitionalYearsElapsed)} / 20 yrs
                            </span>
                          )}
                        </div>
                        <label className="field-stack" style={{ marginTop: 4 }}>
                          <span className="field-label">
                            Decree Year (20 yrs required to convert to Regular Domain)
                          </span>
                          <input
                            id="edit-domain-transitional-year"
                            type="number"
                            className="num-input"
                            placeholder="e.g. 1028"
                            value={activeDomain.transitionalStartedYear ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateDomain(activeDomain.id, {
                                  transitionalStartedYear: null,
                                });
                                return;
                              }
                              const parsed = Number.parseInt(raw, 10);
                              if (Number.isFinite(parsed)) {
                                onUpdateDomain(activeDomain.id, {
                                  transitionalStartedYear: parsed,
                                });
                              }
                            }}
                          />
                        </label>
                        <div className="revenue-summary-row" style={{ marginTop: 6 }}>
                          <button
                            id="convert-transitional-to-regular-btn"
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={!canConvertTransitionalToRegular}
                            onClick={() =>
                              onUpdateDomain(activeDomain.id, {
                                domainType: 'regular',
                                transitionalStartedYear: null,
                              })
                            }
                          >
                            Convert to Regular Domain
                          </button>
                          <span className="field-hint" style={{ margin: 0 }}>
                            {canConvertTransitionalToRegular
                              ? '20-year period complete — eligible to convert.'
                              : transitionalYearsElapsed !== null
                                ? `${Math.max(1, 20 - transitionalYearsElapsed)} yr(s) remaining.`
                                : 'Set Decree Year to track 20-year eligibility.'}
                          </span>
                        </div>
                        {isCampaignMode && (
                          <label
                            className="toggle-row"
                            htmlFor="edit-domain-type-gm-override"
                            style={{ marginTop: 6 }}
                          >
                            <span>GM override type restrictions (worldbuilding correction)</span>
                            <input
                              id="edit-domain-type-gm-override"
                              type="checkbox"
                              checked={allowTypeOverride}
                              onChange={(e) => setAllowTypeOverride(e.target.checked)}
                            />
                          </label>
                        )}
                      </div>
                    )}

                    {effDomainType === 'dwarven' &&
                      (() => {
                        const vaultCfg: DwarvenVaultConfig = {
                          ...createDefaultDwarvenVaultConfig(),
                          ...(activeDomain.dwarvenVault ?? {}),
                        };
                        const vault = activeEconomy?.dwarvenVaultSummary ?? null;
                        const patchVault = (partial: Partial<DwarvenVaultConfig>) => {
                          const next = sanitizeDwarvenVaultConfig({ ...vaultCfg, ...partial });
                          onUpdateDomain(activeDomain.id, { dwarvenVault: next });
                        };
                        return (
                          <div className="lv-summary-box" id="domain-dwarven-vault-box">
                            <div className="revenue-summary-row">
                              <strong>Dwarven Vault (RR pp. 341, 354–355; BtA Ch. 7–9)</strong>
                              {vault && (
                                <span
                                  className={`domain-pill ${
                                    vault.needToFeedShortfall > 0
                                      ? 'domain-pill--danger'
                                      : vault.needToFeedWaived
                                        ? 'domain-pill--mixed'
                                        : 'domain-pill--enabled'
                                  }`}
                                >
                                  {vault.needToFeedShortfall > 0
                                    ? `Food −${Math.round(vault.needToFeedShortfall)}`
                                    : vault.needToFeedWaived
                                      ? 'Food Waived'
                                      : 'Food Balanced'}
                                </span>
                              )}
                            </div>

                            <div className="two-col-inputs" style={{ marginTop: 6 }}>
                              <label className="field-stack">
                                <span className="field-label">
                                  Piltgarin mushroom fam (LV {vaultCfg.experimentalMycoculture ? 5 : 4} gp)
                                </span>
                                <input
                                  id="edit-vault-piltgarin-input"
                                  type="number"
                                  min={0}
                                  step={10}
                                  className="num-input"
                                  value={vaultCfg.piltgarinFamilies}
                                  onChange={(e) => {
                                    const parsed = Number.parseInt(e.target.value || '0', 10);
                                    if (Number.isFinite(parsed)) {
                                      patchVault({ piltgarinFamilies: Math.max(0, parsed) });
                                    }
                                  }}
                                />
                              </label>
                              <label className="field-stack">
                                <span className="field-label">
                                  Forest hexes override (auto:{' '}
                                  {vault?.autoDetectedForestHexes ?? 0})
                                </span>
                                <input
                                  id="edit-vault-forest-override"
                                  type="number"
                                  min={0}
                                  step={1}
                                  placeholder="Auto"
                                  className="num-input"
                                  value={vaultCfg.qualifyingForestHexesOverride ?? ''}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    if (!raw) {
                                      patchVault({ qualifyingForestHexesOverride: null });
                                      return;
                                    }
                                    const parsed = Number.parseInt(raw, 10);
                                    if (Number.isFinite(parsed)) {
                                      patchVault({
                                        qualifyingForestHexesOverride: Math.max(0, parsed),
                                      });
                                    }
                                  }}
                                />
                              </label>
                            </div>

                            {vault && (
                              <span className="field-hint">
                                Piltgarin timber cap: {vault.piltgarinCap.toLocaleString()} farms (
                                {vault.qualifyingForestHexes} forest hexes × 300, BtA p. 227) ·
                                Need to Feed: {Math.round(vault.needToFeedDemand).toLocaleString()}{' '}
                                urban+mining vs.{' '}
                                {Math.round(vault.needToFeedSupply).toLocaleString()} peasant +
                                4×piltgarin.
                              </span>
                            )}

                            <label
                              className="toggle-row"
                              htmlFor="edit-vault-experimental-toggle"
                              style={{ marginTop: 4 }}
                            >
                              <span>
                                Experimental Mycoculture (+1 gp LV, −1 Base Morale, BtA p. 230)
                              </span>
                              <input
                                id="edit-vault-experimental-toggle"
                                type="checkbox"
                                checked={vaultCfg.experimentalMycoculture}
                                onChange={(e) =>
                                  patchVault({ experimentalMycoculture: e.target.checked })
                                }
                              />
                            </label>

                            <label
                              className="toggle-row"
                              htmlFor="edit-vault-food-trade-toggle"
                              style={{ marginTop: 4 }}
                            >
                              <span>Non-dwarven food trade route (waives Need to Feed, BtA p. 194)</span>
                              <input
                                id="edit-vault-food-trade-toggle"
                                type="checkbox"
                                checked={vaultCfg.hasNonDwarvenFoodTradeRoute}
                                onChange={(e) =>
                                  patchVault({ hasNonDwarvenFoodTradeRoute: e.target.checked })
                                }
                              />
                            </label>

                            <label className="field-stack" style={{ marginTop: 6 }}>
                              <span className="field-label">
                                Above-ground stronghold value gp (≤ 25% of total
                                {vault && vault.totalStrongholdValueGp > 0
                                  ? ` · now ${vault.aboveGroundSharePct.toFixed(1)}%`
                                  : ''}
                                )
                              </span>
                              <input
                                id="edit-vault-aboveground-input"
                                type="number"
                                min={0}
                                step={1000}
                                className="num-input"
                                value={vaultCfg.aboveGroundStrongholdValueGp}
                                onChange={(e) => {
                                  const parsed = Number.parseInt(e.target.value || '0', 10);
                                  if (Number.isFinite(parsed)) {
                                    patchVault({
                                      aboveGroundStrongholdValueGp: Math.max(0, parsed),
                                    });
                                  }
                                }}
                              />
                            </label>

                            <label
                              className="toggle-row"
                              htmlFor="edit-vault-nondwarven-garrison-toggle"
                              style={{ marginTop: 4 }}
                            >
                              <span>Non-dwarven garrison troops (0 gp morale credit, RR p. 355)</span>
                              <input
                                id="edit-vault-nondwarven-garrison-toggle"
                                type="checkbox"
                                checked={vaultCfg.hasNonDwarvenGarrison}
                                onChange={(e) =>
                                  patchVault({ hasNonDwarvenGarrison: e.target.checked })
                                }
                              />
                            </label>

                            {!activeDomain.senate?.enabled && vault && (
                              <div className="revenue-summary-row" style={{ marginTop: 6 }}>
                                <button
                                  id="enable-vault-eldermoot-btn"
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() =>
                                    onUpdateDomain(activeDomain.id, {
                                      senate: {
                                        ...createDefaultDomainSenateConfig(
                                          `${activeDomain.name} Eldermoot`,
                                        ),
                                        enabled: true,
                                        totalSeats: vault.eldermootBenchmark.suggestedSeats,
                                      },
                                    })
                                  }
                                >
                                  Enable Eldermoot ({vault.eldermootBenchmark.suggestedSeats} seats,
                                  BtA p. 195)
                                </button>
                                <span className="field-hint" style={{ margin: 0 }}>
                                  {vault.eldermootBenchmark.diceFormula} ({vault.eldermootBenchmark.minSeats}–
                                  {vault.eldermootBenchmark.maxSeats})
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                    {effDomainType === 'elven' && (
                      <div className="lv-summary-box" id="domain-elven-fastness-box">
                        <div className="revenue-summary-row">
                          <strong>Elven Fastness (RR pp. 341, 355; JJ p. 121)</strong>
                          <span
                            className={`domain-pill ${
                              activeDomain.hasNonElvenGarrison ||
                              (activeRulerObj != null && activeRulerObj.race !== 'elf')
                                ? 'domain-pill--danger'
                                : 'domain-pill--enabled'
                            }`}
                          >
                            {activeDomain.hasNonElvenGarrison ||
                            (activeRulerObj != null && activeRulerObj.race !== 'elf')
                              ? 'Animal Friendship Lost'
                              : 'Animal Friendship Active'}
                          </span>
                        </div>
                        <span className="field-hint">
                          {activeDomain.hasNonElvenGarrison ||
                          (activeRulerObj != null && activeRulerObj.race !== 'elf')
                            ? 'Requires an elf ruler and exclusively elven garrison troops (RR p. 355; JJ p. 121).'
                            : 'Friendly wildlife within 3 mi (6-mi hex); −2 to enemy spies and thieves.'}
                        </span>
                        <label
                          className="toggle-row"
                          htmlFor="edit-elven-nonelven-garrison-toggle"
                          style={{ marginTop: 4 }}
                        >
                          <span>
                            Non-elven garrison troops (loses Animal Friendship &amp; auto militia
                            credit)
                          </span>
                          <input
                            id="edit-elven-nonelven-garrison-toggle"
                            type="checkbox"
                            checked={activeDomain.hasNonElvenGarrison === true}
                            onChange={(e) =>
                              onUpdateDomain(activeDomain.id, {
                                hasNonElvenGarrison: e.target.checked ? true : undefined,
                              })
                            }
                          />
                        </label>
                      </div>
                    )}

                    {activeEconomy?.levySummary && (
                      <div className="field-hint" id="domain-levy-summary">
                        <strong>{activeEconomy.levySummary.levyLabel}</strong> (
                        {activeEconomy.levySummary.sourceRef}):{' '}
                        {activeEconomy.levySummary.summaryText}
                      </div>
                    )}

                    <label className="toggle-row" htmlFor="edit-domain-dwarven-checkbox">
                      <span>
                        Dwarven Domain (synced w/ Dwarven Vault · BtA vault mining default)
                      </span>
                      <input
                        id="edit-domain-dwarven-checkbox"
                        type="checkbox"
                        checked={effDomainType === 'dwarven'}
                        disabled={
                          effDomainType === 'transitional' &&
                          isCampaignMode &&
                          !allowTypeOverride
                        }
                        onChange={(e) =>
                          onUpdateDomain(activeDomain.id, {
                            domainType: e.target.checked ? 'dwarven' : 'regular',
                            isDwarvenDomain: e.target.checked ? true : undefined,
                            transitionalStartedYear: null,
                          })
                        }
                      />
                    </label>

                    {/* Stage 7: Ruler Character & Personal Union */}
                    <div className="field-stack" id="domain-ruler-section">
                      <div className="field-label-row">
                        <span className="field-label">Ruler Character</span>
                        {onOpenRulersDrawer && (
                          <button
                            type="button"
                            className="btn btn-xs"
                            onClick={() => onOpenRulersDrawer(activeDomain.rulerId ?? null)}
                          >
                            {activeRulerObj ? 'Edit Character…' : '+ Manage Rulers'}
                          </button>
                        )}
                      </div>
                      <select
                        id="edit-domain-ruler-select"
                        className="select-input"
                        value={activeDomain.rulerId ?? ''}
                        onChange={(e) =>
                          onUpdateDomain(activeDomain.id, {
                            rulerId: e.target.value || null,
                          })
                        }
                      >
                        <option value="">Unassigned (No Ruler Character)</option>
                        {rulers.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.honorific ? `${r.honorific} ` : ''}
                            {r.name} (L{r.level} {r.race} {r.characterClass})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Stage 7: Feudal Allegiance, Vassalage & Title */}
                    <div className="demo-subbox" id="domain-allegiance-section">
                      <div className="field-label-row">
                        <span className="field-label">Feudal Allegiance &amp; Realm (RR pp. 343–348)</span>
                        {activeRealmNode && (
                          <span className="domain-pill">
                            {activeRealmNode.effectiveTitleLabel} · {activeRealmNode.musterTimePeriod}
                          </span>
                        )}
                      </div>

                      <label className="field-stack">
                        <span className="field-label">Liege Domain (allegiance only — does not transfer estates)</span>
                        <select
                          id="edit-domain-liege-select"
                          className="select-input"
                          value={activeDomain.liegeDomainId ?? ''}
                          onChange={(e) =>
                            onUpdateDomain(activeDomain.id, {
                              liegeDomainId: e.target.value || null,
                            })
                          }
                        >
                          <option value="">Independent Sovereign (No Liege)</option>
                          {validLiegeCandidates.map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              Vassal of {cand.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      {activeLiegeObj && (
                        <>
                          <div className="two-col-inputs">
                            <label className="field-stack">
                              <span className="field-label">Vassal Relationship</span>
                              <select
                                id="edit-domain-vassal-rel"
                                className="select-input"
                                value={activeDomain.vassalageRelationship ?? 'henchman'}
                                onChange={(e) =>
                                  onUpdateDomain(activeDomain.id, {
                                    vassalageRelationship: e.target.value as VassalageRelationship,
                                  })
                                }
                              >
                                {VASSALAGE_RELATIONSHIPS.map((rel) => {
                                  const base = getVassalageRelationshipBaseLoyalty(
                                    rel.id,
                                    politicsRules,
                                  );
                                  const baseText = base === 0 ? '0' : `−${Math.abs(base)}`;
                                  return (
                                    <option key={rel.id} value={rel.id}>
                                      {rel.shortLabel} (Base Loyalty {baseText})
                                    </option>
                                  );
                                })}
                              </select>
                            </label>

                            <label className="field-stack">
                              <span className="field-label">Feudal Tribute Mode</span>
                              <select
                                id="edit-domain-tribute-mode"
                                className="select-input"
                                value={activeDomain.tributeMode ?? 'rr_formula'}
                                onChange={(e) =>
                                  onUpdateDomain(activeDomain.id, { tributeMode: e.target.value as TributeMode })
                                }
                              >
                                <option value="rr_formula">RR p. 344 Estimate (18 × F^0.6)</option>
                                <option value="custom_gp">Negotiated / Override (fixed gp/mo)</option>
                                <option value="exempt">Exempt (0 gp/mo)</option>
                              </select>
                            </label>
                          </div>

                          {activeRealmNode?.tributeNeedsRenegotiation && (
                            <div
                              id="domain-tribute-renegotiate-banner"
                              className="demo-warning-box"
                              role="alert"
                            >
                              <div>
                                ⚠ Allegiance changed to {activeLiegeObj.name}: prior tribute terms
                                were reset pending renegotiation.
                              </div>
                              <div className="button-row" style={{ marginTop: 4 }}>
                                <button
                                  id="renegotiate-lock-tribute-btn"
                                  type="button"
                                  className="btn btn-xs btn-primary"
                                  onClick={() =>
                                    onUpdateDomain(activeDomain.id, {
                                      tributeMode: 'custom_gp',
                                      customTributeGp: activeRealmNode.rrBenchmarkTributeGp,
                                      tributeNeedsRenegotiation: undefined,
                                    })
                                  }
                                >
                                  Lock at RR ({activeRealmNode.rrBenchmarkTributeGp.toLocaleString()}{' '}
                                  gp)
                                </button>
                                <button
                                  id="renegotiate-confirm-tribute-btn"
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() =>
                                    onUpdateDomain(activeDomain.id, {
                                      tributeNeedsRenegotiation: undefined,
                                    })
                                  }
                                >
                                  Confirm Current Terms
                                </button>
                              </div>
                            </div>
                          )}

                          {(activeDomain.tributeMode ?? 'rr_formula') === 'rr_formula' &&
                            activeRealmNode && (
                              <div className="action-row" style={{ alignItems: 'center' }}>
                                <button
                                  id="lock-domain-tribute-btn"
                                  type="button"
                                  className="btn btn-xs"
                                  title="Snapshot the current RR p. 344 estimate into a fixed negotiated tribute so population drift does not alter it"
                                  onClick={() =>
                                    onUpdateDomain(activeDomain.id, {
                                      tributeMode: 'custom_gp',
                                      customTributeGp: activeRealmNode.rrBenchmarkTributeGp,
                                      tributeNeedsRenegotiation: undefined,
                                    })
                                  }
                                >
                                  Lock at RR estimate (
                                  {activeRealmNode.rrBenchmarkTributeGp.toLocaleString()} gp/mo)
                                </button>
                                <span className="field-hint">
                                  Insulates tribute from unmeasured population changes.
                                </span>
                              </div>
                            )}

                          {(activeDomain.tributeMode ?? 'rr_formula') === 'custom_gp' && (
                            <div className="field-stack">
                              <div className="field-label-row">
                                <label
                                  className="field-label"
                                  htmlFor="edit-domain-custom-tribute"
                                >
                                  Negotiated Monthly Tribute (gp/mo)
                                </label>
                                {activeRealmNode && (
                                  <div className="button-row">
                                    <button
                                      id="match-rr-tribute-btn"
                                      type="button"
                                      className="btn btn-xs"
                                      onClick={() =>
                                        onUpdateDomain(activeDomain.id, {
                                          customTributeGp: activeRealmNode.rrBenchmarkTributeGp,
                                          tributeNeedsRenegotiation: undefined,
                                        })
                                      }
                                    >
                                      Match RR (
                                      {activeRealmNode.rrBenchmarkTributeGp.toLocaleString()} gp)
                                    </button>
                                    <button
                                      id="reset-rr-tribute-btn"
                                      type="button"
                                      className="btn btn-xs"
                                      onClick={() =>
                                        onUpdateDomain(activeDomain.id, {
                                          tributeMode: 'rr_formula',
                                          tributeNeedsRenegotiation: undefined,
                                        })
                                      }
                                    >
                                      Use Formula
                                    </button>
                                  </div>
                                )}
                              </div>
                              <DraftNumberInput
                                id="edit-domain-custom-tribute"
                                min={0}
                                step={50}
                                commitOnValidLive={false}
                                className="num-input"
                                value={activeDomain.customTributeGp ?? 0}
                                onCommit={(v) =>
                                  onUpdateDomain(activeDomain.id, {
                                    customTributeGp: Math.max(0, v),
                                    tributeNeedsRenegotiation: undefined,
                                  })
                                }
                              />
                            </div>
                          )}

                          <label className="field-stack">
                            <span className="field-label">Treaty / Tribute Notes (optional)</span>
                            <input
                              id="edit-domain-tribute-notes"
                              type="text"
                              className="text-input"
                              placeholder="e.g. Fixed 450 gp/mo by Treaty of 1024; review every 5 yrs"
                              value={activeDomain.tributeNotes ?? ''}
                              onChange={(e) =>
                                onUpdateDomain(activeDomain.id, {
                                  tributeNotes: e.target.value,
                                })
                              }
                            />
                          </label>

                          {activeRealmNode?.vassalLoyalty && (
                            <div className="lv-summary-box">
                              <div className="revenue-summary-row">
                                <strong>Vassal Loyalty to {activeLiegeObj.name}</strong>
                                <span
                                  className={`domain-pill ${
                                    activeRealmNode.vassalLoyalty.effectiveLoyalty >= 0
                                      ? 'domain-pill--enabled'
                                      : 'domain-pill--disabled'
                                  }`}
                                >
                                  {activeRealmNode.vassalLoyalty.effectiveLoyalty >= 0 ? '+' : ''}
                                  {activeRealmNode.vassalLoyalty.effectiveLoyalty}
                                </span>
                              </div>
                              <div className="field-hint">
                                {activeRealmNode.vassalLoyalty.formulaSummary}
                              </div>
                              <div className="field-hint">
                                {activeRealmNode.tributePaidFormula}
                              </div>
                              {activeRealmNode.tributeMode !== 'rr_formula' && (
                                <div className="field-hint" id="domain-tribute-benchmark-hint">
                                  GM RR p. 344 benchmark:{' '}
                                  <strong>
                                    {activeRealmNode.rrBenchmarkTributeGp.toLocaleString()} gp/mo
                                  </strong>
                                  {activeRealmNode.tributeDeltaFromBenchmarkGp !== 0 && (
                                    <>
                                      {' '}
                                      (
                                      {activeRealmNode.tributeDeltaFromBenchmarkGp > 0 ? '+' : '−'}
                                      {Math.abs(
                                        activeRealmNode.tributeDeltaFromBenchmarkGp,
                                      ).toLocaleString()}{' '}
                                      gp
                                      {activeRealmNode.tributeDeviationPct !== null
                                        ? ` / ${activeRealmNode.tributeDeviationPct > 0 ? '+' : ''}${Math.round(activeRealmNode.tributeDeviationPct)}%`
                                        : ''}
                                      )
                                    </>
                                  )}
                                  {activeRealmNode.tributeDeviationWarning && (
                                    <>
                                      {' · '}
                                      {politicsRules.enableTributeDeviationLoyaltyMod
                                        ? 'Loyalty modifier active'
                                        : 'Advisory only (enable loyalty mod in Campaign Rules)'}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      <div className="two-col-inputs">
                        <label className="field-stack">
                          <span className="field-label">Domain Alignment (RR p. 348)</span>
                          <select
                            id="edit-domain-alignment-select"
                            className="select-input"
                            value={activeDomain.domainAlignment ?? 'lawful'}
                            onChange={(e) =>
                              onUpdateDomain(activeDomain.id, {
                                domainAlignment: e.target.value as CharacterAlignment,
                              })
                            }
                          >
                            {CHARACTER_ALIGNMENTS.map((al) => (
                              <option key={al.id} value={al.id}>
                                {al.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="field-stack">
                          <span className="field-label">Title Tier (RR p. 343)</span>
                          <select
                            id="edit-domain-title-tier"
                            className="select-input"
                            value={activeDomain.titleTierOverride ?? 'auto'}
                            onChange={(e) =>
                              onUpdateDomain(activeDomain.id, {
                                titleTierOverride:
                                  e.target.value === 'auto'
                                    ? null
                                    : (e.target.value as NobleTitleTier),
                              })
                            }
                          >
                            <option value="auto">
                              Auto (
                              {activeRealmNode
                                ? getNobleTitleLabel(
                                    activeRealmNode.derivedTitleTier,
                                    politicsRules.titleCultureSet,
                                  )
                                : 'Baron'}
                              )
                            </option>
                            {NOBLE_TITLE_TIER_CATALOG.map((t) => (
                              <option key={t.id} value={t.id}>
                                {getNobleTitleLabel(t.id, politicsRules.titleCultureSet)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="toggle-row" htmlFor="edit-domain-office-checkbox">
                        <span>Holds Ceremonial Office (+1 loyalty of own vassals, RR p. 346)</span>
                        <input
                          id="edit-domain-office-checkbox"
                          type="checkbox"
                          checked={Boolean(activeDomain.holdsCeremonialOffice)}
                          onChange={(e) =>
                            onUpdateDomain(activeDomain.id, {
                              holdsCeremonialOffice: e.target.checked ? true : undefined,
                            })
                          }
                        />
                      </label>

                      {/* Direct vs. Subordinate Realm Totals */}
                      {activeRealmNode && activeRealmNode.allSubordinateDomainIds.length > 0 && (
                        <div className="lv-summary-box">
                          <strong>
                            Realm Totals ({activeRealmNode.totalDomainsInRealm} domains ·{' '}
                            {activeRealmNode.directVassalDomainIds.length} direct vassals)
                          </strong>
                          <div className="field-hint">
                            Direct residents: {Math.round(activeRealmNode.directFamilies).toLocaleString()} fam (
                            {activeRealmNode.directSixMileHexes.toFixed(2)} hex) · Subordinate:{' '}
                            {Math.round(activeRealmNode.subordinateFamilies).toLocaleString()} fam ·{' '}
                            <strong>
                              Realm: {Math.round(activeRealmNode.realmTotalFamilies).toLocaleString()}{' '}
                              fam
                            </strong>
                          </div>
                          <div className="field-hint">
                            Tribute base (direct / realm){' '}
                            {Math.round(activeRealmNode.directFiscalFamilies).toLocaleString()} /{' '}
                            {Math.round(activeRealmNode.realmFiscalFamilies).toLocaleString()} families
                          </div>
                          <div className="field-hint">
                            Subordinate gross rev:{' '}
                            {Math.round(activeRealmNode.subordinateGrossRevenueGp).toLocaleString()}{' '}
                            gp/mo (not liege cash) · Actual tribute received:{' '}
                            <strong>
                              {activeRealmNode.autoTributeReceivedGp.toLocaleString()} gp/mo
                            </strong>{' '}
                            ({Math.round(activeRealmNode.tributeEfficiencyRate * 100)}% eff)
                          </div>
                          {onLockRealmVassalTributes &&
                            (() => {
                              const formulaCount = activeRealmNode.allSubordinateDomainIds.filter(
                                (subId) => {
                                  const subNode = realmNetwork?.byDomainId.get(subId);
                                  return (
                                    Boolean(subNode?.liegeDomainId) &&
                                    subNode?.tributeMode === 'rr_formula'
                                  );
                                },
                              ).length;
                              if (formulaCount === 0) return null;
                              return (
                                <div className="action-row" style={{ marginTop: 4 }}>
                                  <button
                                    id="lock-realm-vassal-tributes-btn"
                                    type="button"
                                    className="btn btn-xs"
                                    title="Snapshot the current RR p. 344 estimate into fixed negotiated tribute for every formula-driven vassal in this realm (already-fixed and exempt vassals are untouched)"
                                    onClick={() => onLockRealmVassalTributes(activeDomain.id)}
                                  >
                                    Lock all {formulaCount} RR vassal
                                    {formulaCount === 1 ? '' : 's'} at current estimates
                                  </button>
                                </div>
                              );
                            })()}
                          <div className="mini-entity-list" style={{ marginTop: 4 }}>
                            {activeRealmNode.directVassalDomainIds.map((vId) => {
                              const vDom = domains.find((d) => d.id === vId);
                              const vNode = realmNetwork?.byDomainId.get(vId);
                              if (!vDom || !vNode) return null;
                              const vMode = vNode.tributeMode;
                              return (
                                <div
                                  key={vId}
                                  className="vassal-tribute-row"
                                  data-vassal-tribute-row={vId}
                                >
                                  <button
                                    type="button"
                                    className="vassal-tribute-header"
                                    onClick={() => onSelectDomain(vId)}
                                  >
                                    <span>
                                      <strong>{vDom.name}</strong> ({vNode.effectiveTitleLabel})
                                    </span>
                                    <span className="muted-inline">
                                      Loy{' '}
                                      {vNode.vassalLoyalty
                                        ? `${vNode.vassalLoyalty.effectiveLoyalty >= 0 ? '+' : ''}${vNode.vassalLoyalty.effectiveLoyalty}`
                                        : '0'}{' '}
                                      · {vNode.tributePaidToLiegeGp.toLocaleString()} gp
                                      {vNode.tributeNeedsRenegotiation && (
                                        <>
                                          {' '}
                                          <span className="domain-pill domain-pill--danger">
                                            Renegotiate
                                          </span>
                                        </>
                                      )}
                                      {!vNode.tributeNeedsRenegotiation && vMode !== 'rr_formula' && (
                                        <>
                                          {' '}
                                          <span className="domain-pill domain-pill--mixed">
                                            {vMode === 'exempt' ? 'Exempt' : 'Fixed'}
                                          </span>
                                        </>
                                      )}
                                    </span>
                                  </button>
                                  <div className="vassal-tribute-controls">
                                    <select
                                      id={`liege-vassal-tribute-mode-${vId}`}
                                      aria-label={`Tribute mode for ${vDom.name}`}
                                      className="select-input"
                                      value={vMode}
                                      onChange={(e) =>
                                        onUpdateDomain(vId, { tributeMode: e.target.value as TributeMode })
                                      }
                                    >
                                      <option value="rr_formula">RR est.</option>
                                      <option value="custom_gp">Fixed gp</option>
                                      <option value="exempt">Exempt</option>
                                    </select>
                                    <DraftNumberInput
                                      id={`liege-vassal-tribute-gp-${vId}`}
                                      aria-label={`Monthly tribute for ${vDom.name} (gp)`}
                                      title={vNode.tributePaidFormula}
                                      min={0}
                                      step={50}
                                      commitOnValidLive={false}
                                      disabled={vMode === 'exempt'}
                                      className="num-input"
                                      value={vNode.tributePaidToLiegeGp}
                                      onCommit={(val) =>
                                        onUpdateDomain(vId, {
                                          tributeMode: 'custom_gp',
                                          customTributeGp: Math.max(0, val),
                                          tributeNeedsRenegotiation: undefined,
                                        })
                                      }
                                    />
                                    {vMode === 'rr_formula' ? (
                                      <button
                                        id={`liege-vassal-tribute-lock-${vId}`}
                                        type="button"
                                        className="btn btn-xs"
                                        title={`Lock ${vDom.name} at current RR estimate (${vNode.rrBenchmarkTributeGp.toLocaleString()} gp/mo)`}
                                        onClick={() =>
                                          onUpdateDomain(vId, {
                                            tributeMode: 'custom_gp',
                                            customTributeGp: vNode.rrBenchmarkTributeGp,
                                            tributeNeedsRenegotiation: undefined,
                                          })
                                        }
                                      >
                                        Lock
                                      </button>
                                    ) : (
                                      <span
                                        className="field-hint"
                                        style={{ margin: 0, whiteSpace: 'nowrap' }}
                                        title={`RR p. 344 estimate: ${vNode.rrBenchmarkTributeGp.toLocaleString()} gp/mo`}
                                      >
                                        RR {vNode.rrBenchmarkTributeGp.toLocaleString()}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Base & Current Domain Morale (RR pp. 347–351 + Stage 8 Freedom) */}
                      <div className="lv-summary-box" id="domain-morale-section">
                        <div className="revenue-summary-row">
                          <strong>Base Domain Morale Preview</strong>
                          <span
                            id="domain-base-morale-preview"
                            className={`domain-pill ${
                              baseMoralePreview.totalBaseMorale >= 1
                                ? 'domain-pill--enabled'
                                : baseMoralePreview.totalBaseMorale === 0
                                  ? 'domain-pill--mixed'
                                  : 'domain-pill--disabled'
                            }`}
                          >
                            {baseMoralePreview.totalBaseMorale >= 0 ? '+' : ''}
                            {baseMoralePreview.totalBaseMorale}
                          </span>
                        </div>
                        <div className="field-hint">{baseMoralePreview.formulaSummary}</div>
                        {(() => {
                          const clampedBase = clampMoraleScore(baseMoralePreview.totalBaseMorale);
                          const effCurrent = clampMoraleScore(
                            typeof activeDomain.currentMoraleScore === 'number'
                              ? activeDomain.currentMoraleScore
                              : baseMoralePreview.totalBaseMorale,
                          );
                          const currMeta = getMoraleLevelMeta(effCurrent);
                          return (
                            <div style={{ marginTop: 6 }}>
                              <div className="revenue-summary-row">
                                <label htmlFor="edit-domain-current-morale">
                                  Current Morale (RR p. 350)
                                </label>
                                <select
                                  id="edit-domain-current-morale"
                                  className="select-input"
                                  style={{ width: 'auto', minHeight: 24, padding: '2px 6px' }}
                                  value={
                                    typeof activeDomain.currentMoraleScore === 'number'
                                      ? String(effCurrent)
                                      : 'base'
                                  }
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onUpdateDomain(activeDomain.id, {
                                      currentMoraleScore:
                                        v === 'base' ? null : Number.parseInt(v, 10),
                                    });
                                  }}
                                >
                                  <option value="base">
                                    Follow Base ({clampedBase >= 0 ? '+' : ''}
                                    {clampedBase}{' '}
                                    {getMoraleLevelMeta(clampedBase).label})
                                  </option>
                                  {MORALE_LEVEL_CATALOG.map((m) => (
                                    <option key={m.score} value={String(m.score)}>
                                      {m.score >= 0 ? '+' : ''}
                                      {m.score} {m.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="field-hint">{currMeta.summary}</div>
                            </div>
                          );
                        })()}
                      </div>

                      {activeRealmNode && activeRealmNode.warnings.length > 0 && (
                        <div className="demo-warning-box" role="alert">
                          {activeRealmNode.warnings.map((w, idx) => (
                            <div key={idx}>⚠ {w}</div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* RR pp. 355–358: Senatorial Republic / Senate Governance Layer */}
                    <DomainSenateSection
                      key={activeDomain.id}
                      domain={activeDomain}
                      realmNode={activeRealmNode}
                      allDomains={domains}
                      rulers={rulers}
                      currentCampaignYear={currentCampaignYear}
                      onUpdateSenate={(nextSenate) =>
                        onUpdateDomain(activeDomain.id, { senate: nextSenate })
                      }
                      onSelectDomain={(domId) => onSelectDomain(domId)}
                    />
                  </>
                );
              })()}

              <div className="field-stack">
                <label className="field-label" htmlFor="domain-tag-draft-input">
                  Tags
                </label>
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
                    id="domain-tag-draft-input"
                    type="text"
                    className="text-input"
                    placeholder="Add tags (comma-separated)"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && tagDraft.trim()) {
                        e.preventDefault();
                        onUpdateDomain(activeDomain.id, {
                          tags: normalizeTags([...activeDomain.tags, ...parseTagInput(tagDraft)]),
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
                        tags: normalizeTags([...activeDomain.tags, ...parseTagInput(tagDraft)]),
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
      </div>
    </aside>
  );
});
