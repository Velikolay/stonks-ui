/**
 * How a period is named everywhere: by the company's fiscal period, marked as
 * fiscal, with the month it ends in beside it. Microsoft's quarter that ends
 * in September 2026 is "Q1 FY27 · Sep 2026": its fiscal year ends in June, so
 * a bare "Q1 2027" reads a year ahead of the calendar.
 */

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Q1 FY27", "H1 FY27", or "FY2027" for a year. */
export function fiscalLabel(
  fiscalYear: number,
  quarter?: number | null,
  half?: number | null
): string {
  const short = String(fiscalYear % 100).padStart(2, "0");
  if (half) return `H${half} FY${short}`;
  if (quarter) return `Q${quarter} FY${short}`;
  return `FY${fiscalYear}`;
}

/**
 * "Sep 2026" from an ISO date, read as written (no time zone shift). A
 * 52/53-week period that ends in the first week of a month ("2026-02-01") is
 * the month before's, as the company names it.
 */
export function endLabel(periodEnd: string | null | undefined): string | null {
  const match = periodEnd ? /^(\d{4})-(\d{2})-(\d{2})/.exec(periodEnd) : null;
  if (!match) return null;
  let year = Number(match[1]);
  let month = Number(match[2]);
  if (Number(match[3]) <= 7) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return `${MONTHS[month - 1]} ${year}`;
}

/** "Q1 FY27 · Sep 2026", or the fiscal label alone when the end is unknown. */
export function periodLabel(
  fiscal: string,
  end: string | null | undefined
): string {
  return end ? `${fiscal} · ${end}` : fiscal;
}

/**
 * A company's fiscal calendar, enough to place a period's end month: the
 * month its year ends in and how the fiscal year is numbered against the
 * calendar year that month falls in (0 for most, -1 for a retailer that
 * names a year by the one it starts in).
 */
export interface FiscalCalendar {
  endMonth: number;
  offset: number;
}

interface Dated {
  fiscal_year: number;
  fiscal_quarter?: number | null;
  period_end?: string | null;
}

/** The calendar the periods' own end dates show, the most common reading. */
export function calendarOf(values: Iterable<Dated>): FiscalCalendar | null {
  const counts = new Map<string, number>();
  for (const value of values) {
    const match = value.period_end
      ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value.period_end)
      : null;
    if (!match) continue;
    const quarter = value.fiscal_quarter ?? 4;
    let year = Number(match[1]);
    let month = Number(match[2]);
    // A 52/53-week year can end in the first days of the next month.
    if (Number(match[3]) <= 7) {
      month -= 1;
      if (month === 0) {
        month = 12;
        year -= 1;
      }
    }
    // Step forward to the year's last quarter.
    let endMonth = month + 3 * (4 - quarter);
    let endYear = year;
    while (endMonth > 12) {
      endMonth -= 12;
      endYear += 1;
    }
    const key = `${endMonth}|${value.fiscal_year - endYear}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [key, count] of counts) {
    if (best === null || count > (counts.get(best) ?? 0)) best = key;
  }
  if (best === null) return null;
  const [endMonth, offset] = best.split("|").map(Number);
  return { endMonth, offset };
}

/** "Sep 2026" for a fiscal period on the calendar, the quarter's last month. */
export function calendarEnd(
  calendar: FiscalCalendar | null,
  fiscalYear: number,
  quarter?: number | null,
  half?: number | null
): string | null {
  if (!calendar) return null;
  const closing = half ? half * 2 : (quarter ?? 4);
  let month = calendar.endMonth - 3 * (4 - closing);
  let year = fiscalYear - calendar.offset;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  return `${MONTHS[month - 1]} ${year}`;
}
