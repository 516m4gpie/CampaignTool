import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { createDefaultHexRecord, createEmptyMultiscaleLayers } from '../../src/campaign/hexData';
import { HexDemographicsSection } from '../../src/components/DemographicControls';
import { MapViewport, type MapInteractionMode } from '../../src/components/MapViewport';
import { SettlementEditorCard } from '../../src/components/WorldEntitiesSection';
import * as gridDetector from '../../src/geometry/gridDetector';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../../src/geometry/hexGrid';
import * as imageLoader from '../../src/map/imageLoader';
import { type LoadedMapImage } from '../../src/map/imageLoader';
import { renderMapViewport } from '../../src/map/canvasRenderer';
import { mapImageStore, type MapImageInfo } from '../../src/persistence/mapImageStore';
import {
  CAMPAIGN_STORAGE_KEY,
  createInitialCampaignDocument,
  loadCampaignStartup,
  serializeCampaignDocument,
} from '../../src/persistence/campaignFile';
import { asymmetricHoldings, cell, eastHalf, makeDomain, makeSettlement, westHalf } from '../fixtures';
import { assignTerritoryPieces, buildDomainRenderGeometry } from '../../src/politics/domains';
import { createDefaultRulerRecord } from '../../src/politics/rulers';
import { computeRegionalDemographicsSummary } from '../../src/simulation/demographics';
import { createDefaultHexDemographics, createDefaultRuralProfile } from '../../src/simulation/demographicTypes';

function createMockCanvas2dContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() };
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

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => createMockCanvas2dContext() as unknown as CanvasRenderingContext2D,
  );
  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ maps: [] }),
    })),
  );
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('map gestures', () => {
  it('keeps a single-hex domain name from covering its encounter badge with borders on', () => {
    const ctx = createMockCanvas2dContext();
    const labels: Array<{ label: string; y: number }> = [];
    ctx.fillText = (label, _x, y) => labels.push({ label, y });
    const config = ARRAT_DEFAULT_HEX_GRID;
    const calibration = ARRAT_DEFAULT_CALIBRATION;
    const geometries = buildDomainRenderGeometry(
      [makeDomain('a', 'March')], assignTerritoryPieces([], 'a', [cell(6)]), config, calibration,
    );
    const size = { width: 800, height: 600 };
    renderMapViewport({
      ctx, viewportSize: size, image: document.createElement('canvas'), imageSize: size,
      viewport: { offsetX: 0, offsetY: 0, scale: 1 }, devicePixelRatio: 1,
      domains: { geometries, showBorders: true },
      hexGrid: {
        config, calibration, activeResolution: 6, overlayMode: 'territory_classification',
        sampleOverlayTerritoryClassification: ({ q, r }) => q || r ? null : {
          whole: { classification: 'civilized', source: 'domain', isWater: false, isMismatched: true },
        },
      },
    });
    const badge = labels.find(l => l.label.startsWith('CIV'))!;
    const name = labels.find(l => l.label === 'MARCH')!;
    expect(Math.abs(badge.y - name.y)).toBeGreaterThan(16);
  });

  function makeSampleMap(): LoadedMapImage {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 800;
    return { id: 'sample:test', name: 'Test Sheet', source: 'sample', width: 1000, height: 800, element: canvas };
  }

  function renderViewport(
    overrides: {
      interactionMode?: MapInteractionMode;
      onHexClick?: () => void;
      onPaintHexes?: () => void;
      onClearSelection?: () => void;
    } = {},
  ) {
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

  const mouse = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300 };
  it('ignores lost capture and double clicks', () => {
    const { canvas, onHexClick } = renderViewport();
    fireEvent.pointerDown(canvas, mouse);
    fireEvent.lostPointerCapture(canvas, mouse);
    expect(onHexClick).not.toHaveBeenCalled();
    const double = { ...mouse, detail: 2 };
    fireEvent.pointerDown(canvas, double);
    fireEvent.pointerUp(canvas, double);
    expect(onHexClick).not.toHaveBeenCalled();
  });

  it('clears space-pan on blur and cancels the next stroke on Escape', () => {
    const { container, canvas, onHexClick, onPaintHexes } = renderViewport({ interactionMode: 'paint-select' });
    const wrapper = container.querySelector('#map-viewport-container')!;
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.pointerDown(canvas, mouse);
    expect(wrapper.className).toContain('is-panning');
    expect(onPaintHexes).not.toHaveBeenCalled();
    fireEvent.pointerUp(canvas, mouse);
    expect(wrapper.className).not.toContain('is-panning');
    fireEvent.blur(window);
    const stroke = { ...mouse, pointerId: 2 };
    fireEvent.pointerDown(canvas, stroke);
    expect(onPaintHexes).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(canvas, stroke);
    expect(onHexClick).not.toHaveBeenCalled();
  });
});

describe('campaign sessions', () => {
  function campaign(campaignName = 'Base') {
    const doc = createInitialCampaignDocument({ campaignName });
    doc.campaignClock.workspaceMode = 'campaign';
    doc.domains = [
      {
        id: 'a',
        name: 'Barony',
        kind: 'barony',
        customKindLabel: '',
        classification: 'civilized',
        color: '#3e78b2',
        seatSettlementId: null,
        tags: [],
        notes: '',
      },
    ];
    const coord = { q: 0, r: 0 };
    doc.domainTerritories = assignTerritoryPieces([], 'a', [{ coord, resolution: 6, part: { kind: 'full' } }]);
    doc.hexes6mi['0,0'] = {
      ...createDefaultHexRecord(coord),
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(100),
    };
    return doc;
  }

  function start(doc = campaign()) {
    window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignDocument(doc));
    return render(<App />);
  }

  function input(id: string) {
    return document.getElementById(id) as HTMLInputElement;
  }

  // Let React resolve lazy drawer modules inside the same interaction.
  async function openDrawer(id: string) {
    await act(async () => {
      fireEvent.click(input(id));
      await vi.dynamicImportSettled();
    });
  }

  async function waitForControl(id: string) {
    await waitFor(() => expect(input(id)).toBeTruthy(), { timeout: 4000 });
    return input(id);
  }

  function chooseFile(id: string, file: Pick<File, 'text'>) {
    fireEvent.change(input(id), { target: { files: [file] } });
  }

  async function load(raw: string) {
    await act(async () => chooseFile('campaign-file-input', { text: async () => raw }));
  }

  function flush() {
    fireEvent(window, new Event('pagehide'));
    return loadCampaignStartup(window.localStorage).doc;
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  function image(name: string): LoadedMapImage {
    return {
      id: name,
      name,
      source: 'file',
      width: 800,
      height: 600,
      element: document.createElement('canvas'),
      revoke: vi.fn(),
    };
  }

  it('keeps the imported campaign, selection and camera intact across all six tasks', async () => {
    let width = 800;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, width, 600),
    );
    const doc = campaign();
    doc.grid.hexMiles = 3;
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    render(<App />);
    await load(serializeCampaignDocument(doc));
    const canvas = input('map-canvas');
    const overlay = input('overlay-mode-select');
    expect(overlay.querySelectorAll('option')).toHaveLength(15);
    expect(overlay.value).toBe('civilization');
    fireEvent.change(overlay, { target: { value: 'terrain' } });
    fireEvent.click(input('zoom-in-btn'));
    const zoom = input('zoom-level-readout').textContent;
    expect(zoom).not.toBe('100%');
    const center = () => {
      fireEvent.pointerMove(canvas, { clientX: width / 2, clientY: 300 });
      return input('cursor-coords-readout').textContent;
    };
    const originalCenter = center();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const panned = center();
    expect(panned).not.toBe(originalCenter);
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300 };
    fireEvent.click(input('tool-brush-btn'));
    fireEvent.pointerDown(canvas, point);
    expect(input('workspace-inspector').hidden).toBe(true);
    await act(async () => {
      fireEvent.pointerUp(canvas, point);
      await vi.dynamicImportSettled();
    });
    expect(await waitForControl('hex-inspector-panel')).toBeTruthy();
    // Simulate the smaller canvas after docking the inspector.
    width = 600;
    fireEvent(window, new Event('resize'));
    flush();
    const before = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    expect(before).toBeTruthy();
    for (const [task, expectedOverlay] of [
      ['realms', 'political_realms'], ['domains', 'political'], ['settlements', 'political'],
      ['population', 'pop_density'], ['review', 'pop_density'], ['territory', 'terrain'],
    ] as const) {
      fireEvent.click(input(`task-${task}`));
      expect(overlay.value).toBe(expectedOverlay);
      expect(input('map-canvas')).toBe(canvas);
      expect(center()).toBe(panned);
      expect(input('zoom-level-readout').textContent).toBe(zoom);
      expect(input('res-3-btn').getAttribute('aria-pressed')).toBe('true');
      expect(input('tool-select-btn').getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByText('1 selected')).toBeTruthy();
      expect(input('topbar-undo-btn').disabled).toBe(true);
      flush();
      expect(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(before);
    }
  });

  it('reviews the latest map overlay until the Judge picks a Review overlay', () => {
    start();
    const overlay = input('overlay-mode-select');
    fireEvent.click(input('task-review'));
    expect(overlay.value).toBe('civilization');
    fireEvent.click(input('task-population'));
    fireEvent.click(input('task-review'));
    expect(overlay.value).toBe('pop_density');
    fireEvent.change(overlay, { target: { value: 'rural_revenue' } });
    fireEvent.click(input('task-domains'));
    fireEvent.click(input('task-review'));
    expect(overlay.value).toBe('rural_revenue');
    expect(input('topbar-undo-btn').disabled).toBe(true);
  });

  it('keeps drafts when collapsing panels and separates browsing from focusing and painting', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
    const doc = campaign();
    doc.domains.push(makeDomain('b', 'March', { liegeDomainId: 'a' }));
    doc.domains.push(makeDomain('c', 'Unrelated'));
    doc.settlements.push(makeSettlement('Westport', 100, 100, 50));
    start(doc);
    const browser = input('campaign-browser');
    const toggleBrowser = screen.getByRole('button', { name: 'Browser' });
    const toggleInspector = screen.getByRole('button', { name: 'Inspector' });
    if (browser.hidden) fireEvent.click(toggleBrowser);
    fireEvent.click(input('task-realms'));
    expect(within(browser).queryByText('March')).toBeNull();
    expect(within(browser).getByText('Barony')).toBeTruthy();
    fireEvent.click(input('task-domains'));
    fireEvent.change(within(browser).getByRole('searchbox'), { target: { value: 'mar' } });
    expect(within(browser).getByText('Barony')).toBeTruthy();
    expect(within(browser).queryByText('Unrelated')).toBeNull();
    fireEvent.click(within(browser).getByText('March'));
    const draft = await waitForControl('new-domain-name-input');
    fireEvent.change(draft, { target: { value: 'Unfinished' } });
    fireEvent.click(toggleInspector);
    expect(input('workspace-inspector').hidden).toBe(true);
    fireEvent.click(input('task-population'));
    fireEvent.click(toggleInspector);
    expect(input('new-domain-name-input').value).toBe('Unfinished');
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    fireEvent.click(screen.getByRole('button', { name: 'Domain population' }));
    expect(scroll.mock.instances.at(-1)).toBe(input('domain-demographics-section'));
    fireEvent.click(input('task-review'));
    fireEvent.click(screen.getByRole('button', { name: 'Domain ledger' }));
    expect(scroll.mock.instances.at(-1)).toBe(input('domain-fiscal-ledger-section'));

    fireEvent.click(input('task-settlements'));
    if (browser.hidden) fireEvent.click(toggleBrowser);
    const zoom = input('zoom-level-readout').textContent;
    fireEvent.click(within(browser).getByText('Westport'));
    await waitForControl('hex-inspector-panel');
    expect(input('zoom-level-readout').textContent).toBe(zoom);
    if (browser.hidden) fireEvent.click(toggleBrowser);
    fireEvent.click(within(browser).getByRole('button', { name: 'Focus Westport' }));
    expect(input('zoom-level-readout').textContent).not.toBe(zoom);
    fireEvent.click(input('task-domains'));
    fireEvent.click(screen.getByRole('button', { name: 'Select for transfer' }));
    expect((await waitForControl('domain-transfer-section')).textContent).toContain('Barony → March');
    expect(input('tool-brush-btn').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(input('paint-domain-territory-btn'));
    expect(input('mode-banner').textContent).toContain('March');
    expect(flush().domains).toHaveLength(3);
  });

  it('brushes a mixed selection before applying status, eligibility and terrain without clearing claims', () => {
    const doc = campaign();
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'a', [
      { coord: { q: 1, r: 0 }, resolution: 6, part: { kind: 'full' } },
    ]);
    doc.hexes6mi['1,0'] = {
      ...createDefaultHexRecord({ q: 1, r: 0 }), domainsEnabledOverride: false, hasRiver: true,
    };
    start(doc);
    const browser = input('campaign-browser');
    if (browser.hidden) fireEvent.click(screen.getByRole('button', { name: 'Browser' }));
    fireEvent.click(input('tool-brush-btn'));
    const canvas = input('map-canvas');
    for (const q of [0, 1]) {
      const { x, y } = hexToImagePoint({ q, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
      const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y };
      fireEvent.pointerDown(canvas, point);
      fireEvent.pointerUp(canvas, point);
    }
    expect(input('topbar-undo-btn').disabled).toBe(true);
    expect(browser.textContent).toContain('2 selected · 6 mi · 1 settled');
    expect(input('hex-river-checkbox').indeterminate).toBe(true);
    expect(input('hex-domains-select').value).toBe('mixed');
    fireEvent.click(input('bulk-declare-civilized-btn'));
    expect(input('hex-domains-badge').textContent).toContain('1/2');
    expect(flush().hexes6mi['1,0']).toMatchObject({ civilized: true, terrain: 'farmland' });
    fireEvent.change(input('hex-domains-select'), { target: { value: 'allow' } });
    fireEvent.click(input('bulk-mark-uncivilized-btn'));
    expect(input('hex-domains-badge').textContent).toBe('Enabled');
    fireEvent.change(input('hex-terrain-select'), { target: { value: '' } });
    fireEvent.change(input('hex-domains-select'), { target: { value: 'disallow' } });
    expect(input('hex-domains-badge').textContent).toBe('Disabled');
    const edited = flush();
    expect(edited.domainTerritories).toEqual(doc.domainTerritories);
    for (const rec of Object.values(edited.hexes6mi)) {
      expect(rec).toMatchObject({ civilized: false, domainsEnabledOverride: false, terrain: null });
    }
  });

  it('builds a realm from an empty campaign and subdivides the selected hex without repainting', async () => {
    start(createInitialCampaignDocument({ campaignName: 'Empty' }));
    const browser = input('campaign-browser');
    const toggle = screen.getByRole('button', { name: 'Browser' });
    if (browser.hidden) fireEvent.click(toggle);
    const canvas = input('map-canvas');
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    fireEvent.click(input('tool-brush-btn'));
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    fireEvent.click(input('hex-civilized-btn'));
    fireEvent.click(input('task-realms'));
    fireEvent.click(screen.getByRole('button', { name: 'Manage domains' }));
    const name = await waitForControl('new-domain-name-input');
    fireEvent.change(name, { target: { value: 'Kingdom' } });
    fireEvent.click(input('create-domain-btn'));
    fireEvent.click(input('assign-selected-hexes-domain-btn'));
    const root = flush().domains[0]!;
    expect(root.liegeDomainId ?? null).toBeNull();
    expect(flush().domainTerritories).toMatchObject([{ domainId: root.id, part: { kind: 'full' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'New vassal' }));
    fireEvent.change(name, { target: { value: 'Westmarch' } });
    fireEvent.click(input('create-domain-btn'));
    const piece = within(input('domain-transfer-section')).getByRole('combobox');
    const west = within(piece).getByRole('option', { name: 'West (left)' }) as HTMLOptionElement;
    fireEvent.change(piece, { target: { value: west.value } });
    fireEvent.click(input('apply-transfer-btn'));
    const saved = flush();
    const child = saved.domains.find((d) => d.liegeDomainId === root.id)!;
    expect(saved.domainTerritories).toHaveLength(2);
    expect(saved.domainTerritories.find((p) => p.domainId === child.id)?.part).toEqual(westHalf);
    expect(saved.domainTerritories.find((p) => p.domainId === root.id)?.part).toEqual(eastHalf);
    fireEvent.change(piece, { target: { value: '0' } });
    expect(input('apply-transfer-btn').disabled).toBe(true);
    expect(input('domain-transfer-section').textContent).toContain('Other owner · Westmarch');
    expect(input('assign-selected-hexes-domain-btn').disabled).toBe(false);
    if (browser.hidden) fireEvent.click(toggle);
    expect(browser.textContent).toContain('Kingdom › Westmarch');
    const expand = within(browser).getByRole('button', { name: 'Vassals of Kingdom' });
    fireEvent.click(expand);
    expect(within(browser).queryByText('Westmarch')).toBeNull();
    fireEvent.click(expand);
    expect(within(browser).getByText('Westmarch')).toBeTruthy();
  });

  it.each(['exempt', 'custom_gp'] as const)('uses the %s campaign default for newly created vassals', async (mode) => {
    const doc = campaign();
    doc.politicsRules.defaultVassalTributeMode = mode;
    start(doc);
    await openDrawer('open-domains-panel-btn');
    fireEvent.change(input('new-domain-liege'), { target: { value: 'a' } });
    fireEvent.change(input('new-domain-name-input'), { target: { value: 'March' } });
    fireEvent.click(input('create-domain-btn'));
    const created = flush().domains.find((d) => d.name === 'March')!;
    expect(created).toMatchObject({ liegeDomainId: 'a', tributeMode: mode });
    expect(created.customTributeGp).toBe(mode === 'custom_gp' ? 0 : undefined);
    expect(created.tributeNeedsRenegotiation).toBeUndefined();
  });

  it('creates nested vassals, moves only direct land, and returns it to the immediate liege', async () => {
    const doc = campaign();
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    start(doc);
    fireEvent.click(input('task-domains'));
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('select-domain-hexes-btn'));
    await openDrawer('open-domains-panel-btn');
    await waitForControl('new-domain-name-input');

    function createVassal(name: string, parent: string) {
      fireEvent.click(screen.getByRole('button', { name: 'New vassal' }));
      expect(input('new-domain-liege').value).toBe(parent);
      fireEvent.change(input('new-domain-name-input'), { target: { value: name } });
      fireEvent.click(input('create-domain-btn'));
      const child = flush().domains.find((d) => d.name === name)!;
      expect(child).toMatchObject({ name, liegeDomainId: parent });
      expect(input('transfer-counts').textContent).toBe('1 selected · 1 eligible · 0 skipped');
      return child.id;
    }

    const march = createVassal('March', 'a');
    const created = flush();
    expect(created.domainTerritories).toEqual(doc.domainTerritories);
    expect(created.campaignClock.events).toHaveLength(1);
    fireEvent.click(input('apply-transfer-btn'));
    expect(flush().campaignClock.events).toHaveLength(2);
    expect(flush().domainTerritories.map((p) => p.domainId)).toEqual([march]);
    expect(input('apply-transfer-btn').disabled).toBe(true);
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush()).toEqual({ ...created, updatedAt: expect.any(String) });
    fireEvent.click(screen.getByRole('button', { name: 'New vassal' }));
    fireEvent.change(input('new-domain-name-input'), { target: { value: 'Keep' } });
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().domains).toHaveLength(1);
    expect(input('domain-transfer-section')).toBeNull();
    expect(input('create-domain-btn').disabled).toBe(true);
    fireEvent.click(input('topbar-redo-btn'));
    fireEvent.click(input('topbar-redo-btn'));
    expect(flush().domainTerritories[0]?.domainId).toBe(march);
    expect(input('create-domain-btn').disabled).toBe(false);

    const keep = createVassal('Keep', march);
    fireEvent.click(input('apply-transfer-btn'));
    expect(flush().domainTerritories.map((p) => p.domainId)).toEqual([keep]);
    fireEvent.click(screen.getByRole('button', { name: 'Return to liege' }));
    expect(input('domain-transfer-section').textContent).toContain('Keep → March');
    fireEvent.click(input('apply-transfer-btn'));
    expect(flush().domainTerritories.map((p) => p.domainId)).toEqual([march]);
    fireEvent.click(screen.getByRole('button', { name: 'Show sovereign realm' }));
    const table = screen.getByRole('table', { name: 'Direct and inclusive holdings' });
    const totals = (row: number) => Array.from(table.querySelectorAll('tbody tr')[row]!.querySelectorAll('td'), (td) => td.textContent);
    expect(totals(0)).toEqual(['0', '1']);
    expect(totals(1)).toEqual(['0', '100']);
    expect(input('domain-transfer-section')).toBeNull();
  });

  it('ends a live domain stroke on task change and preserves its single undo step', () => {
    const doc = campaign();
    doc.domainTerritories = [];
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    start(doc);
    const canvas = input('map-canvas');
    const point = { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    fireEvent.click(input('task-domains'));
    fireEvent.click(screen.getByRole('button', { name: 'Paint land' }));
    fireEvent.pointerDown(canvas, point);
    const stroke = flush();
    expect(stroke.domainTerritories).toHaveLength(1);
    expect(stroke.campaignClock.events).toHaveLength(1);
    fireEvent.click(input('task-settlements'));
    fireEvent.click(screen.getByRole('button', { name: 'Place settlement' }));
    fireEvent.pointerMove(canvas, { ...point, clientX: 350 });
    fireEvent.pointerUp(canvas, point);
    expect(flush()).toEqual(stroke);
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush()).toMatchObject({ domainTerritories: [], campaignClock: { events: [] } });
    expect(input('topbar-undo-btn').disabled).toBe(true);
    fireEvent.click(input('topbar-redo-btn'));
    expect(flush().domainTerritories).toEqual(stroke.domainTerritories);
  });

  it('ends a live stroke on undo so pointer movement cannot repaint it or erase redo', () => {
    const doc = campaign();
    doc.domainTerritories = [];
    start(doc);
    fireEvent.click(input('task-domains'));
    fireEvent.click(screen.getByRole('button', { name: 'Paint land' }));
    const canvas = input('map-canvas');
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    fireEvent.pointerDown(canvas, point);
    expect(flush().domainTerritories).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(flush().domainTerritories).toEqual([]);
    fireEvent.pointerMove(canvas, { ...point, clientX: 63 });
    fireEvent.pointerUp(canvas, point);
    expect(flush().domainTerritories).toEqual([]);
    expect(input('topbar-redo-btn').disabled).toBe(false);
  });

  it('keeps the marker inspector on the correct hex across move history and scale changes', async () => {
    const doc = campaign();
    doc.settlements = [makeSettlement('Port', 54, 122, 50)];
    start(doc);
    const canvas = input('map-canvas');
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    const moved = { ...point, clientX: 450, clientY: 320 };
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerMove(canvas, moved);
    fireEvent.pointerUp(canvas, moved);
    await waitForControl('stl-name-Port');
    expect(flush().settlements[0]?.x).toBe(450);
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().settlements[0]?.x).toBe(54);
    expect(input('inspector-heading').textContent).toBe('Port');
    fireEvent.click(input('topbar-redo-btn'));
    expect(input('stl-name-Port')).toBeTruthy();
    for (const scale of [6, 3, 1]) {
      fireEvent.click(input(`res-${scale}-btn`));
      expect(input('inspector-heading').textContent).toBe('Port');
      expect(input('stl-name-Port')).toBeTruthy();
    }
  });

  it('switches sides on narrow windows and disarms a removed paint target', async ({ onTestFinished }) => {
    const initialWidth = window.innerWidth;
    onTestFinished(() => { Object.assign(window, { innerWidth: initialWidth }); });
    Object.assign(window, { innerWidth: 1440 });
    start();
    const browser = input('campaign-browser');
    const inspector = input('workspace-inspector');
    fireEvent.click(input('task-domains'));
    await openDrawer('open-domains-panel-btn');
    const name = await waitForControl('new-domain-name-input');
    expect(browser.hidden).toBe(false);
    expect(inspector.hidden).toBe(false);
    fireEvent.change(name, { target: { value: 'North' } });
    Object.assign(window, { innerWidth: 800 });
    fireEvent(window, new Event('resize'));
    expect(browser.hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Browser' }));
    expect(browser.hidden).toBe(false);
    expect(inspector.hidden).toBe(true);
    fireEvent.keyDown(window, { key: 'd' });
    expect(browser.hidden).toBe(true);
    expect(inspector.hidden).toBe(false);
    expect(input('new-domain-name-input').value).toBe('North');
    fireEvent.click(input('create-domain-btn'));
    fireEvent.click(input('paint-domain-territory-btn'));
    expect(input('mode-banner').textContent).toContain('North');
    fireEvent.click(input('topbar-undo-btn'));
    expect(input('tool-select-btn').getAttribute('aria-pressed')).toBe('true');
    expect(input('mode-banner')).toBeNull();
    expect(flush().domains.map((d) => d.name)).toEqual(['Barony']);
  });

  it('shares jurisdiction filters between the browser, domain links, roster totals and benchmarks', async () => {
    const doc = campaign();
    doc.domains.push(makeDomain('b', 'March', { liegeDomainId: 'a', seatSettlementId: 'Port' }));
    doc.domains.push(makeDomain('c', 'Keep', { liegeDomainId: 'b' }), makeDomain('d', 'Other'));
    doc.settlements = [
      makeSettlement('Capital', 54, 122, 50),
      makeSettlement('Port', 80, 122, 40, { domainIdOverride: 'b', strongholdValueGp: 5000 }),
      makeSettlement('Hill', 350, 350, 30, { domainIdOverride: 'c' }),
      makeSettlement('Foreign', 40, 100, 25, { domainIdOverride: 'd', strongholdValueGp: 7000 }),
      makeSettlement('Outpost', 450, 450, 10),
    ];
    start(doc);
    fireEvent.click(input('task-settlements'));
    const browser = input('campaign-browser');
    const toggle = screen.getByRole('button', { name: 'Browser' });
    if (browser.hidden) fireEvent.click(toggle);
    fireEvent.change(input('browser-settlement-scope'), { target: { value: 'domain:b' } });
    expect(browser.textContent).toContain('Seat');
    expect(browser.textContent).toContain('Fort');
    expect(browser.textContent).toContain('Override');
    expect(within(browser).queryByText('Capital')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Roster' }));
    const roster = await waitForControl('settlements-panel');
    expect(input('settlements-total-families').textContent).toBe('40');
    expect(input('settlements-total-stronghold').textContent).toBe(`${(5000).toLocaleString()} gp`);
    fireEvent.click(within(roster).getByRole('button', { name: 'Whole realm' }));
    expect(input('settlements-total-count').textContent).toBe('3');
    expect(input('settlements-total-families').textContent).toBe('120');
    expect(roster.textContent).toContain('Barony and all vassals');
    expect(roster.textContent).not.toContain('Foreign');
    expect(roster.querySelector('.stronghold-benchmark-list')?.textContent).toContain('March');
    expect(roster.querySelector('.stronghold-benchmark-list')?.textContent).not.toContain('Other');
    fireEvent.change(input('settlements-domain-filter'), { target: { value: 'unclaimed' } });
    expect(input('settlements-total-families').textContent).toBe('10');
    expect(roster.querySelector('.stronghold-benchmark-list')).toBeNull();
    if (browser.hidden) fireEvent.click(toggle);
    expect(input('browser-settlement-scope').value).toBe('unclaimed');
    expect(within(browser).getByText('Outpost')).toBeTruthy();
    expect(within(browser).queryByText('Port')).toBeNull();
    fireEvent.change(input('browser-settlement-scope'), { target: { value: 'all' } });
    expect(input('topbar-undo-btn').disabled).toBe(true);
    fireEvent.click(input('task-domains'));
    if (browser.hidden) fireEvent.click(toggle);
    fireEvent.click(within(browser).getByText('March'));
    await waitForControl('domain-overview-section');
    fireEvent.click(screen.getByRole('button', { name: 'Direct settlements (1)' }));
    expect((await waitForControl('settlements-total-families')).textContent).toBe('40');
    fireEvent.click(within(input('settlements-panel')).getByRole('button', { name: 'Port' }));
    await waitForControl('hex-settlements-section');
    fireEvent.click(screen.getByRole('button', { name: 'Open roster' }));
    expect((await waitForControl('settlements-domain-filter')).value).toBe('domain:b');
    expect(input('settlements-total-families').textContent).toBe('40');
    expect(input('topbar-undo-btn').disabled).toBe(true);
  });

  it('inspects the clicked town first, preserves drafts and keeps seat changes separate from ownership', async () => {
    const doc = campaign();
    doc.domains.push(makeDomain('b', 'March'));
    doc.settlements = [
      makeSettlement('Abbey', 30, 122, 50),
      makeSettlement('Port', 80, 122, 40, { domainIdOverride: 'b' }),
    ];
    start(doc);
    fireEvent.click(input('task-domains'));
    await openDrawer('open-domains-panel-btn');
    fireEvent.change(await waitForControl('new-domain-name-input'), { target: { value: 'Unfinished' } });
    const zoom = input('zoom-level-readout').textContent;
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 80, clientY: 122 };
    const canvas = input('map-canvas');
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    const section = await waitForControl('hex-settlements-section');
    expect(scroll.mock.instances.at(-1)).toBe(section);
    expect(section.querySelector('[data-settlement-id]')?.getAttribute('data-settlement-id')).toBe('Port');
    expect(input('inspector-heading').textContent).toBe('Port');
    expect(section.textContent).toContain('Territory · Barony');
    expect(input('task-domains').getAttribute('aria-current')).toBe('step');
    expect(input('zoom-level-readout').textContent).toBe(zoom);
    expect(document.querySelector('.map-target')?.textContent).toContain('Barony');
    const port = within(section.querySelector<HTMLElement>('.settlement-inspector')!);
    fireEvent.change(port.getByPlaceholderText(/Add tag/), { target: { value: 'draft' } });
    fireEvent.click(port.getByRole('button', { name: 'Set as seat' }));
    const seat = () => flush().domains.find((d) => d.id === 'b')?.seatSettlementId;
    expect(seat()).toBe('Port');
    fireEvent.click(input('topbar-undo-btn'));
    expect(seat()).toBeNull();
    fireEvent.click(input('topbar-redo-btn'));
    expect(seat()).toBe('Port');
    fireEvent.change(input('stl-dom-Port'), { target: { value: 'auto' } });
    expect(seat()).toBe('Port');
    expect(port.getByText('Seat of', { exact: false })).toBeTruthy();
    fireEvent.click(port.getByRole('button', { name: 'March' }));
    expect((await waitForControl('new-domain-name-input')).value).toBe('Unfinished');
    expect(input('edit-domain-seat-select').value).toBe('Port');
    fireEvent.click(screen.getByRole('button', { name: 'Port' }));
    await waitForControl('stl-name-Port');
    expect(screen.getByDisplayValue('draft')).toBeTruthy();
    fireEvent.change(input('stl-fam-Port'), { target: { value: '75' } });
    fireEvent.change(input('stl-shval-Port'), { target: { value: '4000' } });
    const saved = flush();
    expect(saved.settlements.find((s) => s.id === 'Port')).toMatchObject({
      urbanFamilies: 75, strongholdValueGp: 4000, isFortified: true, x: 80, y: 122, tags: [],
    });
    expect(saved.domainTerritories).toEqual(doc.domainTerritories);
  });

  it('keeps global rules in Settings and resets unsaved drafts on campaign import', async () => {
    start();
    await openDrawer('open-domains-panel-btn');
    fireEvent.change(await waitForControl('new-domain-name-input'), { target: { value: 'Draft' } });
    expect(input('demographic-rules-section')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = await waitForControl('campaign-settings-panel');
    expect(input('demographic-rules-section')).toBeTruthy();
    expect(input('mining-rules-section')).toBeTruthy();
    const politics = within(settings).getByText('Feudal & Allegiance Rules').parentElement!;
    fireEvent.click(within(politics).getByRole('button'));
    const loyalty = input('politics-non-henchman-loyalty');
    const before = loyalty.value;
    fireEvent.change(loyalty, { target: { value: '-4' } });
    expect(flush().politicsRules.nonHenchmanBaseLoyalty).toBe(-4);
    fireEvent.click(input('topbar-undo-btn'));
    expect(loyalty.value).toBe(before);
    await openDrawer('open-inspector-btn');
    await waitForControl('hex-inspector-panel');
    expect(input('save-campaign-btn')).toBeNull();
    expect(input('topbar-save-json-btn')).toBeTruthy();
    await load(serializeCampaignDocument(campaign('Other world')));
    await openDrawer('open-domains-panel-btn');
    expect((await waitForControl('new-domain-name-input')).value).toBe('');
  });

  function summaryButton(name: string) {
    if (input('campaign-browser').hidden) fireEvent.click(screen.getByRole('button', { name: 'Browser' }));
    return within(input('planning-summary')).getByRole('button', { name });
  }

  it('plans direct population without changing a vassal and preserves a hidden brush draft', async () => {
    const doc = campaign();
    doc.domains.push(makeDomain('b', 'March', { liegeDomainId: 'a' }));
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'b', [cell(6, 1)]);
    doc.hexes6mi['1,0'] = { ...doc.hexes6mi['0,0']!, q: 1, demographics: createDefaultHexDemographics(50) };
    start(doc);
    const vassal = flush().hexes6mi['1,0'];
    fireEvent.click(input('task-population'));
    const families = () => Array.from(input('planning-summary').querySelectorAll('tbody tr:nth-child(2) td'), el => el.textContent);
    expect(families()).toEqual(['100', '150']);
    fireEvent.click(summaryButton('Big Brush'));
    fireEvent.change(await waitForControl('big-brush-rural-input'), { target: { value: '120' } });
    expect(input('big-brush-preview-summary').textContent).toContain('100 → 120');
    fireEvent.click(input('toggle-domain-big-brush-btn'));
    const nav = within(screen.getByRole('navigation', { name: 'Domain sections' }));
    fireEvent.click(nav.getByRole('button', { name: 'Economy' }));
    expect(document.activeElement?.id).toBe('domain-fiscal-ledger-section');
    fireEvent.click(nav.getByRole('button', { name: 'Population' }));
    fireEvent.click(summaryButton('Serfdom & races'));
    expect(document.activeElement?.id).toBe('big-brush-composition');
    expect(input('big-brush-rural-input').value).toBe('120');
    expect(input('topbar-undo-btn').disabled).toBe(true);
    fireEvent.click(input('apply-domain-big-brush-btn'));
    expect(families()).toEqual(['120', '170']);
    expect(flush().hexes6mi['1,0']).toEqual(vassal);
    fireEvent.click(input('topbar-undo-btn'));
    expect(families()).toEqual(['100', '150']);
    fireEvent.change(input('big-brush-rural-input'), { target: { value: '125' } });
    fireEvent.click(screen.getByRole('button', { name: 'Summary' }));
    expect(document.activeElement?.id).toBe('planning-summary');
    fireEvent.change(within(input('planning-summary')).getByRole('combobox'), { target: { value: 'b' } });
    fireEvent.click(summaryButton('Big Brush'));
    expect(input('big-brush-rural-input').value).toBe('50');
    expect(input('apply-domain-big-brush-btn').disabled).toBe(true);
    expect(input('planning-summary').textContent).toContain('Sovereign realm · Barony · 150 families');
    fireEvent.click(input('toggle-domain-big-brush-btn'));
    await load(serializeCampaignDocument(campaign('Other world')));
    expect(input('toggle-domain-big-brush-btn').getAttribute('aria-expanded')).toBe('false');
  });

  it('reviews the selected domain and opens its ledger, ruler and campaign without making edits', async () => {
    const doc = campaign();
    doc.rulers = [createDefaultRulerRecord('x', 'First'), createDefaultRulerRecord('y', 'Second')];
    doc.domains[0]!.rulerId = 'y';
    doc.domains[0]!.currentMoraleScore = 2;
    start(doc);
    const before = flush();
    fireEvent.keyDown(input('task-territory'), { key: 'End' });
    expect(document.activeElement?.id).toBe('task-review');
    expect(input('task-territory').getAttribute('aria-current')).toBe('step');
    fireEvent.click(input('task-review'));
    const summary = within(input('planning-summary'));
    expect(summary.getByText('Second')).toBeTruthy();
    expect(summary.getByText('Morale', { selector: 'dt' }).nextElementSibling?.textContent).toContain('+2');
    const income = summary.getByText('Net income').nextElementSibling?.textContent;
    fireEvent.click(summaryButton('Open ledger'));
    expect((await waitForControl('ledger-net-income')).textContent).toBe(`${income} gp/mo`);
    expect(document.activeElement?.id).toBe('domain-fiscal-ledger-section');
    fireEvent.click(summaryButton('Seat'));
    const seat = input('edit-domain-seat-select');
    expect(seat.closest('details')?.open).toBe(true);
    expect(document.activeElement).toBe(seat);
    expect(seat.tabIndex).toBe(0);
    fireEvent.click(within(input('domain-overview-section')).getByRole('button', { name: 'Second' }));
    await waitForControl('ruler-attributes-section');
    expect(document.activeElement?.id).toBe('ruler-attributes-section');
    fireEvent.click(summaryButton('Authority'));
    expect((await waitForControl('ruler-name-input')).value).toBe('Second');
    expect(document.activeElement?.id).toBe('ruler-authority-section');
    fireEvent.click(summaryButton('Chronicle'));
    await waitForControl('chronicle-section');
    expect(document.activeElement?.id).toBe('chronicle-section');
    fireEvent.click(summaryButton('Monthly turn'));
    await waitForControl('turn-rules-section');
    expect(document.activeElement?.id).toBe('turn-rules-section');
    expect(input('topbar-undo-btn').disabled).toBe(true);
    expect(flush()).toEqual({ ...before, updatedAt: expect.any(String) });
  });

  it('offers creation and region details in an empty generative review', async () => {
    start(createInitialCampaignDocument());
    fireEvent.click(input('task-review'));
    expect(input('planning-summary').textContent).not.toContain('Monthly turn');
    fireEvent.click(summaryButton('Region details'));
    await waitForControl('regional-demographics-section');
    expect(document.activeElement?.id).toBe('regional-demographics-section');
    fireEvent.click(summaryButton('Create domain'));
    await waitForControl('domain-create-section');
    expect(document.activeElement?.id).toBe('domain-create-section');
  });

  it('focuses a placed mine and keeps local feature drafts across inspector sections', async () => {
    start();
    fireEvent.click(input('task-population'));
    fireEvent.click(screen.getByRole('button', { name: 'Place mine' }));
    const canvas = input('map-canvas');
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    await waitForControl('hex-mines-section');
    expect(document.activeElement?.getAttribute('data-mine-id')).toBe(flush().mines[0]!.id);
    fireEvent.click(screen.getByRole('button', { name: 'Local population' }));
    expect(document.activeElement?.id).toBe('hex-demographics-section');
    const nav = within(screen.getByRole('navigation', { name: 'Inspector sections' }));
    for (const button of nav.getAllByRole('button')) expect(input(button.getAttribute('aria-controls')!)).toBeTruthy();
    fireEvent.click(nav.getByRole('button', { name: 'Features' }));
    fireEvent.click(input('open-add-feature-btn'));
    fireEvent.change(input('new-feature-name'), { target: { value: 'Forgotten bridge' } });
    fireEvent.click(nav.getByRole('button', { name: 'Mines' }));
    expect(document.activeElement?.id).toBe('hex-mines-section');
    fireEvent.click(nav.getByRole('button', { name: 'Features' }));
    expect(input('new-feature-name').value).toBe('Forgotten bridge');
  });

  it('disarms paint when browsing a feature and focuses a new mine after a local shortcut', async () => {
    start();
    const canvas = input('map-canvas');
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 54, clientY: 122 };
    fireEvent.click(screen.getByRole('button', { name: 'Place feature' }));
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    await waitForControl('hex-features-section');
    const feature = flush().features[0]!;
    fireEvent.click(input('task-domains'));
    fireEvent.click(screen.getByRole('button', { name: 'Paint land' }));
    const browser = input('campaign-browser');
    if (browser.hidden) fireEvent.click(screen.getByRole('button', { name: 'Browser' }));
    fireEvent.change(within(browser).getByLabelText('Browse by type'), { target: { value: 'feature' } });
    fireEvent.click(within(browser).getByText(feature.name));
    expect(input('tool-select-btn').getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement?.getAttribute('data-feature-id')).toBe(feature.id);
    fireEvent.click(input('task-population'));
    fireEvent.click(screen.getByRole('button', { name: 'Local population' }));
    fireEvent.click(input('add-hex-mine-btn'));
    expect(document.activeElement?.getAttribute('data-mine-id')).toBe(flush().mines[0]!.id);
  });

  it('logs map and inspector placements identically and undoes the corresponding entry', async () => {
    const doc = campaign();
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    start(doc);
    await openDrawer('open-settlements-panel-btn');
    fireEvent.click(await waitForControl('settlements-tab-place-btn'));
    const canvas = input('map-canvas');
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300 };
    fireEvent.pointerDown(canvas, point);
    fireEvent.pointerUp(canvas, point);
    fireEvent.click(await waitForControl('add-another-settlement-btn'));
    const { settlements, campaignClock } = flush();
    expect(settlements).toHaveLength(2);
    expect(campaignClock.events.map((e) => e.settlementId)).toEqual(settlements.map((s) => s.id));
    expect(campaignClock.events[1]?.hexKey).toBe(campaignClock.events[0]?.hexKey);
    fireEvent.click(input('undo-hex-btn'));
    const undone = flush();
    expect(undone.settlements).toEqual(settlements.slice(0, 1));
    expect(undone.campaignClock.events).toEqual(campaignClock.events.slice(0, 1));
  });

  it('creates a domain through the lazy drawers and toggles the grid', async () => {
    render(<App />);

    // Topbar and footer HUD mount immediately
    expect(screen.getByText('C1028')).toBeTruthy();
    expect(document.getElementById('campaign-count-readout')?.textContent).toContain('0 domains');

    // Toggle hex grid button
    const gridBtn = document.getElementById('toggle-grid-btn') as HTMLButtonElement;
    const initialPressed = gridBtn.getAttribute('aria-pressed');
    fireEvent.click(gridBtn);
    expect(gridBtn.getAttribute('aria-pressed')).toBe(initialPressed === 'true' ? 'false' : 'true');

    // Open lazy-loaded Domains drawer and create a domain
    await openDrawer('open-domains-panel-btn');
    const nameInput = await waitForControl('new-domain-name-input');
    fireEvent.change(nameInput, { target: { value: 'Barony of Arrat' } });
    fireEvent.click(document.getElementById('create-domain-btn')!);

    expect(document.getElementById('open-domains-panel-btn')?.textContent).toContain('Domains (1)');
    expect(document.getElementById('campaign-count-readout')?.textContent).toContain('1 domains');

    // Open lazy-loaded Scale/Grid drawer
    await openDrawer('open-grid-panel-btn');
    await waitForControl('grid-controls-panel');

    // Open lazy-loaded Inspector drawer
    await openDrawer('open-inspector-btn');
    await waitForControl('hex-inspector-panel');
  });

  it('keeps both profiles on reassignment, erasure and deletion until an explicit merge', async () => {
    const doc = campaign();
    const coord = { q: 0, r: 0 };
    doc.domains.push({ ...doc.domains[0]!, id: 'b', name: 'South' });
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'b', [
      { coord, resolution: 6, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);
    const demo = createDefaultHexDemographics(480);
    demo.halfOverrides = {
      axis: 'vertical',
      negative: { ...createDefaultRuralProfile(480), churchSharePct: 25 },
      positive: createDefaultRuralProfile(0),
    };
    doc.hexes6mi['0,0']!.demographics = demo;
    doc.hexes3mi['1,0'] = {
      ...createDefaultHexRecord({ q: 1, r: 0 }),
      demographics: createDefaultHexDemographics(0, { explicitOverride: true }),
    };
    const checkPopulation = () => {
      const current = flush();
      const summary = computeRegionalDemographicsSummary(
        current.domains,
        current.domainTerritories,
        [],
        current,
        current.grid,
        current.calibration,
        current.demographicRules,
      );
      expect(summary.ruralFamilies).toBeCloseTo(480);
      expect(summary.churchFamilies).toBeCloseTo(120);
      expect(current.hexes6mi['0,0']!.demographics?.halfOverrides?.positive.ruralFamilies).toBe(0);
    };
    start(doc);
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('select-domain-hexes-btn'));
    fireEvent.click(await waitForControl('inspector-assign-full-hex-btn'));
    expect(flush().domainTerritories[0]?.part.kind).toBe('full');
    checkPopulation();
    expect(input('hex-half-demo-override-toggle').checked).toBe(true);
    fireEvent.click(input('inspector-clear-ownership-btn'));
    expect(flush().domainTerritories).toHaveLength(0);
    checkPopulation();
    fireEvent.click(input('undo-hex-btn'));
    fireEvent.click(input('hex-half-demo-override-toggle'));
    expect(flush().hexes6mi['0,0']!.demographics?.halfOverrides).toBeNull();
    fireEvent.click(input('undo-hex-btn'));
    checkPopulation();
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('delete-domain-btn'));
    fireEvent.click(input('confirm-delete-domain-btn'));
    expect(flush().domains).toHaveLength(1);
    checkPopulation();
  });

  it('disables both over-budget edits but allows clamping to the maximum', () => {
    const doc = campaign();
    const coord = { q: 1, r: 0 };
    doc.hexes6mi['1,0'] = { ...createDefaultHexRecord(coord), demographics: createDefaultHexDemographics(100) };
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'a', [
      { coord, resolution: 6, part: { kind: 'full' } },
    ]);
    doc.settlements = ['town', 'other'].map((id) => ({
      id,
      name: id,
      x: 0,
      y: 0,
      settlementType: 'village',
      urbanFamilies: 100,
      domainIdOverride: 'a',
      marketClassOverride: null,
      isFortified: false,
      source: 'manual',
      tags: [],
      notes: '',
    }));
    const apply = vi.fn();
    const shared = {
      domains: doc.domains,
      domainTerritories: doc.domainTerritories,
      hexGridConfig: doc.grid,
      calibration: doc.calibration,
      demographicRules: doc.demographicRules,
    };
    render(
      <>
        <HexDemographicsSection
          {...shared}
          hexLayers={doc}
          activeResolution={6}
          selectedCoords={[{ q: 0, r: 0 }]}
          onUpdateSelectedHexes={vi.fn()}
          onRedistributeHexRuralWithinDomain={apply}
        />
        <SettlementEditorCard
          {...shared}
          allSettlements={doc.settlements}
          settlement={doc.settlements[0]!}
          isHighlighted={false}
          onUpdate={vi.fn()}
          onDelete={vi.fn()}
          onFocus={vi.fn()}
          onRedistributeUrbanWithinDomain={apply}
        />
      </>,
    );
    for (const [toggle, target, button, clamp] of [
      [
        'hex-fix-domain-total-toggle',
        'hex-redistribute-target-input',
        'hex-redistribute-apply-btn',
        'hex-redistribute-clamp-btn',
      ],
      [
        'stl-fix-domain-urban-toggle-town',
        'stl-redistribute-target-town',
        'stl-redistribute-apply-btn-town',
        'stl-redistribute-clamp-btn-town',
      ],
    ] as const) {
      fireEvent.click(input(toggle));
      fireEvent.change(input(target), { target: { value: '300' } });
      expect(input(button).disabled).toBe(true);
      fireEvent.click(input(button));
      expect(apply).not.toHaveBeenCalled();
      fireEvent.click(input(clamp));
      expect(input(target).value).toBe('200');
      expect(input(button).disabled).toBe(false);
    }
  });

  it('preserves the world, undo stack and stored bytes after a failed import', async () => {
    start();
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('select-domain-hexes-btn'));
    const field = await waitForControl('hex-lv-override-input');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '1' } });
    fireEvent.change(field, { target: { value: '12' } });
    fireEvent.blur(field);
    expect(flush().hexes6mi['0,0']?.landValue?.landValueOverride).toBe(12);
    const before = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    await load('{"schemaVersion":11,"domains":"broken"}');
    expect(input('error-banner')).toBeTruthy();
    expect(flush().domains).toHaveLength(1);
    expect(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(before);
    fireEvent.click(input('undo-hex-btn'));
    expect(input('hex-lv-override-input').value).toBe('');
    expect(input('undo-hex-btn').disabled).toBe(true);
    fireEvent.click(input('redo-hex-btn'));
    expect(input('hex-lv-override-input').value).toBe('12');
  });

  it('clears direct land value without committing untouched inherited fields', async () => {
    const doc = campaign();
    const coord = { q: 0, r: 0 };
    doc.grid.hexMiles = 3;
    doc.domainTerritories = assignTerritoryPieces([], 'a', [{ coord, resolution: 3, part: { kind: 'full' } }]);
    doc.hexes6mi['0,0']!.landValue = {
      baseRoll: 4,
      rolledFormula: '3d3',
      oreMode: 'jj_lv_bonus',
      jjOreGrade: null,
      improvementBonus: 1,
      landValueOverride: 8,
    };
    start(doc);
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('select-domain-hexes-btn'));
    const field = await waitForControl('hex-lv-override-input');
    expect(field.placeholder).toContain('Inherited override (8 gp)');
    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(input('hex-effective-lv-badge').textContent).toContain('LV 8 gp/fam');
    expect(input('undo-hex-btn').disabled).toBe(true);
    expect(flush().hexes3mi['0,0']).toBeUndefined();

    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '9' } });
    fireEvent.blur(field);
    expect(flush().hexes3mi['0,0']?.landValue?.landValueOverride).toBe(9);
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(flush().hexes3mi['0,0']?.landValue?.landValueOverride).toBeNull();
  });

  function tributeCampaign() {
    const { hexLayers, territories } = asymmetricHoldings();
    const doc = createInitialCampaignDocument({
      ...hexLayers,
      domains: [
        makeDomain('a', 'Liege'),
        makeDomain('b', 'Vassal', { liegeDomainId: 'a' }),
        makeDomain('d', 'East'),
      ],
      domainTerritories: territories,
      settlements: [makeSettlement('town', 42, 122, 50, { settlementType: 'hamlet' })],
    });
    doc.campaignClock.workspaceMode = 'campaign';
    doc.campaignClock.autoSnapshotOnMonthAdvance = true;
    return doc;
  }

  it('preserves split holdings and tribute through edit, undo, redo, export, reload and a turn', async () => {
    start(tributeCampaign());

    const check = (urban: number, rural: number, tribute: number) => {
      const current = flush();
      expect(current.settlements[0]?.urbanFamilies).toBe(urban);
      expect(current.hexes6mi['0,0']?.demographics?.halfOverrides?.negative.ruralFamilies).toBe(480);
      expect(current.domains.find((d) => d.id === 'b')?.liegeDomainId).toBe('a');
      const region = computeRegionalDemographicsSummary(
        current.domains, current.domainTerritories, current.settlements, current,
        current.grid, current.calibration, current.demographicRules,
      );
      expect(region.totalFamilies).toBeCloseTo(360 + rural + urban, 6);
      const select = (name: string) => fireEvent.click(screen.getByText(name, { selector: '.domain-list-name' }));
      select('East');
      expect(input('domain-demo-rural').textContent).toBe('0');
      select('Vassal');
      expect(input('domain-demo-rural').textContent).toBe(String(rural));
      expect(input('domain-demo-urban').textContent).toBe(String(urban));
      expect(input('ledger-tribute-out').textContent).toBe(`${tribute} gp`);
      select('Liege');
      expect(input('domain-demo-rural').textContent).toBe('360');
      expect(input('ledger-tribute-in').textContent).toBe(`${tribute} gp`);
      expect(input('domains-panel').textContent).toContain(`Actual tribute received: ${tribute} gp/mo`);
      return current;
    };

    await openDrawer('open-domains-panel-btn');
    check(50, 120, 320);
    await openDrawer('open-settlements-panel-btn');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(input('stl-fam-town'), { target: { value: '100' } });
    await openDrawer('open-domains-panel-btn');
    check(100, 120, 460);
    fireEvent.click(screen.getByTitle('Undo (Ctrl+Z)'));
    check(50, 120, 320);
    fireEvent.click(screen.getByTitle('Redo (Ctrl+Y)'));
    check(100, 120, 460);

    // Capture the actual download and feed those same bytes into the file input.
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:campaign');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(input('topbar-save-json-btn'));
    const exported = url.mock.calls[0]![0] as Blob;
    await load(await exported.text());
    expect((await waitForControl('domains-panel')).textContent).toContain('Liege');
    expect(screen.getByTitle('Undo (Ctrl+Z)').hasAttribute('disabled')).toBe(true);
    check(100, 120, 460);

    await openDrawer('topbar-monthly-turn-btn');
    expect(screen.getByLabelText(/Advance clock.*save a checkpoint/)).toBeTruthy();
    for (const id of ['a', 'b', 'd']) {
      const delta = input(`turn-final-delta-${id}`);
      fireEvent.focus(delta);
      fireEvent.change(delta, { target: { value: id === 'b' ? '60' : '0' } });
      fireEvent.blur(delta);
    }
    fireEvent.click(input('apply-monthly-turn-btn'));
    await openDrawer('open-domains-panel-btn');
    const resolved = check(100, 180, 530);
    const checkpoint = resolved.campaignClock.snapshots.at(-1)!;
    expect(checkpoint.date).toEqual({ day: 1, month: 2, year: 1028 });
    expect(checkpoint.totalFamilies).toBeCloseTo(640);
    expect(checkpoint.domains.find((d) => d.domainId === 'b')?.ruralFamilies).toBeCloseTo(180);
    expect(resolved.hexes3mi['0,0']?.demographics?.halfOverrides?.positive.ruralFamilies).toBe(0);
  });

  it('shows the same fiscal family bases as the ledger when a hamlet is below 75 families', async () => {
    start(tributeCampaign());
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(screen.getByText('Vassal', { selector: '.domain-list-name' }));
    expect(input('domain-demo-urban').textContent).toBe('50');
    expect(input('ledger-garrison-expense').previousElementSibling?.textContent).toContain('120 fam');
    expect(input('ledger-service-revenue').previousElementSibling?.textContent).toContain('4× 90)');
    expect(input('ledger-tithe-expense').previousElementSibling?.textContent).toContain('× 90)');
  });

  it('remembers explicit zero tribute across formula mode, reload and both tribute editors', async () => {
    const doc = tributeCampaign();
    Object.assign(doc.domains.find((d) => d.id === 'b')!, {
      tributeMode: 'custom_gp', customTributeGp: 0, tributeNotes: 'Harvest truce',
    });
    const first = start(doc);
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(screen.getByText('Vassal', { selector: '.domain-list-name' }));
    fireEvent.click(input('reset-rr-tribute-btn'));
    expect(input('ledger-tribute-out').textContent).toBe('320 gp');
    expect(flush().domains.find((d) => d.id === 'b')?.customTributeGp).toBe(0);
    first.unmount();
    render(<App />);
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(screen.getByText('Liege', { selector: '.domain-list-name' }));
    const inline = input('liege-vassal-tribute-mode-b');
    fireEvent.change(inline, { target: { value: 'custom_gp' } });
    expect(input('liege-vassal-tribute-gp-b').value).toBe('0');
    fireEvent.change(inline, { target: { value: 'rr_formula' } });
    fireEvent.click(screen.getByText('Vassal', { selector: '.domain-list-name' }));
    fireEvent.change(input('edit-domain-tribute-mode'), { target: { value: 'custom_gp' } });
    expect(input('ledger-tribute-out').textContent).toBe('0 gp');
    expect(input('edit-domain-tribute-notes').value).toBe('Harvest truce');
  });

  it('locks negotiated tribute against population drift, supports inline liege edits, resets on liege switch, and exposes deviation loyalty', async () => {
    start(tributeCampaign());
    const select = (name: string) =>
      fireEvent.click(screen.getByText(name, { selector: '.domain-list-name' }));

    await openDrawer('open-domains-panel-btn');
    select('Vassal');
    // Starts on RR estimate: 120 rural fam (<75 hamlet excluded) -> 320 gp
    expect(input('ledger-tribute-out').textContent).toBe('320 gp');
    fireEvent.click(input('lock-domain-tribute-btn'));
    expect(flush().domains.find((d) => d.id === 'b')).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 320,
    });

    // Grow settlement population to 100 urban fam (RR estimate jumps to 460 gp),
    // but locked negotiated tribute remains fixed at 320 gp!
    await openDrawer('open-settlements-panel-btn');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(input('stl-fam-town'), { target: { value: '100' } });
    await openDrawer('open-domains-panel-btn');
    select('Vassal');
    expect(input('ledger-tribute-out').textContent).toBe('320 gp');
    expect(input('domain-tribute-benchmark-hint').textContent).toContain('460 gp/mo');

    // Edit the vassal's negotiated tribute inline from the Liege's Realm Totals panel
    select('Liege');
    const inlineInput = input('liege-vassal-tribute-gp-b');
    fireEvent.focus(inlineInput);
    fireEvent.change(inlineInput, { target: { value: '700' } });
    fireEvent.blur(inlineInput);
    expect(input('ledger-tribute-in').textContent).toBe('700 gp');
    expect(input('domains-panel').textContent).toContain('Actual tribute received: 700 gp/mo');
    select('Vassal');
    expect(input('ledger-tribute-out').textContent).toBe('700 gp');

    // 700 gp vs 460 gp benchmark is +52% (>= 2× 25% threshold): advisory only until opted in
    expect(input('domains-panel').textContent).toContain('Advisory only');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = await waitForControl('campaign-settings-panel');
    const politics = within(settings).getByText('Feudal & Allegiance Rules').parentElement!;
    fireEvent.click(within(politics).getByRole('button'));
    fireEvent.click(input('politics-tribute-deviation-loyalty-toggle'));
    await openDrawer('open-domains-panel-btn');
    select('Vassal');
    expect(input('domains-panel').textContent).toContain('Tribute -2');
    expect(input('domains-panel').textContent).toContain('Loyalty modifier active');

    // Switching liege from Liege (a) to East (d) resets custom tribute & flags renegotiation
    fireEvent.change(input('edit-domain-liege-select'), { target: { value: 'd' } });
    expect(flush().domains.find((d) => d.id === 'b')).toMatchObject({
      liegeDomainId: 'd',
      tributeNeedsRenegotiation: true,
    });
    expect(input('domain-tribute-renegotiate-banner')).toBeTruthy();
    expect(input('ledger-tribute-out').textContent).toBe('460 gp');

    // Confirming or locking clears the renegotiation banner
    fireEvent.click(input('renegotiate-lock-tribute-btn'));
    expect(document.getElementById('domain-tribute-renegotiate-banner')).toBeNull();
    expect(flush().domains.find((d) => d.id === 'b')).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 460,
    });
  });

  it('bulk-locks formula vassals from both the overlord realm panel and Campaign Settings in a single undoable step', async () => {
    const doc = tributeCampaign();
    // Make East (d) also a vassal of Liege (a) so Liege has two formula-driven vassals
    doc.domains = doc.domains.map((d) => (d.id === 'd' ? { ...d, liegeDomainId: 'a' } : d));
    start(doc);
    const select = (name: string) =>
      fireEvent.click(screen.getByText(name, { selector: '.domain-list-name' }));

    await openDrawer('open-domains-panel-btn');
    select('Liege');
    fireEvent.click(input('lock-realm-vassal-tributes-btn'));
    expect(flush().domains.find((d) => d.id === 'b')).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 320,
    });
    expect(flush().domains.find((d) => d.id === 'd')).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 0,
    });
    expect(document.getElementById('lock-realm-vassal-tributes-btn')).toBeNull();

    // Single Undo restores both vassals back to RR formula mode
    fireEvent.click(screen.getByTitle('Undo (Ctrl+Z)'));
    expect(flush().domains.find((d) => d.id === 'b')?.tributeMode).toBeUndefined();
    expect(flush().domains.find((d) => d.id === 'd')?.tributeMode).toBeUndefined();

    // Campaign Settings bulk button locks all formula vassals across the campaign
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = await waitForControl('campaign-settings-panel');
    const politics = within(settings).getByText('Feudal & Allegiance Rules').parentElement!;
    fireEvent.click(within(politics).getByRole('button'));
    const lockAllBtn = input('lock-all-campaign-tributes-btn');
    expect(lockAllBtn.disabled).toBe(false);
    fireEvent.click(lockAllBtn);
    expect(flush().domains.find((d) => d.id === 'b')).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 320,
    });
    expect(input('lock-all-campaign-tributes-btn').disabled).toBe(true);
  });

  it('advances without a checkpoint when automatic snapshots are off and stops at the last month', async () => {
    const doc = campaign();
    doc.campaignClock.autoSnapshotOnMonthAdvance = false;
    doc.campaignClock.currentDate = { day: 1, month: 11, year: 99999 };
    start(doc);
    await openDrawer('topbar-monthly-turn-btn');
    expect(screen.getByLabelText(/automatic checkpoints off/)).toBeTruthy();
    expect(input('turn-advance-month-toggle').checked).toBe(true);
    fireEvent.click(input('apply-monthly-turn-btn'));
    expect(flush().campaignClock).toMatchObject({
      currentDate: { day: 1, month: 12, year: 99999 }, snapshots: [],
    });
    expect(input('turn-advance-month-toggle').disabled).toBe(true);
    expect(input('turn-advance-month-toggle').checked).toBe(false);
  });

  it('keeps drafts on failure and discards them on a successful reload', async () => {
    start();
    fireEvent.click(input('topbar-monthly-turn-btn'));
    const delta = await waitForControl('turn-final-delta-a');
    const original = delta.value;
    fireEvent.change(delta, { target: { value: '75' } });
    fireEvent.change(input('turn-seed-input'), { target: { value: 'old-seed' } });
    await load('{');
    expect(input('turn-final-delta-a').value).toBe('75');
    expect(input('turn-seed-input').value).toBe('old-seed');
    await load(serializeCampaignDocument(campaign()));
    expect(input('turn-seed-input').value).toBe('');
    expect(input('turn-final-delta-a').value).toBe(original);
  });

  it('disarms Clear All and prevents a delayed import from reverting a reset', async () => {
    start();
    await openDrawer('open-map-setup-btn');
    fireEvent.click(await waitForControl('setup-reset-campaign-btn'));
    expect(input('setup-confirm-reset-campaign-btn')).toBeTruthy();
    await load(serializeCampaignDocument(campaign('Second')));
    expect(input('setup-confirm-reset-campaign-btn')).toBeNull();
    const pending = deferred<string>();
    chooseFile('campaign-file-input', { text: () => pending.promise });
    fireEvent.click(input('setup-reset-campaign-btn'));
    fireEvent.click(input('setup-confirm-reset-campaign-btn'));
    await act(async () => pending.resolve(serializeCampaignDocument(campaign('Late'))));
    expect(flush().domains).toHaveLength(0);
    expect(input('setup-confirm-reset-campaign-btn')).toBeNull();
  });

  it('allows manual export when local storage is unavailable', async () => {
    vi.stubEnv('MODE', 'pages');
    vi.stubGlobal('indexedDB', undefined);
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError');
    });
    render(<App />);
    expect(screen.getByText(/Autosave is unavailable/)).toBeTruthy();
    await load(serializeCampaignDocument(campaign('In memory')));
    expect(input('campaign-count-readout').textContent).toContain('1 domains');
    expect(input('autosave-banner').dataset.state).toBe('unavailable');
    expect(input('autosave-banner').textContent).toContain('Export JSON');
    await openDrawer('open-map-setup-btn');
    expect(input('map-library-status').textContent).toContain('storage is unavailable');
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:campaign');
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(input('topbar-save-json-btn'));
    expect(JSON.parse(await (url.mock.calls[0]![0] as Blob).text()).campaignName).toBe('In memory');
    const unload = new Event('beforeunload', { cancelable: true });
    fireEvent(window, unload);
    expect(unload.defaultPrevented).toBe(true);
  });

  it('opens a file from the Pages start screen without a blank save or local discovery', async () => {
    vi.stubEnv('MODE', 'pages');
    const map = image('chosen.png');
    const decode = vi.spyOn(imageLoader, 'loadImageFromFile').mockResolvedValue(map);
    render(<App />);
    const pick = vi.spyOn(input('map-file-input'), 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Open map' }));
    expect(pick).toHaveBeenCalledOnce();
    fireEvent(window, new Event('pagehide'));
    expect(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY)).toBeNull();
    const file = new File([], map.name);
    await act(async () => chooseFile('map-file-input', file));
    expect(decode).toHaveBeenCalledWith(file);
    expect(input('map-name-label').textContent).toBe(map.name);
    expect(input('start-title')).toBeNull();
    expect(flush().mapReference).toEqual({ fileName: map.name, width: 800, height: 600 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps an invalid import recoverable and lets Try sample supersede a slow drop', async () => {
    vi.stubEnv('MODE', 'pages');
    const { container } = render(<App />);
    const pick = vi.spyOn(input('campaign-file-input'), 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Import campaign' }));
    expect(pick).toHaveBeenCalledOnce();
    await load('{');
    expect(screen.getByRole('alert')).toBeTruthy();
    const late = image('late.png');
    const pending = deferred<LoadedMapImage>();
    const decode = vi.spyOn(imageLoader, 'loadImageFromFile').mockReturnValue(pending.promise);
    fireEvent.drop(container.querySelector('.campaign-start')!, {
      dataTransfer: { files: [new File(['A'], late.name)] },
    });
    expect(decode).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Try sample' }));
    await act(async () => pending.resolve(late));
    expect(late.revoke).toHaveBeenCalledOnce();
    expect(input('sample-map-notice').textContent).toContain('Open map image');
    expect(input('sample-map-notice').textContent).not.toContain('references/');
    expect(flush().mapReference.fileName).toBeNull();
  });

  it('keeps recovery controls reachable instead of hiding a damaged save behind onboarding', async () => {
    vi.stubEnv('MODE', 'pages');
    window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, '{');
    await act(async () => { render(<App />); });
    expect(input('start-title')).toBeNull();
    expect(input('autosave-banner').dataset.state).toBe('paused-recovery');
    fireEvent(window, new Event('pagehide'));
    expect(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY)).toBe('{');
  });

  describe('browser map library', () => {
    const ref = { fileName: 'realm.png', width: 800, height: 600 };
    const entry: MapImageInfo = {
      id: 'one', name: ref.fileName, width: 800, height: 600, type: 'image/png', size: 1, lastUsed: 1,
    };
    const file = (name = entry.name) => new File(['A'], name, { type: entry.type });
    const saved = () => ({ ...campaign(), mapReference: ref, calibration: { pixelsPerMile: 32 } });

    function catalog(...initial: MapImageInfo[]) {
      const entries = new Map(initial.map((item) => [item.id, item]));
      const blobs = new Map<string, Blob>(initial.map((item) => [item.id, file(item.name)]));
      vi.spyOn(mapImageStore, 'list').mockImplementation(async () => [...entries.values()]);
      vi.spyOn(mapImageStore, 'get').mockImplementation(async (id) => blobs.get(id));
      vi.spyOn(mapImageStore, 'put').mockImplementation(async (info, blob) => {
        entries.set(info.id, info);
        blobs.set(info.id, blob);
      });
      vi.spyOn(mapImageStore, 'remove').mockImplementation(async (id) => {
        entries.delete(id);
        blobs.delete(id);
      });
      vi.spyOn(mapImageStore, 'touch').mockResolvedValue(undefined);
      vi.spyOn(imageLoader, 'loadImageFromFile').mockImplementation(async (f) => image(f.name));
    }

    it('opens the a44526a autosave and exports all v11 fields intact after a browser-map reattachment', async () => {
      // Frozen synthetic save written by the previous app, independent of today's defaults.
      const raw = readFileSync('tests/fixtures/a44526a.autosave.json', 'utf8');
      const { _autosaveRevision: revision, ...original } = JSON.parse(raw);
      const storage = window.localStorage;
      storage.setItem('c1028.campaign.v11', raw);
      catalog(entry);
      const app = render(<App />);
      await openDrawer('open-map-setup-btn');
      expect(input('setup-expected-map').textContent).toContain(original.mapReference.fileName);
      fireEvent.change(input('browser-map-select'), { target: { value: entry.id } });
      await act(async () => fireEvent.click(input('open-browser-map')));
      expect(input('map-reference-mismatch-notice')).toBeNull();
      expect(flush().mapReference).toEqual(original.mapReference);
      expect(storage.getItem('c1028.campaign.v11')).toBe(raw);
      expect(JSON.parse(storage.getItem('c1028.map-choice.v1')!))
        .toMatchObject({ revision, choice: { id: entry.id } });
      app.unmount();

      render(<App />);
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      await openDrawer('open-domains-panel-btn');
      fireEvent.click(screen.getByText('Crown', { selector: '.domain-list-name' }));
      expect(input('ledger-net-income').textContent).toBe('689.85 gp/mo');
      expect(input('ledger-monopoly-revenue').textContent).toBe('30.60 gp');
      fireEvent.click(screen.getByText('March', { selector: '.domain-list-name' }));
      expect(input('ledger-tribute-out').textContent).toBe('0 gp');
      expect(input('ledger-monopoly-revenue').textContent).toBe('31 gp');
      expect(input('ledger-garrison-expense').previousElementSibling?.textContent)
        .toContain('2× 220 fam + 100 gp mines');
      expect(input('ledger-tithe-expense').previousElementSibling?.textContent)
        .toContain('1× 190 + 16.67 gp mines');
      const download = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:campaign');
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      fireEvent.click(input('topbar-save-json-btn'));
      const exported = await (download.mock.calls.at(-1)![0] as Blob).text();
      expect(JSON.parse(exported)).toEqual({ ...original, updatedAt: expect.any(String) });
      await openDrawer('open-map-setup-btn');
      fireEvent.change(input('setup-campaign-name-input'), { target: { value: 'Edited' } });
      expect(flush().campaignName).toBe('Edited');
      await load(exported);
      const restored = JSON.parse(serializeCampaignDocument(flush()));
      expect(restored).toEqual({ ...original, updatedAt: expect.any(String) });
    });

    it('moves a local save to Pages, checks reattachment, reloads and exports it back', async () => {
      catalog();
      const doc = tributeCampaign();
      doc.mapReference = { ...ref, fileName: 'west/realm.png' };
      doc.grid.originX += 0.5;
      async function checkLedger() {
        await openDrawer('open-domains-panel-btn');
        fireEvent.click(screen.getByText('Vassal', { selector: '.domain-list-name' }));
        expect(input('domain-demo-urban').textContent).toBe('50');
        expect(input('ledger-tribute-out').textContent).toBe('320 gp');
      }
      const local = start(doc);
      await checkLedger();
      await openDrawer('open-map-setup-btn');
      expect(input('setup-local-references').textContent).toContain('references/');
      const download = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:campaign');
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      async function exportCampaign() {
        fireEvent.click(input('topbar-save-json-btn'));
        return (download.mock.calls.at(-1)![0] as Blob).text();
      }
      const exported = await exportCampaign();
      local.unmount();
      window.localStorage.clear();

      vi.stubEnv('MODE', 'pages');
      const hosted = render(<App />);
      await act(async () => {
        fireEvent.drop(input('start-title'), { dataTransfer: {
          files: [new File([exported], 'save.c1028.json', { type: 'application/json' })],
        } });
      });
      expect(input('map-reference-mismatch-notice').textContent).toContain('west/realm.png');
      await openDrawer('open-map-setup-btn');
      expect(input('setup-local-references')).toBeNull();
      expect(input('map-library')).toBeTruthy();
      const pick = vi.spyOn(input('reattach-map-input'), 'click');
      fireEvent.click(input('setup-reattach-map-btn'));
      expect(pick).toHaveBeenCalledOnce();
      const wrong = { ...image(entry.name), width: 801 };
      vi.mocked(imageLoader.loadImageFromFile).mockResolvedValueOnce(wrong);
      await act(async () => chooseFile('reattach-map-input', file()));
      expect(wrong.revoke).toHaveBeenCalledOnce();
      expect(input('error-banner').textContent).toContain('does not match');
      expect(mapImageStore.put).not.toHaveBeenCalled();
      expect(flush().mapReference).toEqual(doc.mapReference);
      await act(async () => chooseFile('reattach-map-input', file()));
      await waitFor(() => expect(screen.getByText('Browser copy')).toBeTruthy());
      expect(input('setup-expected-map')).toBeNull();
      expect(input('map-reference-mismatch-notice')).toBeNull();
      const beforeReload = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
      hosted.unmount();
      const restored = render(<App />);
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      expect(input('start-title')).toBeNull();
      expect(flush().schemaVersion).toBe(11);
      expect(window.localStorage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(beforeReload);
      await checkLedger();
      const returned = await exportCampaign();
      const normalize = (raw: string) => ({ ...JSON.parse(raw), updatedAt: null });
      expect(normalize(returned)).toEqual(normalize(exported));
      restored.unmount();

      vi.unstubAllEnvs();
      window.localStorage.clear();
      vi.spyOn(imageLoader, 'fetchLocalReferenceMaps').mockResolvedValue([{ name: 'west/realm.png', url: '/west' }]);
      vi.spyOn(imageLoader, 'loadImageFromUrl').mockResolvedValue({ ...image('west/realm.png'), source: 'local-reference' });
      render(<App />);
      await load(returned);
      expect(input('map-name-label').textContent).toBe('west/realm.png');
      await checkLedger();
      expect(normalize(await exportCampaign())).toEqual(normalize(exported));
    });

    async function chooseSecondCopy() {
      catalog(entry, { ...entry, id: 'two' });
      start(saved());
      await openDrawer('open-map-setup-btn');
      fireEvent.change(input('browser-map-select'), { target: { value: 'two' } });
      await act(async () => fireEvent.click(input('open-browser-map')));
    }

    it('saves the chosen namesake before pagehide returns, even if React never renders again', async () => {
      await chooseSecondCopy();
      fireEvent.change(input('setup-campaign-name-input'), { target: { value: 'Edited' } });
      const storage = window.localStorage;
      act(() => {
        window.dispatchEvent(new Event('pagehide'));
        const { doc, revision } = loadCampaignStartup(storage);
        expect(doc.campaignName).toBe('Edited');
        expect(JSON.parse(storage.getItem('c1028.map-choice.v1')!))
          .toMatchObject({ revision, choice: { id: 'two' } });
      });
    });

    it('requires reattachment when only the basename of a previous campaign matches', async () => {
      catalog(entry);
      start(saved());
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      const nested = { ...ref, fileName: 'elsewhere/realm.png' };
      await load(serializeCampaignDocument({
        ...saved(), mapReference: nested, calibration: { pixelsPerMile: 1 },
      }));
      expect(input('map-reference-mismatch-notice')?.textContent).toContain(nested.fileName);
      expect(input('dense-grid-notice')).toBeNull();
      expect(flush().mapReference).toEqual(nested);
      await act(async () => chooseFile('reattach-map-input', file()));
      expect(input('map-reference-mismatch-notice')).toBeNull();
      expect(input('dense-grid-notice')).toBeTruthy();
      expect(flush().mapReference).toEqual(nested);
    });

    it('preserves a nested map reference when dropping the matching image, while non-matching drops replace it', async () => {
      catalog();
      const nested = { ...ref, fileName: 'west/realm.png' };
      const { container } = start({ ...saved(), mapReference: nested });
      expect(input('map-reference-mismatch-notice')?.textContent).toContain(nested.fileName);

      await act(async () => {
        fireEvent.drop(container.querySelector('.app-shell')!, {
          dataTransfer: { files: [file('realm.png')] },
        });
      });
      expect(input('map-reference-mismatch-notice')).toBeNull();
      expect(flush().mapReference).toEqual(nested);

      // A second drop while the map is already visible must keep the same path.
      await act(async () => {
        fireEvent.drop(container.querySelector('.app-shell')!, {
          dataTransfer: { files: [file('realm.png')] },
        });
      });
      expect(flush().mapReference).toEqual(nested);

      const otherNested = { ...ref, fileName: 'east/realm.png' };
      await load(serializeCampaignDocument({ ...saved(), mapReference: otherNested }));
      expect(input('map-reference-mismatch-notice')?.textContent).toContain(otherNested.fileName);

      await act(async () => {
        fireEvent.drop(container.querySelector('.app-shell')!, {
          dataTransfer: { files: [file('replacement.png')] },
        });
      });
      expect(input('map-reference-mismatch-notice')).toBeNull();
      expect(flush().mapReference).toEqual({ fileName: 'replacement.png', width: 800, height: 600 });
    });

    it('keeps the previous map choice if saving an imported campaign fails', async () => {
      // Isolate quota failures from happy-dom's shared, bound storage methods.
      vi.spyOn(window, 'localStorage', 'get').mockReturnValue(new Storage());
      await chooseSecondCopy();
      flush();
      const storage = window.localStorage;
      const before = storage.getItem('c1028.map-choice.v1');
      expect(JSON.parse(before!).choice.id).toBe('two');
      const put = storage.setItem.bind(storage);
      vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
        if (key === CAMPAIGN_STORAGE_KEY) throw new DOMException('Full', 'QuotaExceededError');
        put(key, value);
      });
      await load(serializeCampaignDocument({ ...saved(), campaignName: 'New' }));
      expect(flush().campaignName).toBe('Base');
      expect(input('autosave-banner').dataset.state).toBe('failed');
      expect(storage.getItem('c1028.map-choice.v1')).toBe(before);
    });

    it('saves original bytes after validation and restores the chosen copy only for this autosave', async () => {
      catalog(entry);
      const { unmount } = start({ ...saved(), mapReference: { fileName: null, width: 0, height: 0 } });
      const original = new File(['B'], entry.name, { type: entry.type });
      await act(async () => chooseFile('map-file-input', original));
      await waitFor(() => expect(screen.getByText('Browser copy')).toBeTruthy());
      expect(mapImageStore.get).not.toHaveBeenCalled();
      const [info, blob] = vi.mocked(mapImageStore.put).mock.calls[0]!;
      expect(blob).toBe(original);
      expect(info).toMatchObject({ name: entry.name, type: entry.type, size: 1, width: 800, height: 600 });
      const doc = flush();
      expect(doc.mapReference).toEqual(ref);
      expect(serializeCampaignDocument(doc)).not.toContain(info.id);
      unmount();
      render(<App />);
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      expect(mapImageStore.get).toHaveBeenCalledWith(info.id);
      expect(flush()).toMatchObject({ calibration: saved().calibration, domains: doc.domains, grid: doc.grid });
      await load(serializeCampaignDocument(doc));
      expect(input('ambiguous-map-notice')).toBeTruthy();
      expect(mapImageStore.get).toHaveBeenCalledTimes(1);
      await openDrawer('open-map-setup-btn');
      fireEvent.change(input('browser-map-select'), { target: { value: entry.id } });
      await act(async () => fireEvent.click(input('open-browser-map')));
      expect(mapImageStore.get).toHaveBeenLastCalledWith(entry.id);
      expect(input('ambiguous-map-notice')).toBeNull();
    });

    it('requires confirmation to remove an active copy and preserves the campaign and reference', async () => {
      catalog(entry);
      const { unmount } = start(saved());
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      await openDrawer('open-map-setup-btn');
      fireEvent.change(input('browser-map-select'), { target: { value: entry.id } });
      fireEvent.click(input('remove-browser-map'));
      expect(input('map-library').textContent).toContain('saved reference');
      expect(mapImageStore.remove).not.toHaveBeenCalled();
      await act(async () => fireEvent.click(input('confirm-remove-map')));
      expect(mapImageStore.remove).toHaveBeenCalledWith(entry.id);
      expect(input('map-name-label').textContent).toBe(entry.name);
      expect(flush()).toMatchObject({ mapReference: ref, calibration: saved().calibration, campaignName: 'Base' });
      unmount();
      vi.mocked(mapImageStore.list).mockResolvedValue([{ ...entry, id: 'other' }]);
      await act(async () => { render(<App />); });
      expect(input('map-reference-mismatch-notice').textContent).toContain(entry.name);
      expect(mapImageStore.get).toHaveBeenCalledTimes(1);
    });

    it('keeps a valid file in memory when storage is full and retries without another decode', async () => {
      catalog();
      vi.mocked(mapImageStore.put).mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
      start();
      await openDrawer('open-map-setup-btn');
      chooseFile('setup-primary-map-input', file());
      await waitFor(() => expect(input('map-library-status').textContent).toContain('full'));
      expect(input('map-name-label').textContent).toBe(entry.name);
      expect(flush().mapReference).toEqual(ref);
      fireEvent.click(input('retry-save-map'));
      await waitFor(() => expect(screen.getByText('Browser copy')).toBeTruthy());
      expect(imageLoader.loadImageFromFile).toHaveBeenCalledTimes(1);
      expect(mapImageStore.put).toHaveBeenCalledTimes(2);
    });

    it.each(['file', 'import'])('discards a delayed map read after an explicit %s', async (action) => {
      catalog(entry);
      const pending = deferred<Blob>();
      vi.mocked(mapImageStore.get).mockReturnValueOnce(pending.promise);
      start(saved());
      await waitFor(() => expect(mapImageStore.get).toHaveBeenCalled());
      const next = { ...ref, fileName: 'new.png' };
      if (action === 'file') {
        await act(async () => chooseFile('map-file-input', file(next.fileName)));
        await waitFor(() => expect(screen.getByText('Browser copy')).toBeTruthy());
      } else {
        await load(serializeCampaignDocument({ ...campaign('New'), mapReference: next }));
        expect(input('map-reference-mismatch-notice').textContent).toContain(next.fileName);
      }
      await act(async () => pending.resolve(file()));
      expect(flush().mapReference).toEqual(next);
      expect(mapImageStore.touch).not.toHaveBeenCalled();
      expect(imageLoader.loadImageFromFile).toHaveBeenCalledTimes(action === 'file' ? 1 : 0);
    });

    it('revokes an invalid restored raster and leaves its calibration and reference intact', async () => {
      catalog(entry);
      const damaged = { ...image(entry.name), width: 10 };
      vi.mocked(imageLoader.loadImageFromFile).mockResolvedValueOnce(damaged);
      start(saved());
      await waitFor(() => expect(damaged.revoke).toHaveBeenCalledOnce());
      expect(input('error-banner').textContent).toContain('dimensions');
      expect(input('map-reference-mismatch-notice').textContent).toContain(entry.name);
      expect(flush()).toMatchObject({ calibration: saved().calibration, mapReference: ref });
      expect(mapImageStore.put).not.toHaveBeenCalled();
    });

    it('never applies a late cache write to a newer campaign with an identical reference', async () => {
      catalog(entry, { ...entry, id: 'two' });
      const pending = deferred<void>();
      vi.mocked(mapImageStore.put).mockReturnValueOnce(pending.promise);
      start();
      chooseFile('map-file-input', file());
      await waitFor(() => expect(mapImageStore.put).toHaveBeenCalledOnce());
      await load(serializeCampaignDocument(saved()));
      await act(async () => pending.resolve());
      expect(input('ambiguous-map-notice')).toBeTruthy();
      expect(flush().mapReference).toEqual(ref);
      expect(JSON.parse(window.localStorage.getItem('c1028.map-choice.v1')!).choice).toBeNull();
    });

    it('preserves a newer tab’s choice and ignores rejected image files', async () => {
      catalog();
      await act(async () => { start(saved()); });
      const storage = window.localStorage;
      storage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignDocument(campaign('Other tab')));
      storage.setItem('c1028.map-choice.v1', 'other tab');
      vi.mocked(imageLoader.loadImageFromFile).mockRejectedValueOnce(new Error('Invalid image'));
      await act(async () => chooseFile('map-file-input', file('bad.png')));
      expect(mapImageStore.put).not.toHaveBeenCalled();
      chooseFile('map-file-input', file('other.png'));
      await waitFor(() => expect(screen.getByText('Browser copy')).toBeTruthy());
      expect(flush().campaignName).toBe('Other tab');
      expect(input('autosave-banner').dataset.state).toBe('paused-conflict');
      expect(storage.getItem('c1028.map-choice.v1')).toBe('other tab');
    });

    it('uses a stored partner temporarily and leaves both copies intact when clearing a campaign', async () => {
      const partner = { ...entry, id: 'pair', name: 'pair.png' };
      catalog(entry, partner);
      start(saved());
      await waitFor(() => expect(input('map-name-label').textContent).toBe(entry.name));
      await openDrawer('open-map-setup-btn');
      const paired = image(partner.name);
      vi.mocked(imageLoader.loadImageFromFile).mockResolvedValueOnce(paired);
      vi.spyOn(gridDetector, 'detectHexGridFromPairedImages').mockReturnValue({
        method: 'paired-diff', orientation: 'flat-top', pixelsPerMile: 7, flatToFlatPx: 42, originX: 3, originY: 4,
        matchedEdges: 10, meanResidualPx: 0, score: 1, confidence: 'high',
      });
      fireEvent.change(input('browser-map-select'), { target: { value: partner.id } });
      fireEvent.click(input('pair-browser-map'));
      await waitFor(() => expect(paired.revoke).toHaveBeenCalledOnce());
      expect(input('map-name-label').textContent).toBe(entry.name);
      expect(flush()).toMatchObject({ mapReference: ref, calibration: { pixelsPerMile: 7 } });
      fireEvent.click(input('setup-reset-campaign-btn'));
      await act(async () => fireEvent.click(input('setup-confirm-reset-campaign-btn')));
      expect(mapImageStore.remove).not.toHaveBeenCalled();
      expect(mapImageStore.put).not.toHaveBeenCalled();
      expect(flush().domains).toHaveLength(0);
    });
  });

  it('flushes the newest import while map discovery is pending', async () => {
    const discovery = deferred<imageLoader.LocalReferenceMapEntry[]>();
    vi.spyOn(imageLoader, 'fetchLocalReferenceMaps').mockReturnValue(discovery.promise);
    const decode = vi.spyOn(imageLoader, 'loadImageFromUrl').mockResolvedValue(image('new.png'));
    start();
    const first = deferred<string>();
    chooseFile('campaign-file-input', { text: () => first.promise });
    const latest = campaign('Latest');
    latest.mapReference = { fileName: 'new.png', width: 800, height: 600 };
    await load(serializeCampaignDocument(latest));
    await act(async () => first.resolve(serializeCampaignDocument(campaign('Late'))));
    fireEvent(window, new Event('beforeunload', { cancelable: true }));
    expect(loadCampaignStartup(window.localStorage).doc.campaignName).toBe('Latest');
    await act(async () =>
      discovery.resolve([
        { name: 'old.png', url: '/old' },
        { name: 'new.png', url: '/new' },
      ]),
    );
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith('/new', 'new.png', 'local-reference');
    expect(input('map-name-label').textContent).toBe('new.png');
    expect(flush().mapReference).toEqual(latest.mapReference);
  });

  it('discards late images and releases each object URL once', async () => {
    const initial = deferred<LoadedMapImage>();
    const slow = deferred<LoadedMapImage>();
    const stale = image('stale.png');
    const late = image('late.png');
    const latest = image('latest.png');
    vi.spyOn(imageLoader, 'fetchLocalReferenceMaps').mockResolvedValue([{ name: stale.name, url: '/old' }]);
    const decode = vi.spyOn(imageLoader, 'loadImageFromUrl').mockReturnValue(initial.promise);
    vi.spyOn(imageLoader, 'loadImageFromFile').mockReturnValueOnce(slow.promise).mockResolvedValueOnce(latest);
    const { unmount } = start();
    await waitFor(() => expect(decode).toHaveBeenCalled());
    chooseFile('map-file-input', new File([], late.name));
    await act(async () => chooseFile('map-file-input', new File([], latest.name)));
    await act(async () => {
      slow.resolve(late);
      initial.resolve(stale);
    });
    expect(input('map-name-label').textContent).toBe(latest.name);
    expect(flush().mapReference.fileName).toBe(latest.name);
    expect(stale.revoke).toHaveBeenCalledTimes(1);
    expect(late.revoke).toHaveBeenCalledTimes(1);
    expect(latest.revoke).not.toHaveBeenCalled();
    unmount();
    expect(latest.revoke).toHaveBeenCalledTimes(1);
  });

  it.each(['campaign switch', 'manual grid edit'])('ignores pending grid detection after a %s', async (action) => {
    const partner = deferred<LoadedMapImage>();
    const late = image('partner.png');
    const decode = vi.spyOn(imageLoader, 'loadImageFromFile').mockReturnValue(partner.promise);
    const detect = vi.spyOn(gridDetector, 'detectHexGridFromPairedImages');
    start();
    await openDrawer('open-map-setup-btn');
    await waitForControl('setup-pair-map-input');
    chooseFile('setup-pair-map-input', new File([], late.name));
    await waitFor(() => expect(decode).toHaveBeenCalled());
    const orientation = input('setup-orientation-select').value === 'flat-top' ? 'pointy-top' : 'flat-top';
    if (action === 'campaign switch') {
      await load(serializeCampaignDocument(campaign('New')));
    } else {
      fireEvent.change(input('setup-orientation-select'), { target: { value: orientation } });
    }
    await act(async () => partner.resolve(late));
    expect(detect).not.toHaveBeenCalled();
    expect(late.revoke).toHaveBeenCalledTimes(1);
    const saved = flush();
    if (action === 'campaign switch') expect(saved.campaignName).toBe('New');
    else expect(saved.grid.orientation).toBe(orientation);
  });

  it('shows the encounter roll, rarity and rest frequency separately for each side of a split hex', async () => {
    const doc = campaign();
    doc.domains.push(makeDomain('b', 'March', { classification: 'outlands' }));
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'b', [cell(6, 0, 0, eastHalf)]);
    start(doc);
    await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('select-domain-hexes-btn'));
    const inspector = await waitForControl('hex-territory-class-section');
    const rolls = inspector.querySelectorAll('.metrics-summary');
    expect(rolls).toHaveLength(2);
    expect(inspector.textContent).toContain('West (left)');
    expect(rolls[0]?.textContent).toContain('Col 2');
    expect(rolls[0]?.textContent).toContain('1 / 7 nights');
    expect(inspector.textContent).toContain('East (right)');
    expect(rolls[1]?.textContent).toContain('Col 4');
    expect(rolls[1]?.textContent).toContain('20 Very Rare');
    expect(rolls[1]?.textContent).toContain('1 / 12 hours');
  });

  it('shows the same Outlands benchmark and rate for a clanhold with a stale Civilized tag', async () => {
    const doc = campaign();
    doc.domains[0]!.domainType = 'barbarian';
    start(doc);
    await openDrawer('open-settlements-panel-btn');
    const row = document.querySelector('.stronghold-benchmark-row');
    expect(row?.textContent).toContain('30,000 gp');
    expect(row?.textContent).toContain('outlands (30,000 gp/hex');
  });

  it('logs separate tag fixes on the same day and undoes and redoes each with its chronicle entry', async () => {
    const doc = campaign();
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    doc.domains[0]!.currentMoraleScore = 1;
    doc.hexes6mi['0,0']!.demographics = createDefaultHexDemographics(925);
    doc.domainTerritories = assignTerritoryPieces([], 'a', Array.from({ length: 5 }, (_, q) => cell(6, q)));
    start(doc);
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'territory_classification' } });
    fireEvent.click(input('fix-territory-tags-btn'));
    const first = flush();
    expect(first.domains[0]?.classification).toBe('outlands');
    fireEvent.click(input('territory-audit-advancement-checkbox'));
    fireEvent.click(input('fix-territory-tags-btn'));
    const second = flush();
    expect(second.domains[0]?.classification).toBe('borderlands');
    expect(second.campaignClock.events).toHaveLength(2);
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().campaignClock.events).toEqual(first.campaignClock.events);
    fireEvent.click(input('topbar-redo-btn'));
    expect(flush().campaignClock.events).toEqual(second.campaignClock.events);
    await load(serializeCampaignDocument(campaign('Other')));
    expect(input('territory-audit-advancement-checkbox').checked).toBe(false);
    expect(input('territory-audit-results')).toBeNull();
  });

  it('reports an entirely landless campaign as unchecked and leaves its history alone', () => {
    const doc = campaign();
    doc.domainTerritories = [];
    start(doc);
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'territory_classification' } });
    fireEvent.click(input('verify-territory-tags-btn'));
    expect(input('territory-audit-results').textContent).toContain('No domains with territory to check');
    expect(input('fix-territory-tags-btn').disabled).toBe(true);
    expect(input('topbar-undo-btn').disabled).toBe(true);
  });

  it('switches to Territory Class map mode, verifies mismatches, fixes them atomically with undo, and keeps Settled labels distinct', async () => {
    const doc = campaign('Territory Audit');
    // Default domain 'a' is at (0,0) with classification 'civilized', and no Large Town >=625 fam exists -> should be Outlands
    const farDomain = {
      ...doc.domains[0]!,
      id: 'far',
      name: 'Far March',
      classification: 'civilized' as const,
    };
    const barbDomain = {
      ...doc.domains[0]!,
      id: 'barb',
      name: 'Steppe Clanhold',
      domainType: 'barbarian' as const,
      classification: 'borderlands' as const,
    };
    doc.domains.push(farDomain, barbDomain);
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'far', [
      { coord: { q: 15, r: 0 }, resolution: 6, part: { kind: 'full' } },
    ]);
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'barb', [
      { coord: { q: 1, r: 0 }, resolution: 6, part: { kind: 'full' } },
    ]);
    // Put a 700-fam Large Town right on domain 'a' at (0,0) so 'a' is legitimately Civilized, while 'far' (90 mi) is Outlands and 'barb' is Outlands
    const originPt = hexToImagePoint({ q: 0, r: 0 }, doc.grid, doc.calibration);
    doc.settlements.push({
      id: 'hub-1',
      name: 'Arrat Hub',
      x: originPt.x,
      y: originPt.y,
      urbanFamilies: 700,
      settlementType: 'large_town',
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      tags: [],
      notes: '',
    });
    start(doc);

    // Old civilization overlay option is labelled Settled / Unsettled while keeping value 'civilization'
    const overlay = document.getElementById('overlay-mode-select') as HTMLSelectElement;
    const civOpt = Array.from(overlay.options).find((o) => o.value === 'civilization');
    expect(civOpt?.textContent).toBe('Settled / Unsettled');

    // Switch to Territory Class (Encounters) map mode
    fireEvent.change(overlay, { target: { value: 'territory_classification' } });
    expect(overlay.value).toBe('territory_classification');
    expect(document.getElementById('territory-classification-bar')).toBeTruthy();

    // Verify tags detects both mismatches ('far' and 'barb') while 'a' is valid
    fireEvent.click(input('verify-territory-tags-btn'));
    const results = document.getElementById('territory-audit-results');
    expect(results?.textContent).toContain('2 of 3 checked domains mismatched');
    expect(results?.textContent).toContain('Far March');
    expect(results?.textContent).toContain('Steppe Clanhold');

    // Fix tags updates both domains in one undoable step
    fireEvent.click(input('fix-territory-tags-btn'));
    const afterFix = flush();
    expect(afterFix.domains.find((d) => d.id === 'a')?.classification).toBe('civilized');
    expect(afterFix.domains.find((d) => d.id === 'far')?.classification).toBe('outlands');
    expect(afterFix.domains.find((d) => d.id === 'barb')?.classification).toBe('outlands');
    expect(document.getElementById('territory-audit-results')?.textContent).toContain(
      'All 3 checked domains match ACKS II rules',
    );
    expect((input('fix-territory-tags-btn') as HTMLButtonElement).disabled).toBe(true);

    // Single Undo cleanly restores both pre-fix classifications
    fireEvent.click(input('topbar-undo-btn'));
    const afterUndo = flush();
    expect(afterUndo.domains.find((d) => d.id === 'far')?.classification).toBe('civilized');
    expect(afterUndo.domains.find((d) => d.id === 'barb')?.classification).toBe('borderlands');
  });

  it('toggles per-domain assumeMinimumStrongholdBuilt to clear shortfall and morale penalty without extra upkeep', async () => {
    const doc = campaign('Stronghold Toggle');
    start(doc);

    await openDrawer('open-domains-panel-btn');
    const toggle = (await waitForControl('ledger-assume-min-stronghold-checkbox')) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    // Civilized 1 hex -> RR p. 338 min = 15,000 gp (0 built -> shortfall -15,000 gp)
    expect(document.getElementById('ledger-stronghold-box')?.textContent).toContain('15,000 gp');
    expect(document.getElementById('ledger-stronghold-box')?.textContent).toContain('−15,000 gp');

    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
    expect(document.getElementById('ledger-stronghold-box')?.textContent).toContain('Assumed min built');
    const saved = flush();
    expect(saved.domains[0]?.fiscal?.assumeMinimumStrongholdBuilt).toBe(true);
    await load(serializeCampaignDocument(saved));
    if (!input('toggle-domain-fiscal-settings-btn')) await openDrawer('open-domains-panel-btn');
    fireEvent.click(await waitForControl('toggle-domain-fiscal-settings-btn'));
    const ratesToggle = await waitForControl('fiscal-assume-min-stronghold-checkbox');
    expect(ratesToggle.checked).toBe(true);
    fireEvent.click(ratesToggle);
    expect(input('ledger-assume-min-stronghold-checkbox').checked).toBe(false);
    expect(input('ledger-stronghold-box').textContent).toContain('−15,000 gp');
    expect(flush().domains[0]?.fiscal?.assumeMinimumStrongholdBuilt).toBeUndefined();
    fireEvent.click(input('topbar-undo-btn'));
    expect(ratesToggle.checked).toBe(true);
  });

  it('shows the effective market mode and can re-enable a disabled production bridge', async () => {
    const doc = campaign('Bridge off');
    doc.marketRules.dynamicMarketsEnabled = true;
    doc.marketRules.enableProductionBridge = false;
    start(doc);
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'market_dm' } });
    const mode = input('market-overlay-mode-toggle');
    expect(mode.textContent).toContain('ACKS II RAW');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(await waitForControl('market-rules-toggle-btn'));
    const toggle = input('market-dynamic-toggle');
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(mode.textContent).toContain('Dynamic Production');
    expect(flush().marketRules.enableProductionBridge).toBe(true);
    fireEvent.click(input('topbar-undo-btn'));
    expect(mode.textContent).toContain('ACKS II RAW');
    fireEvent.click(mode);
    expect(toggle.checked).toBe(true);
    expect(flush().marketRules.enableProductionBridge).toBe(true);
  });

  it('supports Stage 13a Markets & Commodity DMs overlay, RAW/Dynamic toggle, and settlement DM overrides', async () => {
    const doc = campaign('Market UI');
    doc.marketRules.priceFloorPct = 0.25;
    doc.settlements.push({
      id: 'stl-mkt',
      name: 'Saltport',
      x: 120,
      y: 120,
      settlementType: 'large_town',
      urbanFamilies: 1000,
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      tags: [],
      notes: '',
    });
    start(doc);

    // Switch to Markets & Commodity DMs map mode
    const overlay = document.getElementById('overlay-mode-select') as HTMLSelectElement;
    fireEvent.change(overlay, { target: { value: 'market_dm' } });
    expect(overlay.value).toBe('market_dm');
    expect(document.getElementById('market-overlay-bar')).toBeTruthy();

    // Toggle Dynamic Production mode directly from the map bar and verify persistence
    const modeBtn = document.getElementById('market-overlay-mode-toggle') as HTMLButtonElement;
    expect(modeBtn.textContent).toContain('ACKS II RAW');
    fireEvent.click(modeBtn);
    expect(modeBtn.textContent).toContain('Dynamic Production');
    expect(flush().marketRules.dynamicMarketsEnabled).toBe(true);

    // Select a specific commodity in the map bar
    const metricSelect = document.getElementById('market-overlay-commodity-select') as HTMLSelectElement;
    fireEvent.change(metricSelect, { target: { value: 'salt' } });
    expect(metricSelect.value).toBe('salt');

    // Open Settlements roster, expand Saltport, open its Market section, and set a GM DM override
    await openDrawer('open-settlements-panel-btn');
    const saltportBtn = await screen.findByText('Saltport');
    fireEvent.click(saltportBtn);
    const marketToggle = await waitForControl('stl-market-toggle-stl-mkt');
    fireEvent.click(marketToggle);

    // Switch filter to All (29) and override Salt DM to -3
    fireEvent.click(screen.getByRole('button', { name: 'All (29)' }));
    const saltSelect = screen.getByLabelText('Salt DM override') as HTMLSelectElement;
    fireEvent.change(saltSelect, { target: { value: '-3' } });
    expect(flush().settlements.find((s) => s.id === 'stl-mkt')?.market?.dmOverrides?.salt).toBe(-3);
    fireEvent.change(saltSelect, { target: { value: '-8' } });
    const floor = (0.0375).toLocaleString(undefined, { maximumFractionDigits: 4 });
    expect(saltSelect.closest('tr')?.textContent).toContain(`${floor} gp↓`);
    fireEvent.change(saltSelect, { target: { value: 'auto' } });
    expect(flush().settlements.find((s) => s.id === 'stl-mkt')?.market).toBeUndefined();
  });
});
