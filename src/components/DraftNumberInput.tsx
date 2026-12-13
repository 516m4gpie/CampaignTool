import { useCallback, useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

export interface DraftNumberParseOptions {
  min?: number;
  max?: number;
  integer?: boolean;
  allowEmpty?: boolean;
}

export type DraftNumberParseResult =
  | { kind: 'valid'; value: number }
  | { kind: 'empty' }
  | { kind: 'incomplete' }
  | { kind: 'invalid' };

const INCOMPLETE_PATTERNS = /^[-+]?(\.)?$/;

export function clampDraftNumber(
  value: number,
  options: Pick<DraftNumberParseOptions, 'min' | 'max' | 'integer'>,
): number {
  let next = options.integer ? Math.round(value) : value;
  if (typeof options.min === 'number' && Number.isFinite(options.min)) {
    next = Math.max(options.min, next);
  }
  if (typeof options.max === 'number' && Number.isFinite(options.max)) {
    next = Math.min(options.max, next);
  }
  return Object.is(next, -0) ? 0 : next;
}

/**
 * Parses a raw numeric draft string without eagerly clamping partial prefixes
 * (e.g. typing "1" on the way to "14" when `min={3}`, or typing "-" / "24.").
 *
 * - `mode: 'live'`: returns `'incomplete'` for partial strings or out-of-bounds
 *   prefixes so the input stays editable until the user finishes typing.
 * - `mode: 'commit'`: clamps any finite number into `[min, max]` (for blur / Enter).
 */
export function parseDraftNumber(
  raw: string,
  options: DraftNumberParseOptions,
  mode: 'live' | 'commit',
): DraftNumberParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (mode === 'commit') {
      return options.allowEmpty ? { kind: 'empty' } : { kind: 'invalid' };
    }
    return { kind: 'incomplete' };
  }

  if (INCOMPLETE_PATTERNS.test(trimmed)) {
    return mode === 'live' ? { kind: 'incomplete' } : { kind: 'invalid' };
  }

  // While actively typing decimals, allow trailing dot or "-0" without overwriting the text
  if (mode === 'live' && !options.integer && (trimmed.endsWith('.') || trimmed === '-0')) {
    return { kind: 'incomplete' };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { kind: 'invalid' };
  }

  if (mode === 'live') {
    if (options.integer && !Number.isInteger(parsed)) {
      return { kind: 'incomplete' };
    }
    if (typeof options.min === 'number' && Number.isFinite(options.min) && parsed < options.min) {
      return { kind: 'incomplete' };
    }
    if (typeof options.max === 'number' && Number.isFinite(options.max) && parsed > options.max) {
      return { kind: 'incomplete' };
    }
    return { kind: 'valid', value: Object.is(parsed, -0) ? 0 : parsed };
  }

  return {
    kind: 'valid',
    value: clampDraftNumber(parsed, options),
  };
}

export interface DraftNumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'step'
  > {
  value: number | null;
  onCommit: (nextValue: number) => void;
  onCommitEmpty?: () => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  allowEmpty?: boolean;
  /** When true (default), commits immediately during typing once the draft is valid & within bounds. */
  commitOnValidLive?: boolean;
  /** Optional display formatter when unfocused (defaults to `String(value)`). */
  formatValue?: (value: number) => string;
}

/**
 * Shared draft-backed numeric input that preserves raw text while focused
 * (allowing multi-digit entry above `min`, leading `-`, empty Backspace, and decimals)
 * and commits clamped values cleanly on valid input, Enter, or blur (H-17, M-26).
 */
export function DraftNumberInput({
  value,
  onCommit,
  onCommitEmpty,
  min,
  max,
  step = 1,
  integer = false,
  allowEmpty = false,
  commitOnValidLive = true,
  formatValue,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: DraftNumberInputProps) {
  const formatPropValue = useCallback(
    (v: number | null): string => {
      if (v === null || !Number.isFinite(v)) return '';
      return formatValue ? formatValue(v) : String(v);
    },
    [formatValue],
  );

  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => formatPropValue(value));
  const dirtyRef = useRef(false);
  const lastCommittedRef = useRef(value);

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatPropValue(value));
    }
  }, [isFocused, value, formatPropValue]);

  const commitValue = (next: number | null) => {
    if (next === lastCommittedRef.current) return;
    lastCommittedRef.current = next;
    if (next === null) onCommitEmpty?.();
    else onCommit(next);
  };

  const commitCurrentDraft = (raw: string) => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const res = parseDraftNumber(raw, { min, max, integer, allowEmpty }, 'commit');
    if (res.kind === 'valid') {
      commitValue(res.value);
      setDraft(formatPropValue(res.value));
    } else if (res.kind === 'empty' && allowEmpty) {
      commitValue(null);
      setDraft('');
    } else {
      setDraft(formatPropValue(value));
    }
  };

  const allowNegative = min === undefined || min < 0;

  return (
    <input
      {...rest}
      type="text"
      inputMode={integer ? (allowNegative ? 'text' : 'numeric') : 'decimal'}
      value={isFocused ? draft : formatPropValue(value)}
      onFocus={(e) => {
        dirtyRef.current = false;
        lastCommittedRef.current = value;
        setIsFocused(true);
        setDraft(formatPropValue(value));
        onFocus?.(e);
      }}
      onChange={(e) => {
        dirtyRef.current = true;
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        if (commitOnValidLive) {
          const res = parseDraftNumber(nextRaw, { min, max, integer, allowEmpty }, 'live');
          if (res.kind === 'valid') {
            commitValue(res.value);
          }
        }
      }}
      onBlur={(e) => {
        setIsFocused(false);
        commitCurrentDraft(e.target.value);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitCurrentDraft(draft);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(formatPropValue(value));
          dirtyRef.current = false;
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const currentParsed = parseDraftNumber(
            draft,
            { min, max, integer, allowEmpty },
            'commit',
          );
          const base =
            currentParsed.kind === 'valid'
              ? currentParsed.value
              : value !== null && Number.isFinite(value)
                ? value
                : 0;
          const delta = e.key === 'ArrowUp' ? step : -step;
          const stepped = clampDraftNumber(
            Math.round((base + delta) * 1e6) / 1e6,
            { min, max, integer },
          );
          setDraft(formatPropValue(stepped));
          dirtyRef.current = false;
          commitValue(stepped);
        }
        onKeyDown?.(e);
      }}
    />
  );
}
