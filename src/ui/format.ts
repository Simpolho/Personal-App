import type { Nutrients } from '../domain/nutrients';
import { TARGET_KEYS, type TargetKey, type TargetValues } from '../domain/targets';

/** At most two decimals, no trailing zeros: 80, 80.5, 1.33. */
export function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** "80 g", "1 medium", "2 × 1 medium", "1.5 portions"; empty for a quick add. */
export function describeAmount(amount: number, unit: string): string {
  if (unit === 'quick') return '';
  if (unit === 'g' || unit === 'ml') return `${formatNumber(amount)} ${unit}`;
  if (unit === 'portion') return `${formatNumber(amount)} ${amount === 1 ? 'portion' : 'portions'}`;
  return amount === 1 ? unit : `${formatNumber(amount)} × ${unit}`;
}

/** Whole number for totals at a glance ("120 / 160 g"); never "-0". */
export function formatWhole(n: number): string {
  return String(Math.round(n) || 0);
}

const TARGET_TEXT: Record<TargetKey, (n: number) => string> = {
  kcal: (n) => `${formatWhole(n)} kcal`,
  protein: (n) => `${formatWhole(n)} g protein`,
  carbs: (n) => `${formatWhole(n)} g carbs`,
  fat: (n) => `${formatWhole(n)} g fat`,
};

/** True when a total is past its target by as much as the screen shows. Protein is a goal, never too much. */
export function isOver(key: TargetKey, total: number, target: number): boolean {
  return key !== 'protein' && Math.round(total) > Math.round(target);
}

/**
 * What remains of the day's targets once the amount on screen is added ("Left after this: 1921 kcal
 * · 120 g protein"), and what goes past them ("Over by 80 kcal"). Only the targets that are set are
 * listed; null when there are none.
 */
export function leftAfterText(targets: TargetValues | null, totalsAfter: Nutrients): { left: string | null; over: string | null } | null {
  if (!targets) return null;
  const left: string[] = [];
  const over: string[] = [];
  for (const key of TARGET_KEYS) {
    const target = targets[key];
    if (target === undefined) continue;
    const total = totalsAfter[key] ?? 0;
    if (isOver(key, total, target)) over.push(TARGET_TEXT[key](total - target));
    else left.push(TARGET_TEXT[key](Math.max(0, target - total)));
  }
  if (left.length + over.length === 0) return null;
  return {
    left: left.length > 0 ? `Left after this: ${left.join(' · ')}` : null,
    over: over.length > 0 ? `Over by ${over.join(' · ')}` : null,
  };
}

/** Litres with up to 2 decimals and no trailing zeros: 1250 → "1.25", 2000 → "2", 500 → "0.5". */
export function formatLitres(ml: number): string {
  return String(Math.round(ml / 10) / 100);
}
