import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { DomainClassification, DomainKind } from '../politics/domains';

interface Drafts {
  domainName: string;
  domainLiege: string;
  domainColor: string;
  domainKind: DomainKind;
  domainClassification: DomainClassification;
  [key: `settlementTags:${string}`]: string;
}

// The dock is keyed by campaign session. Only unfinished input belongs here.
// Confirmation dialogs, selections and campaign data keep their existing lifetimes.
export function useDraftState() {
  const [values, setValues] = useState<Partial<Drafts>>({});
  return useMemo(() => ({ values, setValues }), [values]);
}

export const InspectorDrafts = createContext<ReturnType<typeof useDraftState> | null>(null);

export function useInspectorDraft<K extends keyof Drafts>(
  key: K, initial: Drafts[K] | (() => Drafts[K]),
) {
  const drafts = useContext(InspectorDrafts);
  const setValues = drafts?.setValues;
  const [local, setLocal] = useState(initial);
  const update = useCallback((next: Drafts[K]) => {
    if (setValues) setValues((prev) => ({ ...prev, [key]: next }));
    else setLocal(next);
  }, [setValues, key]);
  return [drafts?.values[key] ?? local, update] as const;
}
