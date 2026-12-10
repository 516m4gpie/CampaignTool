import { memo, type RefObject } from 'react';
import type { HexResolutionMiles } from '../campaign/hexData';

export interface MapFooterHudProps {
  cursorCoordsElRef: RefObject<HTMLSpanElement | null>;
  cursorHexElRef: RefObject<HTMLSpanElement | null>;
  activeResolution: HexResolutionMiles;
  pixelsPerMile: number;
  domainCount: number;
  settlementCount: number;
  mineCount: number;
  featureCount: number;
  editedHexTotal: number;
}

export const MapFooterHud = memo(function MapFooterHud({
  cursorCoordsElRef,
  cursorHexElRef,
  activeResolution,
  pixelsPerMile,
  domainCount,
  settlementCount,
  mineCount,
  featureCount,
  editedHexTotal,
}: MapFooterHudProps) {
  return (
    <footer className="status-hud" aria-label="Map coordinates and controls">
      <span id="cursor-coords-readout" ref={cursorCoordsElRef} className="hud-coords">
        Image px: —
      </span>
      <span className="hud-separator" aria-hidden="true">
        ·
      </span>
      <span id="cursor-hex-readout" ref={cursorHexElRef} className="hud-hex">
        {`Hex (${activeResolution} mi): —`}
      </span>
      <span className="hud-separator" aria-hidden="true">
        ·
      </span>
      <span id="scale-status-readout" className="hud-scale">
        {pixelsPerMile.toFixed(1)} px/mi
      </span>
      <span className="hud-separator" aria-hidden="true">
        ·
      </span>
      <span id="campaign-count-readout" className="hud-scale">
        {domainCount} domains · {settlementCount} towns · {mineCount} mines ·{' '}
        {featureCount} features · {editedHexTotal} hexes
      </span>
      <span className="hud-separator" aria-hidden="true">
        ·
      </span>
      <span className="hud-hint">
        Click hex/pin · Drag pin · B: brush · D: domains · G: grid · I: inspector
      </span>
    </footer>
  );
});
