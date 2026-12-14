import { useCallback, useState, useSyncExternalStore } from 'react';
import type { HexOverlayMode } from '../map/canvasRenderer';

export type ActiveDrawer =
  | 'none'
  | 'inspector'
  | 'domains'
  | 'rulers'
  | 'settlements'
  | 'clock'
  | 'monthly_turn'
  | 'grid'
  | 'settings'
  | 'setup';

export type Editor = Exclude<ActiveDrawer, 'none'>;
export type EditorSection =
  | 'domain-overview-section' | 'domain-create-section' | 'domain-transfer-section'
  | 'domain-demographics-section' | 'domain-fiscal-ledger-section'
  | 'domain-allegiance-section' | 'domain-ruler-section'
  | 'domain-morale-section' | 'edit-domain-seat-select'
  | 'domain-big-brush-panel' | 'big-brush-composition'
  | 'hex-demographics-section' | 'hex-land-value-section' | 'hex-mines-section'
  | 'hex-features-section' | 'features-overview-section' | 'mines-overview-section'
  | 'regional-demographics-section' | 'ruler-authority-section' | 'ruler-attributes-section'
  | 'clock-section' | 'chronicle-section' | 'turn-rules-section';
export interface SectionRequest { section: EditorSection }

export const TASKS = {
  territory: { label: 'Territory', overlay: 'civilization', list: 'feature' },
  realms: { label: 'Realms', overlay: 'political_realms', list: 'sovereign' },
  domains: { label: 'Domains', overlay: 'political', list: 'domain' },
  settlements: { label: 'Settlements', overlay: 'political', list: 'settlement' },
  population: { label: 'Population', overlay: 'pop_density', list: 'domain' },
  review: { label: 'Review', overlay: null, list: 'domain' },
} as const;
export type Task = keyof typeof TASKS;

const compactScreen = window.matchMedia('(max-width: 1024px)');
function subscribeToWidth(notify: () => void) {
  compactScreen.addEventListener('change', notify);
  return () => compactScreen.removeEventListener('change', notify);
}

/** Presentation only. Selection, paint target and camera stay with their existing owners. */
export function useWorkspaceNavigation() {
  const compact = useSyncExternalStore(subscribeToWidth, () => compactScreen.matches);
  const [browserOpen, setBrowserOpen] = useState(!compact);
  const [panel, setPanel] = useState<ActiveDrawer>('none');
  const [sectionRequest, setSectionRequest] = useState<SectionRequest>();
  const clearSectionRequest = useCallback(() => setSectionRequest(undefined), []);
  const [collapsed, setCollapsed] = useState(false);
  const activeDrawer = collapsed ? 'none' : panel;
  const browserVisible = browserOpen && (!compact || activeDrawer === 'none');

  const openDrawer = useCallback((drawer: ActiveDrawer, section?: EditorSection) => {
    setPanel(drawer);
    setSectionRequest(section ? { section } : undefined);
    setCollapsed(false);
  }, []);

  const toggleDrawer = useCallback((drawer: Editor) => {
    openDrawer(activeDrawer === drawer ? 'none' : drawer);
  }, [activeDrawer, openDrawer]);

  function toggleBrowser() {
    if (compact && !browserVisible) setCollapsed(true);
    setBrowserOpen(!browserVisible);
  }

  function toggleInspector() {
    if (panel === 'none') openDrawer('inspector');
    else setCollapsed(!collapsed);
  }

  const [task, setTask] = useState<Task>('territory');
  const [reviewDefault, setReviewDefault] = useState<HexOverlayMode>('terrain');
  const [overlays, setOverlays] = useState<Partial<Record<Task, HexOverlayMode>>>({});
  const overlayMode = overlays[task] ?? TASKS[task].overlay ?? reviewDefault;
  const setOverlayMode = useCallback((mode: HexOverlayMode) => {
    setOverlays((prev) => ({ ...prev, [task]: mode }));
  }, [task]);

  function switchTask(next: Task) {
    // Inheriting the current overlay is not an explicit Review preference.
    if (next === 'review') setReviewDefault(overlayMode);
    setTask(next);
  }

  return {
    task, switchTask, overlayMode, setOverlayMode,
    panel, activeDrawer, sectionRequest, clearSectionRequest, openDrawer, toggleDrawer,
    browserVisible, toggleBrowser, toggleInspector,
  };
}
