import {
  calendarEnd,
  endLabel,
  fiscalLabel,
  type FiscalCalendar,
} from "@/lib/fiscal-period";
import type { ReviewFact } from "@/lib/services/kpi-review";
import type {
  Aggregation,
  Granularity,
  GuidanceIssue,
  KpiSection,
  KpiSeries,
  KpiValue,
} from "@/lib/services/kpis";

/** A fiscal period on the x-axis. */
export interface Period {
  /** Sorts chronologically: fiscal year × 4 + quarter, or the fiscal year. */
  order: number;
  /** The fiscal period: "Q1 FY27", "H1 FY27", "FY2027". */
  label: string;
  /** The month it ends in, "Sep 2026", when the values or the calendar say. */
  end: string | null;
  fiscalYear: number;
}

/** One line or bar series of a view, with its values by period order. */
export interface ViewSeries {
  name: string;
  /** Position in the view's fixed member order: the series' color slot. */
  slot: number;
  /** Its results: the same map as `layers.result`. */
  values: Map<number, PointValue>;
  layers: Record<Layer, Map<number, PointValue>>;
  /**
   * Every guidance issue for a period, latest issued first. The guidance
   * layer draws one of them; the sources list them all.
   */
  issues: Map<number, PointValue[]>;
}

/** A way to look at a KPI: its total, or its members on one axis. */
export interface KpiView {
  id: string;
  name: string;
  series: ViewSeries[];
}

export interface KpiGroup {
  kpi: string;
  label: string;
  category: KpiSeries["category"];
  /** The page section it is in, and its place there (null: by recency). */
  group: KpiSection;
  displayOrder: number | null;
  unit: string;
  aggregation: Aggregation | null;
  /** The timeline its views are drawn on. */
  granularity: Granularity;
  /** True when the company publishes it twice a year, not every quarter. */
  halfYearly: boolean;
  /**
   * The fiscal years its results come by quarter: a half-year fact of such a
   * year, or of a year beside one, is not drawn on the quarterly timeline.
   */
  quarterYears: ReadonlySet<number>;
  views: KpiView[];
}

/** How a view is drawn. */
export type ChartForm = "bars" | "line" | "stacked" | "lines";

/** What a cut is called on its switch; the axis names are the pipeline's. */
const AXIS_NAMES: Record<string, string> = {
  Geographical: "By region",
  Product: "By product",
  "Business Segment": "By segment",
};

/** The categorical palette holds eight hues; a ninth is never generated. */
export const MAX_SERIES = 8;

export function periodOf(
  value: KpiValue,
  granularity: Granularity,
  calendar: FiscalCalendar | null = null
): Period {
  const year = value.fiscal_year;
  if (granularity === "quarterly" && value.fiscal_half) {
    // A half closes the second or the fourth quarter, so it sits there on
    // the quarterly timeline and a year earlier is four steps back.
    return {
      order: year * 4 + value.fiscal_half * 2 - 1,
      label: fiscalLabel(year, null, value.fiscal_half),
      end:
        endLabel(value.period_end) ??
        calendarEnd(calendar, year, null, value.fiscal_half),
      fiscalYear: year,
    };
  }
  if (granularity === "quarterly" && value.fiscal_quarter) {
    return {
      order: year * 4 + value.fiscal_quarter - 1,
      label: fiscalLabel(year, value.fiscal_quarter),
      end:
        endLabel(value.period_end) ??
        calendarEnd(calendar, year, value.fiscal_quarter),
      fiscalYear: year,
    };
  }
  return {
    order: year,
    label: fiscalLabel(year),
    end: endLabel(value.period_end) ?? calendarEnd(calendar, year),
    fiscalYear: year,
  };
}

/** A KPI's figure for one period, from one layer, with what to show of it. */
export interface PointValue extends KpiValue {
  /** A range's ends, for guidance given as one. */
  low?: number | null;
  high?: number | null;
  issued_date?: string;
  /** For guidance: the result it guided, once reported. */
  actual?: number | null;
  /** A prose fact's key, which locates it whatever its id. */
  fact_key?: string;
}

/**
 * What a figure is: a result as published, guidance for the period, or
 * either one proposed by the model and not yet reviewed.
 */
export type Layer =
  | "result"
  | "guidance"
  | "proposed_result"
  | "proposed_guidance";

export const LAYERS: Layer[] = [
  "result",
  "proposed_result",
  "guidance",
  "proposed_guidance",
];

export const LAYER_NAMES: Record<Layer, string> = {
  result: "Result",
  guidance: "Guidance",
  proposed_result: "Proposed result",
  proposed_guidance: "Proposed guidance",
};

export function isGuidanceLayer(layer: Layer): boolean {
  return layer === "guidance" || layer === "proposed_guidance";
}

function emptyLayers(): Record<Layer, Map<number, PointValue>> {
  return {
    result: new Map(),
    guidance: new Map(),
    proposed_result: new Map(),
    proposed_guidance: new Map(),
  };
}

/** Guidance and proposals to draw beside a company's results. */
export interface KpiExtras {
  guidance?: GuidanceIssue[];
  proposals?: ReviewFact[];
  /**
   * Accepted facts read from prose. Those the KPI tables do not hold yet
   * (accepted since they were last rebuilt) are drawn on the accepted layers
   * at once, so a decision shows before Apply.
   */
  accepted?: ReviewFact[];
}

/** One figure of a KPI on one cut, before it is placed on a series. */
interface Placed {
  kpi: string;
  axis: string;
  member: string;
  layer: Layer;
  value: PointValue;
  /** Replaces a figure already placed for its period. */
  wins: (current: PointValue) => boolean;
}

/** Whether a period of this span belongs on this granularity's timeline. */
function onTimeline(
  granularity: Granularity,
  quarter: number | null,
  months: number | null
): boolean {
  const yearly = quarter === null || months === 12;
  return granularity === "yearly" ? yearly : !yearly;
}

function guidancePoint(issue: GuidanceIssue): PointValue | null {
  const value =
    issue.point ??
    (issue.low !== null && issue.high !== null
      ? (issue.low + issue.high) / 2
      : (issue.low ?? issue.high));
  if (value === null) return null;
  return {
    value,
    low: issue.low,
    high: issue.high,
    period_end: null,
    fiscal_year: issue.fiscal_year,
    fiscal_quarter: issue.fiscal_quarter,
    source: issue.source === "table" ? "table" : "extracted",
    source_type: "guidance",
    source_kind: issue.source === "table" ? "table" : "prose",
    source_url: issue.source_url,
    source_quote: issue.source_quote,
    source_link: issue.source_link,
    issued_date: issue.issued_date,
    actual: issue.actual,
  };
}

function proposalPoint(
  fact: ReviewFact,
  sourceType = "proposed"
): PointValue | null {
  const value =
    fact.value ??
    (fact.low !== null && fact.high !== null
      ? (fact.low + fact.high) / 2
      : (fact.low ?? fact.high));
  if (value === null) return null;
  const half = fact.period_months === 6 && fact.fiscal_quarter;
  return {
    value,
    low: fact.low,
    high: fact.high,
    period_end: null,
    fiscal_year: fact.fiscal_year,
    fiscal_quarter: half ? null : fact.fiscal_quarter,
    fiscal_half: half ? (fact.fiscal_quarter as number) / 2 : null,
    source: "extracted",
    source_type: sourceType,
    source_kind: "prose",
    source_url: fact.source_url,
    source_quote: fact.quote,
    source_link: fact.source_link,
    issued_date: fact.issued_date,
    fact_key: fact.fact_key,
  };
}

/** Every figure to draw, results first, each with the layer it belongs to. */
/**
 * Each KPI's fiscal years with a quarterly result. A KPI can change cadence
 * (Netflix's hours viewed: quarters in 2011-2015, halves from 2023), so a
 * half-year figure is placed by year: beside quarters it would be drawn on
 * its second quarter at about twice a quarter's size, as the refresh's own
 * half-year rows avoid.
 */
function quarterYearsOf(
  all: KpiSeries[]
): (kpi: string) => ReadonlySet<number> {
  const years = new Map<string, Set<number>>();
  for (const s of all) {
    for (const v of s.values) {
      if (!v.fiscal_quarter || v.fiscal_half) continue;
      if (!years.has(s.kpi)) years.set(s.kpi, new Set());
      years.get(s.kpi)!.add(v.fiscal_year);
    }
  }
  const none: ReadonlySet<number> = new Set();
  return kpi => years.get(kpi) ?? none;
}

/** Whether a half-year fact is drawn on this KPI's quarterly timeline. */
export function halfFits(
  fact: Pick<ReviewFact, "period_months" | "fiscal_year">,
  quarterYears: ReadonlySet<number>
): boolean {
  if (fact.period_months !== 6) return true;
  const year = fact.fiscal_year;
  return ![year - 1, year, year + 1].some(y => quarterYears.has(y));
}

function placeAll(
  all: KpiSeries[],
  granularity: Granularity,
  extras: KpiExtras
): Placed[] {
  const placed: Placed[] = [];
  const halves = quarterYearsOf(all);
  for (const series of all) {
    for (const value of series.values) {
      placed.push({
        kpi: series.kpi,
        axis: series.axis,
        member: series.member,
        layer: "result",
        value,
        wins: () => true,
      });
    }
  }
  // One guidance figure a period: the last issue before the result, else
  // the latest issued so far.
  for (const issue of extras.guidance ?? []) {
    if (!onTimeline(granularity, issue.fiscal_quarter, null)) continue;
    const value = guidancePoint(issue);
    if (!value) continue;
    placed.push({
      kpi: issue.kpi,
      axis: issue.axis,
      member: issue.member,
      layer: "guidance",
      value,
      wins: current =>
        issue.is_latest || (current.issued_date ?? "") <= issue.issued_date,
    });
  }
  // Several documents may propose one period; the latest is drawn and the
  // review panel lists them all.
  for (const fact of extras.proposals ?? []) {
    if (
      !onTimeline(granularity, fact.fiscal_quarter, fact.period_months) ||
      !halfFits(fact, halves(fact.kpi))
    ) {
      continue;
    }
    const value = proposalPoint(fact);
    if (!value) continue;
    placed.push({
      kpi: fact.kpi,
      axis: fact.axis,
      member: fact.member,
      layer: fact.kind === "guidance" ? "proposed_guidance" : "proposed_result",
      value,
      wins: current => (current.issued_date ?? "") <= fact.issued_date,
    });
  }
  // Accepted but not yet applied: guidance the tables hold no issue of from
  // the same document, drawn by the rule of any issue (the latest issued); a
  // result only where the period has none, since a table cell wins over
  // prose when the tables are rebuilt.
  const slot = (
    kpi: string,
    axis: string,
    member: string,
    year: number,
    quarter: number | null
  ) => `${kpi}|${axis}|${member}|${year}|${quarter ?? ""}`;
  const issued = new Set(
    (extras.guidance ?? []).map(
      g =>
        `${slot(g.kpi, g.axis, g.member, g.fiscal_year, g.fiscal_quarter)}|${g.source_url}`
    )
  );
  const reported = new Set(
    all.flatMap(s =>
      s.values.map(v =>
        // A half is keyed by the quarter it closes, as a half-year fact is.
        slot(
          s.kpi,
          s.axis,
          s.member,
          v.fiscal_year,
          v.fiscal_half ? v.fiscal_half * 2 : (v.fiscal_quarter ?? null)
        )
      )
    )
  );
  for (const fact of extras.accepted ?? []) {
    const where = slot(
      fact.kpi,
      fact.axis,
      fact.member,
      fact.fiscal_year,
      fact.fiscal_quarter
    );
    if (
      fact.kind === "guidance"
        ? issued.has(`${where}|${fact.source_url}`)
        : reported.has(where)
    ) {
      continue;
    }
    if (
      !onTimeline(granularity, fact.fiscal_quarter, fact.period_months) ||
      !halfFits(fact, halves(fact.kpi))
    ) {
      continue;
    }
    const value = proposalPoint(fact, "accepted, not applied");
    if (!value) continue;
    const guidance = fact.kind === "guidance";
    placed.push({
      kpi: fact.kpi,
      axis: fact.axis,
      member: fact.member,
      layer: guidance ? "guidance" : "result",
      value,
      wins: current =>
        guidance && (current.issued_date ?? "") <= fact.issued_date,
    });
  }
  return placed;
}

/** Where a KPI with no reported series gets its label and section from. */
function describe(
  kpi: string,
  all: KpiSeries[],
  extras: KpiExtras
): Pick<
  KpiGroup,
  "label" | "category" | "group" | "displayOrder" | "unit" | "aggregation"
> {
  const series = all.find(s => s.kpi === kpi);
  if (series) return { ...series, displayOrder: series.display_order };
  const issue = extras.guidance?.find(g => g.kpi === kpi);
  const fact =
    extras.proposals?.find(f => f.kpi === kpi) ??
    extras.accepted?.find(f => f.kpi === kpi);
  return {
    label: issue?.label ?? fact?.label ?? kpi,
    category: (issue?.category ??
      fact?.category ??
      "operating") as KpiGroup["category"],
    group: issue?.group ?? fact?.group ?? "operating",
    displayOrder: issue?.display_order ?? fact?.display_order ?? null,
    unit: issue?.unit ?? fact?.unit ?? "count",
    aggregation: (issue?.aggregation ??
      fact?.aggregation ??
      null) as Aggregation | null,
  };
}

/** The layers shown without review, which a member's color slot rests on. */
const PUBLISHED_LAYERS: Layer[] = ["result", "guidance"];

/** A member's figures by layer, keyed by period order. */
type MemberLayers = Record<Layer, Map<number, PointValue>>;

/** kpi -> axis -> member -> layers, for one timeline. */
type KpiTree = Map<string, Map<string, Map<string, MemberLayers>>>;

/** A member of a cut on every timeline: its periods and the years they span. */
interface MemberSpan {
  member: string;
  /** 0 with results, 1 with guidance only, 2 with proposals only. */
  rank: number;
  /** `timeline:order` of each period it has a figure in. */
  periods: Set<string>;
  first: number;
  last: number;
}

/** A member's figures on one timeline, by the timeline's index. */
type OnTimeline = { timeline: number; layers: MemberLayers };

function spanOf(member: string, timelines: OnTimeline[]): MemberSpan {
  const figures = (layers: Layer[]) =>
    timelines.flatMap(({ timeline, layers: t }) =>
      layers.flatMap(layer =>
        [...t[layer]].map(([order, value]) => ({
          period: `${timeline}:${order}`,
          year: value.fiscal_year,
        }))
      )
    );
  const published = figures(PUBLISHED_LAYERS);
  const shown = published.length ? published : figures(LAYERS);
  const years = shown.map(f => f.year);
  return {
    member,
    rank: timelines.some(t => t.layers.result.size)
      ? 0
      : published.length
        ? 1
        : 2,
    periods: new Set(shown.map(f => f.period)),
    first: Math.min(...years),
    last: Math.max(...years),
  };
}

/**
 * The color slot of each member of a cut. Two members with a figure in the
 * same period never share a slot, so the cap of eight is on members
 * reported at once, not on every member a cut ever had: Microsoft's revenue has had
 * 19 segments since fiscal 2003, at most seven at a time, and keeping the
 * first eight by name kept eight that mostly stopped years ago. Members
 * with results take slots first, the latest to report first, so where more
 * than eight overlap (Alphabet's ten revenue lines of 2019 and 2020) the
 * ones left out are those that stopped. Each takes the free slot whose
 * members are furthest from its own years, so a member that replaces
 * another in a reorganisation does not take its color. A member's periods
 * are its results and guidance, or its proposals where it has neither, so
 * review mode moves no published member's color. They are its periods on
 * every timeline, so a member keeps its color on the quarterly and the
 * yearly timeline and whatever range is shown.
 */
function memberSlots(spans: MemberSpan[]): Map<string, number> {
  spans.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.last - a.last ||
      a.first - b.first ||
      a.member.localeCompare(b.member)
  );
  const taken: MemberSpan[][] = Array.from({ length: MAX_SERIES }, () => []);
  const slots = new Map<string, number>();
  for (const span of spans) {
    let best: number | null = null;
    let bestGap = -Infinity;
    for (let slot = 0; slot < MAX_SERIES; slot++) {
      const users = taken[slot];
      if (users.some(u => [...span.periods].some(p => u.periods.has(p)))) {
        continue;
      }
      // The years between this member and the slot's nearest one, below
      // zero where their years interleave; an unused slot is furthest.
      const gap = Math.min(
        Infinity,
        ...users.map(u => Math.max(span.first - u.last, u.first - span.last))
      );
      if (gap > bestGap) {
        best = slot;
        bestGap = gap;
      }
    }
    if (best === null) continue;
    taken[best].push(span);
    slots.set(span.member, best);
  }
  return slots;
}

/** Each cut's member slots, `kpi|axis` -> member -> slot, from every timeline. */
function cutSlots(trees: KpiTree[]): Map<string, Map<string, number>> {
  const cuts = new Map<string, Map<string, OnTimeline[]>>();
  for (const [timeline, tree] of trees.entries()) {
    for (const [kpi, axes] of tree) {
      for (const [axis, members] of axes) {
        if (!axis) continue;
        const key = `${kpi}|${axis}`;
        const cut = cuts.get(key) ?? new Map<string, OnTimeline[]>();
        cuts.set(key, cut);
        for (const [member, layers] of members) {
          if (!member) continue;
          cut.set(member, [...(cut.get(member) ?? []), { timeline, layers }]);
        }
      }
    }
  }
  return new Map(
    [...cuts].map(([key, cut]) => [
      key,
      memberSlots([...cut].map(([member, t]) => spanOf(member, t))),
    ])
  );
}

/**
 * One group per KPI on each timeline (`groupKpis`), with each member of a
 * cut on the same color slot on both.
 */
export function groupTimelines(
  all: Record<Granularity, KpiSeries[]>,
  extras: KpiExtras = {}
): Record<Granularity, KpiGroup[]> {
  const placed = {
    quarterly: placeTree(all.quarterly, "quarterly", extras),
    yearly: placeTree(all.yearly, "yearly", extras),
  };
  const slots = cutSlots([placed.quarterly.tree, placed.yearly.tree]);
  return {
    quarterly: groupPlaced(
      all.quarterly,
      "quarterly",
      extras,
      placed.quarterly,
      slots
    ),
    yearly: groupPlaced(all.yearly, "yearly", extras, placed.yearly, slots),
  };
}

/**
 * One group per KPI: its total first, then one view per axis it is cut on.
 * Members are listed by name, each on its own color slot (`memberSlots`).
 * Guidance and proposals join the series of their cut, so a KPI with
 * nothing else still has a card. The slots come from this timeline alone;
 * `groupTimelines` shares them between the two.
 */
export function groupKpis(
  all: KpiSeries[],
  granularity: Granularity,
  extras: KpiExtras = {}
): KpiGroup[] {
  const placed = placeTree(all, granularity, extras);
  return groupPlaced(all, granularity, extras, placed, cutSlots([placed.tree]));
}

/** A timeline's figures as a tree, and each guided period's issues. */
function placeTree(
  all: KpiSeries[],
  granularity: Granularity,
  extras: KpiExtras
): { tree: KpiTree; issues: Map<string, Map<number, PointValue[]>> } {
  const tree: KpiTree = new Map();
  const issues = new Map<string, Map<number, PointValue[]>>();
  for (const p of placeAll(all, granularity, extras)) {
    const axes = tree.get(p.kpi) ?? new Map();
    tree.set(p.kpi, axes);
    const members = axes.get(p.axis) ?? new Map();
    axes.set(p.axis, members);
    const layers = members.get(p.member) ?? emptyLayers();
    members.set(p.member, layers);
    const order = periodOf(p.value, granularity).order;
    const current = layers[p.layer].get(order);
    if (!current || p.wins(current)) layers[p.layer].set(order, p.value);
    if (p.layer === "guidance") {
      const key = `${p.kpi}|${p.axis}|${p.member}`;
      const byOrder = issues.get(key) ?? new Map<number, PointValue[]>();
      issues.set(key, byOrder);
      byOrder.set(order, [...(byOrder.get(order) ?? []), p.value]);
    }
  }
  for (const byOrder of issues.values()) {
    for (const list of byOrder.values()) {
      list.sort((a, b) =>
        (b.issued_date ?? "").localeCompare(a.issued_date ?? "")
      );
    }
  }
  return { tree, issues };
}

function groupPlaced(
  all: KpiSeries[],
  granularity: Granularity,
  extras: KpiExtras,
  { tree, issues }: ReturnType<typeof placeTree>,
  slotsByCut: Map<string, Map<string, number>>
): KpiGroup[] {
  const issuesOf = (kpi: string, axis: string, member: string) =>
    issues.get(`${kpi}|${axis}|${member}`) ?? new Map();
  const halves = quarterYearsOf(all);
  const groups: KpiGroup[] = [];
  for (const [kpi, axes] of tree) {
    const info = describe(kpi, all, extras);
    const views: KpiView[] = [];
    const total = axes.get("")?.get("");
    if (total) {
      views.push({
        id: "total",
        name: "Total",
        series: [
          {
            name: info.label,
            slot: 0,
            values: total.result,
            layers: total,
            issues: issuesOf(kpi, "", ""),
          },
        ],
      });
    }
    const named = [...axes.keys()].filter(Boolean).sort();
    for (const axis of named) {
      const members = [...(axes.get(axis) as Map<string, MemberLayers>)].filter(
        ([member]) => member
      );
      const slots = slotsByCut.get(`${kpi}|${axis}`) ?? new Map();
      const series = members
        .filter(([member]) => slots.has(member))
        // Results first, in name order: a member only guidance or a
        // proposal names never comes before one with results.
        .sort(
          (a, b) =>
            Number(b[1].result.size > 0) - Number(a[1].result.size > 0) ||
            a[0].localeCompare(b[0])
        );
      if (!series.length) continue;
      views.push({
        id: axis,
        name: AXIS_NAMES[axis] ?? `By ${axis.toLowerCase()}`,
        series: series.map(([member, layers]) => ({
          name: member,
          slot: slots.get(member) as number,
          values: layers.result,
          layers,
          issues: issuesOf(kpi, axis, member),
        })),
      });
    }
    if (!views.length) continue;
    const results = all.filter(s => s.kpi === kpi);
    groups.push({
      kpi,
      label: info.label,
      category: info.category,
      group: info.group,
      displayOrder: info.displayOrder,
      unit: info.unit,
      aggregation: info.aggregation,
      granularity,
      halfYearly:
        results.length > 0 &&
        results.every(s => s.values.every(v => !!v.fiscal_half)),
      quarterYears: halves(kpi),
      views,
    });
  }
  return groups.sort((a, b) => a.label.localeCompare(b.label));
}

/** The layers a view has figures in. */
export function layersOf(view: KpiView): Layer[] {
  return LAYERS.filter(layer =>
    view.series.some(s => s.layers[layer].size > 0)
  );
}

/**
 * A flow is a bar per period and a balance, rate or average is a line. Cut
 * by members, amounts that add up stack; rates and averages do not add up,
 * so each member is its own line.
 */
export function chartForm(
  aggregation: Aggregation | null,
  view: KpiView
): ChartForm {
  const additive = aggregation === "flow" || aggregation === "stock";
  if (view.series.length > 1) return additive ? "stacked" : "lines";
  return aggregation === "flow" ? "bars" : "line";
}

/** The periods any series of the view reports in the layers shown. */
export function periodsOf(
  view: KpiView,
  granularity: Granularity,
  fromFiscalYear: number | null,
  layers: Layer[] = LAYERS,
  calendar: FiscalCalendar | null = null
): Period[] {
  const periods = new Map<number, Period>();
  for (const series of view.series) {
    for (const layer of layers) {
      for (const value of series.layers[layer].values()) {
        const period = periodOf(value, granularity, calendar);
        if (fromFiscalYear !== null && period.fiscalYear < fromFiscalYear) {
          continue;
        }
        // A result's own end date beats one the calendar works out.
        if (!periods.get(period.order)?.end || value.period_end) {
          periods.set(period.order, period);
        }
      }
    }
  }
  return [...periods.values()].sort((a, b) => a.order - b.order);
}

/** The same period a year earlier. */
export function yearEarlier(period: Period, granularity: Granularity): number {
  return period.order - (granularity === "quarterly" ? 4 : 1);
}

export function latestFiscalYear(all: KpiSeries[]): number | null {
  let latest: number | null = null;
  for (const series of all) {
    for (const value of series.values) {
      if (latest === null || value.fiscal_year > latest) {
        latest = value.fiscal_year;
      }
    }
  }
  return latest;
}

/**
 * A period order in quarters, whatever the timeline: a year closes its
 * fourth quarter. Cards drawn on either timeline sort and fold by it.
 */
function inQuarters(order: number, granularity: Granularity): number {
  return granularity === "yearly" ? order * 4 + 3 : order;
}

/** How recent and how long a KPI's record is: what its card is ordered by. */
export interface Recency {
  /** The latest period it reported, in quarters (`inQuarters`); null when none. */
  last: number | null;
  /** How many periods it reported. */
  count: number;
  /** Whether those are results; a card with none goes by its guidance. */
  fromResults: boolean;
}

export function recencyOf(group: KpiGroup): Recency {
  const results = new Set<number>();
  const guidance = new Set<number>();
  for (const view of group.views) {
    for (const series of view.series) {
      for (const layer of LAYERS) {
        const orders = isGuidanceLayer(layer) ? guidance : results;
        for (const value of series.layers[layer].values()) {
          orders.add(periodOf(value, group.granularity).order);
        }
      }
    }
  }
  const orders = results.size ? results : guidance;
  let last: number | null = null;
  for (const order of orders) if (last === null || order > last) last = order;
  return {
    last: last === null ? null : inQuarters(last, group.granularity),
    count: orders.size,
    fromResults: results.size > 0,
  };
}

/** The latest period any KPI reported a result for. */
export function latestReported(recencies: Iterable<Recency>): number | null {
  let latest: number | null = null;
  for (const { last, fromResults } of recencies) {
    if (fromResults && last !== null && (latest === null || last > latest)) {
      latest = last;
    }
  }
  return latest;
}

/** The most recently reported first, then the longest record. */
export function byRecency(a: Recency, b: Recency): number {
  const last = (b.last ?? -Infinity) - (a.last ?? -Infinity);
  return last || b.count - a.count;
}

/** A KPI not reported for this long is folded away by default. */
export const STALE_YEARS = 3;

/** True when a KPI reported nothing in the last three years of the company's. */
export function isStale(recency: Recency, latest: number | null): boolean {
  if (latest === null) return false;
  if (recency.last === null) return true;
  return recency.last <= latest - STALE_YEARS * 4;
}

/** The latest period a view has a result for, by period order. */
export function lastResultOrder(view: KpiView): number | null {
  let last: number | null = null;
  for (const series of view.series) {
    for (const order of series.layers.result.keys()) {
      if (last === null || order > last) last = order;
    }
  }
  return last;
}

/** The latest period any of these groups has a result for, by period order. */
export function latestResultOrder(groups: Iterable<KpiGroup>): number | null {
  let latest: number | null = null;
  for (const group of groups) {
    for (const view of group.views) {
      const last = lastResultOrder(view);
      if (last !== null && (latest === null || last > latest)) latest = last;
    }
  }
  return latest;
}

/**
 * The periods after a view's last result up to the company's latest one,
 * with no figure: where the KPI stopped being reported while the company
 * went on. A half-yearly KPI steps by halves, the others by period.
 */
export function periodsAfter(
  last: number,
  latest: number,
  granularity: Granularity,
  halfYearly: boolean,
  calendar: FiscalCalendar | null
): Period[] {
  const periods: Period[] = [];
  for (let order = last + 1; order <= latest; order++) {
    if (granularity === "yearly") {
      periods.push({
        order,
        label: fiscalLabel(order),
        end: calendarEnd(calendar, order),
        fiscalYear: order,
      });
      continue;
    }
    const year = Math.floor(order / 4);
    const quarter = order - year * 4 + 1;
    if (halfYearly) {
      if (quarter % 2) continue;
      periods.push({
        order,
        label: fiscalLabel(year, null, quarter / 2),
        end: calendarEnd(calendar, year, null, quarter / 2),
        fiscalYear: year,
      });
      continue;
    }
    periods.push({
      order,
      label: fiscalLabel(year, quarter),
      end: calendarEnd(calendar, year, quarter),
      fiscalYear: year,
    });
  }
  return periods;
}
