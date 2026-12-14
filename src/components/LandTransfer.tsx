import { useMemo, useState } from 'react';
import { previewLandTransfer, type TransferSelection } from '../campaign/landTransfer';
import type { HexPartSelector } from '../geometry/polygonIntersection';
import {
  HEX_SPLIT_AXES, getDomainMapCached, type DomainRecord, type TerritoryTarget,
} from '../politics/domains';

const parts = [
  { label: 'Full hexes', part: { kind: 'full' } },
  ...HEX_SPLIT_AXES.flatMap(({ axis, negativeLabel, positiveLabel }) => [
    { label: negativeLabel, part: { kind: 'half', axis, side: 'negative' } } as const,
    { label: positiveLabel, part: { kind: 'half', axis, side: 'positive' } } as const,
  ]),
] satisfies { label: string; part: HexPartSelector }[];

interface LandTransferProps extends Omit<TransferSelection, 'sourceId' | 'part'> {
  vassal: DomainRecord;
  liege: DomainRecord;
  domains: readonly DomainRecord[];
  onAssign: (id: string, targets: TerritoryTarget[]) => void;
  onBrushSelection: () => void;
}

export function LandTransfer({
  vassal, liege, domains, onAssign, onBrushSelection, coords, resolution, territories, layers, grid, calibration,
}: LandTransferProps) {
  const [returning, setReturning] = useState(false);
  const [partIndex, setPartIndex] = useState(0);
  const source = returning ? vassal : liege;
  const destination = returning ? liege : vassal;
  const part = parts[partIndex]!.part;
  const byId = getDomainMapCached(domains);
  const { eligible, skipped } = useMemo(() => previewLandTransfer({
    coords, resolution, part, sourceId: source.id, territories, layers, grid, calibration,
  }), [coords, resolution, part, source.id, territories, layers, grid, calibration]);

  return (
    <section id="domain-transfer-section" className="control-section transfer-panel">
      <div className="section-title-row">
        <h3 className="section-heading">Transfer selected land</h3>
        <button type="button" className="btn btn-xs" onClick={onBrushSelection}>Brush selection</button>
      </div>
      <div className="segmented-control" role="group" aria-label="Transfer direction">
        <button type="button" className={`seg-btn${!returning ? ' is-active' : ''}`}
          aria-pressed={!returning} onClick={() => setReturning(false)}>From liege</button>
        <button type="button" className={`seg-btn${returning ? ' is-active' : ''}`}
          aria-pressed={returning} onClick={() => setReturning(true)}>Return to liege</button>
      </div>
      <strong>{source.name} → {destination.name}</strong>
      <label className="field-stack">
        <span className="field-label">Piece in each selected {resolution}-mile hex</span>
        <select className="select-input" value={partIndex}
          onChange={(event) => setPartIndex(Number(event.target.value))}>
          {parts.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
        </select>
      </label>
      <div role="status" id="transfer-counts">
        {coords.length} selected · {eligible.length} eligible · {skipped.length} skipped
      </div>
      {skipped.length > 0 && (
        <div className="warning-inline">
          <ul className="transfer-skips">
            {skipped.map(({ coord, reasons, otherOwners }) => (
              <li key={`${coord.q},${coord.r}`}>
                ({coord.q}, {coord.r}) · {reasons.join(', ')}
                {otherOwners.length > 0 && ` · ${otherOwners.map((id) => byId.get(id)?.name ?? id).join(', ')}`}
              </li>
            ))}
          </ul>
          Choose a matching half, refine the grid or check domain eligibility. Unrestricted tools can overwrite other owners.
        </div>
      )}
      <button id="apply-transfer-btn" type="button" disabled={!eligible.length} className="btn btn-primary"
        onClick={() => onAssign(destination.id, eligible)}>
        Transfer {eligible.length} eligible {eligible.length === 1 ? 'piece' : 'pieces'}
      </button>
      <p className="field-hint">
        Only direct land held by {source.name} can move. Creation and transfer undo separately.
      </p>
    </section>
  );
}
