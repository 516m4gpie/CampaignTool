// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AutosaveBanner } from '../src/components/AutosaveBanner';
import { RaceMixEditor } from '../src/components/DemographicControls';
import { DomainFiscalLedgerSection } from '../src/components/EconomyControls';
import { RulersPanel } from '../src/components/RulersPanel';
import { CampaignClockPanel } from '../src/components/CampaignClockPanel';
import {
  DEFAULT_DEMOGRAPHIC_RULES,
  isDefaultHumanRaceComposition,
  type RaceComposition,
} from '../src/simulation/demographicTypes';
import { resolveMonsterRarity, resolveOreRoll } from '../src/simulation/featureGenerator';
import { createStableId } from '../src/campaign/worldEntities';
import { createDefaultHexRecord, updateHexRecords } from '../src/campaign/hexData';
import {
  createDefaultCampaignClockState,
  type CampaignWorldSnapshot,
} from '../src/campaign/campaignClock';
import {
  detectHexGridFromPairedBuffers,
  detectHexGridFromSingleBuffer,
} from '../src/geometry/gridDetector';
import { computeZoomBounds, preserveCenterOnResize } from '../src/map/viewport';
import {
  getDomainKindDisplayLabel,
  type DomainRecord,
} from '../src/politics/domains';
import { DEFAULT_POLITICS_RULES } from '../src/politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  computeRulerSummaries,
  createDefaultRulerRecord,
} from '../src/politics/rulers';
import { computeDomainEconomies } from '../src/simulation/economy';
import { createEmptyMultiscaleLayers } from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';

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

describe('Wave 5 UI polish & accessibility (L-01, L-02, L-03, L-06, L-11)', () => {
  it('L-01: AutosaveBanner offers Load JSON backup and requires two-step confirmation before overwrite', () => {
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

  it('L-02: CampaignClockPanel reveals older snapshots beyond 6 via Show all toggle', () => {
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

  it('L-03: RaceMixEditor creates distinct slugs for non-ASCII race names and supports Fam mode', () => {
    function Harness() {
      const [mix, setMix] = useState<RaceComposition>({
        humans: 100,
        elves: 0,
        dwarves: 0,
        halflings: 0,
      });
      return (
        <RaceMixEditor idPrefix="nonascii" composition={mix} totalFamilies={200} onChange={setMix} />
      );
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

  it('L-06: DomainFiscalLedgerSection resets expanded settings when switching domains', () => {
    const domA = makeTestDomain('dom-a', 'Barony A', '#c9a66b');
    const domB = makeTestDomain('dom-b', 'Barony B', '#5ca977');
    const domains = [domA, domB];
    const hexLayers = createEmptyMultiscaleLayers();
    const economies = computeDomainEconomies({
      domains,
      territories: [],
      settlements: [],
      features: [],
      hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: DEFAULT_DEMOGRAPHIC_RULES,
    });

    const { rerender } = render(
      <DomainFiscalLedgerSection
        domain={domA}
        ledger={economies.get('dom-a')!}
        onUpdateFiscal={vi.fn()}
      />,
    );
    fireEvent.click(document.getElementById('toggle-domain-fiscal-settings-btn')!);
    expect(document.getElementById('domain-fiscal-settings-box')).not.toBeNull();

    rerender(
      <DomainFiscalLedgerSection
        domain={domB}
        ledger={economies.get('dom-b')!}
        onUpdateFiscal={vi.fn()}
      />,
    );
    expect(document.getElementById('domain-fiscal-settings-box')).toBeNull();
  });

  it('L-11: RulersPanel requires inline delete confirmation and uses radiogroup ARIA for swatches', () => {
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

describe('Wave 5 simulation, geometry & utility hygiene (L-14, L-16)', () => {
  it('L-14: freezes DEFAULT_DEMOGRAPHIC_RULES deeply and guards NaN roll lookups', () => {
    expect(Object.isFrozen(DEFAULT_DEMOGRAPHIC_RULES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_DEMOGRAPHIC_RULES.growthLimitsPer6Mi)).toBe(true);

    expect(
      isDefaultHumanRaceComposition({
        humans: 100 - 1e-9,
        elves: 1e-9,
        dwarves: 0,
        halflings: 0,
      }),
    ).toBe(true);

    expect(resolveOreRoll(Number.NaN).oreName).toBe('Stone');
    expect(resolveMonsterRarity(Number.NaN, 'outlands')).toBe('Common');
  });

  it('L-16: validates createStableId, updateHexRecords no-op identity, gridDetector guards, and preserveCenterOnResize scale clamping', () => {
    const id = createStableId('dom');
    expect(id.startsWith('dom-')).toBe(true);
    expect(id.length).toBeGreaterThanOrEqual(14);

    const layer = { '0,0': createDefaultHexRecord({ q: 0, r: 0 }) };
    expect(updateHexRecords(layer, [], (h) => h)).toBe(layer);

    expect(getDomainKindDisplayLabel({ kind: 'barony', customKindLabel: '  March  ' })).toBe('March');
    expect(getDomainKindDisplayLabel({ kind: 'barony', customKindLabel: '' })).toBe('Barony');

    expect(() =>
      detectHexGridFromSingleBuffer({ width: 10, height: 10, data: new Uint8ClampedArray(12) }),
    ).toThrow(/RGBA buffer length/i);
    expect(() =>
      detectHexGridFromPairedBuffers(
        { width: 0, height: 10, data: new Uint8ClampedArray(0) },
        { width: 0, height: 10, data: new Uint8ClampedArray(0) },
      ),
    ).toThrow(/dimensions/i);

    // Resize from tiny viewport to large viewport must re-clamp scale to new zoom bounds
    const imageSize = { width: 1000, height: 1000 };
    const smallSize = { width: 200, height: 200 };
    const largeSize = { width: 1600, height: 1600 };
    const smallBounds = computeZoomBounds(smallSize, imageSize);
    const largeBounds = computeZoomBounds(largeSize, imageSize);
    const resized = preserveCenterOnResize(
      { scale: smallBounds.minScale, offsetX: 0, offsetY: 0 },
      smallSize,
      largeSize,
      imageSize,
    );
    expect(resized.scale).toBeGreaterThanOrEqual(largeBounds.minScale);
    expect(resized.scale).toBeLessThanOrEqual(largeBounds.maxScale);
  });
});
