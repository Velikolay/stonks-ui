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
 * KPIs with facts read from prose, or issues, but no card on the page: only
 * rejected facts so far, or no values in the range shown.
 */
export function UnchartedProposals({
  review,
  charted,
}: {
  review: KpiReview;
  charted: Set<string>;
}) {
  const kpis = new Map<string, { label: string; unit: string }>();
  for (const [kpi, facts] of review.factsByKpi) {
    if (charted.has(kpi)) continue;
    kpis.set(kpi, {
      label: facts[0].label ?? kpi,
      unit: facts[0].unit ?? "count",
    });
  }
  for (const kpi of review.issuesByKpi.keys()) {
    if (kpi && !charted.has(kpi) && !kpis.has(kpi)) {
      kpis.set(kpi, { label: kpi, unit: "count" });
    }
  }
  if (!kpis.size) return null;
  const ordered = [...kpis.entries()].sort((a, b) =>
    a[1].label.localeCompare(b[1].label)
  );

  return (
    <section>
      <h2 className="mb-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
        To review: KPIs without a chart
      </h2>
      <p className={`mb-4 text-sm ${SECONDARY}`}>
        Facts read from prose for KPIs not drawn above: KPIs whose facts were
        all rejected, and KPIs with no values in this range.
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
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
    </section>
  );
}
