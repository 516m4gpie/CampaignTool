import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { createDefaultHexRecord } from '../../src/campaign/hexData';
import { HexDemographicsSection } from '../../src/components/DemographicControls';
import { SettlementEditorCard } from '../../src/components/WorldEntitiesSection';
import * as gridDetector from '../../src/geometry/gridDetector';
import { hexToImagePoint } from '../../src/geometry/hexGrid';
import * as imageLoader from '../../src/map/imageLoader';
import { type LoadedMapImage } from '../../src/map/imageLoader';
import { mapImageStore, type MapImageInfo } from '../../src/persistence/mapImageStore';
import {
  CAMPAIGN_STORAGE_KEY,
  createInitialCampaignDocument,
  loadCampaignStartup,
  serializeCampaignDocument,
} from '../../src/persistence/campaignFile';
import { asymmetricHoldings, cell, eastHalf, makeDomain, makeSettlement, westHalf } from '../fixtures';
import { assignTerritoryPieces } from '../../src/politics/domains';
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

describe('campaign sessions', () => {
  function campaign(campaignName = 'Base') {
    const doc = createInitialCampaignDocument({ campaignName });
    doc.campaignClock.workspaceMode = 'campaign';
    doc.domains = [makeDomain('a', 'Barony', { color: '#3e78b2' })];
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
    const inspector = screen.getByRole('button', { name: 'Inspector' });
    fireEvent.click(inspector);
    expect(input('workspace-inspector').hidden).toBe(true);
    fireEvent.click(inspector);
    expect(input('workspace-inspector').hidden).toBe(false);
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

  describe('browser map library', () => {
    const ref = { fileName: 'realm.png', width: 800, height: 600 };
    const entry: MapImageInfo = {
      id: 'one', name: ref.fileName, width: 800, height: 600, type: 'image/png', size: 1, lastUsed: 1,
    };
    const file = (name = entry.name) => new File(['A'], name, { type: entry.type });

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

  it('switches to Territory Class map mode, verifies mismatches, fixes them atomically with undo, and keeps Settled labels distinct', async () => {
    const doc = campaign('Territory Audit');
    doc.domains.push(
      makeDomain('far', 'Far March'),
      makeDomain('barb', 'Steppe Clanhold', { domainType: 'barbarian', classification: 'borderlands' }),
    );
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'far', [cell(6, 15)]);
    doc.domainTerritories = assignTerritoryPieces(doc.domainTerritories, 'barb', [cell(6, 1)]);
    // Put a 700-fam Large Town right on domain 'a' at (0,0) so 'a' is legitimately Civilized, while 'far' (90 mi) is Outlands and 'barb' is Outlands
    const originPt = hexToImagePoint({ q: 0, r: 0 }, doc.grid, doc.calibration);
    doc.settlements.push(makeSettlement('hub-1', originPt.x, originPt.y, 700, {
      name: 'Arrat Hub', settlementType: 'large_town', isFortified: true,
    }));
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

  it('synchronizes market settings and the overlay and respects local price overrides', async () => {
    const doc = campaign('Market UI');
    doc.marketRules.priceFloorPct = 0.25;
    doc.marketRules.dynamicMarketsEnabled = true;
    doc.marketRules.enableProductionBridge = false;
    doc.settlements.push(makeSettlement('stl-mkt', 120, 120, 1000, {
      name: 'Saltport', settlementType: 'large_town', isFortified: true,
    }));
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
    fireEvent.click(input('topbar-undo-btn'));
    expect(mode.textContent).toContain('ACKS II RAW');
    fireEvent.click(mode);
    expect(toggle.checked).toBe(true);
    expect(flush().marketRules).toMatchObject({ dynamicMarketsEnabled: true, enableProductionBridge: true });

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

  it('guides market initialization in size order, previews drafts, then commits all markets in one undoable change', () => {
    const doc = campaign('Step 7');
    const a = hexToImagePoint({ q: 0, r: 0 }, doc.grid, doc.calibration);
    const b = hexToImagePoint({ q: 2, r: 0 }, doc.grid, doc.calibration);
    doc.settlements = [makeSettlement('B', b.x, b.y, 100), makeSettlement('A', a.x, a.y, 1000,
      { marketClassOverride: 'IV', market: { dmOverrides: { salt: -8 }, marketNotes: 'Guild' } })];
    doc.hexRoads = [{ id: 'road', mode: 'road', isActive: true, resolution: 6, hexes: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }] }];
    const session = start(doc);
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'market_dm' } });
    fireEvent.click(input('market-init-open-btn'));
    expect(input('market-init-settlement').value).toBe('A');
    fireEvent.change(input('market-init-seed'), { target: { value: 'new-seed' } });
    fireEvent.click(screen.getByText('Cancel setup'));
    expect(flush().settlements.find(s => s.id === 'A')!.market?.startingProfile).toBeUndefined();

    fireEvent.click(input('market-init-open-btn'));
    expect(input('market-init-seed').value).not.toBe('new-seed');
    fireEvent.change(input('market-init-seed'), { target: { value: 'chosen-seed' } });
    fireEvent.click(screen.getByLabelText('Sea Coast'));
    fireEvent.click(screen.getByLabelText('River Bank'));
    fireEvent.change(input('market-init-lv'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Step 7C negative pick 4'), { target: { value: 'salt' } });
    fireEvent.click(screen.getByLabelText('Show full environmental matrix'));
    expect(screen.getByText('After 7B')).toBeTruthy();
    fireEvent.click(screen.getByText('Accept & next'));
    expect(input('market-init-settlement').value).toBe('B');
    fireEvent.click(screen.getByText('Use all drafts & review trade'));
    expect(screen.getByRole('region', { name: 'Guided market initialization' }).textContent).toContain('A → B');
    expect(flush().settlements.every(s => !s.market?.startingProfile)).toBe(true);
    fireEvent.click(screen.getByText('Commit starting DMs'));
    const saved = flush();
    expect(saved.settlements.every(s => Boolean(s.market?.startingProfile))).toBe(true);
    expect(saved.settlements.find(s => s.id === 'A')?.market).toMatchObject({
      dmOverrides: { salt: -8 }, marketNotes: 'Guild', startingProfile: {
        seed: 'chosen-seed', landRevenue: 8, waterSources: ['sea_coast', 'river_bank'],
      },
    });
    expect(saved.settlements.find(s => s.id === 'A')?.market?.startingProfile?.negativePicks[3]).toBe('salt');
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().settlements.every(s => !s.market?.startingProfile)).toBe(true);
    fireEvent.click(input('topbar-redo-btn'));
    expect(flush().settlements.every(s => Boolean(s.market?.startingProfile))).toBe(true);
    session.unmount();
    render(<App />);
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'market_dm' } });
    fireEvent.click(input('market-init-open-btn'));
    expect(input('market-init-seed').value).toBe('chosen-seed');
    expect(input('market-init-lv').value).toBe('8');
  });

  it('draws a bent trail between empty hexes and reuses it on reload and scale changes', () => {
    const doc = campaign('Hex trail');
    doc.domains[0] = { ...doc.domains[0]!, classification: 'outlands', currentMoraleScore: 1 };
    doc.hexes6mi['0,0']!.demographics = createDefaultHexDemographics(185);
    // Both endpoints are empty. The small town lies off-center in an intermediate hex.
    const town = hexToImagePoint({ q: 1, r: 1 }, doc.grid, doc.calibration);
    doc.settlements.push(makeSettlement('Hilltop', town.x + 5, town.y, 500, { settlementType: 'small_town' }));
    const mill = hexToImagePoint({ q: 0, r: 1 }, doc.grid, doc.calibration);
    doc.settlements.push(makeSettlement('Mill', mill.x, mill.y, 90));
    const session = start(doc);
    const clickCell = (q: number, r: number) => {
      const { x, y } = hexToImagePoint({ q, r }, doc.grid, doc.calibration);
      const point = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y };
      const canvas = input('map-canvas');
      fireEvent.pointerMove(canvas, point);
      fireEvent.pointerDown(canvas, point);
      fireEvent.pointerUp(canvas, point);
    };
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'trade_routes' } });
    fireEvent.click(input('start-hex-road-btn'));
    fireEvent.change(input('draw-route-mode-select'), { target: { value: 'trail' } });
    clickCell(0, 0);
    expect(input('finish-hex-road-btn').disabled).toBe(true);
    clickCell(1, 0);
    fireEvent.click(screen.getByText('Undo point'));
    clickCell(0, 1);
    clickCell(2, 1);
    fireEvent.click(input('finish-hex-road-btn'));
    const saved = flush();
    expect(saved.tradeRoutes).toHaveLength(0);
    expect(saved.settlements).toHaveLength(2);
    expect(saved.hexRoads).toMatchObject([{
      resolution: 6, mode: 'trail', isActive: true,
      hexes: [{ q: 0, r: 0 }, { q: 0, r: 1 }, { q: 1, r: 1 }, { q: 2, r: 1 }],
    }]);
    session.unmount();
    render(<App />);
    fireEvent.click(input('res-1-btn'));
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'trade_routes' } });
    fireEvent.click(input('open-trade-routes-manager-btn'));
    fireEvent.click(screen.getByText('Automatic links (1)'));
    expect(input('trade-routes-manager').textContent).toContain('Hilltop ↔ Mill');
    expect(input('trade-routes-manager').textContent).toContain('6.0 mi / 24 mi max');
    fireEvent.click(screen.getByText('Focus'));
    expect(screen.queryByLabelText(/Delete route/)).toBeNull();
    expect(screen.queryByLabelText(/Open \/ Active/)).toBeNull();
    expect(flush().tradeRoutes).toHaveLength(0);
    fireEvent.click(screen.getByText('Mapped'));
    fireEvent.click(screen.getByText('Close road'));
    expect(flush().hexRoads[0]?.isActive).toBe(false);
    expect(screen.getByText('Automatic links (0)')).toBeTruthy();
    fireEvent.click(screen.getByText('Reopen road'));
    expect(screen.getByText('Automatic links (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Delete Trail/ }));
    expect(flush().hexRoads).toHaveLength(0);
    fireEvent.click(input('topbar-undo-btn'));
    fireEvent.change(input('overlay-mode-select'), { target: { value: 'territory_classification' } });
    fireEvent.click(input('territory-audit-advancement-checkbox'));
    fireEvent.click(input('verify-territory-tags-btn'));
    expect(input('territory-audit-results').textContent).toContain('9.0 mi by road to Hilltop');
    expect(input('territory-audit-results').textContent).toContain('Borderlands');
  });

  it('rechecks mapped roads on undo, previews advancement and applies a reversible tag change', () => {
    const doc = campaign('Road to Eastgate');
    doc.domains[0] = { ...doc.domains[0]!, classification: 'borderlands', currentMoraleScore: 1 };
    doc.hexes6mi['0,0']!.demographics = createDefaultHexDemographics(300);
    const from = hexToImagePoint({ q: 0, r: 0 }, doc.grid, doc.calibration);
    const to = hexToImagePoint({ q: 4, r: 0 }, doc.grid, doc.calibration);
    doc.settlements.push(
      makeSettlement('Ford', from.x, from.y, 75),
      makeSettlement('Eastgate', to.x, to.y, 500, { settlementType: 'small_town' }),
    );
    start(doc);
    const overlay = input('overlay-mode-select');
    fireEvent.change(overlay, { target: { value: 'trade_routes' } });
    fireEvent.click(input('open-trade-routes-manager-btn'));
    fireEvent.click(input('quick-route-add-btn'));
    fireEvent.click(screen.getByLabelText(/Open \/ Active/));

    fireEvent.change(overlay, { target: { value: 'territory_classification' } });
    fireEvent.click(input('verify-territory-tags-btn'));
    fireEvent.click(input('territory-audit-advancement-checkbox'));
    const results = input('territory-audit-results');
    expect(results.textContent).toContain('Outlands');
    fireEvent.click(input('topbar-undo-btn')); // Reopen the road with the audit still on screen.
    expect(results.textContent).toContain('Eastgate');
    expect(results.textContent).toContain('Civilized');
    expect(flush().domains[0]?.classification).toBe('borderlands');
    fireEvent.click(input('fix-territory-tags-btn'));
    expect(flush().domains[0]?.classification).toBe('civilized');
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().domains[0]?.classification).toBe('borderlands');
  });

  it('keeps Trade Roads invisible outside trade_routes mode and supports Quick-Add, blockade toggle, persistence, and Undo', async () => {
    const doc = campaign('Trade Roads UI');
    doc.settlements.push(
      {
        id: 'stl-west',
        name: 'Westport',
        x: 120,
        y: 120,
        settlementType: 'large_town',
        urbanFamilies: 1000,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        tags: [],
        notes: '',
      },
      {
        id: 'stl-east',
        name: 'Eastkeep',
        x: 220,
        y: 120,
        settlementType: 'large_town',
        urbanFamilies: 1000,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        tags: [],
        notes: '',
      },
    );
    start(doc);

    const overlay = document.getElementById('overlay-mode-select') as HTMLSelectElement;

    // Outside trade_routes mode (civilization & market_dm), Trade Roads UI MUST NOT appear
    expect(document.getElementById('trade-routes-bar')).toBeNull();
    fireEvent.change(overlay, { target: { value: 'market_dm' } });
    expect(document.getElementById('trade-routes-bar')).toBeNull();

    // Enter Trade Roads mode
    fireEvent.change(overlay, { target: { value: 'trade_routes' } });
    expect(overlay.value).toBe('trade_routes');
    expect(document.getElementById('trade-routes-bar')).toBeTruthy();

    // Open Routes manager and Quick-Add a road route between Westport and Eastkeep
    fireEvent.click(input('open-trade-routes-manager-btn'));
    expect(document.getElementById('trade-routes-manager')).toBeTruthy();
    fireEvent.change(input('quick-route-mode-select'), { target: { value: 'river' } });
    fireEvent.click(input('quick-route-add-btn'));

    const afterAdd = flush();
    expect(afterAdd.tradeRoutes).toHaveLength(1);
    expect(afterAdd.tradeRoutes[0]?.mode).toBe('river');
    expect(afterAdd.tradeRoutes[0]?.isActive).toBe(true);

    // Toggle blockaded/closed inside the selected route editor
    const activeCheckbox = document.querySelector(
      '#trade-routes-manager input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(activeCheckbox.checked).toBe(true);
    fireEvent.click(activeCheckbox);
    expect(flush().tradeRoutes[0]?.isActive).toBe(false);

    // Undo restores isActive = true; second Undo removes the route
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().tradeRoutes[0]?.isActive).toBe(true);
    fireEvent.click(input('topbar-undo-btn'));
    expect(flush().tradeRoutes).toHaveLength(0);

    // Leaving trade_routes mode immediately hides the Trade Roads bar again
    fireEvent.change(overlay, { target: { value: 'terrain' } });
    expect(document.getElementById('trade-routes-bar')).toBeNull();
  });

  it('runs the Stage 13c Trade Calculator, settlement shocks, and Monthly Turn harvest/blockade progression with Undo', async () => {
    const doc = campaign('Stage 13c Markets');
    doc.campaignClock.workspaceMode = 'campaign';
    doc.campaignClock.currentDate = { day: 1, month: 10, year: 1028 }; // Autumn
    doc.marketRules.enableSeasonalShocks = true;
    doc.marketRules.enablePriceReset = true;
    doc.settlements.push(
      {
        id: 'stl-port',
        name: 'Port Arrat',
        x: 120,
        y: 120,
        settlementType: 'city',
        urbanFamilies: 3000,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        tags: [],
        notes: '',
        market: {
          dmOverrides: { common_metal: -3, grain_vegetables: 0 },
        },
      },
      {
        id: 'stl-citadel',
        name: 'High Citadel',
        x: 220,
        y: 120,
        settlementType: 'large_town',
        urbanFamilies: 1000,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        tags: [],
        notes: '',
        market: {
          dmOverrides: { common_metal: 3, grain_vegetables: 1 },
          shockState: {
            isBlockaded: true,
            blockadeMonths: 1,
            commerceDisruptedMonths: 2,
            warProfiteersSteps: 1,
          },
        },
      },
    );
    start(doc);

    // Open Markets overlay and launch Trade Calculator
    const overlay = document.getElementById('overlay-mode-select') as HTMLSelectElement;
    fireEvent.change(overlay, { target: { value: 'market_dm' } });
    fireEvent.click(input('market-trade-calc-open-btn'));
    expect(document.getElementById('trade-calculator-popover')).toBeTruthy();

    // Switch commodity to common_metal & expected price basis -> profitable trade
    fireEvent.change(input('trade-calc-commodity'), { target: { value: 'common_metal' } });
    fireEvent.change(input('trade-calc-price-basis'), { target: { value: 'expected' } });
    expect(document.getElementById('trade-calc-summary')?.textContent).toContain('gp');
    fireEvent.click(input('trade-calc-close-btn'));
    expect(document.getElementById('trade-calculator-popover')).toBeNull();

    // Open Monthly Turn panel in Autumn -> harvest roll auto-selected & blockade tick shown
    await openDrawer('topbar-monthly-turn-btn');

    const harvestToggle = document.getElementById('turn-harvest-roll-toggle') as HTMLInputElement;
    expect(harvestToggle).toBeTruthy();
    expect(harvestToggle.checked).toBe(true);
    // Override harvest to 2 (Catastrophic Famine 0.50x) and apply Monthly Turn
    fireEvent.change(input('turn-harvest-override-select'), { target: { value: '2' } });
    fireEvent.click(input('apply-monthly-turn-btn'));

    const afterTurn = flush();
    expect(afterTurn.campaignClock.currentDate).toEqual({ day: 1, month: 11, year: 1028 });
    expect(afterTurn.marketState?.activeHarvest?.multiplier).toBe(0.5);
    expect(afterTurn.marketState?.activeHarvest?.grainShockDm).toBe(6);
    const postCitadel = afterTurn.settlements.find((s) => s.id === 'stl-citadel');
    expect(postCitadel?.market?.shockState?.blockadeMonths).toBe(2);
    expect(postCitadel?.market?.shockState?.commerceDisruptedMonths).toBe(1);

    // Single Undo reverts harvest, blockade tick, and date cleanly
    fireEvent.click(input('topbar-undo-btn'));
    const afterUndo = flush();
    expect(afterUndo.campaignClock.currentDate).toEqual({ day: 1, month: 10, year: 1028 });
    expect(afterUndo.marketState?.activeHarvest).toBeNull();
    expect(
      afterUndo.settlements.find((s) => s.id === 'stl-citadel')?.market?.shockState?.blockadeMonths,
    ).toBe(1);
  });

  it('enforces Outlands classification and 125 fam/6-mi hex cap when switching a domain to Barbarian Clanhold', async () => {
    const doc = campaign('Barbarian UI');
    start(doc);

    // Open Domains panel and switch domain 'a' (originally Civilized) to Barbarian Clanhold
    await openDrawer('open-domains-panel-btn');
    const classSelect = document.getElementById('edit-domain-class-select') as HTMLSelectElement;
    expect(classSelect.value).toBe('civilized');
    expect(classSelect.disabled).toBe(false);

    fireEvent.change(input('edit-domain-type-select'), { target: { value: 'barbarian' } });

    const afterBarb = flush();
    const barbDom = afterBarb.domains.find((d) => d.id === 'a');
    expect(barbDom?.domainType).toBe('barbarian');
    expect(barbDom?.classification).toBe('outlands');

    // Classification select is now locked to Outlands with RR p. 353 hint
    expect(classSelect.value).toBe('outlands');
    expect(classSelect.disabled).toBe(true);
    expect(document.getElementById('edit-domain-class-barbarian-hint')?.textContent).toContain(
      'always Outlands',
    );

    // Select hex (0,0) owned by 'a' -> Hex Inspector shows 125 fam (barbarian · outlands)
    await act(async () => {
      fireEvent.click(await waitForControl('select-domain-hexes-btn'));
      await vi.dynamicImportSettled();
    });
    expect((await waitForControl('hex-max-cap-readout')).textContent).toContain('125 fam');
    expect(document.getElementById('hex-inspector-panel')?.textContent).toContain(
      'barbarian · outlands',
    );
  });

  it('supports Dwarven Vault (piltgarin, experimental mycoculture, Eldermoot) and Elven Fastness (Animal Friendship) UI controls', async () => {
    const doc = campaign('Vault & Fastness UI');
    start(doc);

    await openDrawer('open-domains-panel-btn');
    fireEvent.change(input('edit-domain-type-select'), { target: { value: 'dwarven' } });
    expect(document.getElementById('domain-dwarven-vault-box')).toBeTruthy();
    expect(document.getElementById('domain-levy-summary')?.textContent).toContain(
      'Dwarven Trained Militia',
    );

    // Add 100 piltgarin families, enable experimental mycoculture, and enable Eldermoot
    fireEvent.change(input('edit-vault-piltgarin-input'), { target: { value: '100' } });
    fireEvent.click(input('edit-vault-experimental-toggle'));
    fireEvent.click(input('enable-vault-eldermoot-btn'));

    const afterVault = flush();
    const vaultDom = afterVault.domains.find((d) => d.id === 'a');
    expect(vaultDom?.domainType).toBe('dwarven');
    expect(vaultDom?.dwarvenVault?.piltgarinFamilies).toBe(100);
    expect(vaultDom?.dwarvenVault?.experimentalMycoculture).toBe(true);
    expect(vaultDom?.senate?.enabled).toBe(true);
    expect(vaultDom?.senate?.name).toContain('Eldermoot');
    expect(document.getElementById('domain-demo-piltgarin')?.textContent).toBe('100');
    expect(document.getElementById('ledger-land-revenue')?.textContent).toBe('1,100 gp');
    expect(
      document.getElementById('ledger-land-revenue')?.previousElementSibling?.textContent,
    ).toContain('500 piltgarin');

    // Switch to Elven Fastness -> strips stale dwarvenVault and verifies Animal Friendship Active -> Lost
    fireEvent.change(input('edit-domain-type-select'), { target: { value: 'elven' } });
    expect(flush().domains.find((d) => d.id === 'a')?.dwarvenVault).toBeUndefined();
    const fastnessBox = document.getElementById('domain-elven-fastness-box');
    expect(fastnessBox?.textContent).toContain('Animal Friendship Active');
    fireEvent.click(input('edit-elven-nonelven-garrison-toggle'));
    expect(document.getElementById('domain-elven-fastness-box')?.textContent).toContain(
      'Animal Friendship Lost',
    );
    expect(flush().domains.find((d) => d.id === 'a')?.hasNonElvenGarrison).toBe(true);

    // Switch back to Regular -> strips stale hasNonElvenGarrison cleanly in live state
    fireEvent.change(input('edit-domain-type-select'), { target: { value: 'regular' } });
    expect(flush().domains.find((d) => d.id === 'a')?.hasNonElvenGarrison).toBeUndefined();
  });
});

