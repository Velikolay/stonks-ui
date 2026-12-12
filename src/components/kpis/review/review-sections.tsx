"use client";

import { useState } from "react";
import Link from "next/link";
import { Flag, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { IssuesList } from "./issues-list";
import { KpiReviewPanel } from "./kpi-review-panel";
import { ReportIssueDialog } from "./report-issue-dialog";
import type { KpiReview } from "./use-kpi-review";

const SECONDARY = "text-slate-600 dark:text-slate-400";

/**
 * The top of the page in review mode: what is left to review, applying the
 * decisions taken, reporting a KPI the page lacks, and leaving review.
 */
export function ReviewBar({
  ticker,
  review,
  onApplied,
}: {
  ticker: string;
  review: KpiReview;
  onApplied: () => void;
}) {
  const [reporting, setReporting] = useState(false);
  const missing = review.issuesByKpi.get("") ?? [];

  const apply = () =>
    review
      .apply()
      .then(onApplied)
      .catch(() => {
        // The review hook shows the error.
      });

  return (
    <Card className="mb-6 border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">Review mode</span>
          <span className={`text-sm ${SECONDARY}`}>
            {review.proposalCount} proposed facts · {review.issueCount} open
            issues
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setReporting(true)}
            >
              <Flag aria-hidden />
              Report a missing KPI
            </Button>
            <Button
              size="sm"
              // Always available: decisions taken before a reload are not
              // counted here, and rebuilding is harmless.
              disabled={review.applying}
              onClick={apply}
              title="Rebuild the KPI tables so accepted facts show"
            >
              <RefreshCw
                aria-hidden
                className={review.applying ? "animate-spin" : undefined}
              />
              {review.applying
                ? "Applying…"
                : review.pendingDecisions > 0
                  ? `Apply ${review.pendingDecisions} decisions`
                  : "Apply decisions"}
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link href={`/${ticker}/kpis`}>Leave review</Link>
            </Button>
          </span>
        </div>
        {review.error && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {review.error}
          </p>
        )}
        {missing.length > 0 && (
          <IssuesList issues={missing} setIssueStatus={review.setIssueStatus} />
        )}
        <ReportIssueDialog
          open={reporting}
          onOpenChange={setReporting}
          report={review.report}
          initial={{ area: "kpi", issue_type: "missing" }}
        />
        {/* After a rejection: an issue for the period, filed or dismissed. */}
        {review.offeredIssue && (
          <ReportIssueDialog
            open
            onOpenChange={open => {
              if (!open) review.offerIssue(null);
            }}
            kpiLabel={review.offeredIssue.label}
            title="Fact rejected: report an issue?"
            report={review.report}
            initial={review.offeredIssue.initial}
          />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * KPIs with prose facts or open issues and no card: every fact rejected, so
 * nothing is drawn. Nothing there awaits a decision (each proposal is on a
 * chart), so the list is folded; it is where a rejection is reopened. A KPI
 * with figures before the range or on the other timeline is left to the
 * switch that draws it, unless an open issue names it.
 */
export function UnchartedProposals({
  review,
  charted,
  offPage,
}: {
  review: KpiReview;
  charted: Set<string>;
  /** KPIs with figures a switch draws: all history, or the other timeline. */
  offPage: Set<string>;
}) {
  // Null until the reader toggles it: then the list's own default holds.
  const [open, setOpen] = useState<boolean | null>(null);
  const kpis = new Map<string, { label: string; unit: string }>();
  for (const [kpi, facts] of review.factsByKpi) {
    if (charted.has(kpi) || offPage.has(kpi)) continue;
    kpis.set(kpi, {
      label: facts[0].label ?? kpi,
      unit: facts[0].unit ?? "count",
    });
  }
  let withIssues = 0;
  for (const kpi of review.issuesByKpi.keys()) {
    if (!kpi || charted.has(kpi)) continue;
    withIssues += 1;
    if (!kpis.has(kpi)) {
      const facts = review.factsByKpi.get(kpi);
      kpis.set(kpi, {
        label: facts?.[0].label ?? kpi,
        unit: facts?.[0].unit ?? "count",
      });
    }
  }
  if (!kpis.size) return null;
  const ordered = [...kpis.entries()].sort((a, b) =>
    a[1].label.localeCompare(b[1].label)
  );
  // An open issue needs action, so a list holding one starts open.
  const shown = open ?? withIssues > 0;

  return (
    <section>
      <button
        type="button"
        className={`text-sm underline underline-offset-2 ${SECONDARY}`}
        aria-expanded={shown}
        onClick={() => setOpen(!shown)}
      >
        {shown ? "Hide" : "Show"}{" "}
        {kpis.size === 1 ? "1 KPI" : `${kpis.size} KPIs`} with no chart
        {withIssues > 0
          ? `, ${withIssues} with open issues`
          : ": every fact read from prose was rejected"}
      </button>
      {shown && (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          {ordered.map(([kpi, { label, unit }]) => (
            <Card key={kpi}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-medium">{label}</CardTitle>
                <CardDescription className="font-mono text-xs">
                  {kpi}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <KpiReviewPanel
                  review={review}
                  kpi={kpi}
                  label={label}
                  unit={unit}
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
