import { useLayoutEffect, useRef } from 'react';
import type { SettlementRecord } from '../campaign/worldEntities';
import type { AxialCoord } from '../geometry/hexGrid';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { SettlementInfo } from './SettlementScope';
import { SettlementEditorCard, type SettlementCardProps } from './WorldEntitiesSection';

interface InspectorProps extends Omit<SettlementCardProps, 'settlement' | 'derivedDomainName' | 'owningDomain'> {
  info: SettlementInfo;
  onOpenDomain: (id: string) => void;
  onSetSeat: (domainId: string, seatId: string | null) => void;
}

export function SettlementInspector({ info, onOpenDomain, onSetSeat, ...editor }: InspectorProps) {
  const { settlement, seats, owningDomain, derivedDomainName, isOverride } = info;
  const isSeat = owningDomain?.seatSettlementId === settlement.id;
  const currentSeat = editor.allSettlements?.find((s) => s.id === owningDomain?.seatSettlementId);
  return (
    <div className="settlement-inspector">
      <div className="action-row">
        {owningDomain ? (
          <>
            <span className="field-label">{isOverride ? 'Override' : 'Direct domain'}</span>
            <button type="button" className="btn btn-xs" onClick={() => onOpenDomain(owningDomain.id)}>
              {owningDomain.name}
            </button>
            <button type="button" className="btn btn-xs"
              onClick={() => onSetSeat(owningDomain.id, isSeat ? null : settlement.id)}>
              {isSeat ? 'Clear seat' : currentSeat ? `Replace seat · ${currentSeat.name}` : 'Set as seat'}
            </button>
          </>
        ) : <span className="field-label">Unclaimed</span>}
        {isOverride && <span className="field-hint">Territory · {derivedDomainName ?? 'Unclaimed'}</span>}
      </div>
      {seats.length > 0 && (
        <div className="action-row">
          Seat of
          {seats.map((d) => (
            <button type="button" className="btn btn-xs" onClick={() => onOpenDomain(d.id)} key={d.id}>
              {d.name}
            </button>
          ))}
        </div>
      )}
      <SettlementEditorCard {...editor} settlement={settlement} owningDomain={owningDomain}
        derivedDomainName={derivedDomainName} />
    </div>
  );
}

interface HexSettlementsProps extends Omit<InspectorProps, 'info' | 'isHighlighted'> {
  coord: AxialCoord;
  settlements: readonly SettlementRecord[];
  index: ReadonlyMap<string, SettlementInfo>;
  selection: WorldEntityRef | null;
  onToggle: (coord: AxialCoord, present: boolean) => void;
  onAdd: (coord: AxialCoord) => void;
  onRoster: () => void;
}

export function HexSettlementsSection({
  coord, settlements, index, selection, onToggle, onAdd, onRoster, ...editor
}: HexSettlementsProps) {
  const selectedId = selection?.kind === 'settlement' ? selection.id : null;
  const active = settlements.find((s) => s.id === selectedId);
  const activeId = active?.id;
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (activeId) section.current?.scrollIntoView({ block: 'start' });
  }, [selection, activeId]);
  const ordered = active ? [active, ...settlements.filter((s) => s !== active)] : settlements;
  return (
    <section id="hex-settlements-section" className="drawer-section" ref={section}>
      <div className="field-label-row">
        <h3 className="section-heading">Settlements on this hex · {settlements.length}</h3>
        <button type="button" className="btn btn-xs" onClick={() => onRoster()}>Open roster</button>
      </div>
      <label className="toggle-row" htmlFor="hex-has-settlement-checkbox">
        <span>Settlement present on this hex</span>
        <input id="hex-has-settlement-checkbox" type="checkbox" checked={!!settlements.length}
          onChange={(e) => onToggle(coord, e.target.checked)} />
      </label>
      {ordered.length > 0 && (
        <div className="entity-card-stack">
          {ordered.map((s) => (
            <SettlementInspector key={s.id} {...editor} info={index.get(s.id)!} isHighlighted={s === active} />
          ))}
          <button id="add-another-settlement-btn" type="button" className="btn btn-full btn-xs"
            onClick={() => onAdd(coord)}>+ Add Another Settlement on This Hex</button>
        </div>
      )}
    </section>
  );
}
