/**
 * Semantic-version helpers shared by the feed modals (version gate, broadcast range) and
 * "What's new". Pure: no React Native imports, so node tests can load it.
 */

function parseVersionToken(token: string): number {
  const digits = token.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Compares dotted versions ("1.0.10" vs "1.1.0") numerically: -1 if current < target, 1 if greater, 0 if equal. */
export function compareVersions(current: string, target: string): number {
  const a = current.split('.');
  const b = target.split('.');
  const total = Math.max(a.length, b.length);
  for (let i = 0; i < total; i += 1) {
    const left = parseVersionToken(a[i] ?? '0');
    const right = parseVersionToken(b[i] ?? '0');
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}
