/**
 * Shared numeric display formatters reused across economy, mining, politics,
 * clock, and monthly turn panels.
 */

export function formatGp(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const clean = Math.abs(value) < 1e-9 ? 0 : value;
  const rawRounded = Math.round(clean * 100) / 100;
  const rounded = rawRounded === 0 ? 0 : rawRounded;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    const intVal = Math.round(rounded);
    return (intVal === 0 ? 0 : intVal).toLocaleString();
  }
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatGpCompact(value: number): string {
  if (!Number.isFinite(value)) return '0 gp';
  if (Math.abs(value) >= 1000) {
    return `${Math.round(value).toLocaleString()} gp`;
  }
  const rawRounded = Math.round(value * 100) / 100;
  const rounded = rawRounded === 0 ? 0 : rawRounded;
  return `${rounded.toLocaleString(undefined, { maximumFractionDigits: 2 })} gp`;
}

export function formatSigned(value: number): string {
  const clean = Object.is(value, -0) ? 0 : value;
  return `${clean >= 0 ? '+' : ''}${clean}`;
}

export function formatSignedDelta(value: number, suffix = ''): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0) return `0${suffix}`;
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString()}${suffix}`;
}
