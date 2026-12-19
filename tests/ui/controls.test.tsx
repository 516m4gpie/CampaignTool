import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  updateHexRecords,
  type HexRecord,
  type MultiscaleHexLayers,
} from '../../src/campaign/hexData';
import { BulkOutlandsFeatureGenerator } from '../../src/components/FeatureGeneratorControls';
import { RaceMixEditor } from '../../src/components/DemographicControls';
import type { DraftNumberInputProps } from '../../src/components/DraftNumberInput';
import { DraftNumberInput } from '../../src/components/DraftNumberInput';
import { DomainFiscalLedgerSection, HexLandValueSection } from '../../src/components/EconomyControls';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../../src/geometry/hexGrid';
import { gridConfigForResolution } from '../../src/geometry/multiscale';
import { assignTerritoryPieces } from '../../src/politics/domains';
import { DEFAULT_DEMOGRAPHIC_RULES, type RaceComposition } from '../../src/simulation/demographicTypes';
import { computeDomainEconomies } from '../../src/simulation/economy';
import { geometry, makeDomain, makeSettlement } from '../fixtures';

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
  it('keeps distinct non-ASCII race names when editing shares and family counts', () => {
    function Harness() {
      const [mix, setMix] = useState<RaceComposition>({ humans: 100, elves: 0, dwarves: 0, halflings: 0 });
      return <RaceMixEditor idPrefix="nonascii" composition={mix} totalFamilies={200} onChange={setMix} />;
    }

    render(<Harness />);
    const addInput = document.getElementById('nonascii-add-race-input') as HTMLInputElement;
    const names = ['Эльфы', 'Гномы', 'Эльфы 1', 'Гномы 1'];
    for (const name of names) {
      fireEvent.change(addInput, { target: { value: name } });
      fireEvent.keyDown(addInput, { key: 'Enter' });
    }
    // Zero-share custom rows must survive other edits and a change of units.
    const elves = screen.getByLabelText('Эльфы percentage');
    fireEvent.focus(elves);
    fireEvent.change(elves, { target: { value: '15' } });
    fireEvent.blur(elves);
    for (const name of names) expect(screen.getByLabelText(name + ' percentage')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fam' }));
    for (const name of names) expect(screen.getByLabelText(name + ' families')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Remove Гномы'));
    expect(screen.queryByLabelText('Гномы families')).toBeNull();
    expect(screen.getByLabelText('Гномы 1 families')).toBeTruthy();
  });
});

describe('land value', () => {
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

  it('adds, edits, and renders domain-level monopolies with scope and Free City toggles', () => {
    const dom = makeDomain('dom-monop', 'Rothslovien', { color: '#3e78b2' });
    const grid6 = gridConfigForResolution(geometry.baseConfig, 6);
    const pt = hexToImagePoint({ q: 0, r: 0 }, grid6, geometry.calibration);
    const territories = assignTerritoryPieces([], dom.id, [{ resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } }]);
    const settlement = makeSettlement('stl-sp', pt.x, pt.y, 1000, { name: 'Sloven Pass' });

    const onUpdateFiscal = vi.fn();
    const initialEconomies = computeDomainEconomies({
      ...geometry,
      domains: [dom],
      territories,
      settlements: [settlement],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      demographicRules: DEFAULT_DEMOGRAPHIC_RULES,
    });

    const { rerender } = render(
      <DomainFiscalLedgerSection
        domain={dom}
        ledger={initialEconomies.get(dom.id)!}
        onUpdateFiscal={onUpdateFiscal}
      />,
    );

    fireEvent.click(document.getElementById('toggle-domain-monopolies-btn')!);
    expect(document.getElementById('domain-monopolies-box')).not.toBeNull();

    // Add a Precious (0.64) charter
    fireEvent.click(document.getElementById('add-monopoly-precious-btn')!);
    expect(onUpdateFiscal).toHaveBeenCalledTimes(1);
    const addedFiscal = onUpdateFiscal.mock.calls[0]![0];
    expect(addedFiscal.monopolies).toHaveLength(1);
    expect(addedFiscal.monopolies[0]).toMatchObject({
      tier: 'precious',
      ratePerFamilyGp: 0.64,
      scope: 'personal_domain',
      includeFreeCities: false,
    });

    // Re-render with two charters (Gems 0.64 + Salt 0.17) and verify ledger readout + toggles
    const updatedDomain = {
      ...dom,
      fiscal: {
        ...addedFiscal,
        monopolies: [
          {
            id: 'mon-1',
            name: 'Gems',
            tier: 'precious' as const,
            ratePerFamilyGp: 0.64,
            scope: 'personal_domain' as const,
            includeFreeCities: false,
            notes: '',
          },
          {
            id: 'mon-2',
            name: 'Salt',
            tier: 'common' as const,
            ratePerFamilyGp: 0.17,
            scope: 'personal_domain' as const,
            includeFreeCities: false,
            notes: '',
          },
        ],
      },
    };
    const updatedEconomies = computeDomainEconomies({
      ...geometry,
      domains: [updatedDomain],
      territories,
      settlements: [settlement],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      demographicRules: DEFAULT_DEMOGRAPHIC_RULES,
    });

    rerender(
      <DomainFiscalLedgerSection
        domain={updatedDomain}
        ledger={updatedEconomies.get(dom.id)!}
        onUpdateFiscal={onUpdateFiscal}
      />,
    );

    expect(document.getElementById('ledger-monopoly-revenue')?.textContent).toContain('810');
    expect(document.getElementById('ledger-domain-monopolies-block')).not.toBeNull();

    // Switch scope to Whole Realm and toggle Free Cities on Gems charter
    fireEvent.change(document.getElementById('monop-scope-mon-1')!, {
      target: { value: 'whole_realm' },
    });
    expect(onUpdateFiscal.mock.calls[1]![0].monopolies[0].scope).toBe('whole_realm');

    fireEvent.click(document.getElementById('monop-freecity-mon-1')!);
    expect(onUpdateFiscal.mock.calls[2]![0].monopolies[0].includeFreeCities).toBe(true);

    // Switch category preset from precious -> generic (updates rate to 0.31)
    fireEvent.change(document.getElementById('monop-tier-mon-1')!, {
      target: { value: 'generic' },
    });
    expect(onUpdateFiscal.mock.calls[3]![0].monopolies[0]).toMatchObject({
      tier: 'generic',
      ratePerFamilyGp: 0.31,
    });

    // Edit rate to a custom 3-decimal value (switches tier to custom)
    const rateInput = document.getElementById('monop-rate-mon-1') as HTMLInputElement;
    fireEvent.focus(rateInput);
    fireEvent.change(rateInput, { target: { value: '0.125' } });
    fireEvent.blur(rateInput);
    const customCall = onUpdateFiscal.mock.calls[onUpdateFiscal.mock.calls.length - 1]![0];
    expect(customCall.monopolies[0]).toMatchObject({
      tier: 'custom',
      ratePerFamilyGp: 0.125,
    });

    // Remove the only charter on a 1-charter domain -> monopolies field omitted
    const singleCharterDomain = {
      ...updatedDomain,
      fiscal: {
        ...updatedDomain.fiscal,
        monopolies: [updatedDomain.fiscal.monopolies[0]!],
      },
    };
    const onRemoveFiscal = vi.fn();
    rerender(
      <DomainFiscalLedgerSection
        domain={singleCharterDomain}
        ledger={updatedEconomies.get(dom.id)!}
        onUpdateFiscal={onRemoveFiscal}
      />,
    );
    const removeBtn = document.querySelector('[data-monopoly-id="mon-1"] .btn-danger') as HTMLButtonElement;
    fireEvent.click(removeBtn);
    expect(onRemoveFiscal).toHaveBeenCalledTimes(1);
    expect(onRemoveFiscal.mock.calls[0]![0].monopolies).toBeUndefined();
  });
});
