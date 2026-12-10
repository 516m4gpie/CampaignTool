// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DraftNumberInput } from '../src/components/DraftNumberInput';
import { RaceMixEditor } from '../src/components/DemographicControls';
import { HexLandValueSection } from '../src/components/EconomyControls';
import { MapViewport, type MapInteractionMode } from '../src/components/MapViewport';
import { App } from '../src/App';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  updateHexRecords,
  type HexRecord,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import type { LoadedMapImage } from '../src/map/imageLoader';
import type { RaceComposition } from '../src/simulation/demographicTypes';

function createMockCanvas2dContext(): CanvasRenderingContext2D {
  const gradient = {
    addColorStop: vi.fn(),
  };
  const noop = vi.fn();
  const ctx = {
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    setTransform: noop,
    resetTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
    drawImage: noop,
    fillText: noop,
    strokeText: noop,
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 })),
    putImageData: noop,
    canvas: null as unknown as HTMLCanvasElement,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

class MockResizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.callback(
      [
        {
          target,
          contentRect: {
            width: 800,
            height: 600,
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 800,
            bottom: 600,
            toJSON: () => ({}),
          },
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

let origGetContext: typeof HTMLCanvasElement.prototype.getContext;
let origResizeObserver: typeof globalThis.ResizeObserver | undefined;
let origFetch: typeof globalThis.fetch | undefined;

beforeEach(() => {
  origGetContext = HTMLCanvasElement.prototype.getContext;
  origResizeObserver = globalThis.ResizeObserver;
  origFetch = globalThis.fetch;

  HTMLCanvasElement.prototype.getContext = vi.fn(() =>
    createMockCanvas2dContext(),
  ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

  globalThis.fetch = vi.fn(async () => ({
    ok: true,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ maps: [] }),
  })) as unknown as typeof fetch;

  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = origGetContext;
  if (origResizeObserver !== undefined) {
    globalThis.ResizeObserver = origResizeObserver;
  }
  if (origFetch !== undefined) {
    globalThis.fetch = origFetch;
  }
  vi.restoreAllMocks();
});

describe('DraftNumberInput UI behavior', () => {
  it('allows typing a multi-digit number whose first digit is below min without snapping', () => {
    const onCommit = vi.fn();
    function Harness() {
      const [val, setVal] = useState(6);
      return (
        <DraftNumberInput
          aria-label="Test numeric"
          min={3}
          max={100}
          integer
          value={val}
          onCommit={(next) => {
            onCommit(next);
            setVal(next);
          }}
        />
      );
    }

    render(<Harness />);
    const input = screen.getByLabelText('Test numeric') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1' } });
    // Partial prefix "1" (< min 3) stays raw and does NOT eagerly clamp to 3
    expect(input.value).toBe('1');
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '14' } });
    expect(input.value).toBe('14');
    expect(onCommit).toHaveBeenCalledWith(14);
  });

  it('preserves incomplete negative/decimal drafts and clamps on blur', () => {
    const onCommit = vi.fn();
    render(
      <DraftNumberInput
        aria-label="Offset"
        min={-10}
        max={50}
        value={5}
        onCommit={onCommit}
      />,
    );
    const input = screen.getByLabelText('Offset') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-' } });
    expect(input.value).toBe('-');
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '24.' } });
    expect(input.value).toBe('24.');
    expect(onCommit).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(50);
  });

  it('cancels edits on Escape without committing and commits exactly once on Enter', () => {
    const onCommit = vi.fn();
    render(
      <DraftNumberInput
        aria-label="Morale"
        min={-4}
        max={4}
        integer
        commitOnValidLive={false}
        value={1}
        onCommit={onCommit}
      />,
    );
    const input = screen.getByLabelText('Morale') as HTMLInputElement;

    // Escape cancels without calling onCommit
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('1');

    // Enter commits once; subsequent blur must not double-commit
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(2);
  });

  it('supports ArrowUp/ArrowDown stepping and allowEmpty clearing', () => {
    const onCommit = vi.fn();
    const onCommitEmpty = vi.fn();
    render(
      <DraftNumberInput
        aria-label="Optional value"
        min={0}
        max={10}
        step={2}
        allowEmpty
        value={8}
        onCommit={onCommit}
        onCommitEmpty={onCommitEmpty}
      />,
    );
    const input = screen.getByLabelText('Optional value') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onCommit).toHaveBeenLastCalledWith(10);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onCommit).toHaveBeenLastCalledWith(10);

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onCommitEmpty).toHaveBeenCalledTimes(1);
  });

  it('rolls back an empty draft on blur when allowEmpty is false', () => {
    const onCommit = vi.fn();
    render(
      <DraftNumberInput
        aria-label="Required value"
        min={1}
        max={20}
        value={7}
        onCommit={onCommit}
      />,
    );
    const input = screen.getByLabelText('Required value') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('7');
  });
});

describe('RaceMixEditor UI behavior (H-18)', () => {
  it('preserves a 0% custom race row across edits until explicitly deleted via ×', () => {
    function Harness() {
      const [mix, setMix] = useState<RaceComposition>({
        humans: 90,
        elves: 0,
        dwarves: 0,
        halflings: 0,
        other: [{ id: 'gnomes', label: 'Gnomes', pct: 10 }],
      });
      return (
        <RaceMixEditor
          idPrefix="test"
          composition={mix}
          totalFamilies={200}
          onChange={setMix}
        />
      );
    }

    render(<Harness />);
    const gnomeInput = screen.getByLabelText('Gnomes percentage') as HTMLInputElement;
    fireEvent.focus(gnomeInput);
    fireEvent.change(gnomeInput, { target: { value: '0' } });
    fireEvent.blur(gnomeInput);

    // Row must remain mounted at 0%
    expect(screen.getByLabelText('Gnomes percentage')).toBeTruthy();
    expect((screen.getByLabelText('Gnomes percentage') as HTMLInputElement).value).toBe('0');

    // Editing another core race must still keep the 0% custom race row
    const elfInput = screen.getByLabelText(/Elves/i) as HTMLInputElement;
    fireEvent.focus(elfInput);
    fireEvent.change(elfInput, { target: { value: '15' } });
    fireEvent.blur(elfInput);
    expect(screen.getByLabelText('Gnomes percentage')).toBeTruthy();

    // Clicking Remove Gnomes deletes the row
    fireEvent.click(screen.getByLabelText('Remove Gnomes'));
    expect(screen.queryByLabelText('Gnomes percentage')).toBeNull();
  });

  it('falls back from family-count mode to percentage mode when totalFamilies drops to 0', () => {
    const onChange = vi.fn();
    const mix: RaceComposition = { humans: 80, elves: 20, dwarves: 0, halflings: 0 };
    const { rerender } = render(
      <RaceMixEditor idPrefix="fam" composition={mix} totalFamilies={100} onChange={onChange} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fam' }));
    expect((screen.getByLabelText(/Humans/i) as HTMLInputElement).value).toBe('80');

    rerender(
      <RaceMixEditor idPrefix="fam" composition={mix} totalFamilies={0} onChange={onChange} />,
    );
    // In % mode, Humans shows 80 (not 0 families)
    expect((screen.getByLabelText(/Humans/i) as HTMLInputElement).value).toBe('80');
    expect(screen.queryByRole('button', { name: 'Fam' })).toBeNull();
  });
});

describe('MapViewport pointer & gesture safety', () => {
  function makeSampleMap(): LoadedMapImage {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 800;
    return {
      id: 'sample:test',
      name: 'Test Sheet',
      source: 'sample',
      width: 1000,
      height: 800,
      element: canvas,
    };
  }

  function renderViewport(overrides: {
    interactionMode?: MapInteractionMode;
    onHexClick?: () => void;
    onPaintHexes?: () => void;
    onClearSelection?: () => void;
  } = {}) {
    const onHexClick = overrides.onHexClick ?? vi.fn<() => void>();
    const onPaintHexes = overrides.onPaintHexes ?? vi.fn<() => void>();
    const onClearSelection = overrides.onClearSelection ?? vi.fn<() => void>();
    const utils = render(
      <MapViewport
        mapImage={makeSampleMap()}
        hexGridConfig={ARRAT_DEFAULT_HEX_GRID}
        activeResolution={6}
        calibration={ARRAT_DEFAULT_CALIBRATION}
        overlayMode="terrain"
        hexLayers={createEmptyMultiscaleLayers()}
        settlements={[]}
        features={[]}
        customFeatureTemplates={[]}
        domainGeometries={[]}
        showDomainBorders={true}
        activeDomainId={null}
        activeDomainColor="#c9a66b"
        domainBrushShape="full"
        showSettlements={true}
        showFeatures={true}
        selectedEntity={null}
        selectedHexKeys={new Set()}
        coarseHexesWithOverrides={new Set()}
        interactionMode={overrides.interactionMode ?? 'select'}
        calibrationPoints={{ pointA: null, pointB: null }}
        onScaleChange={vi.fn()}
        onCursorChange={vi.fn()}
        onHexClick={onHexClick}
        onEntityClick={vi.fn()}
        onEntityMove={vi.fn()}
        onPaintHexes={onPaintHexes}
        onPaintDomainTargets={vi.fn()}
        onClearSelection={onClearSelection}
        onMapClick={vi.fn<() => void>()}
        onToggleGridShortcut={vi.fn<() => void>()}
        onModeShortcut={vi.fn<() => void>()}
        onToggleInspectorShortcut={vi.fn<() => void>()}
        onToggleDomainsShortcut={vi.fn<() => void>()}
        onUndoShortcut={vi.fn<() => void>()}
        onRedoShortcut={vi.fn<() => void>()}
        onEscapeShortcut={vi.fn<() => void>()}
      />,
    );
    const canvas = utils.container.querySelector('#map-canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 800,
        bottom: 600,
        width: 800,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    return { ...utils, canvas, onHexClick, onPaintHexes, onClearSelection };
  }

  it('releases pointer cleanly on lostpointercapture without triggering onHexClick', () => {
    const { canvas, onHexClick } = renderViewport();
    fireEvent.pointerDown(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    fireEvent.lostPointerCapture(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(onHexClick).not.toHaveBeenCalled();
  });

  it('suppresses onHexClick on mouse double-click (detail >= 2)', () => {
    const { canvas, onHexClick } = renderViewport();
    fireEvent.pointerDown(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      detail: 2,
      clientX: 400,
      clientY: 300,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      detail: 2,
      clientX: 400,
      clientY: 300,
    });
    expect(onHexClick).not.toHaveBeenCalled();
  });

  it('cancels an active brush stroke when Escape is pressed and does not fire stray clicks', () => {
    const { canvas, onHexClick, onPaintHexes } = renderViewport({
      interactionMode: 'paint-select',
    });
    fireEvent.pointerDown(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(onPaintHexes).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(onHexClick).not.toHaveBeenCalled();
  });

  it('resets Space-pan state on window blur', () => {
    const { container, canvas, onPaintHexes } = renderViewport({
      interactionMode: 'paint-select',
    });
    const wrapper = container.querySelector('#map-viewport-container') as HTMLElement;

    // Hold Space -> pointerDown enters pan mode instead of painting
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.pointerDown(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(wrapper.className).toContain('is-panning');
    expect(onPaintHexes).not.toHaveBeenCalled();

    fireEvent.pointerUp(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(wrapper.className).not.toContain('is-panning');

    // Window blur clears Space-held state so next brush stroke paints normally
    fireEvent.blur(window);
    fireEvent.pointerDown(canvas, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
    });
    expect(onPaintHexes).toHaveBeenCalledTimes(1);
  });
});

describe('App end-to-end smoke workflow (with lazy-loaded drawers)', () => {
  it('mounts cleanly, toggles grid, opens lazy drawers, and creates a domain', async () => {
    render(<App />);

    // Topbar and footer HUD mount immediately
    expect(screen.getByText('C1028')).toBeTruthy();
    expect(document.getElementById('campaign-count-readout')?.textContent).toContain('0 domains');

    // Toggle hex grid button
    const gridBtn = document.getElementById('toggle-grid-btn') as HTMLButtonElement;
    const initialPressed = gridBtn.getAttribute('aria-pressed');
    fireEvent.click(gridBtn);
    expect(gridBtn.getAttribute('aria-pressed')).toBe(
      initialPressed === 'true' ? 'false' : 'true',
    );

    // Open lazy-loaded Domains drawer and create a domain
    fireEvent.click(document.getElementById('open-domains-panel-btn')!);
    const nameInput = await waitFor(() => {
      const el = document.getElementById('new-domain-name-input') as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(nameInput, { target: { value: 'Barony of Arrat' } });
    fireEvent.click(document.getElementById('create-domain-btn')!);

    expect(document.getElementById('open-domains-panel-btn')?.textContent).toContain('Domains (1)');
    expect(document.getElementById('campaign-count-readout')?.textContent).toContain('1 domains');

    // Open lazy-loaded Scale/Grid drawer
    fireEvent.click(document.getElementById('open-grid-panel-btn')!);
    await waitFor(() => {
      expect(document.getElementById('grid-controls-panel')).not.toBeNull();
    });

    // Open lazy-loaded Inspector drawer
    fireEvent.click(document.getElementById('open-inspector-btn')!);
    await waitFor(() => {
      expect(document.getElementById('hex-inspector-panel')).not.toBeNull();
    });
  });
});

describe('HexLandValueSection manual Land Value editing (single & bulk)', () => {
  it('allows setting and clearing a manual Land Value (e.g. 6) on a single hex', () => {
    function Harness() {
      const [layers, setLayers] = useState<MultiscaleHexLayers>(() =>
        createEmptyMultiscaleLayers(),
      );
      return (
        <HexLandValueSection
          activeResolution={6}
          selectedCoords={[{ q: 2, r: 3 }]}
          hexLayers={layers}
          features={[]}
          hexGridConfig={ARRAT_DEFAULT_HEX_GRID}
          calibration={ARRAT_DEFAULT_CALIBRATION}
          onUpdateSelectedHexes={(updater: (current: HexRecord) => HexRecord) =>
            setLayers((prev) => ({
              ...prev,
              hexes6mi: updateHexRecords(prev.hexes6mi, [{ q: 2, r: 3 }], updater),
            }))
          }
        />
      );
    }

    render(<Harness />);
    const lvInput = document.getElementById('hex-lv-override-input') as HTMLInputElement;
    fireEvent.focus(lvInput);
    fireEvent.change(lvInput, { target: { value: '6' } });
    fireEvent.blur(lvInput);

    expect(document.getElementById('hex-effective-lv-badge')?.textContent).toContain('LV 6 gp/fam');

    // Clear removes override cleanly
    fireEvent.click(document.getElementById('clear-hex-lv-override-btn')!);
    expect(document.getElementById('clear-hex-lv-override-btn')).toBeNull();
    expect((document.getElementById('hex-lv-override-input') as HTMLInputElement).value).toBe('');
  });

  it('allows setting Land Value (e.g. 6) across all selected hexes while preserving underlying rolls', () => {
    const coords = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
      { q: 2, r: 0 },
    ];
    let latestLayers: MultiscaleHexLayers = {
      ...createEmptyMultiscaleLayers(),
      hexes6mi: {
        '0,0': {
          ...createDefaultHexRecord({ q: 0, r: 0 }),
          terrain: 'plains',
          civilized: true,
          landValue: {
            baseRoll: 8,
            rolledFormula: '3d3',
            oreMode: 'bta_mines',
            jjOreGrade: null,
            improvementBonus: 0,
            landValueOverride: null,
          },
        },
      },
    };

    function Harness() {
      const [layers, setLayers] = useState<MultiscaleHexLayers>(latestLayers);
      return (
        <HexLandValueSection
          activeResolution={6}
          selectedCoords={coords}
          hexLayers={layers}
          features={[]}
          hexGridConfig={ARRAT_DEFAULT_HEX_GRID}
          calibration={ARRAT_DEFAULT_CALIBRATION}
          onUpdateSelectedHexes={(updater: (current: HexRecord) => HexRecord) =>
            setLayers((prev) => {
              const next: MultiscaleHexLayers = {
                ...prev,
                hexes6mi: updateHexRecords(prev.hexes6mi, coords, updater),
              };
              latestLayers = next;
              return next;
            })
          }
        />
      );
    }

    render(<Harness />);
    const bulkInput = document.getElementById('bulk-set-lv-input') as HTMLInputElement;
    const applyBtn = document.getElementById('bulk-apply-lv-btn') as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);

    fireEvent.focus(bulkInput);
    fireEvent.change(bulkInput, { target: { value: '6' } });
    expect(applyBtn.disabled).toBe(false);
    fireEvent.click(applyBtn);

    expect(latestLayers.hexes6mi['0,0']?.landValue?.landValueOverride).toBe(6);
    expect(latestLayers.hexes6mi['0,0']?.landValue?.baseRoll).toBe(8);
    expect(latestLayers.hexes6mi['1,0']?.landValue?.landValueOverride).toBe(6);
    expect(latestLayers.hexes6mi['2,0']?.landValue?.landValueOverride).toBe(6);

    // Clear Overrides clears all overrides while preserving existing baseRoll on (0,0)
    fireEvent.click(document.getElementById('bulk-clear-lv-override-btn')!);
    expect(latestLayers.hexes6mi['0,0']?.landValue?.landValueOverride).toBeNull();
    expect(latestLayers.hexes6mi['0,0']?.landValue?.baseRoll).toBe(8);
    expect(latestLayers.hexes6mi['1,0']?.landValue).toBeUndefined();
    expect(latestLayers.hexes6mi['2,0']?.landValue).toBeUndefined();
  });
});
