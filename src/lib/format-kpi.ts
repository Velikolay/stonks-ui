/**
 * KPI values come in more units than money: counts (memberships, trips),
 * percentages and per-share amounts. Each is written the way a release
 * writes it: $12.9B, 301.6M, 34.6%, $0.87.
 */

const STEPS: Array<[number, string]> = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

/** Fixed decimals without trailing zeros: 1.50 is 1.5, 350 stays 350. */
function trimmed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/**
 * 1,284 / 12.9K / 4.25M: three significant figures once it is scaled.
 * `money` keeps cents on an amount under a thousand ($8.00, not $8).
 */
function compact(value: number, axis: boolean, money: boolean): string {
  const abs = Math.abs(value);
  for (const [size, suffix] of STEPS) {
    if (abs >= size) {
      const scaled = abs / size;
      const digits = axis ? (scaled >= 10 ? 0 : 1) : scaled >= 100 ? 1 : 2;
      return `${axis ? trimmed(scaled, digits) : scaled.toFixed(digits)}${suffix}`;
    }
  }
  if (axis) return trimmed(abs, 2);
  if (money) return abs.toFixed(2);
  return Number.isInteger(abs) ? abs.toLocaleString("en-US") : abs.toFixed(2);
}

export function isPercent(unit: string): boolean {
  return unit === "percent";
}

/**
 * A KPI value for a tile, tooltip or table. `axis` drops trailing zeros and
 * a decimal, for tick labels that only need to be told apart.
 */
export function formatKpi(
  value: number,
  unit: string,
  options: { axis?: boolean } = {}
): string {
  const axis = options.axis ?? false;
  const sign = value < 0 ? "-" : "";
  if (isPercent(unit)) {
    return `${sign}${trimmed(Math.abs(value), axis ? 1 : 2)}%`;
  }
  if (unit === "usd_per_share") {
    return `${sign}$${Math.abs(value).toFixed(2)}`;
  }
  const money = unit === "usd";
  return `${sign}${money ? "$" : ""}${compact(value, axis, money)}`;
}

/**
 * The change from `before` to `now`: percentage points for a percentage
 * (a margin going from 28.2% to 34.6% moved 6.4 points, not 23%), a
 * percent change otherwise. Null when there is nothing sensible to say.
 */
export function formatChange(
  now: number,
  before: number,
  unit: string
): string | null {
  if (isPercent(unit)) {
    const points = now - before;
    return `${points >= 0 ? "+" : "-"}${trimmed(Math.abs(points), 1)} pts`;
  }
  if (before <= 0) return null;
  const change = ((now - before) / before) * 100;
  return `${change >= 0 ? "+" : "-"}${trimmed(Math.abs(change), 1)}%`;
}
