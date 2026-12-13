import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultCampaignClockState, type CampaignWorldSnapshot } from '../../src/campaign/campaignClock';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  updateHexRecords,
  type HexRecord,
  type MultiscaleHexLayers,
} from '../../src/campaign/hexData';
import { AutosaveBanner } from '../../src/components/AutosaveBanner';
import { CampaignClockPanel } from '../../src/components/CampaignClockPanel';
import { BulkOutlandsFeatureGenerator } from '../../src/components/FeatureGeneratorControls';
import { RaceMixEditor } from '../../src/components/DemographicControls';
import type { DraftNumberInputProps } from '../../src/components/DraftNumberInput';
import { DraftNumberInput, clampDraftNumber, parseDraftNumber } from '../../src/components/DraftNumberInput';
import { DomainFiscalLedgerSection, HexLandValueSection } from '../../src/components/EconomyControls';
import { RulersPanel } from '../../src/components/RulersPanel';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../../src/geometry/hexGrid';
import { type DomainRecord } from '../../src/politics/domains';
import { DEFAULT_POLITICS_RULES } from '../../src/politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  computeRulerSummaries,
  createDefaultRulerRecord,
} from '../../src/politics/rulers';
import { DEFAULT_DEMOGRAPHIC_RULES, type RaceComposition } from '../../src/simulation/demographicTypes';
import { computeDomainEconomies } from '../../src/simulation/economy';
import { geometry } from '../fixtures';

function makeTestDomain(id: string, name: string, color: string): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color,
    seatSettlementId: null,
    domainType: 'regular',
    isDwarvenDomain: false,
    rulerId: null,
    liegeDomainId: null,
    vassalageRelationship: 'non_henchman',
    domainAlignment: 'lawful',
    titleTierOverride: null,
    currentMoraleScore: null,
    notes: '',
    tags: [],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('numeric drafts', () => {
  function field(value: number, options: Partial<DraftNumberInputProps> = {}) {
    const onCommit = vi.fn();
    const onCommitEmpty = vi.fn();
    function Editor() {
      const [current, setCurrent] = useState(value);
      return (
        <DraftNumberInput
          aria-label="Quantity"
          {...options}
          value={current}
          onCommit={(next) => {
            onCommit(next);
            setCurrent(next);
          }}
          onCommitEmpty={onCommitEmpty}
        />
      );
    }
    render(<Editor />);
    const input = screen.getByLabelText('Quantity') as HTMLInputElement;
    const type = (value: string) => fireEvent.change(input, { target: { value } });
    const key = (key: string) => fireEvent.keyDown(input, { key });
    fireEvent.focus(input);
    return { input, type, key, onCommit, onCommitEmpty };
  }
  it('distinguishes partial input from normalized commits', () => {
    const bounded = { min: 3, max: 18, integer: true };
    const partial = [
      ['1', bounded],
      ['10', { min: 75, integer: true }],
      ['-', { min: -50, max: 50 }],
      ['24.', { min: 0 }],
      ['-0', { min: -10, max: 10 }],
    ] as const;
    for (const [text, opts] of partial)
      expect.soft(parseDraftNumber(text, opts, 'live'), text).toEqual({ kind: 'incomplete' });
    for (const [text, opts] of [
      ['14', bounded],
      ['100', { min: 75, integer: true }],
      ['24.5', { min: 0 }],
    ] as const)
      expect.soft(parseDraftNumber(text, opts, 'live'), text).toEqual({ kind: 'valid', value: Number(text) });
    for (const [text, value] of [
      ['2', 3],
      ['99', 18],
      ['12.6', 13],
    ] as const)
      expect.soft(parseDraftNumber(text, bounded, 'commit'), text).toEqual({ kind: 'valid', value });
    for (const allowEmpty of [true, false])
      expect(parseDraftNumber('', { min: 3, allowEmpty }, 'commit')).toEqual({
        kind: allowEmpty ? 'empty' : 'invalid',
      });
    expect(clampDraftNumber(-0, { min: -5, max: 5 })).toBe(0);
    expect(clampDraftNumber(-7, { max: 5 })).toBe(-7);
  });

  it('keeps partial digits and rolls an empty required field back to the last commit', () => {
    const { input, type, onCommit, onCommitEmpty } = field(6, { min: 3, max: 100, integer: true });
    type('1');
    expect(input.value).toBe('1');
    expect(onCommit).not.toHaveBeenCalled();
    type('14');
    expect(input.value).toBe('14');
    expect(onCommit).toHaveBeenCalledWith(14);
    fireEvent.blur(input);
    fireEvent.focus(input);
    type('');
    fireEvent.blur(input);
    expect(input.value).toBe('14');
    expect(onCommit.mock.calls).toEqual([[14]]);
    expect(onCommitEmpty).not.toHaveBeenCalled();
  });

  it('commits each step once and allows clearing an optional quantity', () => {
    const { input, key, type, onCommit, onCommitEmpty } = field(8, {
      min: 0,
      max: 10,
      step: 2,
      allowEmpty: true,
    });
    key('Enter');
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.focus(input);
    key('ArrowUp');
    key('ArrowUp');
    key('ArrowDown');
    expect(onCommit.mock.calls).toEqual([[10], [8]]);
    type('');
    fireEvent.blur(input);
    expect(onCommitEmpty).toHaveBeenCalledTimes(1);
  });

  it('preserves partial decimals and clamps out-of-range values on blur', () => {
    const { input, type, onCommit } = field(5, { min: -10, max: 50 });
    for (const draft of ['-', '24.']) {
      type(draft);
      expect(input.value).toBe(draft);
    }
    expect(onCommit).not.toHaveBeenCalled();
    type('999');
    fireEvent.blur(input);
    expect(onCommit.mock.calls).toEqual([[50]]);
  });

  it('cancels a deferred edit on Escape and commits once on Enter', () => {
    const { input, type, key, onCommit } = field(1, { min: -4, max: 4, integer: true, commitOnValidLive: false });
    type('3');
    key('Escape');
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('1');
    fireEvent.focus(input);
    type('2');
    key('Enter');
    fireEvent.blur(input);
    expect(onCommit.mock.calls).toEqual([[2]]);
  });
});

describe('race editor', () => {
  it('preserves a 0% custom race row across edits until explicitly deleted via ×', () => {
    function Harness() {
      const [mix, setMix] = useState<RaceComposition>({
        humans: 90,
        elves: 0,
        dwarves: 0,
        halflings: 0,
        other: [{ id: 'gnomes', label: 'Gnomes', pct: 10 }],
      });
      return <RaceMixEditor idPrefix="test" composition={mix} totalFamilies={200} onChange={setMix} />;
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

    rerender(<RaceMixEditor idPrefix="fam" composition={mix} totalFamilies={0} onChange={onChange} />);
    // In % mode, Humans shows 80 (not 0 families)
    expect((screen.getByLabelText(/Humans/i) as HTMLInputElement).value).toBe('80');
    expect(screen.queryByRole('button', { name: 'Fam' })).toBeNull();
  });

  it('RaceMixEditor creates distinct slugs for non-ASCII race names and supports Fam mode', () => {
    function Harness() {
      const [mix, setMix] = useState<RaceComposition>({ humans: 100, elves: 0, dwarves: 0, halflings: 0 });
      return <RaceMixEditor idPrefix="nonascii" composition={mix} totalFamilies={200} onChange={setMix} />;
    }

    render(<Harness />);
    const addInput = document.getElementById('nonascii-add-race-input') as HTMLInputElement;
    fireEvent.change(addInput, { target: { value: 'Эльфы' } });
    fireEvent.keyDown(addInput, { key: 'Enter' });

    fireEvent.change(addInput, { target: { value: 'Гномы' } });
    fireEvent.keyDown(addInput, { key: 'Enter' });

    fireEvent.change(addInput, { target: { value: 'Эльфы 1' } });
    fireEvent.keyDown(addInput, { key: 'Enter' });

    fireEvent.change(addInput, { target: { value: 'Гномы 1' } });
    fireEvent.keyDown(addInput, { key: 'Enter' });

    expect(screen.getByLabelText('Эльфы percentage')).toBeTruthy();
    expect(screen.getByLabelText('Гномы percentage')).toBeTruthy();
    expect(screen.getByLabelText('Эльфы 1 percentage')).toBeTruthy();
    expect(screen.getByLabelText('Гномы 1 percentage')).toBeTruthy();

    // Switch to Fam mode and verify custom race rows switch to family-count editing
    fireEvent.click(screen.getByRole('button', { name: 'Fam' }));
    expect(screen.getByLabelText('Эльфы families')).toBeTruthy();
    expect(screen.getByLabelText('Гномы families')).toBeTruthy();
    expect(screen.getByLabelText('Эльфы 1 families')).toBeTruthy();
    expect(screen.getByLabelText('Гномы 1 families')).toBeTruthy();
  });
});

describe('land value', () => {
  it('allows setting and clearing a manual Land Value (e.g. 6) on a single hex', () => {
    function Harness() {
      const [layers, setLayers] = useState<MultiscaleHexLayers>(() => createEmptyMultiscaleLayers());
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

describe('drawer controls', () => {
  it('blocks oversized map previews and lets the GM generate a selection with the latest seed', () => {
    const apply = vi.fn();
    const { container } = render(
      <BulkOutlandsFeatureGenerator
        {...geometry}
        imageSize={{ width: 5800, height: 6200 }}
        calibration={{ ...geometry.calibration, pixelsPerMile: 0.5 }}
        selectedCoords={[{ q: 1, r: 0 }, { q: 2, r: 0 }]}
        defaultScope="all_map_outlands"
        hexLayers={createEmptyMultiscaleLayers()}
        existingFeatures={[]}
        domains={[]}
        territories={[]}
        onAddGeneratedFeatures={apply}
      />,
    );
    const button = container.querySelector<HTMLButtonElement>('#apply-bulk-feature-gen-btn')!;
    expect(screen.getByRole('alert').textContent).toContain('smaller region');
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Target hex scope'), { target: { value: 'selected_outlands' } });
    fireEvent.change(container.querySelector('#bulk-feature-gen-seed')!, { target: { value: 'new-seed' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(apply).toHaveBeenCalledWith(expect.any(Array), expect.stringContaining('[seed: new-seed]'));
  });

  it('offers an export and confirms recovery before overwriting', () => {
    const onOverwrite = vi.fn();
    const onLoadJson = vi.fn();
    render(
      <AutosaveBanner
        state={{
          kind: 'paused-recovery',
          failures: [{ key: 'c1028.v11', error: 'Unexpected token' }],
          lastSavedAt: null,
        }}
        onExportJson={vi.fn()}
        onLoadJson={onLoadJson}
        onRetry={vi.fn()}
        onOverwriteStorage={onOverwrite}
        onDownloadUnreadable={vi.fn()}
        onReloadLatest={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Load JSON backup' }));
    expect(onLoadJson).toHaveBeenCalledTimes(1);

    // First click reveals confirmation without overwriting immediately
    fireEvent.click(screen.getByRole('button', { name: /Overwrite storage & resume autosave/i }));
    expect(onOverwrite).not.toHaveBeenCalled();

    // Cancel aborts confirmation cleanly
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOverwrite).not.toHaveBeenCalled();

    // Confirm triggers overwrite
    fireEvent.click(screen.getByRole('button', { name: /Overwrite storage & resume autosave/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm overwrite storage' }));
    expect(onOverwrite).toHaveBeenCalledTimes(1);
  });

  it('expands the snapshot list past six entries', () => {
    const baseClock = createDefaultCampaignClockState();
    const makeSnap = (i: number): CampaignWorldSnapshot => ({
      id: `snp-${i}`,
      date: { day: 1, month: i, year: 1028 },
      label: `Snap ${i}`,
      totalRuralFamilies: 100 * i,
      totalUrbanFamilies: 0,
      totalMinerFamilies: 0,
      totalFamilies: 100 * i,
      domainCount: 1,
      rulerCount: 0,
      settlementCount: 0,
      mineCount: 0,
      editedHexCount: 1,
      totalNetMonthlyIncomeGp: 100,
      domains: [],
      settlements: [],
    });
    const snapshots = Array.from({ length: 8 }, (_, idx) => makeSnap(idx + 1));
    const onDeleteSnapshot = vi.fn();

    render(
      <CampaignClockPanel
        clock={{ ...baseClock, snapshots }}
        liveSnapshot={makeSnap(9)}
        domains={[]}
        onSwitchWorkspaceMode={vi.fn()}
        onSetDate={vi.fn()}
        onAdvanceDays={vi.fn()}
        onAdvanceMonths={vi.fn()}
        onChangeCalendarMode={vi.fn()}
        onChangeClockOption={vi.fn()}
        onCaptureBaseline={vi.fn()}
        onCaptureSnapshot={vi.fn()}
        onDeleteSnapshot={onDeleteSnapshot}
        onAddManualEvent={vi.fn()}
        onDeleteEvent={vi.fn()}
        onClearAutoEvents={vi.fn()}
        onOpenDomain={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Initially 6 most recent snapshots shown; oldest "Snap 1" hidden until expanded
    expect(screen.queryByLabelText('Delete snapshot Snap 1')).toBeNull();
    const toggleBtn = document.getElementById('toggle-all-snapshots-btn') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();
    fireEvent.click(toggleBtn);

    const deleteOldest = screen.getByLabelText('Delete snapshot Snap 1');
    fireEvent.click(deleteOldest);
    expect(onDeleteSnapshot).toHaveBeenCalledWith('snp-1');
  });

  it('resets the ledger view on domain changes', () => {
    const domA = makeTestDomain('dom-a', 'Barony A', '#c9a66b');
    const domB = makeTestDomain('dom-b', 'Barony B', '#5ca977');
    const domains = [domA, domB];
    const hexLayers = createEmptyMultiscaleLayers();
    const economies = computeDomainEconomies({
      ...geometry,
      domains,
      territories: [],
      settlements: [],
      features: [],
      hexLayers,
      demographicRules: DEFAULT_DEMOGRAPHIC_RULES,
    });

    const { rerender } = render(
      <DomainFiscalLedgerSection domain={domA} ledger={economies.get('dom-a')!} onUpdateFiscal={vi.fn()} />,
    );
    fireEvent.click(document.getElementById('toggle-domain-fiscal-settings-btn')!);
    expect(document.getElementById('domain-fiscal-settings-box')).not.toBeNull();

    rerender(
      <DomainFiscalLedgerSection domain={domB} ledger={economies.get('dom-b')!} onUpdateFiscal={vi.fn()} />,
    );
    expect(document.getElementById('domain-fiscal-settings-box')).toBeNull();
  });

  it('requires ruler deletion confirmation and exposes radio semantics', () => {
    const ruler = createDefaultRulerRecord('rlr-1', 'Baron Aldric');
    const realmNetwork = computeFeudalRealmNetwork({
      domains: [],
      rulers: [ruler],
      directMetricsByDomainId: new Map(),
      politicsRules: DEFAULT_POLITICS_RULES,
    });
    const rulerSummaries = computeRulerSummaries({
      rulers: [ruler],
      domains: [],
      realmNetwork,
      domainNetIncomeById: new Map(),
      politicsRules: DEFAULT_POLITICS_RULES,
    });
    const onDeleteRuler = vi.fn();

    render(
      <RulersPanel
        rulers={[ruler]}
        domains={[]}
        realmNetwork={realmNetwork}
        rulerSummaries={rulerSummaries}
        politicsRules={DEFAULT_POLITICS_RULES}
        activeRulerId={ruler.id}
        onSelectRuler={vi.fn()}
        onCreateRuler={vi.fn()}
        onUpdateRuler={vi.fn()}
        onDeleteRuler={onDeleteRuler}
        onChangePoliticsRules={vi.fn()}
        onOpenDomain={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('radiogroup', { name: 'Ruler map color' })).toBeTruthy();

    fireEvent.click(document.getElementById('delete-ruler-btn')!);
    expect(onDeleteRuler).not.toHaveBeenCalled();

    fireEvent.click(document.getElementById('confirm-delete-ruler-btn')!);
    expect(onDeleteRuler).toHaveBeenCalledWith('rlr-1');
  });
});
