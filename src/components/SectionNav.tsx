import { useLayoutEffect, type KeyboardEvent } from 'react';
import type { SectionRequest } from './workspaceNavigation';

/** Arrow keys move focus within a strip. Enter or Space activates the focused button. */
export function navigateStrip(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const index = buttons.findIndex((button) => button === event.target);
  if (index < 0) return;
  const next = event.key === 'Home' ? 0
    : event.key === 'End' ? buttons.length - 1
    : event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length
    : event.key === 'ArrowRight' ? (index + 1) % buttons.length
    : null;
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[next]?.focus();
}

export function focusSection(target: HTMLElement | null) {
  if (!target) return;
  const details = target.closest('details');
  if (details) details.open = true;
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', inline: 'nearest' });
}

interface SectionNavProps {
  label: string;
  items: (readonly [string, string] | false | undefined | null)[];
  request?: SectionRequest;
}

/** Jump within a mounted editor so section changes preserve its inputs. */
export function SectionNav({ label, items, request }: SectionNavProps) {
  useLayoutEffect(() => {
    if (request) focusSection(document.getElementById(request.section));
  }, [request]);
  return (
    <nav className="section-nav" aria-label={label} onKeyDown={navigateStrip}>
      {items.map((item) => item && (
        <button type="button" className="btn btn-xs" key={item[0]} aria-controls={item[0]}
          onClick={() => focusSection(document.getElementById(item[0]))}>
          {item[1]}
        </button>
      ))}
    </nav>
  );
}
