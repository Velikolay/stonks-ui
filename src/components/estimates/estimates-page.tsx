"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CompanyNav } from "@/components/company-nav";
import { useChartTheme } from "@/components/kpis/kpi-theme";
import { dayLabel } from "@/components/prices/price-model";
import { currencySymbol } from "@/components/ratios/ratio-model";
import { endLabel, fiscalLabel, periodLabel } from "@/lib/fiscal-period";
import { cn } from "@/lib/utils";
import {
  type Consensus,
  type Estimate,
  type EstimateHistory,
  EstimatesError,
  EstimatesService,
  type Surprise,
} from "@/lib/services/estimates";
import {
  asKnownSteps,
  beatSummary,
  consensusRows,
  type EstimatesView,
  formatChange,
  formatEstimate,
  growthOverYearAgo,
  inOneCurrency,
  LONG_TERM,
  ORIGIN_NAMES,
  ORIGIN_NOTES,
  originLabel,
  parsePeriodKey,
  type PeriodOption,
  periodKey,
  periodOptions,
  readEstimatesView,
  revision,
  type Step,
  STALE_DAYS,
  SURPRISE_YEARS,
  surprisesFrom,
  writeEstimatesView,
} from "./estimate-model";
import { originColor, ORIGIN_ORDER, RevisionsChart } from "./revisions-chart";
import { SurprisesChart } from "./surprises-chart";

const SECONDARY = "text-slate-600 dark:text-slate-400";

const METRIC_NAMES: Record<EstimatesView["metric"], string> = {
  eps: "EPS",
  revenue: "Revenue",
};

/** Keep the view in the URL, so it can be linked to. */
function writeUrl(view: EstimatesView) {
  const query = writeEstimatesView(window.location.search, view);
  window.history.replaceState(
    window.history.state,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-8">
      <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-slate-900 dark:border-slate-100"></div>
      <span className={cn("ml-2", SECONDARY)}>Loading...</span>
    </div>
  );
}

function ErrorCard({ message }: { message: string }) {
  return (
    <Card className="mb-6 border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950">
      <CardContent className="pt-6">
        <p className="text-red-600 dark:text-red-400">{message}</p>
      </CardContent>
    </Card>
  );
}

function optionLabel(option: PeriodOption): string {
  if (option.fiscalYear === null) return "Long-term EPS growth";
  return periodLabel(
    fiscalLabel(option.fiscalYear, option.fiscalQuarter || null),
    endLabel(option.periodEnd)
  );
}

/** A figure's source: its origin, linked to the page where it names one. */
function SourceCell({ estimates }: { estimates: Array<Estimate | null> }) {
  const shown = estimates.filter((e): e is Estimate => e !== null);
  const seen = new Set<string>();
  return (
    <span className="whitespace-nowrap">
      {shown
        .filter(e => {
          const key = `${e.origin}|${e.source}|${e.source_url ?? ""}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((e, i) => (
          <span key={`${e.origin}-${i}`}>
            {i > 0 && " · "}
            {e.source_url ? (
              <a
                href={e.source_url}
                target="_blank"
                rel="noreferrer"
                title={e.quote ?? undefined}
                className="underline underline-offset-2"
              >
                {originLabel(e.origin, e.source)}
              </a>
            ) : (
              <span title={ORIGIN_NOTES[e.origin]}>
                {originLabel(e.origin, e.source)}
              </span>
            )}
          </span>
        ))}
    </span>
  );
}

/** A figure's mean with its range and count of analysts under it. */
function FigureCell({
  estimate,
  metric,
  selected,
  onSelect,
}: {
  estimate: Estimate | null;
  metric: "eps" | "revenue";
  selected: boolean;
  onSelect: () => void;
}) {
  if (!estimate) return <td className="px-3 py-2 text-right">—</td>;
  const symbol = currencySymbol(estimate.currency);
  const format = (v: number) => formatEstimate(v, metric, symbol);
  const growth = growthOverYearAgo(estimate);
  return (
    <td className="px-1 py-1 text-right">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "w-full rounded px-2 py-1 text-right",
          selected
            ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
            : "hover:bg-slate-100 dark:hover:bg-slate-800"
        )}
      >
        <div className="font-medium tabular-nums">{format(estimate.mean)}</div>
        <div
          className={cn(
            "text-xs tabular-nums",
            selected ? "opacity-80" : SECONDARY
          )}
        >
          {estimate.low !== null && estimate.high !== null
            ? `${format(estimate.low)} – ${format(estimate.high)}`
            : "no range"}
          {estimate.analysts !== null && ` · ${estimate.analysts}`}
          {growth !== null && ` · ${formatChange(growth)} y/y`}
        </div>
      </button>
    </td>
  );
}

export function EstimatesPage({ ticker }: { ticker: string }) {
  const theme = useChartTheme();
  const searchParams = useSearchParams();
  const [view, setView] = useState<EstimatesView>(() =>
    readEstimatesView(searchParams.toString())
  );
  const [consensus, setConsensus] = useState<Consensus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [surprises, setSurprises] = useState<Surprise[] | null>(null);
  const [history, setHistory] = useState<EstimateHistory | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [picked, setPicked] = useState<Step | null>(null);

  const update = (next: EstimatesView) => {
    setView(next);
    writeUrl(next);
  };

  useEffect(() => {
    let cancelled = false;
    setError(null);
    EstimatesService.getConsensus(ticker, view.asOf ?? undefined)
      .then(data => {
        if (!cancelled) setConsensus(data);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setConsensus(null);
        setError(
          e instanceof EstimatesError && e.status === 404
            ? `No analyst estimates for ${ticker}.`
            : e instanceof Error
              ? e.message
              : "Failed to load the consensus"
        );
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, view.asOf]);

  useEffect(() => {
    let cancelled = false;
    setSurprises(null);
    EstimatesService.getSurprises(ticker)
      .then(data => {
        if (!cancelled) setSurprises(data);
      })
      .catch(() => {
        if (!cancelled) setSurprises([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  const options = useMemo(
    () => periodOptions(consensus, surprises ?? [], view.metric),
    [consensus, surprises, view.metric]
  );
  const known = useMemo(() => {
    const keys = new Set(
      [...options.ahead, ...options.reported].map(o => o.key)
    );
    if (options.longTerm) keys.add(LONG_TERM);
    return keys;
  }, [options]);
  // A period the URL names is kept while it is offered; else the first ahead.
  const selectedKey =
    view.period !== null && known.has(view.period)
      ? view.period
      : (options.ahead[0]?.key ?? options.reported[0]?.key ?? null);

  useEffect(() => {
    if (selectedKey === null) return;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    setPicked(null);
    const period = parsePeriodKey(selectedKey);
    EstimatesService.getHistory({
      ticker,
      metric: period ? view.metric : "eps_growth_long_term",
      fiscalYear: period?.fiscalYear,
      fiscalQuarter: period?.fiscalQuarter,
    })
      .then(data => {
        if (!cancelled) setHistory(data);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setHistory(null);
        setHistoryError(
          e instanceof Error ? e.message : "Failed to load the history"
        );
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, view.metric, selectedKey]);

  const table = consensus ? consensusRows(consensus) : null;
  // One axis holds one currency: the snapshots in the latest one's.
  const drawn = useMemo(
    () => (history ? inOneCurrency(history.snapshots) : null),
    [history]
  );
  const steps = useMemo(
    () =>
      history && drawn
        ? asKnownSteps(
            drawn.snapshots,
            history.reported_on,
            new Date().toISOString().slice(0, 10)
          )
        : [],
    [history, drawn]
  );
  const moved = revision(steps);
  const historyMetric = history?.metric ?? "eps";
  const historySymbol = currencySymbol(drawn?.currency ?? null);
  // A quarter's actual is drawn beside the consensus in the same currency.
  const historySurprise =
    history?.surprise &&
    (!history.surprise.currency ||
      !drawn?.currency ||
      history.surprise.currency === drawn.currency)
      ? history.surprise
      : null;
  const formatHistory = (value: number) =>
    formatEstimate(value, historyMetric, historySymbol);
  const selectedOption =
    [...options.ahead, ...options.reported].find(o => o.key === selectedKey) ??
    null;
  // The next results date the provider gives is the first quarter's ahead,
  // and the year's where that quarter closes it.
  const firstAhead = options.ahead.find(o => (o.fiscalQuarter ?? 0) > 0);
  const expected =
    !history?.reported_on &&
    consensus?.next_earnings &&
    firstAhead &&
    selectedOption &&
    selectedOption.fiscalYear === firstAhead.fiscalYear &&
    (selectedOption.fiscalQuarter === firstAhead.fiscalQuarter ||
      (selectedOption.fiscalQuarter === 0 && firstAhead.fiscalQuarter === 4))
      ? consensus.next_earnings
      : null;
  const resultsOn = history?.reported_on ?? expected;
  const origins = ORIGIN_ORDER.map(origin => ({
    origin,
    count: steps.filter(s => s.snapshot.origin === origin).length,
  })).filter(o => o.count > 0);

  const latestYear = surprises?.length
    ? surprises[surprises.length - 1].fiscal_year
    : null;
  const shownSurprises = surprisesFrom(
    surprises ?? [],
    view.years !== null && latestYear !== null
      ? latestYear - view.years + 1
      : null
  );
  const beats = beatSummary(surprises ?? []);
  const surpriseSymbol = currencySymbol(
    shownSurprises[shownSurprises.length - 1]?.currency ?? null
  );
  const selectedQuarter =
    selectedOption &&
    selectedOption.fiscalYear !== null &&
    (selectedOption.fiscalQuarter ?? 0) > 0
      ? {
          fiscalYear: selectedOption.fiscalYear,
          fiscalQuarter: selectedOption.fiscalQuarter as number,
        }
      : null;

  const select = (metric: "eps" | "revenue", key: string) =>
    update({ ...view, metric, period: key });

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="mb-2 text-3xl font-bold text-slate-900 dark:text-slate-100">
              {ticker} Estimates
            </h1>
            <p className={SECONDARY}>
              The analysts&apos; consensus as it stood on each day, from the
              provider&apos;s daily responses, its record and archived copies of
              its page, with the years it does not serve from public pages.
            </p>
          </div>
          <CompanyNav ticker={ticker} current="estimates" />
        </div>

        {error && <ErrorCard message={error} />}

        {!consensus && !error && (
          <Card className="mb-8">
            <CardContent className="pt-6">
              <Spinner />
            </CardContent>
          </Card>
        )}

        {consensus && table && (
          <Card className="mb-8">
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Consensus
                  {consensus.as_of && ` as of ${dayLabel(consensus.as_of)}`}
                </h2>
                <div className="flex items-center gap-2 text-sm">
                  <label className={SECONDARY} htmlFor="estimates-as-of">
                    As of
                  </label>
                  <input
                    id="estimates-as-of"
                    type="date"
                    className="rounded border border-slate-200 bg-transparent px-2 py-1 text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:[color-scheme:dark]"
                    value={view.asOf ?? consensus.as_of ?? ""}
                    onChange={e =>
                      update({
                        ...view,
                        asOf: e.target.value || null,
                        period: null,
                      })
                    }
                  />
                  {view.asOf && (
                    <button
                      type="button"
                      className="underline underline-offset-2"
                      onClick={() =>
                        update({ ...view, asOf: null, period: null })
                      }
                    >
                      Latest
                    </button>
                  )}
                </div>
              </div>
              {table.rows.length === 0 && !table.longTerm ? (
                <p className={cn("py-6 text-center text-sm", SECONDARY)}>
                  No consensus known on this day: none seen within {STALE_DAYS}{" "}
                  days before it.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={cn("border-b text-left", SECONDARY)}>
                        <th className="px-3 py-2 font-medium">Period</th>
                        <th className="px-3 py-2 text-right font-medium">
                          EPS
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Revenue
                        </th>
                        <th className="px-3 py-2 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map(row => (
                        <tr
                          key={row.key}
                          className="border-b border-slate-100 dark:border-slate-800"
                        >
                          <td className="px-3 py-2 whitespace-nowrap">
                            {periodLabel(
                              fiscalLabel(
                                row.fiscalYear,
                                row.fiscalQuarter || null
                              ),
                              endLabel(row.periodEnd)
                            )}
                          </td>
                          <FigureCell
                            estimate={row.eps}
                            metric="eps"
                            selected={
                              selectedKey === row.key && view.metric === "eps"
                            }
                            onSelect={() => select("eps", row.key)}
                          />
                          <FigureCell
                            estimate={row.revenue}
                            metric="revenue"
                            selected={
                              selectedKey === row.key &&
                              view.metric === "revenue"
                            }
                            onSelect={() => select("revenue", row.key)}
                          />
                          <td className={cn("px-3 py-2 text-xs", SECONDARY)}>
                            <SourceCell estimates={[row.eps, row.revenue]} />
                          </td>
                        </tr>
                      ))}
                      {table.longTerm && (
                        <tr>
                          <td className="px-3 py-2">Long-term EPS growth</td>
                          <td className="px-1 py-1 text-right">
                            <button
                              type="button"
                              onClick={() => select("eps", LONG_TERM)}
                              aria-pressed={selectedKey === LONG_TERM}
                              className={cn(
                                "w-full rounded px-2 py-1 text-right font-medium tabular-nums",
                                selectedKey === LONG_TERM
                                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                                  : "hover:bg-slate-100 dark:hover:bg-slate-800"
                              )}
                            >
                              {formatEstimate(
                                table.longTerm.mean,
                                "eps_growth_long_term",
                                ""
                              )}{" "}
                              <span
                                className={cn(
                                  "text-xs font-normal",
                                  selectedKey !== LONG_TERM && SECONDARY
                                )}
                              >
                                a year
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2 text-right">—</td>
                          <td className={cn("px-3 py-2 text-xs", SECONDARY)}>
                            <SourceCell estimates={[table.longTerm]} />
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <p className={cn("text-xs", SECONDARY)}>
                Each figure: the mean, the analysts&apos; range and count, and
                the change over the provider&apos;s figure for the period a year
                before. Per-share figures are on today&apos;s share count. Pick
                a figure to see how it moved.
                {consensus.next_earnings &&
                  ` Next results ${consensus.next_earnings_estimated ? "expected around" : "on"} ${dayLabel(consensus.next_earnings)}.`}
              </p>
            </CardContent>
          </Card>
        )}

        {consensus && selectedKey !== null && (
          <Card className={cn("mb-8", historyLoading && "opacity-60")}>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="mr-auto text-xl font-semibold text-slate-900 dark:text-slate-100">
                  How the consensus moved
                </h2>
                {selectedKey !== LONG_TERM && (
                  <Segmented
                    label="Figure"
                    options={(["eps", "revenue"] as const).map(value => ({
                      value,
                      label: METRIC_NAMES[value],
                    }))}
                    value={view.metric}
                    onChange={value => update({ ...view, metric: value })}
                  />
                )}
                <Select
                  value={selectedKey}
                  onValueChange={value => update({ ...view, period: value })}
                >
                  <SelectTrigger aria-label="Period" className="min-w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.ahead.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Ahead</SelectLabel>
                        {options.ahead.map(o => (
                          <SelectItem key={o.key} value={o.key}>
                            {optionLabel(o)}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                    {options.longTerm && (
                      <SelectGroup>
                        <SelectLabel>Years ahead</SelectLabel>
                        <SelectItem value={LONG_TERM}>
                          Long-term EPS growth
                        </SelectItem>
                      </SelectGroup>
                    )}
                    {options.reported.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Reported</SelectLabel>
                        {options.reported.map(o => (
                          <SelectItem key={o.key} value={o.key}>
                            {optionLabel(o)}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                  </SelectContent>
                </Select>
              </div>
              {historyError && (
                <p className="text-sm text-red-600 dark:text-red-400">
                  {historyError}
                </p>
              )}
              {history && moved && (
                <p className="text-sm">
                  <span className={SECONDARY}>From </span>
                  <span className="font-medium tabular-nums">
                    {formatHistory(moved.first.snapshot.mean)}
                  </span>
                  <span className={SECONDARY}>
                    {` on ${dayLabel(moved.first.start)} to `}
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatHistory(moved.last.snapshot.mean)}
                  </span>
                  <span className={SECONDARY}>
                    {` on ${dayLabel(moved.last.end)}`}
                  </span>
                  {moved.percent !== null && (
                    <span className={SECONDARY}>
                      {` · ${formatChange(moved.percent)}`}
                    </span>
                  )}
                  {historySurprise?.actual !== null &&
                    historySurprise?.actual !== undefined &&
                    history.metric === "eps" && (
                      <>
                        <span className={SECONDARY}> · actual </span>
                        <span className="font-medium tabular-nums">
                          {formatHistory(historySurprise.actual)}
                        </span>
                      </>
                    )}
                </p>
              )}
              {history && steps.length > 0 && (
                <>
                  <RevisionsChart
                    steps={steps}
                    metric={history.metric}
                    symbol={historySymbol}
                    resultsOn={resultsOn}
                    resultsExpected={!history.reported_on && Boolean(expected)}
                    surprise={historySurprise}
                    picked={picked}
                    onPick={setPicked}
                    theme={theme}
                  />
                  <div
                    className={cn(
                      "flex flex-wrap items-center gap-x-4 gap-y-1 text-xs",
                      SECONDARY
                    )}
                  >
                    {origins.map(({ origin, count }) => (
                      <span
                        key={origin}
                        className="flex items-center gap-1.5"
                        title={ORIGIN_NOTES[origin]}
                      >
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ background: originColor(origin, theme) }}
                        />
                        {ORIGIN_NAMES[origin]} ({count})
                      </span>
                    ))}
                  </div>
                  {drawn && (drawn.leftOut.length > 0 || drawn.unnamed > 0) && (
                    <p className={cn("text-xs", SECONDARY)}>
                      {drawn.leftOut.length > 0 &&
                        `Left out, in another currency than the latest snapshot's ${drawn.currency}: ${drawn.leftOut
                          .map(
                            l =>
                              `${l.count} snapshot${l.count === 1 ? "" : "s"} in ${l.currency}`
                          )
                          .join(", ")}. `}
                      {drawn.unnamed > 0 &&
                        `${drawn.unnamed} snapshot${drawn.unnamed === 1 ? " names" : "s name"} no currency and ${drawn.unnamed === 1 ? "is" : "are"} read as ${drawn.currency}.`}
                    </p>
                  )}
                </>
              )}
              {history && steps.length === 0 && !historyLoading && (
                <p className={cn("py-12 text-center text-sm", SECONDARY)}>
                  {history.snapshots.length > 0
                    ? "No consensus stored from before this period's results."
                    : "No consensus stored for this period."}
                </p>
              )}
              {picked && (
                <div className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700">
                  <div>
                    <span className="font-medium tabular-nums">
                      {formatHistory(picked.snapshot.mean)}
                    </span>
                    <span className={SECONDARY}>
                      {` from ${dayLabel(picked.start)} to ${dayLabel(picked.end)} · ${originLabel(picked.snapshot.origin, picked.snapshot.source)}: ${ORIGIN_NOTES[picked.snapshot.origin]}`}
                      {picked.snapshot.as_of === picked.snapshot.seen_through
                        ? `, seen ${dayLabel(picked.snapshot.as_of)}`
                        : `, seen ${dayLabel(picked.snapshot.as_of)} to ${dayLabel(picked.snapshot.seen_through)}`}
                    </span>
                    {picked.snapshot.source_url && (
                      <>
                        {" · "}
                        <a
                          href={picked.snapshot.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2"
                        >
                          {picked.snapshot.origin === "archive" ||
                          picked.snapshot.origin === "archive_trend" ||
                          picked.snapshot.origin === "other_site"
                            ? "Open the archived copy"
                            : "Open the page"}
                        </a>
                      </>
                    )}
                  </div>
                  {picked.snapshot.quote && (
                    <p
                      className={cn("mt-1 line-clamp-2 text-xs", SECONDARY)}
                      title={picked.snapshot.quote}
                    >
                      “{picked.snapshot.quote}”
                    </p>
                  )}
                </div>
              )}
              <p className={cn("text-xs", SECONDARY)}>
                On each day, the latest snapshot seen within {STALE_DAYS} days
                before it; a break is a run of days none reached. The dashed
                lines are the analysts&apos; lowest and highest estimates, which
                the provider&apos;s trend does not give, and each dot a
                snapshot&apos;s first day, by where it came from. Click a day
                for its source.
              </p>
            </CardContent>
          </Card>
        )}

        {surprises && shownSurprises.length > 0 && (
          <Card className="mb-8">
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="mr-auto text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Earnings surprises
                </h2>
                <Segmented
                  label="History"
                  options={SURPRISE_YEARS.map(r => ({
                    value: r.years === null ? "all" : String(r.years),
                    label: r.label,
                  }))}
                  value={view.years === null ? "all" : String(view.years)}
                  onChange={value =>
                    update({
                      ...view,
                      years: value === "all" ? null : Number(value),
                    })
                  }
                />
              </div>
              {beats && (
                <p className="text-sm">
                  <span className="font-medium">
                    Beat the consensus in {beats.beats} of the last{" "}
                    {beats.count} quarters
                  </span>
                  {beats.misses > 0 && (
                    <span className={SECONDARY}>
                      {` · missed in ${beats.misses}`}
                    </span>
                  )}
                </p>
              )}
              <SurprisesChart
                quarters={shownSurprises}
                symbol={surpriseSymbol}
                selected={selectedQuarter}
                onPick={quarter =>
                  update({
                    ...view,
                    metric: "eps",
                    period: periodKey(
                      quarter.fiscal_year,
                      quarter.fiscal_quarter
                    ),
                  })
                }
                theme={theme}
              />
              <p className={cn("text-xs", SECONDARY)}>
                Bars: each quarter&apos;s EPS as the provider reports it, green
                where it met or beat the consensus and red where it fell short;
                marks: the final consensus before the results. Both are on
                today&apos;s share count, on the provider&apos;s basis, which
                can be adjusted rather than GAAP: the tooltip names the
                company&apos;s own figure the actual follows.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
