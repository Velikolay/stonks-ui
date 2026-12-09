/**
 * Which basis a figure is shown on. The statement tables show each period as
 * its own filings gave it, except a year that moved onto the next year's
 * filings: its quarters are shown as restated, so the year stands on one
 * basis. Every figure keeps the other basis beside it.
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
 * where the figure has one basis only.
 */
export function basisNote(
  point: BasisFields | undefined,
  format: (value: number) => string
): string | null {
  if (!point) return null;
  if (isRestated(point)) {
    return point.original_value != null
      ? `Restated · as filed ${format(point.original_value)}`
      : "From a later filing's comparatives · no figure of its own";
  }
  if (hasLaterPrint(point)) {
    return `As filed · a later filing printed ${format(point.restated_value!)}`;
  }
  return null;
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

/** What a chart or table under it shows, in one line. */
export function basisLine(
  points: Iterable<BasisFields>,
  marker: "hatched bars" | "cells marked with a dot"
): string {
  let restated = false;
  let later = false;
  for (const point of points) {
    restated ||= isRestated(point);
    later ||= hasLaterPrint(point);
    if (restated && later) break;
  }
  const filed = "As filed in each period's own reports";
  if (restated) {
    return `${filed}, except ${marker}, which come from a later filing: a year restated by the next year's filings, or a period before the company's first report. Hover for the figure as filed.`;
  }
  if (later) {
    return `${filed}. Hover shows where a later filing printed a period otherwise.`;
  }
  return `${filed}.`;
}
