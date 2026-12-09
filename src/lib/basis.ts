/**
 * Which basis a figure is shown on. The statement tables show each period as
 * its own filings gave it, with two exceptions on a later filing's basis: a
 * year that moved onto the next year's filings, whose quarters are shown
 * restated so the year stands on one basis, and a period before the
 * company's first report, known only from a later filing's comparatives.
 * Every figure keeps the other basis beside it.
 */

export type Basis = "original" | "restated";

export interface BasisFields {
  /** Which of the two figures `value` is. */
  basis?: Basis;
  /** The figure the period's own filings gave. */
  original_value?: number;
  /** A later filing's figure for the period, where it differs. */
  restated_value?: number;
}

/** A figure shown on a later filing's basis. */
export function isRestated(point: BasisFields | undefined): boolean {
  return point?.basis === "restated";
}

/** A figure shown as filed that a later filing printed otherwise. */
export function hasLaterPrint(point: BasisFields | undefined): boolean {
  return !!point && point.basis !== "restated" && point.restated_value != null;
}

/**
 * The other basis of a figure, in words: what a reader sees on hover. Null
 * where the figure has one basis only. `formats` go from the display's own
 * to finer ones: the first that tells the two figures apart is used, since a
 * later print can differ by less than the display rounds away.
 */
export function basisNote(
  point: (BasisFields & { value: number }) | undefined,
  ...formats: Array<(value: number) => string>
): string | null {
  if (!point) return null;
  if (isRestated(point)) {
    if (point.original_value == null) {
      return "From a later filing's comparatives · no report of its own";
    }
    const format = apart(point.value, point.original_value, formats);
    return `Restated · as filed ${format(point.original_value)}`;
  }
  if (hasLaterPrint(point)) {
    const format = apart(point.value, point.restated_value!, formats);
    return `As filed · a later filing printed ${format(point.restated_value!)}`;
  }
  return null;
}

function apart(
  shown: number,
  other: number,
  formats: Array<(value: number) => string>
): (value: number) => string {
  for (const format of formats) {
    if (format(shown) !== format(other)) return format;
  }
  return value => value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

/** Reads `basis`, `original_value` and `restated_value` off an API value. */
export function parseBasis(raw: {
  basis?: string | null;
  original_value?: string | number | null;
  restated_value?: string | number | null;
}): BasisFields {
  const amount = (value: string | number | null | undefined) => {
    if (value == null) return undefined;
    const parsed = typeof value === "number" ? value : parseFloat(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const basis =
    raw.basis === "restated" || raw.basis === "original"
      ? raw.basis
      : undefined;
  return {
    basis,
    original_value: amount(raw.original_value),
    restated_value: amount(raw.restated_value),
  };
}

/** How a view marks each kind of figure. */
export interface BasisMarkers {
  /** Figures shown on a later filing's basis ("hatched bars"). */
  restated: string;
  /** Figures shown as filed that a later filing printed otherwise. */
  laterPrint?: string;
}

/** What a chart or table under it shows, in one line. */
export function basisLine(
  points: Iterable<BasisFields>,
  markers: BasisMarkers
): string {
  let moved = false;
  let early = false;
  let later = false;
  for (const point of points) {
    if (isRestated(point)) {
      if (point.original_value != null) moved = true;
      else early = true;
    }
    later ||= hasLaterPrint(point);
  }
  const filed = "As filed in each period's own reports";
  let line = `${filed}.`;
  if (moved && early) {
    line = `${filed}, except ${markers.restated}, which come from a later filing: a year the next year's filings restated, or a period before the company's first report. Hover for the figure as filed.`;
  } else if (moved) {
    line = `${filed}, except ${markers.restated}: restated with the next year's filings, so the year adds up on one basis. Hover for the figure as filed.`;
  } else if (early) {
    line = `${filed}, except ${markers.restated}: periods before the company's first report, from a later filing's comparatives.`;
  }
  if (later) {
    line += markers.laterPrint
      ? ` ${capitalized(markers.laterPrint)} were printed otherwise by a later filing; hover for that figure.`
      : " Hover shows where a later filing printed a period otherwise.";
  }
  return line;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
